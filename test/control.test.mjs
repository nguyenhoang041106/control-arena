import test from 'node:test';
import assert from 'node:assert/strict';
import { mul, transpose, expm, discretize, dare, inverse, spectralRadius } from '../js/control/linalg.js';
import { PENDULUM, linearizePendulum } from '../js/physics/pendulum.js';
import { MOTOR } from '../js/physics/motor.js';
import { pendulumLQR, motorLQR } from '../js/control/lqr.js';
import { pendulumPID, motorPID } from '../js/control/pid.js';
import { mlp, paramCount } from '../js/control/nn.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('matrix inverse gives the identity back', () => {
  const A = [[4, 2, 0], [1, 3, 1], [0, 5, 6]];
  mul(A, inverse(A)).forEach((row, i) => row.forEach((v, j) => near(v, i === j ? 1 : 0, 1e-12)));
});

test('matrix exponential of a rotation generator is a rotation', () => {
  const E = expm([[0, -2], [2, 0]]);
  near(E[0][0], Math.cos(2)); near(E[1][0], Math.sin(2)); near(E[0][1], -Math.sin(2));
});

test('zero-order hold of a double integrator is exact', () => {
  const { Ad, Bd } = discretize([[0, 1], [0, 0]], [[0], [1]], 0.1);
  near(Ad[0][1], 0.1); near(Bd[0][0], 0.005); near(Bd[1][0], 0.1);
});

test('scalar Riccati equation matches its closed form', () => {
  const a = 1.2, b = 0.5, q = 2, r = 3;
  const { P, K } = dare([[a]], [[b]], [[q]], [[r]]);
  // b^2 p^2 + (r - a^2 r - q b^2) p - q r = 0
  const B = r - a * a * r - q * b * b;
  const p = (-B + Math.sqrt(B * B + 4 * b * b * q * r)) / (2 * b * b);
  near(P[0][0], p, 1e-8);
  near(K[0][0], (b * p * a) / (r + b * b * p), 1e-8);
});

test('pendulum LQR solves the Riccati equation and stabilises an unstable plant', () => {
  const lqr = pendulumLQR();
  const { A, B } = linearizePendulum(PENDULUM);
  const { Ad, Bd } = discretize(A, B, 0.01);
  assert.ok(spectralRadius(Ad) > 1, 'open loop should be unstable');
  const BK = mul(Bd, lqr.K);
  const Acl = Ad.map((row, i) => row.map((v, j) => v - BK[i][j]));
  assert.ok(spectralRadius(Acl) < 1, `closed loop radius ${spectralRadius(Acl)}`);
  const At = transpose(Ad), P = lqr.P;
  const lhs = mul(mul(At, P), Ad);
  const corr = mul(mul(mul(At, P), Bd), lqr.K);
  P.forEach((row, i) => row.forEach((v, j) => near(v, lhs[i][j] - corr[i][j] + lqr.Qd[i][j], 1e-6 * (1 + Math.abs(v)))));
});

test('pendulum LQR pushes toward the side the pole is leaning', () => {
  const lqr = pendulumLQR();
  assert.ok(lqr.update([0, 0, 0.1, 0]) > 0);
  assert.ok(lqr.update([0, 0, -0.1, 0]) < 0);
});

test('pendulum PID terms add up to its output', () => {
  const pid = pendulumPID({ kp: 40, ki: 5, kd: 8, kx: 0.05, kv: 0.08 });
  const u = pid.update([0.5, 0.1, 0.05, -0.2], 0.01);
  const t = pid.terms();
  near(u, t.p + t.i + t.d, 1e-12);
});

test('PID integral does not wind up while the output is saturated', () => {
  const pid = motorPID({ kp: 0.1, ki: 5, kd: 0 });
  for (let k = 0; k < 500; k++) pid.update([0, 0], 500, 0.01, 12);
  assert.ok(pid.terms().i <= 12 + 1e-9, `integral term ${pid.terms().i}`);
});

test('motor LQR without integral action holds an unloaded setpoint using the model', () => {
  const lqr = motorLQR({ integral: false });
  const w = 50, i = (MOTOR.b * w) / MOTOR.Kt;
  near(lqr.update([i, w], w, 0.01, 12), MOTOR.R * i + MOTOR.Ke * w, 1e-9);
});

test('a network with all-zero weights outputs zero, and size is counted correctly', () => {
  assert.equal(paramCount([4, 16, 16, 1]), 4 * 16 + 16 + 16 * 16 + 16 + 16 + 1);
  const net = mlp([4, 8, 1], new Float64Array(paramCount([4, 8, 1])));
  assert.equal(net([1, 2, 3, 4]), 0);
});
