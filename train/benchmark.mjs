// Put all three controllers through the same tests and write results/.
// Nothing here is used for tuning or training. Usage: node train/benchmark.mjs
// TRAINING=results/seeds/seed1.json node train/benchmark.mjs
//   tests the networks in that file and prints only; results/ is not touched.
import { writeFileSync, readFileSync } from 'node:fs';
import { pendulumSim, motorSim, wrapAngle } from '../js/sim/sim.js';
import { PENDULUM, withPole } from '../js/physics/pendulum.js';
import { MOTOR } from '../js/physics/motor.js';
import { pendulumPID, motorPID } from '../js/control/pid.js';
import { pendulumLQR, motorLQR } from '../js/control/lqr.js';
import { pendulumLearned, motorLearned } from '../js/control/learned.js';
import { PENDULUM_WEIGHTS, MOTOR_WEIGHTS } from '../js/control/weights.js';
import { pendulumCost, motorCost } from './scenarios.mjs';

const KEYS = ['pid', 'lqr', 'net'];
const other = process.env.TRAINING ? JSON.parse(readFileSync(process.env.TRAINING)) : null;
const PENDULUM_NET = other?.pendulumNet?.vector ?? PENDULUM_WEIGHTS;
const MOTOR_NET = other?.motorNet?.vector ?? MOTOR_WEIGHTS;
const PENDULUMS = { pid: () => pendulumPID(), lqr: () => pendulumLQR(), net: () => pendulumLearned(PENDULUM_NET) };
const MOTORS = { pid: () => motorPID(), lqr: () => motorLQR(), net: () => motorLearned(MOTOR_NET) };
const DEG = Math.PI / 180;
const range = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
const round = (v, d = 2) => (v === null ? null : Number(v.toFixed(d)));

// Run a pendulum test. dist(t) supplies disturbances. Returns samples and outcome.
function swing(key, { seconds = 10, tilt = 0, dist, ...options } = {}) {
  const sim = pendulumSim(PENDULUMS[key](), { initial: [0, 0, tilt * DEG, 0], ...options });
  const samples = [];
  for (let k = 0; k < seconds * 100; k++) {
    sim.step(dist?.(k / 100));
    samples.push({ t: sim.t, x: sim.state[0], angle: wrapAngle(sim.state[2]) / DEG, force: sim.force });
    if (sim.status !== 'ok') break;
  }
  const upright = sim.status === 'ok' && Math.abs(samples.at(-1).angle) < 10;
  return { sim, samples, upright };
}

// Largest value of an ascending scan before the first failure (null if none pass).
function lastPassing(values, passes) {
  let best = null;
  for (const v of values) {
    if (!passes(v)) break;
    best = v;
  }
  return best;
}
const bothSides = (values, passes) => lastPassing(values, (v) => passes(v) && passes(-v));
const orNull = (v, f) => (v === null ? null : f(v));
const tip = (force) => (t) => ({ cart: 0, tip: t >= 1 && t < 1.1 ? force : 0, wind: 0 });
const wind = (force) => (t) => ({ cart: 0, tip: 0, wind: t >= 1 ? force : 0 });

