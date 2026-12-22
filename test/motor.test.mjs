import test from 'node:test';
import assert from 'node:assert/strict';
import { MOTOR, motorStep } from '../js/physics/motor.js';

function run(state, volts, load, p, dt, seconds, each) {
  const n = Math.round(seconds / dt);
  for (let k = 0; k < n; k++) {
    motorStep(state, volts, load, p, dt);
    each?.(state, (k + 1) * dt);
  }
  return state;
}

test('steady speed and current match the algebraic solution, with and without load', () => {
  const p = MOTOR;
  for (const [V, T] of [[12, 0], [12, 0.2], [-6, 0.05]]) {
    const s = run([0, 0, 0], V, T, p, 0.001, 5);
    const w = (p.Kt * V - p.R * T) / (p.R * p.b + p.Kt * p.Ke);
    assert.ok(Math.abs(s[1] - w) < 1e-6, `speed ${s[1]} vs ${w}`);
    assert.ok(Math.abs(s[0] - (p.b * w + T) / p.Kt) < 1e-6);
  }
});

test('a locked rotor draws an L/R current rise to V/R', () => {
  const p = { ...MOTOR, J: 1e12 };
  const t = 0.008;
  const s = run([0, 0, 0], 12, 0, p, 0.0001, t);
  const expected = (12 / p.R) * (1 - Math.exp((-t * p.R) / p.L));
  assert.ok(Math.abs(s[0] - expected) < 1e-6);
});

test('speed step response matches the closed-form second-order solution', () => {
  const p = MOTOR;
  const a = p.L * p.J, b = p.L * p.b + p.R * p.J, c = p.R * p.b + p.Kt * p.Ke;
  const disc = Math.sqrt(b * b - 4 * a * c);
  const p1 = (-b + disc) / (2 * a), p2 = (-b - disc) / (2 * a);
  const wss = (p.Kt * 12) / c;
  run([0, 0, 0], 12, 0, p, 0.001, 0.6, (s, t) => {
    const w = wss * (1 + (p2 * Math.exp(p1 * t) - p1 * Math.exp(p2 * t)) / (p1 - p2));
    assert.ok(Math.abs(s[1] - w) < 1e-3, `t=${t}: ${s[1]} vs ${w}`);
  });
});

test('electrical energy in equals losses plus load work plus stored energy', () => {
  const p = MOTOR, V = 9, T = 0.1, dt = 1e-4;
  const s = [0, 0, 0];
  let input = 0, out = 0;
  let pi = V * s[0], po = 0;
  run(s, V, T, p, dt, 0.5, ([i, w]) => {
    const ni = V * i, no = p.R * i * i + p.b * w * w + T * w;
    input += 0.5 * (pi + ni) * dt;
    out += 0.5 * (po + no) * dt;
    pi = ni; po = no;
  });
  const stored = 0.5 * p.L * s[0] ** 2 + 0.5 * p.J * s[1] ** 2;
  assert.ok(Math.abs(input - out - stored) < 1e-5, `${input} vs ${out + stored}`);
});
