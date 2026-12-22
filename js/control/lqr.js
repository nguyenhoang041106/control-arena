// LQR: choose costs Q and R, solve the Riccati equation, apply u = -K x.
import { dare, diag, discretize, scale } from './linalg.js';
import { PENDULUM, linearizePendulum } from '../physics/pendulum.js';
import { MOTOR, linearizeMotor } from '../physics/motor.js';
import { PENDULUM_COST, CONTROL_DT, MOTOR_LQR_DEFAULT } from '../sim/config.js';

export function pendulumLQR({ q = PENDULUM_COST.q, r = PENDULUM_COST.r, params = PENDULUM, dt = CONTROL_DT } = {}) {
  const { A, B } = linearizePendulum(params);
  const { Ad, Bd } = discretize(A, B, dt);
  const Qd = scale(diag(q), dt);
  const { P, K } = dare(Ad, Bd, Qd, [[r * dt]]);
  const k = K[0];
  let last = [0, 0, 0, 0];
  return {
    K,
    P,
    Qd,
    reset() {},
    update([x, xd, th, thd]) {
      last = [-k[0] * x, -k[1] * xd, -k[2] * th, -k[3] * thd];
      return last[0] + last[1] + last[2] + last[3];
    },
    terms: () => ({ x: last[0], xDot: last[1], theta: last[2], thetaDot: last[3] }),
  };
}

// Speed control. State [current, speed] plus, when integral is true, the running
// integral of the speed error, which removes the offset a load torque causes.
export function motorLQR({ integral = true, qw = MOTOR_LQR_DEFAULT.qw, qz = MOTOR_LQR_DEFAULT.qz,
  r = MOTOR_LQR_DEFAULT.r, params = MOTOR, dt = CONTROL_DT } = {}) {
  const { A, B } = linearizeMotor(params);
  const d = discretize(A, B, dt);
  let Ad = d.Ad, Bd = d.Bd;
  if (integral) {
    Ad = [[...Ad[0], 0], [...Ad[1], 0], [0, dt, 1]];
    Bd = [...Bd, [0]];
  }
  const q = integral ? [0, qw, qz] : [0, qw];
  const { K } = dare(Ad, Bd, scale(diag(q), dt), [[r * dt]]);
  const k = K[0];
  let z = 0;
  let last = { current: 0, speed: 0, integral: 0, feedforward: 0 };
  return {
    K,
    reset() { z = 0; },
    update([i, w], ref, step, limit) {
      // Current and voltage that hold the setpoint with no load, from the model.
      const iss = (params.b * ref) / params.Kt;
      const vss = params.R * iss + params.Ke * ref;
      last = {
        current: -k[0] * (i - iss),
        speed: -k[1] * (w - ref),
        integral: integral ? -k[2] * z : 0,
        feedforward: vss,
      };
      const u = last.current + last.speed + last.integral + last.feedforward;
      // Anti-windup: stop integrating when it would push further into the limit.
      const push = integral ? -k[2] * (w - ref) : 0;
      if (integral && !(Math.abs(u) >= limit && Math.sign(push) === Math.sign(u))) z += (w - ref) * step;
      return u;
    },
    terms: () => last,
  };
}
