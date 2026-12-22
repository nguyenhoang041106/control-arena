// The exam every tuned or trained controller sits. Initial states, pushes, loads
// and noise are drawn from a seed, so a run can be repeated exactly.
import { rng } from '../js/sim/random.js';
import { pendulumSim, motorSim } from '../js/sim/sim.js';
import { CONTROL_DT, MOTOR_SPEED_MAX } from '../js/sim/config.js';

const between = (random, a) => (2 * random() - 1) * a;

export const PENDULUM_SECONDS = 5;
// Seconds each motor target is held. With 1 s the network learned integral action
// so weak that it was still 4.6 rad/s off after 6 s (see docs/how-it-works.md).
const HOLD = 3;
export const MOTOR_SECONDS = 3 * HOLD;

// spread (0..1] widens the starting states; training grows it from small to full.
export function pendulumCost(controller, seed, spread = 1) {
  const random = rng(seed);
  const initial = [between(random, 1.0), between(random, 0.3), between(random, 0.35) * spread,
    between(random, 0.5) * spread];
  // A 0.1 s tap on the pole tip. 1.5 N changes the pole's spin by about 2 rad/s.
  const push = between(random, 1.5) * spread;
  const pushAt = Math.round((1.5 + 2 * random()) / CONTROL_DT);
  const sim = pendulumSim(controller, { initial, seed: seed + 1, noise: 1 });
  const steps = Math.round(PENDULUM_SECONDS / CONTROL_DT);
  const dist = { cart: 0, tip: 0, wind: 0 };
  let failedAt = null;
  for (let k = 0; k < steps; k++) {
    dist.tip = k >= pushAt && k < pushAt + 10 ? push : 0;
    sim.step(dist);
    if (sim.status !== 'ok') { failedAt = sim.t; break; }
  }
  return sim.cost + (failedAt === null ? 0 : 50 + 20 * (PENDULUM_SECONDS - failedAt));
}

export function motorCost(controller, seed) {
  const random = rng(seed);
  const refs = [between(random, MOTOR_SPEED_MAX), between(random, MOTOR_SPEED_MAX), between(random, MOTOR_SPEED_MAX)];
  const loads = [random() * 0.25, random() * 0.25, random() * 0.25];
  // 0 to 20 ms of actuator delay. Tuning without any produced gains so high
  // that 10 to 20 ms of delay made them oscillate.
  const sim = motorSim(controller, { seed: seed + 1, noise: 1, delay: Math.floor(random() * 3) });
  const steps = Math.round(MOTOR_SECONDS / CONTROL_DT);
  for (let k = 0; k < steps; k++) {
    const t = k * CONTROL_DT;
    // Setpoint changes each second; load changes half a second later.
    const ref = refs[Math.min(2, Math.floor(t / HOLD))];
    const load = t < 0.5 * HOLD ? 0 : loads[Math.min(2, Math.floor(t / HOLD - 0.5))];
    sim.step(ref, load);
  }
  return sim.cost;
}
