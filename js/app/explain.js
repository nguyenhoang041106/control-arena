// Plain explanations under each arena, with the controller's live internals.
import { el, slider, button, termBars } from './ui.js';
import { MOTOR_VOLT_LIMIT, PENDULUM_FORCE_LIMIT } from '../sim/config.js';

function card(key, title, ...children) {
  return el('article', { class: 'card', id: `card-${key}` },
    el('h2', {}, el('i', { class: `dot ${key}` }), title), ...children);
}
const p = (text) => el('p', {}, text);
const formula = (text) => el('div', { class: 'formula' }, text);
const details = (summary, ...children) => el('details', {}, el('summary', {}, summary), ...children);

function tuneSlider(label, target, field, max, step, onChange) {
  return slider(label, {
    min: 0, max, step, value: target[field], format: (v) => String(Number(v.toPrecision(3))),
    id: `tune-${label.replace(/\W+/g, '-').toLowerCase()}`,
    onInput: (v) => { target[field] = v; onChange(); },
  });
}

export function pendulumCards(container, { pidGains, lqrWeights, lqrGain, onPid, onLqr }) {
  const pidBars = termBars(['P (angle now)', 'I (angle so far)', 'D (angle rate)'], '--pid');
  const lqrBars = termBars(['cart position', 'cart speed', 'pole angle', 'pole rate'], '--lqr');
  const netBars = termBars(['force output'], '--net');
  const gainText = el('div', { class: 'formula' });
  const showGain = () => { gainText.textContent = `K = [${lqrGain().map((k) => k.toFixed(1)).join(', ')}]`; };

  const pidSliders = [
    tuneSlider('PID Kp', pidGains, 'kp', 300, 1, onPid),
    tuneSlider('PID Ki', pidGains, 'ki', 100, 0.5, onPid),
    tuneSlider('PID Kd', pidGains, 'kd', 60, 0.5, onPid),
    tuneSlider('Lean per metre off centre', pidGains, 'kx', 0.4, 0.005, onPid),
    tuneSlider('Lean per m/s of cart speed', pidGains, 'kv', 0.4, 0.005, onPid),
  ];
  const lqrSliders = [
    tuneSlider('LQR angle cost', lqrWeights, 'angle', 100, 0.5, () => { onLqr(); showGain(); }),
    tuneSlider('LQR force cost', lqrWeights, 'effort', 0.2, 0.002, () => {
      lqrWeights.effort = Math.max(0.002, lqrWeights.effort);
      onLqr();
      showGain();
    }),
  ];
  const resetButton = (sliders) => {
    const initial = sliders.map((s) => Number(s.querySelector('input').value));
    return el('div', { class: 'row' }, button('Reset to tuned values', () => sliders.forEach((s, i) => s.set(initial[i]))));
  };
  const pidReset = resetButton(pidSliders);
  const lqrReset = resetButton(lqrSliders);
  showGain();

  container.append(
    card('pid', 'PID',
      p('Looks only at an error and reacts to three things: how big it is now (P), how long it has lasted (I) and how fast it is changing (D). It needs no model of the pole.'),
      p('One force has to control two things, the pole and the cart. So an outer loop asks for a slight lean back toward the centre, and the inner PID holds the pole at that lean.'),
      formula('lean = -(kx·x + kv·ẋ)\ne    = θ - lean\nF    = Kp·e + Ki·∫e + Kd·θ̇'),
      pidBars,
      details('Change the gains', ...pidSliders, pidReset)),
    card('lqr', 'LQR',
      p('Starts from a mathematical model of the cart and pole, linearised about upright. You state what an error costs and what force costs; solving the Riccati equation then gives the one best set of four gains.'),
      p('It is optimal only for that linear model. Far from upright, at the force limit, or with a wrong pole mass, the promise no longer holds.'),
      formula('F = -K·[x, ẋ, θ, θ̇]'),
      gainText,
      lqrBars,
      details('Change the costs', ...lqrSliders, lqrReset)),
    card('net', 'Learned',
      p('A small neural network (369 numbers) that maps the four measurements straight to a force. It was never told any physics: an evolution strategy tried thousands of variations in simulation and kept what scored better.'),
      p('It learned from the conditions it practised in. Nothing guarantees what it does outside them, and its weights cannot be read the way gains can.'),
      formula('F = 15·net(x, ẋ, θ, θ̇)\n4 → 16 → 16 → 1, tanh'),
      netBars),
  );
  return {
    // A controller whose motor has been cut shows zeros, not its last thought.
    update({ pid, lqr, net }, live) {
      const t = pid.terms();
      pidBars.update([t.p, t.i, t.d].map((v) => (live.pid ? v : 0)), PENDULUM_FORCE_LIMIT);
      const l = lqr.terms();
      lqrBars.update([l.x, l.xDot, l.theta, l.thetaDot].map((v) => (live.lqr ? v : 0)), PENDULUM_FORCE_LIMIT);
      netBars.update([live.net ? net.terms().output : 0], PENDULUM_FORCE_LIMIT);
    },
  };
}

