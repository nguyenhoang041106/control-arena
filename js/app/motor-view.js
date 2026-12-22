import { el, css, group, slider, button, racerChips, fitCanvas, RACERS } from './ui.js';
import { createPlot, WINDOW_SECONDS } from './plot.js';
import { motorSim } from '../sim/sim.js';
import { CONTROL_DT, MOTOR_VOLT_LIMIT, MOTOR_SPEED_MAX } from '../sim/config.js';
import { MOTOR } from '../physics/motor.js';
import { motorPID } from '../control/pid.js';
import { motorLQR } from '../control/lqr.js';
import { motorLearned } from '../control/learned.js';
import { MOTOR_PID_DEFAULT } from '../control/tuned.js';
import { MOTOR_WEIGHTS } from '../control/weights.js';
import { motorCards } from './explain.js';

const RPM = 60 / (2 * Math.PI);
const AXIS = 130; // rad/s shown at each end of the speed bar
const tidy = (v) => (Math.abs(v) < 0.05 ? 0 : v).toFixed(1);

export function createMotorView() {
  const settings = { target: 60, load: 0, noise: 0, delayMs: 0, limit: MOTOR_VOLT_LIMIT, inertia: 1 };
  const enabled = { pid: true, lqr: true, net: true };
  const pidGains = { ...MOTOR_PID_DEFAULT };
  let integral = true;
  const controllers = { pid: motorPID(pidGains), lqr: motorLQR(), net: motorLearned(MOTOR_WEIGHTS) };
  let sims = {};
  let history = [];
  let steps = 0;
  let pulseLeft = 0;

  const apply = () => {
    for (const sim of Object.values(sims)) {
      sim.noise = settings.noise;
      sim.delay = Math.round(settings.delayMs / (CONTROL_DT * 1000));
      sim.limit = settings.limit;
      sim.params = { ...MOTOR, J: MOTOR.J * settings.inertia };
    }
  };

  function reset() {
    sims = {};
    for (const { key } of RACERS) sims[key] = motorSim(controllers[key], { seed: 7 });
    apply();
    history = [];
    steps = 0;
    pulseLeft = 0;
  }

  const loadNow = () => settings.load + (pulseLeft > 0 ? 0.25 : 0);
  const pulse = () => { pulseLeft = Math.round(0.5 / CONTROL_DT); };

  function step() {
    const load = loadNow();
    for (const sim of Object.values(sims)) sim.step(settings.target, load);
    if (pulseLeft > 0) pulseLeft--;
    if (++steps % 2 === 0) {
      const sample = { t: steps * CONTROL_DT, ref: settings.target };
      for (const { key } of RACERS) {
        if (!enabled[key]) continue;
        const sim = sims[key];
        sample[key] = { speed: sim.state[1], volts: sim.volts, current: sim.state[0] };
      }
      history.push(sample);
      if (history.length > WINDOW_SECONDS / (2 * CONTROL_DT)) history.shift();
    }
  }

  const chips = racerChips(document.getElementById('m-racers'), (key, on) => { enabled[key] = on; history = []; });
  const sliders = [];
  const setting = (label, key, min, max, stepSize, format) => {
    const node = slider(label, {
      min, max, step: stepSize, value: settings[key], format, id: `m-${key}`,
      onInput: (v) => { settings[key] = v; apply(); },
    });
    sliders.push([node, key, settings[key]]);
    return node;
  };
  const target = setting('Target speed', 'target', -120, 120, 5,
    (v) => `${v} rad/s${Math.abs(v) > MOTOR_SPEED_MAX ? ' (beyond training)' : ''}`);
  const integralBox = el('input', { type: 'checkbox', id: 'm-integral', checked: true });
  integralBox.addEventListener('change', () => {
    integral = integralBox.checked;
    controllers.lqr = motorLQR({ integral });
    if (sims.lqr) sims.lqr.controller = controllers.lqr;
  });

  document.getElementById('m-controls').append(
    group('Target',
      target,
      el('div', { class: 'row' },
        button('Stop', () => target.set(0)),
        button('Slow', () => target.set(30)),
        button('Fast', () => target.set(80), { id: 'm-fast' }),
        button('Reverse', () => target.set(-settings.target)))),
    group('Disturb',
      setting('Load torque', 'load', 0, 0.35, 0.01, (v) => `${v.toFixed(2)} N·m`),
      el('div', { class: 'row' }, button('Jolt (0.25 N·m, 0.5 s)', pulse, { id: 'm-jolt' }), button('Restart', reset))),
    group('Make it harder',
      setting('Sensor noise', 'noise', 0, 8, 0.5, (v) => (v === 0 ? 'off' : `×${v}`)),
      setting('Actuator delay', 'delayMs', 0, 100, 10, (v) => `${v} ms`),
      setting('Voltage limit', 'limit', 4, MOTOR_VOLT_LIMIT, 1, (v) => `${v} V`),
      setting('Inertia', 'inertia', 0.3, 10, 0.1, (v) => `×${v.toFixed(1)}`),
      el('label', { class: 'check' }, integralBox, 'LQR uses integral action'),
      el('div', { class: 'row' }, button('Back to normal', () => {
        for (const [node, key, initial] of sliders) if (key !== 'target') node.set(initial);
        if (!integralBox.checked) integralBox.click();
      }))),
  );

  const cards = motorCards(document.getElementById('m-explain'), {
    pidGains,
    lqrGain: () => controllers.lqr.K[0],
    onPid: () => {},
  });

  const plotBox = document.getElementById('m-plots');
  const plots = [
    [createPlot(plotBox, { title: 'Speed', unit: 'rad/s', minSpan: 20, reference: true }), 'speed'],
    [createPlot(plotBox, { title: 'Voltage', unit: 'V', minSpan: 3 }), 'volts'],
    [createPlot(plotBox, { title: 'Current', unit: 'A', minSpan: 1, digits: 2 }), 'current'],
  ];

  const stage = document.getElementById('m-stage');
  function drawStage() {
    const shown = RACERS.filter(({ key }) => enabled[key]);
    const lane = 92;
    const { ctx, width } = fitCanvas(stage, lane * Math.max(1, shown.length));
    shown.forEach(({ key, label }, i) => {
      const sim = sims[key];
      const mid = i * lane + lane / 2;
      if (i) { ctx.fillStyle = css('--line'); ctx.fillRect(0, i * lane, width, 1); }

      // The rotor, turned to the shaft angle.
      const cx = 46, r = 28;
      ctx.strokeStyle = css(`--${key}`);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx, mid, r, 0, 7);
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        const a = sim.state[2] / 6 + (k * 2 * Math.PI) / 3; // slowed so the eye can follow
        ctx.beginPath();
        ctx.moveTo(cx, mid);
        ctx.lineTo(cx + Math.cos(a) * (r - 6), mid + Math.sin(a) * (r - 6));
        ctx.stroke();
      }

      // Speed bar from the centre, with the target marked.
      const left = 92, right = width - 12, centre = (left + right) / 2, half = (right - left) / 2;
      const at = (w) => centre + Math.max(-1, Math.min(1, w / AXIS)) * half;
      ctx.fillStyle = css('--grid');
      ctx.fillRect(left, mid - 2, right - left, 14);
      ctx.fillStyle = css(`--${key}`);
      ctx.fillRect(Math.min(centre, at(sim.state[1])), mid - 2, Math.abs(at(sim.state[1]) - centre), 14);
      ctx.fillStyle = css('--muted');
      ctx.fillRect(centre - 0.5, mid - 6, 1, 22);
      ctx.fillStyle = css('--text');
      ctx.fillRect(at(settings.target) - 1.5, mid - 9, 3, 28);

      ctx.font = '600 12px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(label, left, mid - 16);
      ctx.textAlign = 'right';
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(`${(sim.state[1] * RPM).toFixed(0)} rpm`, right, mid - 16);
      ctx.fillStyle = css('--muted');
      ctx.fillText(`${sim.volts.toFixed(1)} V`, right, mid + 28);
      if (loadNow() > 0) {
        ctx.textAlign = 'left';
        ctx.fillStyle = css('--bad');
        ctx.fillText(`load ${loadNow().toFixed(2)} N·m`, left, mid + 28);
      }
    });
  }

  function render() {
    drawStage();
    for (const [draw, field] of plots) draw(history, field);
    for (const { key } of RACERS) {
      const sim = sims[key];
      chips[key].line1.textContent = `error ${tidy(settings.target - sim.state[1])} rad/s`;
      chips[key].line2.textContent = `score ${sim.cost < 100 ? sim.cost.toFixed(2) : sim.cost.toFixed(0)}`;
    }
    cards.update(controllers);
  }

  document.getElementById('m-quick').append(
    button('Jolt', pulse, { id: 'm-quick-jolt' }),
    button('Restart', reset),
    button('Reverse', () => target.set(-settings.target)));

  reset();
  return { step, render, reset, settings, sims: () => sims };
}
