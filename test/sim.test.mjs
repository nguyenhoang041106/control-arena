import test from 'node:test';
import assert from 'node:assert/strict';
import { pendulumSim, motorSim } from '../js/sim/sim.js';
import { pendulumLQR, motorLQR } from '../js/control/lqr.js';
import { pendulumPID, motorPID } from '../js/control/pid.js';
import { RAIL_HALF_LENGTH } from '../js/sim/config.js';
import { MOTOR } from '../js/physics/motor.js';

const idle = () => ({ reset() {}, update: () => 0 });
const hold = (sim, seconds, ...args) => { for (let k = 0; k < seconds * 100; k++) sim.step(...args); return sim; };

test('with no control a tilted pole falls and is reported as fallen', () => {
  const sim = hold(pendulumSim(idle(), { initial: [0, 0, 0.05, 0] }), 3);
  assert.equal(sim.status, 'fell');
});

test('a cart driven into the end stop stays there and keeps its first failure', () => {
  const sim = hold(pendulumSim({ reset() {}, update: () => 15 }, {}), 6);
  assert.ok(sim.pinned);
  assert.ok(Math.abs(sim.state[0]) <= RAIL_HALF_LENGTH);
  assert.equal(sim.force, 0);
});

test('force is clipped to the actuator limit', () => {
  const sim = pendulumSim({ reset() {}, update: () => 1000 }, { limit: 4 }).step();
  assert.equal(sim.force, 4);
});

test('a delay of 3 steps holds the first command back for 30 ms', () => {
  const sim = motorSim({ reset() {}, update: () => 6 }, { delay: 3 });
  const seen = [];
  for (let k = 0; k < 5; k++) seen.push(sim.step(0).volts);
  assert.deepEqual(seen, [0, 0, 0, 6, 6]);
});

test('the same seed gives the same noisy run', () => {
  const run = () => hold(pendulumSim(pendulumLQR(), { noise: 2, seed: 5 }), 2).state;
  assert.deepEqual(run(), run());
});

test('LQR and PID both recover the pendulum from 10 degrees and recentre the cart', () => {
  for (const controller of [pendulumLQR(), pendulumPID()]) {
    const sim = hold(pendulumSim(controller, { initial: [0, 0, 10 * Math.PI / 180, 0] }), 15);
    assert.equal(sim.status, 'ok');
    assert.ok(Math.abs(sim.state[0]) < 0.02 && Math.abs(sim.state[2]) < 0.002, sim.state.join(' '));
  }
});

test('speed controllers with integral action remove the error a load causes', () => {
  for (const controller of [motorPID(), motorLQR()]) {
    const sim = hold(motorSim(controller), 3, 60, 0.2);
    assert.ok(Math.abs(sim.state[1] - 60) < 0.05, `speed ${sim.state[1]}`);
  }
});

test('LQR without integral action is left with the offset theory predicts', () => {
  const controller = motorLQR({ integral: false });
  const load = 0.2, ref = 60;
  const sim = hold(motorSim(controller), 3, ref, load);
  // Steady state: i = (b w + T)/Kt, and V = R i + Ke w = Vss - K1 (i - iss) - K2 (w - ref).
  const [k1, k2] = controller.K[0];
  const { R, Ke, Kt, b } = MOTOR;
  const iss = (b * ref) / Kt, vss = R * iss + Ke * ref;
  const w = (vss + k1 * iss + k2 * ref - (R + k1) * (load / Kt)) / ((R + k1) * (b / Kt) + Ke + k2);
  assert.ok(Math.abs(sim.state[1] - w) < 0.01, `${sim.state[1]} vs ${w}`);
  assert.ok(ref - sim.state[1] > 1);
});
