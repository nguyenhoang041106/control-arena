// Every number shared by the app, the trainer and the benchmark.

export const CONTROL_DT = 0.01; // s; all controllers run at 100 Hz
export const SUBSTEPS = 5; // physics steps per control step

export const PENDULUM_FORCE_LIMIT = 15; // N
export const RAIL_HALF_LENGTH = 2.4; // m
export const FALL_ANGLE = Math.PI / 2; // rad; past horizontal the motor is cut

export const MOTOR_VOLT_LIMIT = 12; // V
export const MOTOR_SPEED_MAX = 90; // rad/s, largest setpoint used in training

// The score every pendulum controller is judged by:
//   integral of q . [x^2, xDot^2, theta^2, thetaDot^2] + r F^2
export const PENDULUM_COST = Object.freeze({ q: [1, 0.1, 10, 0.1], r: 0.01 });

// Motor score: integral of (e/50)^2 + steady * |e/50| + slew * (change in V / 12)^2.
// The |e| term is there because a squared error alone hardly notices a small
// error that never goes away.
export const MOTOR_COST = Object.freeze({ errorScale: 50, steady: 0.2, slew: 0.05 });

// Measurement noise standard deviation at noise level 1.
export const PENDULUM_NOISE = Object.freeze([0.003, 0.015, 0.003, 0.015]); // m, m/s, rad, rad/s
export const MOTOR_NOISE = Object.freeze([0.02, 0.5]); // A, rad/s

// Placeholders until train/train.mjs has run; it writes js/control/tuned.js.
export { PENDULUM_PID_DEFAULT, MOTOR_PID_DEFAULT, MOTOR_LQR_DEFAULT } from '../control/tuned.js';
