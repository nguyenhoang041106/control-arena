import { el, css, group, slider, button, holdButton, racerChips, termBars, fitCanvas, RACERS } from './ui.js';
import { createPlot, WINDOW_SECONDS } from './plot.js';
import { pendulumSim, wrapAngle } from '../sim/sim.js';
import { CONTROL_DT, PENDULUM_FORCE_LIMIT, RAIL_HALF_LENGTH, PENDULUM_COST } from '../sim/config.js';
import { PENDULUM, withPole } from '../physics/pendulum.js';
import { pendulumPID } from '../control/pid.js';
import { pendulumLQR } from '../control/lqr.js';
import { pendulumLearned } from '../control/learned.js';
import { PENDULUM_PID_DEFAULT } from '../control/tuned.js';
import { PENDULUM_WEIGHTS } from '../control/weights.js';
import { pendulumCards } from './explain.js';

const DEG = 180 / Math.PI;
const TAP = 1; // N on the pole tip for 0.1 s
const SHOVE = 2.5;
const DRAG_GAIN = 1 / 60; // newtons of tip force per pixel dragged
const DRAG_MAX = 2.5;

export function createPendulumView() {
  const settings = { noise: 0, delayMs: 0, limit: PENDULUM_FORCE_LIMIT, mass: 1, length: 1, wind: 0, tilt: 8 };
  const enabled = { pid: true, lqr: true, net: true };
  const pidGains = { ...PENDULUM_PID_DEFAULT };
  const lqrWeights = { angle: PENDULUM_COST.q[2], effort: PENDULUM_COST.r };
  const makeLqr = () => pendulumLQR({
    q: [PENDULUM_COST.q[0], PENDULUM_COST.q[1], lqrWeights.angle, PENDULUM_COST.q[3]], r: lqrWeights.effort,
  });
  const controllers = { pid: pendulumPID(pidGains), lqr: makeLqr(), net: pendulumLearned(PENDULUM_WEIGHTS) };
  let sims = {};
  let history = [];
  let steps = 0;
  let pulse = { force: 0, left: 0 };
  let held = 0;
  let drag = null; // { startX, force }

  const apply = () => {
    for (const sim of Object.values(sims)) {
      sim.noise = settings.noise;
      sim.delay = Math.round(settings.delayMs / (CONTROL_DT * 1000));
      sim.limit = settings.limit;
      sim.params = withPole(PENDULUM, settings.mass, settings.length);
    }
  };

  function reset() {
    sims = {};
    for (const { key } of RACERS) {
      // Same starting state and same noise seed for everyone.
      sims[key] = pendulumSim(controllers[key], { initial: [0, 0, settings.tilt / DEG, 0], seed: 7 });
    }
    apply();
    history = [];
    steps = 0;
    pulse = { force: 0, left: 0 };
  }

  const push = (force, seconds = 0.1) => { pulse = { force, left: Math.round(seconds / CONTROL_DT) }; };
  const tipForce = () => (pulse.left > 0 ? pulse.force : 0) + held + (drag?.force ?? 0);

  function step() {
    const dist = { cart: 0, tip: tipForce(), wind: settings.wind };
    for (const sim of Object.values(sims)) sim.step(dist);
    if (pulse.left > 0) pulse.left--;
    if (++steps % 2 === 0) {
      const sample = { t: steps * CONTROL_DT };
      for (const { key } of RACERS) {
        if (!enabled[key]) continue;
        const sim = sims[key];
        sample[key] = { angle: wrapAngle(sim.state[2]) * DEG, position: sim.state[0], force: sim.force };
      }
      history.push(sample);
      if (history.length > WINDOW_SECONDS / (2 * CONTROL_DT)) history.shift();
    }
  }

  // Controls
  const chips = racerChips(document.getElementById('p-racers'), (key, on) => { enabled[key] = on; history = []; });
  const sliders = [];
  const setting = (label, key, min, max, stepSize, format) => {
    const node = slider(label, {
      min, max, step: stepSize, value: settings[key], format, id: `p-${key}`,
      onInput: (v) => { settings[key] = v; apply(); },
    });
    sliders.push([node, key, settings[key]]);
    return node;
  };
  document.getElementById('p-controls').append(
    group('Push',
      el('div', { class: 'row' },
        button('◀ Tap', () => push(-TAP), { id: 'p-tap-left' }),
        button('Tap ▶', () => push(TAP), { id: 'p-tap-right' })),
      el('div', { class: 'row' },
        button('◀◀ Shove', () => push(-SHOVE)),
        button('Shove ▶▶', () => push(SHOVE), { id: 'p-shove-right' })),
      el('div', { class: 'row' },
        holdButton('◀ Hold', (on) => { held = on ? -1.5 : 0; }),
        holdButton('Hold ▶', (on) => { held = on ? 1.5 : 0; })),
      setting('Steady wind', 'wind', -0.6, 0.6, 0.05, (v) => `${v.toFixed(2)} N`)),
    group('Run',
      setting('Starting tilt', 'tilt', -40, 40, 1, (v) => `${v}°`),
      el('div', { class: 'row' }, button('Restart', reset, { id: 'p-reset' }))),
    group('Make it harder',
      setting('Sensor noise', 'noise', 0, 40, 1, (v) => (v === 0 ? 'off' : `×${v}`)),
      setting('Actuator delay', 'delayMs', 0, 100, 10, (v) => `${v} ms`),
      setting('Force limit', 'limit', 3, PENDULUM_FORCE_LIMIT, 1, (v) => `${v} N`),
      setting('Pole mass', 'mass', 0.5, 5, 0.1, (v) => `×${v.toFixed(1)}`),
      setting('Pole length', 'length', 0.3, 1.6, 0.1, (v) => `×${v.toFixed(1)}`),
      el('div', { class: 'row' }, button('Back to normal', () => {
        for (const [node, key, initial] of sliders) if (key !== 'tilt') node.set(initial);
      }, { id: 'p-normal' }))),
  );

  // Explanation cards with live internals
  const cards = pendulumCards(document.getElementById('p-explain'), {
    pidGains,
    lqrWeights,
    lqrGain: () => controllers.lqr.K[0],
    onPid: () => {}, // the PID reads pidGains on every update
    onLqr: () => {
      controllers.lqr = makeLqr();
      if (sims.lqr) sims.lqr.controller = controllers.lqr;
    },
  });

  // Drag on the picture to push.
  const stage = document.getElementById('p-stage');
  stage.addEventListener('pointerdown', (e) => {
    drag = { startX: e.clientX, force: 0 };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (drag) drag.force = Math.max(-DRAG_MAX, Math.min(DRAG_MAX, (e.clientX - drag.startX) * DRAG_GAIN));
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stage.addEventListener(type, () => { drag = null; });
  }

  const plotBox = document.getElementById('p-plots');
  const plots = [
    [createPlot(plotBox, { title: 'Pole angle', unit: '°', minSpan: 5, maxSpan: 90, wrap: 180 }), 'angle'],
    [createPlot(plotBox, { title: 'Cart position', unit: 'm', minSpan: 0.5, digits: 2 }), 'position'],
    [createPlot(plotBox, { title: 'Motor force', unit: 'N', minSpan: 5 }), 'force'],
  ];

  function arrow(ctx, x0, y, length, color) {
    if (Math.abs(length) < 2) return;
    const tip = x0 + length, head = Math.min(6, Math.abs(length)) * Math.sign(length);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(tip - head, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(tip, y);
    ctx.lineTo(tip - head, y - 5);
    ctx.lineTo(tip - head, y + 5);
    ctx.fill();
  }

  function drawStage() {
    const shown = RACERS.filter(({ key }) => enabled[key]);
    const lane = window.innerWidth < 520 ? 118 : 150;
    const { ctx, width } = fitCanvas(stage, lane * Math.max(1, shown.length));
    const scale = Math.min(width / (2 * RAIL_HALF_LENGTH + 0.5), (lane - 40) / (Math.max(1, settings.length) * 1.02));
    const centre = width / 2;
    shown.forEach(({ key, label }, i) => {
      const sim = sims[key];
      const floor = i * lane + lane - 22;
      const pivotY = floor - 12;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, i * lane, width, lane);
      ctx.clip();
      if (i) { ctx.fillStyle = css('--line'); ctx.fillRect(0, i * lane, width, 1); }

      // Rail, end stops and the centre mark.
      const half = RAIL_HALF_LENGTH * scale;
      ctx.fillStyle = css('--line');
      ctx.fillRect(centre - half - 18, floor + 2, 2 * half + 36, 2);
      ctx.fillRect(centre - half - 20, floor - 14, 4, 16);
      ctx.fillRect(centre + half + 16, floor - 14, 4, 16);
      ctx.fillRect(centre - 1, floor + 4, 2, 5);

      const x = centre + sim.state[0] * scale;
      ctx.fillStyle = css(`--${key}`);
      ctx.beginPath();
      ctx.roundRect(x - 18, floor - 17, 36, 14, 4);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x - 11, floor - 1, 3.5, 0, 7);
      ctx.arc(x + 11, floor - 1, 3.5, 0, 7);
      ctx.fill();

      const length = 2 * sim.params.l * scale;
      const tipX = x + Math.sin(sim.state[2]) * length;
      const tipY = pivotY - 5 - Math.cos(sim.state[2]) * length;
      ctx.strokeStyle = css('--text');
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, pivotY - 5);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
      ctx.fillStyle = css(`--${key}`);
      ctx.beginPath();
      ctx.arc(tipX, tipY, 4 + 2 * Math.sqrt(settings.mass), 0, 7);
      ctx.fill();

      // Motor force under the cart, your push at the pole tip.
      arrow(ctx, x, floor + 14, (sim.force / PENDULUM_FORCE_LIMIT) * 60, css(`--${key}`));
      arrow(ctx, tipX, tipY, tipForce() * 14, css('--bad'));

      ctx.fillStyle = css('--text');
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(label, 8, i * lane + 16);
      if (sim.status !== 'ok') {
        ctx.fillStyle = css('--bad');
        ctx.fillText(sim.status === 'fell' ? 'FELL (motor off)' : 'HIT THE END STOP (motor off)', 8, i * lane + 31);
      }
      if (settings.wind) {
        ctx.fillStyle = css('--muted');
        ctx.textAlign = 'right';
        ctx.fillText(settings.wind > 0 ? 'wind →' : '← wind', width - 8, i * lane + 16);
      }
      ctx.restore();
    });
  }

  function render() {
    drawStage();
    for (const [draw, field] of plots) draw(history, field);
    for (const { key } of RACERS) {
      const sim = sims[key];
      const chip = chips[key];
      const state = sim.status === 'ok' ? `balancing ${sim.t.toFixed(0)} s`
        : sim.status === 'fell' ? 'fell' : 'hit end stop';
      chip.line1.textContent = state;
      chip.line1.classList.toggle('bad', sim.status !== 'ok');
      chip.line2.textContent = `score ${sim.cost < 1000 ? sim.cost.toFixed(1) : sim.cost.toFixed(0)}`;
    }
    cards.update(controllers, Object.fromEntries(RACERS.map(({ key }) => [key, sims[key].status === 'ok'])));
  }

  document.getElementById('p-quick').append(
    button('◀ Tap', () => push(-TAP), { id: 'p-quick-left' }),
    button('Restart', reset),
    button('Tap ▶', () => push(TAP), { id: 'p-quick-right' }));

  reset();
  return { step, render, reset, push, settings, sims: () => sims };
}
