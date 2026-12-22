// Offline tuning and training. Writes js/control/tuned.js, js/control/weights.js
// and results/training.json. Fully seeded: the same Node version gives the same
// files. Usage: node train/train.mjs [task ...]
// SEED_OFFSET=1 node train/train.mjs pendulumNet motorNet
//   trains again from a different seed into results/seeds/, leaving the shipped
//   files alone, to show how much the result depends on luck.
import { Worker } from 'node:worker_threads';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { sepCmaEs } from './sepcmaes.mjs';
import { gains } from './candidates.mjs';
import { rng } from '../js/sim/random.js';
import { paramCount } from '../js/control/nn.js';
import { PENDULUM_NET, MOTOR_NET } from '../js/control/learned.js';

const OFFSET = Number(process.env.SEED_OFFSET ?? 0);

const PLANS = {
  pendulumPid: { size: 5, sigma: 0.5, population: 24, scenarios: 24, generations: 80, seed: 11 },
  motorPid: { size: 3, sigma: 0.6, population: 16, scenarios: 16, generations: 60, seed: 12 },
  motorLqr: { size: 3, sigma: 0.8, population: 16, scenarios: 16, generations: 60, seed: 13 },
  pendulumNet: { size: paramCount(PENDULUM_NET), sigma: 0.1, population: 64, scenarios: 16, generations: 1200, seed: 14 },
  motorNet: { size: paramCount(MOTOR_NET), sigma: 0.1, population: 48, scenarios: 8, generations: 1000, seed: 15 },
};

const workers = Array.from({ length: Math.max(1, availableParallelism()) },
  () => new Worker(new URL('./worker.mjs', import.meta.url)));
for (const worker of workers) worker.on('error', (error) => { throw error; });
const ask = (worker, message) => new Promise((resolve) => {
  worker.once('message', resolve);
  worker.postMessage(message);
});

async function evaluate(task, candidates, seeds, spread) {
  const chunk = Math.ceil(candidates.length / workers.length);
  const parts = await Promise.all(workers.map((worker, i) => {
    const slice = candidates.slice(i * chunk, (i + 1) * chunk);
    return slice.length ? ask(worker, { task, candidates: slice, seeds, spread }) : [];
  }));
  return parts.flat();
}

// Held-out scenarios, never used to choose candidates during a generation.
const VALIDATION = Array.from({ length: 200 }, (_, i) => 900000 + 7 * i);

async function train(task) {
  const plan = PLANS[task];
  const random = rng(plan.seed + 100 * OFFSET);
  const network = task.endsWith('Net');
  const start = new Float64Array(plan.size);
  if (network) for (let i = 0; i < start.length; i++) start[i] = 0.2 * (2 * random() - 1);
  const es = sepCmaEs(start, { sigma: plan.sigma, population: plan.population, random });
  const began = Date.now();
  const history = [];
  let best = null;
  for (let g = 1; g <= plan.generations; g++) {
    const spread = network ? Math.min(1, 0.25 + g / (0.3 * plan.generations)) : 1;
    const seeds = Array.from({ length: plan.scenarios }, () => Math.floor(random() * 800000));
    const candidates = es.ask();
    es.tell(await evaluate(task, candidates, seeds, spread));
    if (g % Math.ceil(plan.generations / 40) === 0 || g === plan.generations) {
      const [score] = await evaluate(task, [es.mean], VALIDATION, 1);
      history.push({ generation: g, validation: Number(score.toFixed(4)) });
      if (spread === 1 && (!best || score < best.score)) best = { score, vector: Array.from(es.mean), generation: g };
      console.log(`${task} gen ${g}/${plan.generations} validation ${score.toFixed(4)} sigma ${es.sigma.toFixed(3)} ${((Date.now() - began) / 1000).toFixed(0)}s`);
    }
  }
  return { ...best, history, plan };
}

mkdirSync(new URL('../results/seeds/', import.meta.url), { recursive: true });
const file = new URL(OFFSET ? `../results/seeds/seed${OFFSET}.json` : '../results/training.json', import.meta.url);
const record = existsSync(file) ? JSON.parse(readFileSync(file)) : {};
for (const task of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(PLANS)) {
  const out = await train(task);
  record[task] = {
    score: Number(out.score.toFixed(4)),
    generation: out.generation,
    episodes: out.plan.population * out.plan.scenarios * out.plan.generations,
    plan: out.plan,
    history: out.history,
    vector: out.vector.map((v) => Number(v.toPrecision(6))),
  };
  writeFileSync(file, JSON.stringify(record));
}
await Promise.all(workers.map((w) => w.terminate()));

const tidy = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Number(v.toPrecision(3))])));
if (!OFFSET && record.pendulumPid && record.motorPid && record.motorLqr) {
  writeFileSync(new URL('../js/control/tuned.js', import.meta.url),
    `// Written by train/train.mjs. Do not edit by hand.
export const PENDULUM_PID_DEFAULT = ${tidy(gains('pendulumPid', record.pendulumPid.vector))};
export const MOTOR_PID_DEFAULT = ${tidy(gains('motorPid', record.motorPid.vector))};
export const MOTOR_LQR_DEFAULT = ${tidy(gains('motorLqr', record.motorLqr.vector))};
`);
}
if (!OFFSET && record.pendulumNet && record.motorNet) {
  writeFileSync(new URL('../js/control/weights.js', import.meta.url),
    `// Written by train/train.mjs. Do not edit by hand.
export const PENDULUM_WEIGHTS = ${JSON.stringify(record.pendulumNet.vector)};
export const MOTOR_WEIGHTS = ${JSON.stringify(record.motorNet.vector)};
`);
}
