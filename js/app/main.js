import { createPendulumView } from './pendulum-view.js';
import { createMotorView } from './motor-view.js';
import { renderScorecard } from './scorecard.js';
import { el, group, button } from './ui.js';
import { CONTROL_DT } from '../sim/config.js';

const views = { pendulum: createPendulumView(), motor: createMotorView() };
let active = 'pendulum';
let paused = false;
let speed = 1;

// Pause and slow motion, at the top of each control panel.
const toggles = [];
for (const panel of ['p-controls', 'm-controls']) {
  const pause = button('Pause', () => { paused = !paused; sync(); }, { class: 'pause', 'aria-pressed': 'false' });
  const slow = button('Slow motion', () => { speed = speed === 1 ? 0.25 : 1; sync(); }, { 'aria-pressed': 'false' });
  toggles.push({ pause, slow });
  document.getElementById(panel).prepend(group('Time', el('div', { class: 'row' }, pause, slow)));
}
function sync() {
  for (const { pause, slow } of toggles) {
    pause.textContent = paused ? 'Resume' : 'Pause';
    pause.setAttribute('aria-pressed', String(paused));
    slow.setAttribute('aria-pressed', String(speed !== 1));
  }
}

const tabs = [...document.querySelectorAll('[role="tab"]')];
function show(name) {
  active = name;
  for (const tab of tabs) {
    const on = tab.getAttribute('aria-controls') === name;
    tab.setAttribute('aria-selected', String(on));
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !on;
  }
  views[name]?.render();
}
for (const tab of tabs) tab.addEventListener('click', () => show(tab.getAttribute('aria-controls')));

// Fixed time step: physics does not depend on the screen's frame rate.
let last = performance.now();
let owed = 0;
function frame(now) {
  const elapsed = Math.min(0.1, (now - last) / 1000);
  last = now;
  const view = views[active];
  if (view) {
    if (!paused) owed += elapsed * speed;
    while (owed >= CONTROL_DT) {
      view.step();
      owed -= CONTROL_DT;
    }
    view.render();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

renderScorecard(document.getElementById('s-body'));

// Handle for the browser tests.
window.arena = { views, show, pause: (v) => { paused = v; sync(); } };
