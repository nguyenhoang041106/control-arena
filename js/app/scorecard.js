// The benchmark table, read from results/scorecard.json so the page cannot
// drift from what train/benchmark.mjs measured.
import { el, RACERS } from './ui.js';
import { verdicts } from './verdicts.js';

const show = (v) => (v === null ? 'fails' : String(v));

function table(rows) {
  const head = el('tr', {}, el('th', {}, 'Test'),
    ...RACERS.map(({ label }) => el('th', { class: 'num' }, label)));
  const body = rows.map((row) => {
    const { best } = verdicts(row);
    const hint = `${row.unit}, ${row.better} is better${row.note ? `; ${row.note}` : ''}`;
    return el('tr', {}, el('td', {}, row.label, el('small', {}, hint)),
      ...RACERS.map(({ key }) => el('td', { class: `num${best.includes(key) ? ' best' : ''}` }, show(row.values[key]))));
  });
  return el('div', { class: 'table-wrap' }, el('table', {}, el('thead', {}, head), el('tbody', {}, ...body)));
}

function summary(rows) {
  const lost = rows.filter((row) => verdicts(row).worst.includes('net'));
  const won = rows.filter((row) => verdicts(row).best.length === 1 && verdicts(row).best[0] === 'net');
  const list = (items) => (items.length
    ? el('ul', {}, ...items.map((row) => el('li', {},
      `${row.label}: ${show(row.values.net)} ${row.values.net === null ? '' : row.unit} (PID ${show(row.values.pid)}, LQR ${show(row.values.lqr)})`)))
    : el('p', {}, 'No test.'));
  return [
    el('p', {}, el('strong', {}, `Where the learned controller comes last (${lost.length} of ${rows.length} tests)`)), list(lost),
    el('p', {}, el('strong', {}, `Where it beats both (${won.length} of ${rows.length} tests)`)), list(won),
  ];
}

export async function renderScorecard(box) {
  try {
    const response = await fetch('results/scorecard.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    box.replaceChildren(
      el('p', {}, 'Every number here comes from one script, train/benchmark.mjs, with all sliders at their defaults unless the test says otherwise. Bold is best.'),
      el('h2', {}, 'Inverted pendulum'), table(data.pendulum), ...summary(data.pendulum),
      el('h2', {}, 'DC motor'), table(data.motor), ...summary(data.motor),
      el('h2', {}, 'Read this before quoting the numbers'),
      el('ul', {},
        el('li', {}, 'This is a simulation. No controller here has run on real hardware.'),
        el('li', {}, 'All controllers measure every state, including velocities. A real rig would have to estimate those.'),
        el('li', {}, 'PID gains and the network were tuned on the same kind of random cases. The pendulum LQR was not tuned: it uses the score’s own weights.'),
        el('li', {}, 'The motor score was changed once, after seeing results, so that a small lasting error costs something.'),
        el('li', {}, 'The table shows one training run per network. When the motor network was retrained twice, its score and slow recovery from a load stayed, but its time to reach a target, overshoot, noise jitter and delay tolerance changed a lot. Do not rely on those four.')),
    );
  } catch (error) {
    box.textContent = `Could not load results/scorecard.json: ${error.message}`;
  }
}
