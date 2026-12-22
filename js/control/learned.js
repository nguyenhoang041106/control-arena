// The learned controllers: a network from measurements straight to the actuator.
// Its weights come from train/train.mjs. Nothing about the physics is built in.
import { mlp } from './nn.js';
import { PENDULUM_FORCE_LIMIT, MOTOR_VOLT_LIMIT } from '../sim/config.js';

export const PENDULUM_NET = [4, 16, 16, 1];
export const MOTOR_NET = [5, 8, 8, 1];

const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

export function pendulumLearned(weights) {
  const net = mlp(PENDULUM_NET, weights);
  const inputs = [0, 0, 0, 0];
  let out = 0;
  return {
    reset() {},
    update([x, xd, th, thd]) {
      inputs[0] = x / 2.4;
      inputs[1] = xd / 3;
      inputs[2] = wrap(th) / 0.5;
      inputs[3] = thd / 3;
      out = net(inputs) * PENDULUM_FORCE_LIMIT;
      return out;
    },
    terms: () => ({ inputs: [...inputs], output: out }),
  };
}

// The network is also given the running integral of the speed error, the same
// information PID and LQR use to remove the offset a load causes.
// Anti-windup limit on that integral. It has to be wide: a first version stopped
// at 15, which this network hit at negative targets, leaving a 4 rad/s error
// that was the limit's fault and not the network's.
const Z_LIMIT = 100;

export function motorLearned(weights) {
  const net = mlp(MOTOR_NET, weights);
  const inputs = [0, 0, 0, 0, 0];
  let z = 0;
  let out = 0;
  return {
    reset() { z = 0; },
    update([i, w], ref, dt) {
      inputs[0] = (ref - w) / 30;
      inputs[1] = w / 100;
      inputs[2] = i / 3;
      inputs[3] = z / 5;
      inputs[4] = ref / 100;
      z = Math.max(-Z_LIMIT, Math.min(Z_LIMIT, z + (ref - w) * dt));
      out = net(inputs) * MOTOR_VOLT_LIMIT;
      return out;
    },
    terms: () => ({ inputs: [...inputs], output: out }),
  };
}