const PENDULUM_TESTS = [
  { id: 'exam', label: 'Score on 200 unseen practice-style cases', unit: 'cost', better: 'lower', tie: 0.05,
    run: (key) => round(range(0, 199, 1).reduce((s, i) => s + pendulumCost(PENDULUMS[key](), 500001 + 13 * i), 0) / 200) },
  { id: 'settle', label: 'Time to settle from a 5° tilt', note: 'angle within 0.5° and cart within 5 cm for good', unit: 's', better: 'lower',
    run: (key) => {
      const { samples } = swing(key, { tilt: 5, seconds: 20 });
      const bad = samples.findLast((s) => Math.abs(s.angle) > 0.5 || Math.abs(s.x) > 0.05);
      return bad && bad.t > 19.9 ? null : round(bad ? bad.t : 0);
    } },
  { id: 'offset', label: 'Cart offset left after 20 s, no disturbance', unit: 'cm', better: 'lower', tie: 0.5,
    run: (key) => round(Math.abs(swing(key, { tilt: 3, seconds: 20 }).sim.state[0]) * 100, 1) },
  { id: 'tilt', label: 'Largest starting tilt it recovers from', unit: '°', better: 'higher',
    run: (key) => bothSides(range(1, 89, 1), (v) => swing(key, { tilt: v }).upright) },
  { id: 'offcentre', label: 'Farthest off-centre start it recovers from', note: 'training starts stayed within 1 m', unit: 'm', better: 'higher', tie: 0.05,
    run: (key) => round(bothSides(range(0.1, 2.3, 0.1), (v) => swing(key, { seconds: 20, initial: [v, 0, 0, 0] }).upright), 1) },
  { id: 'push', label: 'Hardest 0.1 s push on the pole tip it survives', unit: 'N', better: 'higher', tie: 0.05,
    run: (key) => round(bothSides(range(0.1, 10, 0.1), (v) => swing(key, { dist: tip(v) }).upright), 1) },
  // A steady wind needs a steady lean, so "holds" means no fall and no end stop.
  { id: 'wind', label: 'Strongest steady wind it holds for 20 s', unit: 'N', better: 'higher', tie: 0.01,
    run: (key) => round(bothSides(range(0.02, 2, 0.02), (v) => swing(key, { seconds: 20, dist: wind(v) }).sim.status === 'ok'), 2) },
  { id: 'windShift', label: 'How far a 0.25 N wind pushes the cart off centre', unit: 'cm', better: 'lower', tie: 1,
    run: (key) => round(Math.abs(swing(key, { seconds: 30, dist: wind(0.25) }).sim.state[0]) * 100, 1) },
  { id: 'noise', label: 'Highest sensor noise with no fall in 20 runs', unit: '× nominal', better: 'higher',
    run: (key) => lastPassing(range(1, 60, 1), (v) => range(1, 20, 1).every((seed) => swing(key, { noise: v, seed }).upright)) },
  { id: 'chatter', label: 'Force jitter at nominal noise (RMS)', unit: 'N', better: 'lower', tie: 0.02,
    run: (key) => round(rms(swing(key, { noise: 1, seed: 3 }).samples.slice(300).map((s) => s.force))) },
  { id: 'delay', label: 'Longest actuator delay it tolerates', unit: 'ms', better: 'higher',
    run: (key) => orNull(lastPassing(range(0, 30, 1), (v) => swing(key, { tilt: 5, delay: v }).upright), (v) => v * 10) },
  { id: 'limit', label: 'Weakest motor that still recovers a 10° tilt', unit: 'N', better: 'lower', tie: 0.05,
    run: (key) => orNull(lastPassing(range(-15, -0.5, 0.5), (v) => swing(key, { tilt: 10, limit: -v }).upright), (v) => round(-v, 1)) },
  { id: 'heavy', label: 'Heaviest pole it still balances', unit: '× nominal', better: 'higher', tie: 0.05,
    run: (key) => round(lastPassing(range(1, 40, 0.5), (v) => swing(key, { tilt: 5, noise: 1, params: withPole(PENDULUM, v, 1) }).upright), 1) },
  { id: 'short', label: 'Shortest pole it still balances', unit: '× nominal', better: 'lower', tie: 0.01,
    run: (key) => orNull(lastPassing(range(0, 0.95, 0.05), (v) => swing(key, { tilt: 5, noise: 1, params: withPole(PENDULUM, 1, 1 - v) }).upright), (v) => round(1 - v, 2)) },
];

// Run a motor test. ref(t) and load(t) supply the target and the load.
function spin(key, { seconds = 4, ref = () => 60, load = () => 0, ...options } = {}) {
  const sim = motorSim(MOTORS[key](), options);
  const samples = [];
  for (let k = 0; k < seconds * 100; k++) {
    const t = k / 100, target = ref(t);
    sim.step(target, load(t));
    samples.push({ t: sim.t, w: sim.state[1], v: sim.volts, error: sim.state[1] - target });
  }
  return samples;
}
// Time after `from` at which the error last left the band (null if it never stays).
function settleTime(samples, from, band) {
  const bad = samples.findLast((s) => s.t > from && Math.abs(s.error) > band);
  if (!bad) return 0;
  return bad.t > samples.at(-1).t - 0.1 ? null : round(bad.t - from);
}
const loadStep = (t) => (t >= 2 ? 0.2 : 0);
const steadyError = (samples) => Math.abs(samples.slice(-50).reduce((s, x) => s + x.error, 0) / 50);

