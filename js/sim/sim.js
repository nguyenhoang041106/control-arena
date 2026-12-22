// One controller driving one plant. The app, the trainer and the benchmark all
// use these, so what is trained and measured is what runs on the page.
import { CONTROL_DT, SUBSTEPS, PENDULUM_FORCE_LIMIT, RAIL_HALF_LENGTH, FALL_ANGLE,
  MOTOR_VOLT_LIMIT, PENDULUM_NOISE, MOTOR_NOISE, PENDULUM_COST, MOTOR_COST } from './config.js';
import { rng, gaussian } from './random.js';
import { PENDULUM, pendulumStep, pinnedPoleStep } from '../physics/pendulum.js';
import { MOTOR, motorStep } from '../physics/motor.js';

const clamp = (v, a) => Math.max(-a, Math.min(a, v));
export const wrapAngle = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

// Commands reach the plant `delay` control steps after they are computed.
function delayLine() {
  const queue = [];
  return (u, delay) => {
    queue.push(u);
    while (queue.length > delay + 1) queue.shift();
    return queue.length > delay ? queue[0] : 0;
  };
}

export function pendulumSim(controller, { initial = [0, 0, 0, 0], params = PENDULUM, seed = 1,
  noise = 0, delay = 0, limit = PENDULUM_FORCE_LIMIT } = {}) {
  const normal = gaussian(rng(seed));
  const late = delayLine();
  const state = [...initial];
  const measured = [0, 0, 0, 0];
  controller.reset();
  const sim = {
    state, params, noise, delay, limit, controller,
    t: 0,
    force: 0,
    cost: 0,
    status: 'ok', // first failure: 'ok' | 'fell' | 'rail'. Either one cuts the motor.
    pinned: false, // cart stopped against an end stop
    step(dist = { cart: 0, tip: 0, wind: 0 }) {
      for (let i = 0; i < 4; i++) measured[i] = state[i] + sim.noise * PENDULUM_NOISE[i] * normal();
      measured[2] = wrapAngle(measured[2]);
      let command = 0;
      if (sim.status === 'ok') command = clamp(sim.controller.update(measured, CONTROL_DT, sim.limit), sim.limit);
      sim.force = sim.status === 'ok' ? late(command, sim.delay) : 0;
      const h = CONTROL_DT / SUBSTEPS;
      for (let k = 0; k < SUBSTEPS; k++) {
        if (sim.pinned) pinnedPoleStep(state, dist, sim.params, h);
        else pendulumStep(state, sim.force, dist, sim.params, h);
      }
      sim.t += CONTROL_DT;
      if (!sim.pinned && Math.abs(state[0]) > RAIL_HALF_LENGTH) {
        sim.pinned = true;
        if (sim.status === 'ok') sim.status = 'rail';
        state[0] = clamp(state[0], RAIL_HALF_LENGTH);
        state[1] = 0;
      }
      if (sim.status === 'ok' && Math.abs(wrapAngle(state[2])) > FALL_ANGLE) sim.status = 'fell';
      const [x, xd, th, thd] = state;
      const a = wrapAngle(th), q = PENDULUM_COST.q;
      sim.cost += CONTROL_DT * (q[0] * x * x + q[1] * xd * xd + q[2] * a * a + q[3] * thd * thd +
        PENDULUM_COST.r * sim.force * sim.force);
      return sim;
    },
  };
  return sim;
}

export function motorSim(controller, { params = MOTOR, seed = 1, noise = 0, delay = 0,
  limit = MOTOR_VOLT_LIMIT } = {}) {
  const normal = gaussian(rng(seed));
  const late = delayLine();
  const state = [0, 0, 0];
  const measured = [0, 0];
  let previous = 0;
  controller.reset();
  const sim = {
    state, params, noise, delay, limit, controller,
    t: 0,
    volts: 0,
    cost: 0,
    step(ref, load = 0) {
      for (let i = 0; i < 2; i++) measured[i] = state[i] + sim.noise * MOTOR_NOISE[i] * normal();
      const command = clamp(sim.controller.update(measured, ref, CONTROL_DT, sim.limit), sim.limit);
      sim.volts = late(command, sim.delay);
      const h = CONTROL_DT / SUBSTEPS;
      for (let k = 0; k < SUBSTEPS; k++) motorStep(state, sim.volts, load, sim.params, h);
      sim.t += CONTROL_DT;
      const e = (state[1] - ref) / MOTOR_COST.errorScale;
      const dv = (sim.volts - previous) / MOTOR_VOLT_LIMIT;
      previous = sim.volts;
      sim.cost += CONTROL_DT * (e * e + MOTOR_COST.steady * Math.abs(e) + MOTOR_COST.slew * dv * dv);
      return sim;
    },
  };
  return sim;
}
