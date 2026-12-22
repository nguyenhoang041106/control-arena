import { parentPort } from 'node:worker_threads';
import { TASKS } from './candidates.mjs';

parentPort.on('message', ({ task, candidates, seeds, spread }) => {
  const { build, cost } = TASKS[task];
  const costs = candidates.map((v) => {
    const controller = build(v);
    let sum = 0;
    for (const seed of seeds) sum += cost(controller, seed, spread);
    return sum / seeds.length;
  });
  parentPort.postMessage(costs);
});