const MOTOR_TESTS = [
  { id: 'exam', label: 'Score on 200 unseen practice-style cases', unit: 'cost', better: 'lower', tie: 0.002,
    run: (key) => round(range(0, 199, 1).reduce((s, i) => s + motorCost(MOTORS[key](), 500001 + 13 * i), 0) / 200, 3) },
  { id: 'settle', label: 'Time to reach 60 rad/s and stay within 1 rad/s', unit: 's', better: 'lower', tie: 0.02,
    run: (key) => settleTime(spin(key), 0, 1) },
  { id: 'overshoot', label: 'Overshoot on that step', unit: 'rad/s', better: 'lower', tie: 0.2,
    run: (key) => round(Math.max(0, ...spin(key).map((s) => s.error))) },
  { id: 'dip', label: 'Speed lost when a 0.2 N·m load lands', unit: 'rad/s', better: 'lower', tie: 0.2,
    run: (key) => round(-Math.min(...spin(key, { load: loadStep }).filter((s) => s.t > 2).map((s) => s.error))) },
  { id: 'recover', label: 'Time to get back within 1 rad/s after it', unit: 's', better: 'lower', tie: 0.02,
    run: (key) => settleTime(spin(key, { load: loadStep }), 2, 1) },
  { id: 'loadError', label: 'Error still there 6 s after the load lands', unit: 'rad/s', better: 'lower', tie: 0.05,
    run: (key) => round(steadyError(spin(key, { load: loadStep, seconds: 8 }))) },
  { id: 'targets', label: 'Worst error after 6 s, targets −90 to 90', unit: 'rad/s', better: 'lower', tie: 0.05,
    run: (key) => round(Math.max(...range(-90, 90, 10).map((w) => steadyError(spin(key, { ref: () => w, seconds: 6 }))))) },
  { id: 'outside', label: 'Error after 6 s at 110 rad/s, faster than it practised', unit: 'rad/s', better: 'lower', tie: 0.05,
    run: (key) => round(steadyError(spin(key, { ref: () => 110, seconds: 6 }))) },
  { id: 'jitter', label: 'Voltage jitter at 3× sensor noise (RMS change per 10 ms)', unit: 'V', better: 'lower', tie: 0.02,
    run: (key) => {
      const v = spin(key, { noise: 3, seed: 3 }).slice(200).map((s) => s.v);
      return round(rms(v.slice(1).map((x, i) => x - v[i])));
    } },
  { id: 'inertia', label: 'Overshoot with 5× the inertia', unit: 'rad/s', better: 'lower', tie: 0.2,
    run: (key) => round(Math.max(0, ...spin(key, { seconds: 8, params: { ...MOTOR, J: MOTOR.J * 5 } }).map((s) => s.error))) },
  { id: 'delay', label: 'Longest actuator delay with steady speed', unit: 'ms', better: 'higher',
    run: (key) => orNull(lastPassing(range(0, 50, 1), (d) => spin(key, { delay: d, seconds: 8 }).slice(-100).every((s) => Math.abs(s.error) < 2)), (v) => v * 10) },
];

const table = (tests) => tests.map(({ run, ...test }) => ({
  ...test,
  values: Object.fromEntries(KEYS.map((key) => [key, run(key)])),
}));

const results = { pendulum: table(PENDULUM_TESTS), motor: table(MOTOR_TESTS) };
if (!other) writeFileSync(new URL('../results/scorecard.json', import.meta.url), `${JSON.stringify(results, null, 1)}\n`);
for (const [plant, rows] of Object.entries(results)) {
  console.log(`\n${plant}`);
  for (const r of rows) console.log(`${r.label.padEnd(58)} ${KEYS.map((k) => String(r.values[k]).padStart(8)).join(' ')}  ${r.unit}`);
}
