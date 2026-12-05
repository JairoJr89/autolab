/** AutoLab — gráficos SVG leves (sem dependências), com dica ao tocar/passar o dedo. */

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};

function niceTicks(min, max, count = 4) {
  if (!(max > min)) { max = min + 1; }
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const norm = step0 / mag;
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return { lo, hi, ticks };
}

function attachTip(container) {
  const tip = document.createElement('div');
  tip.className = 'tip hidden';
  container.appendChild(tip);
  let active = null;
  const show = (node, html, x, y) => {
    if (active) active.classList.remove('on');
    active = node; node.classList.add('on');
    tip.innerHTML = html;
    tip.classList.remove('hidden');
    const w = container.clientWidth;
    const tw = tip.offsetWidth;
    const cx = Math.min(Math.max(x, tw / 2 + 2), w - tw / 2 - 2);
    tip.style.left = `${cx}px`;
    tip.style.top = `${y}px`;
  };
  const hide = () => { tip.classList.add('hidden'); if (active) active.classList.remove('on'); active = null; };
  container.addEventListener('pointerleave', hide);
  document.addEventListener('pointerdown', (e) => { if (!container.contains(e.target)) hide(); }, { passive: true });
  return { show, hide };
}

/**
 * Consumo por ciclo (km/L) ao longo do hodômetro, com média ponderada por categoria.
 * points: [{ x, y, cls, html }]; avgs: [{ cls, y, label }]
 */
export function cycleChart(container, points, avgs, fmtX, fmtY) {
  container.innerHTML = '';
  container.classList.add('chart');
  const W = Math.max(280, container.clientWidth || 340);
  const H = 200;
  const m = { t: 10, r: 10, b: 24, l: 34 };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Consumo por ciclo em km/L' }, container);
  const ys = points.map((p) => p.y).concat(avgs.map((a) => a.y));
  const yT = niceTicks(Math.max(0, Math.min(...ys) * 0.9), Math.max(...ys) * 1.05, 4);
  const xs = points.map((p) => p.x);
  let x0 = Math.min(...xs); let x1 = Math.max(...xs);
  if (x1 === x0) { x0 -= 1; x1 += 1; }
  const pad = (x1 - x0) * 0.04;
  x0 -= pad; x1 += pad;
  const sx = (x) => m.l + ((x - x0) / (x1 - x0)) * (W - m.l - m.r);
  const sy = (y) => m.t + (1 - (y - yT.lo) / (yT.hi - yT.lo)) * (H - m.t - m.b);

  const g = el('g', { class: 'grid' }, svg);
  const ax = el('g', { class: 'axis' }, svg);
  for (const t of yT.ticks) {
    el('line', { x1: m.l, x2: W - m.r, y1: sy(t), y2: sy(t) }, g);
    const tx = el('text', { x: m.l - 6, y: sy(t) + 4, 'text-anchor': 'end' }, ax);
    tx.textContent = fmtY(t);
  }
  const xT = niceTicks(x0, x1, W < 400 ? 3 : 5).ticks.filter((t) => t >= x0 && t <= x1);
  for (const t of xT) {
    const tx = el('text', { x: sx(t), y: H - 6, 'text-anchor': 'middle' }, ax);
    tx.textContent = fmtX(t);
  }
  for (const a of avgs) {
    el('line', { class: `avg-line stroke-${a.cls}`, x1: m.l, x2: W - m.r, y1: sy(a.y), y2: sy(a.y) }, svg);
  }
  const tip = attachTip(container);
  const scale = W / (container.clientWidth || W);
  for (const p of points) {
    const cx = sx(p.x); const cy = sy(p.y);
    const dot = el('circle', { class: `pt mark-${p.cls} ring`, cx, cy, r: 5 }, svg);
    if (!p.valid) dot.setAttribute('fill-opacity', '0.35');
    const hit = el('circle', { class: 'hit', cx, cy, r: 14 }, svg);
    const fire = () => tip.show(dot, p.html, cx / scale, cy / scale);
    hit.addEventListener('pointerenter', fire);
    hit.addEventListener('click', fire);
  }
}

/**
 * Despesas mensais empilhadas por combustível.
 * months: [{ key, label, G, E, html }]
 */
export function monthlyChart(container, months, fmtY) {
  container.innerHTML = '';
  container.classList.add('chart');
  const W = Math.max(280, container.clientWidth || 340);
  const H = 180;
  const m = { t: 10, r: 6, b: 24, l: 40 };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Despesas mensais com combustível' }, container);
  const max = Math.max(1, ...months.map((x) => x.G + x.E));
  const yT = niceTicks(0, max, 4);
  const sy = (y) => m.t + (1 - y / yT.hi) * (H - m.t - m.b);
  const g = el('g', { class: 'grid' }, svg);
  const ax = el('g', { class: 'axis' }, svg);
  for (const t of yT.ticks) {
    el('line', { x1: m.l, x2: W - m.r, y1: sy(t), y2: sy(t) }, g);
    const tx = el('text', { x: m.l - 6, y: sy(t) + 4, 'text-anchor': 'end' }, ax);
    tx.textContent = fmtY(t);
  }
  const n = months.length;
  const band = (W - m.l - m.r) / n;
  const bw = Math.min(28, band * 0.62);
  const tip = attachTip(container);
  const scale = W / (container.clientWidth || W);
  const labelEvery = n > 8 && W < 420 ? 2 : 1;
  months.forEach((mo, i) => {
    const cx = m.l + band * i + band / 2;
    const x = cx - bw / 2;
    const grp = el('g', { class: 'bar-g' }, svg);
    let base = 0;
    const segs = [['G', mo.G], ['E', mo.E]].filter(([, v]) => v > 0);
    segs.forEach(([cls, v], si) => {
      const yTop = sy(base + v);
      const yBot = sy(base);
      const gap = si > 0 ? 2 : 0;
      const h = Math.max(0, yBot - yTop - gap);
      const isTop = si === segs.length - 1;
      const r = isTop ? Math.min(4, h / 2, bw / 2) : 0;
      // retângulo com cantos arredondados apenas no topo
      const y = yTop; const y2 = y + h;
      const d = `M${x},${y2} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${y2} Z`;
      el('path', { d, class: `mark-${cls}` }, grp);
      base += v;
    });
    if ((n - 1 - i) % labelEvery === 0) {
      const tx = el('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }, ax);
      tx.textContent = mo.label;
    }
    const hit = el('rect', { class: 'hit', x: m.l + band * i, y: m.t, width: band, height: H - m.t - m.b }, svg);
    const fire = () => tip.show(grp, mo.html, cx / scale, sy(mo.G + mo.E) / scale);
    hit.addEventListener('pointerenter', fire);
    hit.addEventListener('click', fire);
  });
  el('line', { class: 'baseline', x1: m.l, x2: W - m.r, y1: sy(0), y2: sy(0) }, svg);
}
