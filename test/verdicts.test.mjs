import test from 'node:test';
import assert from 'node:assert/strict';
import { verdicts } from '../js/app/verdicts.js';

test('lower is better, with a tie margin', () => {
  const v = verdicts({ values: { pid: 1.0, lqr: 1.01, net: 3 }, better: 'lower', tie: 0.02 });
  assert.deepEqual(v, { best: ['pid', 'lqr'], worst: ['net'] });
});
test('a failure counts as the worst result either way', () => {
  assert.deepEqual(verdicts({ values: { pid: 2, lqr: 2, net: null }, better: 'higher' }).worst, ['net']);
  assert.deepEqual(verdicts({ values: { pid: 2, lqr: 3, net: null }, better: 'lower' }).worst, ['net']);
});
test('no winner when everyone is within the margin', () => {
  assert.deepEqual(verdicts({ values: { pid: 0, lqr: 0, net: 0 }, better: 'lower' }), { best: [], worst: [] });
});
