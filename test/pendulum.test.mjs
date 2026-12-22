import test from 'node:test';
import assert from 'node:assert/strict';
import { PENDULUM, pendulumStep, pendulumEnergy, pendulumMomentum, growthRate } from '../js/physics/pendulum.js';

const free = { ...PENDULUM, b: 0, c: 0 };
const none = { cart: 0, tip: 0, wind: 0 };

function run(state, force, dist, p, dt, seconds, each) {
  const n = Math.round(seconds / dt);
  for (let k = 0; k < n; k++) {
    pendulumStep(state, force, dist, p, dt);
    each?.(state, (k + 1) * dt);
  }
  return state;
}

// Time between successive upward zero crossings of (theta - centre).
function period(p, theta0, centre, dt = 1e-4) {
  const s = [0, 0, theta0, 0];
  const crossings = [];
  let prev = s[2] - centre;
  for (let k = 1; crossings.length < 3 && k < 400000; k++) {
    pendulumStep(s, 0, none, p, dt);
    const now = s[2] - centre;
    if (prev < 0 && now >= 0) crossings.push((k - 1 + -prev / (now - prev)) * dt);
    prev = now;
  }
  return crossings[2] - crossings[1];
}

const J = (p) => p.I + p.m * p.l * p.l;

test('energy is conserved with no friction and no force', () => {
  const s = [0, 0.3, 2.0, -0.5];
  const e0 = pendulumEnergy(s, free);
  let worst = 0;
  run(s, 0, none, free, 0.002, 10, (x) => { worst = Math.max(worst, Math.abs(pendulumEnergy(x, free) - e0)); });
  assert.ok(worst < 1e-6, `drift ${worst} J`);
});

test('horizontal momentum is conserved with no external horizontal force', () => {
  const s = [0, 0.3, 1.0, 0.7];
  const p0 = pendulumMomentum(s, free);
  run(s, 0, none, free, 0.002, 5);
  assert.ok(Math.abs(pendulumMomentum(s, free) - p0) < 1e-9);
});

test('small swing period with a fixed cart matches 2*pi*sqrt(J/mgl)', () => {
  const p = { ...free, M: 1e9 };
  const expected = 2 * Math.PI * Math.sqrt(J(p) / (p.m * p.g * p.l));
  const got = period(p, Math.PI + 0.01, Math.PI);
  assert.ok(Math.abs(got / expected - 1) < 1e-4, `${got} vs ${expected}`);
});

test('large swing period matches the elliptic-integral result', () => {
  const p = { ...free, M: 1e9 };
  const amplitude = 2.0;
  let a = 1, g = Math.cos(amplitude / 2);
  for (let k = 0; k < 8; k++) [a, g] = [(a + g) / 2, Math.sqrt(a * g)];
  const expected = (2 * Math.PI * Math.sqrt(J(p) / (p.m * p.g * p.l))) / a;
  const got = period(p, Math.PI + amplitude, Math.PI);
  assert.ok(Math.abs(got / expected - 1) < 1e-4, `${got} vs ${expected}`);
});

test('small swing period with a free cart is shorter, as theory says', () => {
  const p = free;
  const Mt = p.M + p.m;
  const D = Mt * J(p) - (p.m * p.l) ** 2;
  const expected = (2 * Math.PI) / Math.sqrt((p.m * p.g * p.l * Mt) / D);
  const got = period(p, Math.PI + 0.005, Math.PI);
  assert.ok(Math.abs(got / expected - 1) < 1e-4, `${got} vs ${expected}`);
});

test('near upright the pole falls as theta0*cosh(lambda*t)', () => {
  const s = [0, 0, 1e-6, 0];
  run(s, 0, none, free, 0.001, 1);
  const expected = 1e-6 * Math.cosh(growthRate(free) * 1);
  assert.ok(Math.abs(s[2] / expected - 1) < 1e-6, `${s[2]} vs ${expected}`);
});

test('pushing the cart right tips the upright pole left', () => {
  const s = [0, 0, 0, 0];
  run(s, 5, none, PENDULUM, 0.002, 0.1);
  assert.ok(s[0] > 0 && s[2] < 0);
});

test('a steady wind holds a hanging pole (fixed cart) at tan(theta) = -W/(m g)', () => {
  const p = { ...PENDULUM, M: 1e9, c: 0.05 };
  const W = 0.8;
  const s = [0, 0, Math.PI, 0];
  run(s, 0, { cart: 0, tip: 0, wind: W }, p, 0.002, 60);
  assert.ok(Math.abs(Math.tan(s[2]) + W / (p.m * p.g)) < 1e-5);
});

test('energy change equals work done by forces minus friction', () => {
  const p = PENDULUM;
  const s = [0, 0, 0.4, 0];
  const dist = { cart: 0.5, tip: -0.7, wind: 0.3 };
  const F = 2.0;
  const dt = 1e-4;
  const e0 = pendulumEnergy(s, p);
  let work = 0;
  const power = ([, xd, th, thd]) =>
    (F + dist.cart + dist.tip + dist.wind) * xd +
    (dist.tip * 2 * p.l + dist.wind * p.l) * Math.cos(th) * thd -
    p.b * xd * xd - p.c * thd * thd;
  let prev = power(s);
  run(s, F, dist, p, dt, 1, (x) => { const now = power(x); work += 0.5 * (prev + now) * dt; prev = now; });
  assert.ok(Math.abs(pendulumEnergy(s, p) - e0 - work) < 1e-5);
});

test('integrator is fourth order: halving dt cuts error about 16 times', () => {
  const end = (dt) => run([0, 0, 1.5, 0], 1, none, PENDULUM, dt, 1);
  const ref = end(0.0001);
  // Norm of the whole state: one component alone can cross zero and flatter the ratio.
  const err = (dt) => Math.hypot(...end(dt).map((v, i) => v - ref[i]));
  const ratio = err(0.01) / err(0.005);
  assert.ok(ratio > 12 && ratio < 20, `ratio ${ratio}`);
});
