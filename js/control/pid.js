// PID controllers, both with anti-windup by conditional integration.
import { PENDULUM_PID_DEFAULT, MOTOR_PID_DEFAULT, PENDULUM_FORCE_LIMIT } from '../sim/config.js';

const clamp = (v, a) => Math.max(-a, Math.min(a, v));
const MAX_LEAN = 0.25; // rad; how far the outer loop may ask the pole to lean

// A cart-pole has one input and two things to regulate, so this is a cascade:
// an outer PD on cart position asks for a small lean angle, and an inner PID
// on the pole angle produces the force.
export function pendulumPID(gains = PENDULUM_PID_DEFAULT) {
  let integral = 0;
  let last = { p: 0, i: 0, d: 0, thetaRef: 0 };
  return {
    reset() { integral = 0; },
    update([x, xd, th, thd], dt, limit = PENDULUM_FORCE_LIMIT) {
      const thetaRef = -clamp(gains.kx * x + gains.kv * xd, MAX_LEAN);
      const e = th - thetaRef;
      last = { p: gains.kp * e, i: integral, d: gains.kd * thd, thetaRef };
      const u = last.p + last.i + last.d;
      if (!(Math.abs(u) >= limit && Math.sign(e) === Math.sign(u))) {
        integral = clamp(integral + gains.ki * e * dt, limit);
      }
      return u;
    },
    terms: () => last,
  };
}

// Speed control with the derivative taken on the measurement, so a setpoint
// step does not produce a voltage spike.
export function motorPID(gains = MOTOR_PID_DEFAULT) {
  let integral = 0;
  let previous = null;
  let last = { p: 0, i: 0, d: 0 };
  return {
    reset() { integral = 0; previous = null; },
    update([, w], ref, dt, limit) {
      const e = ref - w;
      const rate = previous === null ? 0 : (w - previous) / dt;
      previous = w;
      last = { p: gains.kp * e, i: integral, d: -gains.kd * rate };
      const u = last.p + last.i + last.d;
      if (!(Math.abs(u) >= limit && Math.sign(e) === Math.sign(u))) {
        integral = clamp(integral + gains.ki * e * dt, limit);
      }
      return u;
    },
    terms: () => last,
  };
}
