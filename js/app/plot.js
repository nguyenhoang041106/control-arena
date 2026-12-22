// A scrolling line chart of the last few seconds, one line per controller, with
// a crosshair readout on hover or touch.
import { el, css, fitCanvas, RACERS } from './ui.js';

export const WINDOW_SECONDS = 8;

export function createPlot(container, { title, unit, minSpan, maxSpan = Infinity, wrap = Infinity, digits = 1, reference }) {
  const readout = el('output', {}, unit);
  const canvas = el('canvas', { role: 'img', 'aria-label': `${title} over the last ${WINDOW_SECONDS} seconds` });
  container.append(el('div', { class: 'plot' }, el('h3', {}, title, readout), canvas));
  let hover = null;
  const track = (event) => { hover = event.offsetX; };
  canvas.addEventListener('pointermove', track);
  canvas.addEventListener('pointerdown', track);
  canvas.addEventListener('pointerleave', () => { hover = null; });

  // history: [{ t, pid, lqr, net, ref }]; a missing controller is simply not drawn.
  return function draw(history, field) {
    const { ctx, width, height } = fitCanvas(canvas);
    const left = 40, right = 8, top = 8, bottom = 16;
    const end = Math.max(WINDOW_SECONDS, history.length ? history[history.length - 1].t : 0);
    const start = end - WINDOW_SECONDS;
    let peak = minSpan;
    for (const sample of history) {
      for (const { key } of RACERS) {
        const v = sample[key]?.[field];
        if (v !== undefined) peak = Math.max(peak, Math.abs(v));
      }
      if (reference) peak = Math.max(peak, Math.abs(sample.ref));
    }
    const step = 10 ** Math.floor(Math.log10(peak));
    const span = Math.min(maxSpan, Math.ceil((peak * 1.05) / step) * step);
    const x = (t) => left + ((t - start) / WINDOW_SECONDS) * (width - left - right);
    const y = (v) => top + ((span - v) / (2 * span)) * (height - top - bottom);

    ctx.font = '11px system-ui, sans-serif';
    ctx.lineWidth = 1;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (const v of [span, 0, -span]) {
      ctx.strokeStyle = css(v === 0 ? '--line' : '--grid');
      ctx.beginPath();
      ctx.moveTo(left, y(v));
      ctx.lineTo(width - right, y(v));
      ctx.stroke();
      ctx.fillStyle = css('--muted');
      ctx.fillText(Number(v.toPrecision(2)).toString(), left - 5, y(v));
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(`last ${WINDOW_SECONDS} s`, width - right, height - 3);

    const line = (get, color, dash = []) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.setLineDash(dash);
      ctx.beginPath();
      let pen = false;
      let previous = 0;
      for (const sample of history) {
        const v = get(sample);
        if (v === undefined || sample.t < start) { pen = false; continue; }
        if (Math.abs(v - previous) > wrap) pen = false; // the angle went past +-180
        previous = v;
        const py = Math.max(top, Math.min(height - bottom, y(v)));
        if (pen) ctx.lineTo(x(sample.t), py);
        else ctx.moveTo(x(sample.t), py);
        pen = true;
      }
      ctx.stroke();
      ctx.setLineDash([]);
    };
    if (reference) line((s) => s.ref, css('--muted'), [5, 4]);
    for (const { key } of RACERS) line((s) => s[key]?.[field], css(`--${key}`));

    // Readout: the hovered instant, or the newest sample.
    let shown = history[history.length - 1];
    if (hover !== null && history.length) {
      const t = start + ((hover - left) / (width - left - right)) * WINDOW_SECONDS;
      shown = history.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
      ctx.strokeStyle = css('--muted');
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x(shown.t), top);
      ctx.lineTo(x(shown.t), height - bottom);
      ctx.stroke();
    }
    const parts = shown
      ? RACERS.filter(({ key }) => shown[key]).map(({ key, label }) => `${label} ${shown[key][field].toFixed(digits)}`)
      : [];
    if (shown && reference) parts.unshift(`target ${shown.ref.toFixed(0)}`);
    readout.textContent = `${parts.join(' · ')} ${unit}`;
  };
}
