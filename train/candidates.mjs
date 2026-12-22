// How a flat vector of numbers becomes each kind of controller.
import { pendulumPID, motorPID } from '../js/control/pid.js';
import { motorLQR } from '../js/control/lqr.js';
import { pendulumLearned, motorLearned } from '../js/control/learned.js';
import { pendulumCost, motorCost } from './scenarios.mjs';

// Gains are searched on a log scale around a hand-made starting guess.
const scaled = (base, v) => Object.fromEntries(Object.entries(base).map(([k, b], i) => [k, b * Math.exp(v[i])]));

export const BASE = {
  pendulumPid: { kp: 40, ki: 1, kd: 9, kx: 0.06, kv: 0.1 },
  motorPid: { kp: 0.3, ki: 2, kd: 0.001 },
  motorLqr: { qw: 0.0004, qz: 0.01, r: 0.007 },
};

export const gains = (name, v) => scaled(BASE[name], v);

export const TASKS = {
  pendulumPid: { build: (v) => pendulumPID(gains('pendulumPid', v)), cost: pendulumCost },
  motorPid: { build: (v) => motorPID(gains('motorPid', v)), cost: motorCost },
  motorLqr: { build: (v) => motorLQR(gains('motorLqr', v)), cost: motorCost },
  pendulumNet: { build: (v) => pendulumLearned(v), cost: pendulumCost },
  motorNet: { build: (v) => motorLearned(v), cost: motorCost },
};