export function motorCards(container, { pidGains, lqrGain, onPid }) {
  const pidBars = termBars(['P (error now)', 'I (error so far)', 'D (speed rate)'], '--pid');
  const lqrBars = termBars(['model voltage', 'current', 'speed', 'integral'], '--lqr');
  const netBars = termBars(['voltage output'], '--net');
  const gainText = el('div', { class: 'formula' });
  const sliders = [
    tuneSlider('Motor PID Kp', pidGains, 'kp', 4, 0.02, onPid),
    tuneSlider('Motor PID Ki', pidGains, 'ki', 60, 0.5, onPid),
    tuneSlider('Motor PID Kd', pidGains, 'kd', 0.02, 0.0005, onPid),
  ];
  const initial = sliders.map((s) => Number(s.querySelector('input').value));

  container.append(
    card('pid', 'PID',
      p('Raises the voltage in proportion to the speed error, and keeps adding to it while any error remains. That integral is what cancels a load without knowing how big it is.'),
      p('The D term acts on the measured speed, so changing the target does not kick the voltage.'),
      formula('V = Kp·e + Ki·∫e - Kd·dω/dt\ne = target - ω'),
      pidBars,
      details('Change the gains', ...sliders,
        el('div', { class: 'row' }, button('Reset to tuned values', () => sliders.forEach((s, i) => s.set(initial[i])))))),
    card('lqr', 'LQR',
      p('Uses the motor model to compute the voltage that should hold the target, then corrects deviations in current and speed with gains from the Riccati equation.'),
      p('On its own it keeps a speed error under load, because the model knows nothing about the load. Adding the integral of the error as a third state removes it. Switch it off above and add load to see.'),
      formula('V = Vmodel - K·[i - i₀, ω - target, ∫error]'),
      gainText,
      lqrBars),
    card('net', 'Learned',
      p('A network of 129 numbers given the error, speed, current, integral of the error and target. It was trained on random targets up to 90 rad/s and random loads.'),
      p('It overshoots little but is slow to remove the last of a load error. A motor is linear, so there is little for a network to add over LQR: it has to learn by trial what the other two get from structure.'),
      formula('V = 12·net(e, ω, i, ∫e, target)\n5 → 8 → 8 → 1, tanh'),
      netBars),
  );
  return {
    update({ pid, lqr, net }) {
      const t = pid.terms();
      pidBars.update([t.p, t.i, t.d], MOTOR_VOLT_LIMIT);
      const l = lqr.terms();
      lqrBars.update([l.feedforward, l.current, l.speed, l.integral], MOTOR_VOLT_LIMIT);
      netBars.update([net.terms().output], MOTOR_VOLT_LIMIT);
      gainText.textContent = `K = [${Array.from(lqrGain()).map((k) => k.toFixed(2)).join(', ')}]`;
    },
  };
}
