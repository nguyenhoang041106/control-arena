// Small builders for the control panels, racer chips and live term bars.
export const RACERS = [
  { key: 'pid', label: 'PID' },
  { key: 'lqr', label: 'LQR' },
  { key: 'net', label: 'Learned' },
];

export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

export function css(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function group(title, ...children) {
  return el('fieldset', {}, el('legend', {}, title), ...children);
}

export function slider(label, { min, max, step, value, format, id, onInput }) {
  const out = el('output', {}, format(value));
  const input = el('input', { type: 'range', id, min, max, step, value: String(value) });
  input.addEventListener('input', () => {
    out.textContent = format(Number(input.value));
    onInput(Number(input.value));
  });
  const node = el('label', { class: 'slider' }, el('span', {}, label, out), input);
  node.set = (v) => { input.value = String(v); out.textContent = format(v); onInput(v); };
  return node;
}

export function button(label, onClick, attributes = {}) {
  return el('button', { type: 'button', onclick: onClick, ...attributes }, label);
}

// Press-and-hold button: on(true) while held, on(false) when released.
export function holdButton(label, on, attributes = {}) {
  const node = el('button', { type: 'button', ...attributes }, label);
  const press = (event) => { event.preventDefault(); node.setPointerCapture?.(event.pointerId); on(true); };
  const release = () => on(false);
  node.addEventListener('pointerdown', press);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) node.addEventListener(type, release);
  node.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) on(true); });
  node.addEventListener('keyup', release);
  node.addEventListener('blur', release);
  return node;
}

export function racerChips(container, onToggle) {
  const chips = {};
  for (const { key, label } of RACERS) {
    const line1 = el('span', {}, '');
    const line2 = el('span', {}, '');
    const chip = el('button', { type: 'button', class: 'racer', 'aria-pressed': 'true', id: `${container.id}-${key}` },
      el('strong', {}, el('i', { class: `dot ${key}` }), label), line1, line2);
    chip.addEventListener('click', () => {
      const on = chip.getAttribute('aria-pressed') !== 'true';
      chip.setAttribute('aria-pressed', String(on));
      onToggle(key, on);
    });
    chips[key] = { node: chip, line1, line2 };
    container.append(chip);
  }
  return chips;
}

// Horizontal bars, zero in the middle, showing what each part of a controller adds.
export function termBars(names, colorVar) {
  const node = el('div', { class: 'terms' });
  const rows = names.map((name) => {
    const bar = el('b', { style: `background: var(${colorVar})` });
    const value = el('em', {}, '0');
    node.append(el('div', { class: 'term' }, el('span', {}, name), el('i', {}, bar), value));
    return { bar, value };
  });
  node.update = (values, full) => values.forEach((v, i) => {
    const share = Math.max(-1, Math.min(1, v / full));
    rows[i].bar.style.left = `${share < 0 ? 50 + share * 50 : 50}%`;
    rows[i].bar.style.width = `${Math.abs(share) * 50}%`;
    rows[i].value.textContent = v.toFixed(Math.abs(full) < 3 ? 2 : 1);
  });
  return node;
}

// Canvas sized in CSS pixels, sharp on high-density screens.
export function fitCanvas(canvas, height) {
  const width = canvas.clientWidth;
  const h = height ?? canvas.clientHeight;
  const ratio = window.devicePixelRatio || 1;
  if (height) canvas.style.height = `${height}px`;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, h);
  return { ctx, width, height: h };
}
