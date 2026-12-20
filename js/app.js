import {
  FUELS, FUELS_BY_CAT, fuelName, CLASSES, DEFAULTS, analyze, stationRanking, STATION_MIN_CYCLES, viability, parseNum, parseOdometer, fuelingTotal, round, sortFuelings, classify,
} from './calc.js';
import {
  openStore, loadState, saveState, snapshot, autoSnapshot, listSnapshots, getSnapshot, buildBackup, parseBackup, uid,
} from './store.js';
import { cycleChart, monthlyChart } from './charts.js';

const APP_VERSION = '1.2';

/* ======================= estado ======================= */
let state;
let storeInfo;
const ui = { view: 'dashboard', histTab: 'fuelings', calc: { pG: '', pE: '', mode: null, custom: '', gKey: 'gasolina', eKey: 'etanol' }, rank: { open: false, filter: 'G' } };
let cache = { key: null, result: null };

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ======================= formatação ======================= */
const nf = (d) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const NF = [0, 1, 2, 3].map(nf);
const fmt = (x, d = 2) => (Number.isFinite(x) ? NF[d].format(x) : '—');
const brl = (x, d = 2) => (Number.isFinite(x) ? `R$ ${NF[d].format(x)}` : '—');
const km = (x) => (Number.isFinite(x) ? `${NF[0].format(x)} km` : '—');
const pct = (x, d = 0) => (Number.isFinite(x) ? `${NF[d].format(x * 100)}%` : '—');
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MONTHS_FULL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const fdate = (iso) => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y.slice(2)}`; };
const monthLabel = (key, full = false) => { const [y, m] = key.split('-'); return full ? `${MONTHS_FULL[+m - 1]} ${y}` : MONTHS[+m - 1]; };
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inputNum = (x, d) => (Number.isFinite(x) ? String(round(x, d)).replace('.', ',') : '');

function compText(c) {
  if (!c) return '—';
  const lo = Math.round(c.lo * 100); const hi = Math.round(c.hi * 100);
  if (hi - lo <= 2) return `≈ ${Math.round(((c.lo + c.hi) / 2) * 100)}% etanol`;
  return `${lo}–${hi}% etanol`;
}
function compBar(c) {
  const lo = c.lo * 100; const hi = c.hi * 100;
  return `<div class="comp-bar" title="${esc(compText(c))}" aria-label="Composição estimada: ${esc(compText(c))}">
    <span class="e" style="width:${lo}%"></span><span class="unc" style="width:${hi - lo}%"></span><span class="g" style="width:${100 - hi}%"></span></div>`;
}
const clsBadge = (cls) => `<span class="badge"><span class="dot ${cls}"></span>${CLASSES[cls].label}</span>`;

const ICON = {
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>',
  car: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16v-3l2-5h12l2 5v3"/><path d="M3 16h18v3H3z"/></svg>',
  pump: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18M3 22h12M6 7h6M15 8h2a2 2 0 0 1 2 2v7a1.5 1.5 0 0 0 3 0V9l-3-3"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>',
};

/* ======================= dados derivados ======================= */
const activeVehicle = () => state.vehicles.find((v) => v.id === state.settings.activeVehicleId) || null;
const calcOpts = () => ({ purityTol: state.settings.purityTol, defaultRatio: state.settings.defaultRatio });
/** Detalhar comum / aditivada / Podium nas telas (ajuste em Mais › Preferências ou no Painel). */
const detailed = () => !!state.settings.detailSubtypes;
const CAT_TOTAL = { G: 'Gasolina total', E: 'Etanol total' };
const subRowsOf = (cat) => FUELS_BY_CAT[cat];
const toggleDetail = () => commit((s) => { s.settings.detailSubtypes = !s.settings.detailSubtypes; });
const detailChip = () => `<button class="chip ${detailed() ? 'on' : ''}" data-detail aria-pressed="${detailed()}">Detalhar tipos</button>`;
const bindDetailChips = (root) => $$('[data-detail]', root).forEach((b) => b.addEventListener('click', toggleDetail));

function getAnalysis() {
  const v = activeVehicle();
  if (!v) return null;
  const key = `${v.id}|${state.updatedAt}|${state.settings.purityTol}`;
  if (cache.key !== key) cache = { key, result: analyze(v, state.fuelings, calcOpts()) };
  return cache.result;
}

/* ======================= persistência ======================= */
async function commit(mutate, { snapshotReason } = {}) {
  if (snapshotReason) await snapshot(state, snapshotReason);
  mutate(state);
  try {
    await saveState(state);
  } catch (e) {
    toast('Erro ao salvar! Exporte um backup agora.');
    console.error(e);
  }
  render();
}

/* ======================= tema ======================= */
function applyTheme() {
  const t = state.settings.theme;
  if (t === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  try { localStorage.setItem('autolab.theme', JSON.stringify(t)); } catch { /* opcional */ }
  const btn = $('#themeBtn');
  btn.innerHTML = t === 'light' ? ICON.sun : t === 'dark' ? ICON.moon : ICON.auto;
  btn.title = `Tema: ${t === 'light' ? 'claro' : t === 'dark' ? 'escuro' : 'automático'}`;
}

/* ======================= toast ======================= */
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ======================= folhas (modais) ======================= */
function openSheet(title, bodyHTML, onMount) {
  closeSheet(true);
  const root = $('#sheetRoot');
  root.innerHTML = `<div class="sheet-backdrop"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="grab"></div>
      <div class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Fechar">${ICON.close}</button></div>
      <div class="sheet-body">${bodyHTML}</div>
    </div>`;
  const sheet = $('.sheet', root);
  const bd = $('.sheet-backdrop', root);
  requestAnimationFrame(() => { sheet.classList.add('open'); bd.classList.add('open'); });
  bd.addEventListener('click', () => closeSheet());
  $$('[data-close]', root).forEach((b) => b.addEventListener('click', () => closeSheet()));
  document.body.style.overflow = 'hidden';
  if (onMount) onMount(sheet);
  return sheet;
}
function closeSheet(immediate) {
  const root = $('#sheetRoot');
  document.body.style.overflow = '';
  if (!root.firstChild) return;
  if (immediate) { root.innerHTML = ''; return; }
  $$('.sheet, .sheet-backdrop', root).forEach((n) => n.classList.remove('open'));
  setTimeout(() => { root.innerHTML = ''; }, 220);
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

function confirmSheet(title, html, okLabel, danger = false) {
  return new Promise((resolve) => {
    let done = false;
    openSheet(title, `<div class="method">${html}</div>
      <div class="btn-row" style="margin-top:16px">
        <button class="btn" data-no>Cancelar</button>
        <button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(okLabel)}</button>
      </div>`, (sh) => {
      $('[data-yes]', sh).onclick = () => { done = true; closeSheet(); resolve(true); };
      $('[data-no]', sh).onclick = () => { closeSheet(); resolve(false); };
    });
    const obs = new MutationObserver(() => { if (!$('#sheetRoot').firstChild) { obs.disconnect(); if (!done) resolve(false); } });
    obs.observe($('#sheetRoot'), { childList: true });
  });
}

/* ======================= renderização principal ======================= */
function render() {
  applyTheme();
  const sel = $('#vehicleSelect');
  sel.innerHTML = state.vehicles.length
    ? state.vehicles.map((v) => `<option value="${esc(v.id)}" ${v.id === state.settings.activeVehicleId ? 'selected' : ''}>${esc(v.name)}</option>`).join('')
    : '<option>Nenhum veículo</option>';
  sel.disabled = !state.vehicles.length;
  $$('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === ui.view));
  $('#fab').classList.toggle('hidden', ui.view === 'more' || ui.view === 'calc');
  const view = $('#view');
  const fn = { dashboard: viewDashboard, history: viewHistory, compare: viewCompare, calc: viewCalc, more: viewMore }[ui.view];
  view.innerHTML = '';
  fn(view);
}

function storageBanner() {
  if (storeInfo.volatile) {
    return `<div class="alert err" style="margin-bottom:12px">${ICON.warn}<div>Armazenamento local indisponível neste navegador: os dados ficarão apenas em memória. Exporte um backup antes de fechar.</div></div>`;
  }
  return '';
}

function noVehicle(view) {
  view.innerHTML = `${storageBanner()}<div class="card empty">${ICON.car}
    <h3>Bem-vindo ao AutoLab</h3>
    <p>Cadastre seu veículo para começar a registrar abastecimentos e acompanhar consumo e custos.</p>
    <button class="btn primary" id="addFirst">Cadastrar veículo</button>
    <p class="small muted" style="margin-top:16px">Já usa o AutoLab em outro aparelho? <a href="#" id="goRestore">Restaurar backup</a></p></div>`;
  $('#addFirst').onclick = () => vehicleForm();
  $('#goRestore').onclick = (e) => { e.preventDefault(); ui.view = 'more'; render(); };
}

/* ---------------- Painel ---------------- */
function viewDashboard(view) {
  const v = activeVehicle();
  if (!v) return noVehicle(view);
  const a = getAnalysis();
  const s = a.stats;
  const errs = a.issues.filter((i) => i.level === 'error').length;
  const warns = a.issues.filter((i) => i.level === 'warning').length;

  const now = todayISO().slice(0, 7);
  const prevD = new Date(); prevD.setDate(1); prevD.setMonth(prevD.getMonth() - 1);
  const prev = `${prevD.getFullYear()}-${String(prevD.getMonth() + 1).padStart(2, '0')}`;
  const monthSpent = s.byMonth[now] ? s.byMonth[now].total : 0;
  const prevSpent = s.byMonth[prev] ? s.byMonth[prev].total : 0;

  let html = storageBanner();
  html += `<h1>${esc(v.name)}</h1>`;
  if (errs || warns) {
    html += `<div class="alert ${errs ? 'err' : 'warn'}" style="margin-bottom:12px">${ICON.warn}<div>${errs ? `${errs} erro(s)` : ''}${errs && warns ? ' e ' : ''}${warns ? `${warns} aviso(s)` : ''} nos registros. <a href="#" id="seeIssues">Revisar no histórico</a>.</div></div>`;
  }
  if (!a.fuelings.length) {
    html += `<div class="card empty">${ICON.pump}<h3>Nenhum abastecimento</h3>
      <p>Registre abastecimentos com <b>tanque cheio</b> para que o consumo real possa ser calculado. O primeiro cálculo aparece a partir do segundo tanque cheio.</p>
      <button class="btn primary" id="addFirstF">Registrar abastecimento</button></div>`;
    view.innerHTML = html;
    $('#addFirstF').onclick = () => fuelingForm();
    return;
  }

  html += `<div class="grid-4">
    <div class="card kpi"><div class="label">Consumo médio</div><div class="value">${fmt(s.overall.kmpl, 1)}<span class="u">km/L</span></div><div class="sub">${s.overall.count} ciclo(s) válido(s)</div></div>
    <div class="card kpi"><div class="label">Custo por km</div><div class="value">${fmt(s.overall.costPerKm, 2)}<span class="u">R$/km</span></div><div class="sub">${km(s.overall.distance)} medidos</div></div>
    <div class="card kpi"><div class="label">Gasto no mês</div><div class="value">${fmt(monthSpent, 0)}<span class="u">R$</span></div><div class="sub">mês anterior: ${brl(prevSpent, 0)}</div></div>
    <div class="card kpi"><div class="label">Total gasto</div><div class="value">${fmt(s.totalSpent, 0)}<span class="u">R$</span></div><div class="sub">${fmt(s.totalVolume, 0)} L · ${km(s.distanceRecorded)}</div></div>
  </div>`;

  if (!s.cyclesTotal) {
    html += `<div class="alert info" style="margin-top:12px">${ICON.info}<div>O consumo é calculado somente entre <b>dois abastecimentos completos</b>. Registre o próximo tanque cheio para obter a primeira medição.</div></div>`;
  }

  // por combustível
  html += `<div class="h2-row"><h2>Consumo por combustível consumido</h2>${detailChip()}</div><div class="card">`;
  const consRow = (dot, title, b, aut, sub = false) => `<div class="fuel-row${sub ? ' sub' : ''}"><span class="dot ${dot}"></span>
      <div class="name"><b>${esc(title)}</b><div class="xs muted">${b.count ? `${b.count} ciclo(s) · ${km(b.distance)} · ${brl(b.costPerKm, 3)}/km` : 'sem ciclos medidos'}${Number.isFinite(aut) ? ` · autonomia ≈ ${km(aut)}` : ''}</div></div>
      <div class="big">${fmt(b.kmpl, 1)} <span class="xs muted">km/L</span></div></div>`;
  const rows = ['G', 'E', 'M', 'U'].filter((k) => k === 'G' || k === 'E' || s.byClass[k].count);
  html += rows.map((k) => {
    if (k !== 'G' && k !== 'E') return consRow(k, CLASSES[k].label, s.byClass[k], s.autonomy[k]);
    let out = consRow(k, CAT_TOTAL[k], s.byClass[k], s.autonomy[k]);
    if (detailed()) {
      out += subRowsOf(k).map((fk) => consRow(k, FUELS[fk].label, s.bySub[fk], s.autonomy[fk], true)).join('');
      if (s.mixedSub[k].count) out += consRow(k, `${k === 'G' ? 'Gasolina' : 'Etanol'}: tipos misturados`, s.mixedSub[k], NaN, true);
    }
    return out;
  }).join('');
  if (Number.isFinite(s.ratio)) {
    html += `<div class="fuel-row"><div class="name"><b>Relação etanol / gasolina</b><div class="xs muted">${s.ratioReliable ? 'medida neste veículo' : 'poucos ciclos: valor ainda preliminar'}</div></div><div class="big">${pct(s.ratio, 1)}</div></div>`;
  }
  html += '</div>';
  if (s.cyclesTransition) {
    html += `<p class="xs muted" style="margin:6px 2px 0">${s.cyclesTransition} ciclo(s) de transição/mistura separados das médias de gasolina e etanol.</p>`;
  }

  // compras por combustível
  html += `<h2>Compras por combustível</h2><div class="card">${purchaseRows(s)}</div>`;

  // tanque atual
  html += `<h2>Tanque atual (estimativa)</h2><div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div>${clsBadge(a.currentClass)}</div><div class="small muted">${esc(compText(a.currentComp))}</div></div>
    ${compBar(a.currentComp)}
    <div class="legend xs" style="margin:8px 0 0"><span><span class="dot E"></span>Etanol</span><span><span class="dot U"></span>Incerteza</span><span><span class="dot G"></span>Gasolina</span></div>
    ${v.tankCapacity ? '' : '<p class="xs muted">Informe a capacidade do tanque no cadastro do veículo para estimar a composição com precisão.</p>'}
  </div>`;

  // gráfico de consumo
  if (a.cycles.length >= 2) {
    html += `<h2>Consumo por ciclo</h2><div class="card"><div class="legend">
      ${['G', 'E', 'M', 'U'].filter((k) => a.cycles.some((c) => c.cls === k)).map((k) => `<span><span class="dot ${k}"></span>${CLASSES[k].label}</span>`).join('')}
      <span class="muted">– – média ponderada</span></div><div id="chCycles"></div>
      <p class="xs muted" style="margin:6px 0 0">Eixo horizontal: hodômetro no fim do ciclo. Pontos esmaecidos: ciclos inválidos.</p></div>`;
  }
  // gráfico de despesas
  html += `<h2>Despesas mensais</h2><div class="card"><div class="legend"><span><span class="dot G"></span>Gasolina</span><span><span class="dot E"></span>Etanol</span></div><div id="chMonths"></div></div>`;

  // último ciclo
  const last = [...a.cycles].reverse()[0];
  if (last) {
    html += `<h2>Último ciclo</h2><div class="list">${cycleItem(last)}</div>`;
  }
  view.innerHTML = html;

  bindDetailChips(view);
  if ($('#seeIssues')) $('#seeIssues').onclick = (e) => { e.preventDefault(); ui.view = 'history'; ui.histTab = 'fuelings'; render(); };
  $$('[data-cycle]', view).forEach((b) => b.addEventListener('click', () => cycleDetail(b.dataset.cycle)));

  if (a.cycles.length >= 2) {
    const pts = a.cycles.filter((c) => Number.isFinite(c.kmpl)).map((c) => ({
      x: c.endOdo, y: c.kmpl, cls: c.cls, valid: c.valid,
      html: `<b>${fmt(c.kmpl, 2)} km/L</b> · ${CLASSES[c.cls].label}<br>${fdate(c.startDate)} → ${fdate(c.endDate)}<br>${km(c.distance)} · ${fmt(c.volume, 2)} L${c.valid ? '' : '<br>inválido'}`,
    }));
    const avgs = ['G', 'E'].filter((k) => Number.isFinite(s.byClass[k].kmpl)).map((k) => ({ cls: k, y: s.byClass[k].kmpl }));
    cycleChart($('#chCycles'), pts, avgs, (x) => `${fmt(x / 1000, 0)} mil`, (y) => fmt(y, 0));
  }
  const months = lastMonths(12).map((key) => {
    const m = s.byMonth[key] || { G: 0, E: 0, total: 0, volume: 0 };
    return { key, label: monthLabel(key), G: m.G, E: m.E,
      html: `<b>${monthLabel(key, true)}</b><br>Total ${brl(m.total)}<br>Gasolina ${brl(m.G)} · Etanol ${brl(m.E)}${detailed() && m.byFuel
        ? Object.keys(FUELS).filter((fk) => m.byFuel[fk]).map((fk) => `<br><span class="muted">${esc(FUELS[fk].short)} ${brl(m.byFuel[fk])}</span>`).join('') : ''}<br>${fmt(m.volume, 1)} L` };
  });
  monthlyChart($('#chMonths'), months, (y) => fmt(y, 0));
}

/** Linhas de compras: Gasolina total / Etanol total e, se detalhado, cada tipo. */
function purchaseRows(s) {
  const row = (dot, title, b, sub = false) => `<div class="fuel-row${sub ? ' sub' : ''}"><span class="dot ${dot}"></span>
    <div class="name"><b>${esc(title)}</b><div class="xs muted">${b && b.count ? `${b.count} abast. · ${fmt(b.volume, 0)} L · ${brl(b.avgPrice, 3)}/L` : 'sem compras'}</div></div>
    <div class="big">${brl(b ? b.total : 0, 0)}</div></div>`;
  return ['G', 'E'].map((cat) => row(cat, CAT_TOTAL[cat], s.byCat[cat])
    + (detailed() ? subRowsOf(cat).map((fk) => row(cat, FUELS[fk].label, s.byFuel[fk], true)).join('') : '')).join('');
}

function lastMonths(n) {
  const out = [];
  const d = new Date(); d.setDate(1);
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

function cycleItem(c) {
  const flags = c.flags.length ? `<span class="badge ${c.valid ? 'warn' : 'err'}">${c.valid ? 'atenção' : 'inválido'}</span>` : '';
  return `<button class="item" data-cycle="${esc(c.id)}">
    <div class="main"><div class="title">${fmt(c.kmpl, 2)} km/L ${clsBadge(c.cls)} ${flags}</div>
      <div class="meta">${detailed() && (c.cls === 'G' || c.cls === 'E') ? `${c.fuelKey ? esc(FUELS[c.fuelKey].short) : 'tipos misturados'} · ` : ''}${fdate(c.startDate)} → ${fdate(c.endDate)} · ${km(c.distance)} · ${fmt(c.volume, 2)} L${c.partials ? ` · ${c.partials} parcial(is)` : ''}</div></div>
    <div class="right"><div class="v">${brl(c.costPerKm, 3)}</div><div class="xs muted">por km</div></div></button>`;
}

/* ---------------- Histórico ---------------- */
function viewHistory(view) {
  const v = activeVehicle();
  if (!v) return noVehicle(view);
  const a = getAnalysis();
  let html = `<h1>Histórico</h1><div class="seg" role="tablist">
    <button data-tab="fuelings" class="${ui.histTab === 'fuelings' ? 'on' : ''}">Abastecimentos</button>
    <button data-tab="cycles" class="${ui.histTab === 'cycles' ? 'on' : ''}">Ciclos (${a.cycles.length})</button></div>`;

  if (ui.histTab === 'fuelings') {
    if (!a.fuelings.length) html += `<div class="card empty">${ICON.pump}<h3>Sem registros</h3><p>Toque em “Abastecer” para registrar.</p></div>`;
    else {
      const issuesBy = new Map();
      a.issues.forEach((i) => { if (!issuesBy.has(i.fuelingId)) issuesBy.set(i.fuelingId, []); issuesBy.get(i.fuelingId).push(i); });
      const list = [...a.fuelings].reverse();
      const groups = new Map();
      list.forEach((f) => { const k = f.date.slice(0, 7); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); });
      html += '<div class="list">';
      for (const [k, fs] of groups) {
        const tot = fs.reduce((s, f) => s + fuelingTotal(f), 0);
        html += `<div class="month-sep"><span>${monthLabel(k, true)}</span><span class="tnum">${brl(tot)}</span></div>`;
        html += fs.map((f) => {
          const iss = issuesBy.get(f.id) || [];
          const lvl = iss.some((i) => i.level === 'error') ? 'err' : iss.length ? 'warn' : '';
          const cat = FUELS[f.fuel].cat;
          return `<button class="item" data-f="${esc(f.id)}">
            <span class="dot ${cat}"></span>
            <div class="main"><div class="title">${esc(fuelName(f.fuel, detailed()))}
              <span class="badge ${f.full ? 'full' : ''}">${f.full ? 'Completo' : 'Parcial'}</span>
              ${f.missedBefore ? '<span class="badge warn">anterior não registrado</span>' : ''}
              ${lvl ? `<span class="badge ${lvl}">${lvl === 'err' ? 'erro' : 'aviso'}</span>` : ''}</div>
              <div class="meta">${fdate(f.date)} · ${km(f.odometer)}${f.station ? ` · ${esc(f.station)}` : ''}</div>
              ${iss.length ? `<div class="xs" style="color:var(--${lvl === 'err' ? 'danger' : 'warn'});white-space:normal">${iss.map((i) => esc(i.msg)).join('<br>')}</div>` : ''}</div>
            <div class="right"><div class="v">${brl(fuelingTotal(f))}</div><div class="xs muted">${fmt(f.volume, 2)} L · ${fmt(f.unitPrice, 2)}</div></div></button>`;
        }).join('');
      }
      html += '</div>';
    }
  } else {
    if (!a.cycles.length) html += `<div class="card empty"><h3>Nenhum ciclo ainda</h3><p>Um ciclo é o intervalo entre dois abastecimentos completos consecutivos.</p></div>`;
    else html += `<div class="list">${[...a.cycles].reverse().map(cycleItem).join('')}</div>`;
  }
  view.innerHTML = html;
  $$('[data-tab]', view).forEach((b) => b.addEventListener('click', () => { ui.histTab = b.dataset.tab; render(); }));
  $$('[data-f]', view).forEach((b) => b.addEventListener('click', () => fuelingForm(state.fuelings.find((f) => f.id === b.dataset.f))));
  $$('[data-cycle]', view).forEach((b) => b.addEventListener('click', () => cycleDetail(b.dataset.cycle)));
}

function cycleDetail(id) {
  const a = getAnalysis();
  const c = a.cycles.find((x) => x.id === id);
  if (!c) return;
  const fills = c.fillIds.map((fid) => a.fuelings.find((f) => f.id === fid));
  const start = a.fuelings.find((f) => f.id === c.startId);
  const html = `
    <div class="grid-2">
      <div class="card kpi"><div class="label">Consumo</div><div class="value">${fmt(c.kmpl, 2)}<span class="u">km/L</span></div><div class="sub">${fmt(c.l100, 2)} L/100 km</div></div>
      <div class="card kpi"><div class="label">Custo</div><div class="value">${fmt(c.costPerKm, 3)}<span class="u">R$/km</span></div><div class="sub">${brl(c.cost)} consumidos · ${brl(c.purchased)} pagos</div></div>
    </div>
    <div class="card" style="margin-top:10px">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b>Combustível consumido</b>${clsBadge(c.cls)}</div>
      <div class="small muted" style="margin-top:4px">${esc(compText(c.burned))}${(c.cls === 'G' || c.cls === 'E') ? ` · tipo: <b>${c.fuelKey ? esc(FUELS[c.fuelKey].label) : 'misturado'}</b>` : ''}</div>${compBar(c.burned)}
      ${c.boughtDiffers ? `<p class="xs muted" style="margin:8px 0 0">O combustível comprado no fechamento (${esc(fuelName(fills[fills.length - 1].fuel, detailed()))}) não foi o consumido neste trecho; ele afeta o próximo ciclo.</p>` : ''}
      <p class="xs muted" style="margin:8px 0 0">No início: ${esc(compText(c.compStart))} · Após o fechamento: ${esc(compText(c.tankAfter))}</p>
    </div>
    ${c.flags.map((f) => `<div class="alert ${c.valid ? 'warn' : 'err'}" style="margin-top:10px">${ICON.warn}<div>${esc(f)}</div></div>`).join('')}
    <h2>Cálculo</h2>
    <div class="card small">
      <div class="tnum">(${fmt(c.endOdo, 0)} − ${fmt(c.startOdo, 0)}) km ÷ ${fills.map((f) => fmt(f.volume, 2)).join(' + ')} L</div>
      <div class="tnum">= ${fmt(c.distance, 0)} km ÷ ${fmt(c.volume, 2)} L = <b>${fmt(c.kmpl, 3)} km/L</b></div>
      <p class="xs muted" style="margin:8px 0 0">O volume do tanque cheio inicial (${fdate(start.date)}, ${fmt(start.volume, 2)} L) não entra: ele repõe o trecho anterior.</p>
    </div>
    <h2>Abastecimentos do ciclo</h2>
    <div class="list">${[start, ...fills].map((f, i) => `<div class="item static"><span class="dot ${FUELS[f.fuel].cat}"></span>
      <div class="main"><div class="title">${esc(fuelName(f.fuel, detailed()))} <span class="badge ${f.full ? 'full' : ''}">${f.full ? 'Completo' : 'Parcial'}</span>${i === 0 ? '<span class="badge">início</span>' : ''}</div>
      <div class="meta">${fdate(f.date)} · ${km(f.odometer)}</div></div>
      <div class="right"><div class="v">${fmt(f.volume, 2)} L</div><div class="xs muted">${i === 0 ? 'não somado' : brl(fuelingTotal(f))}</div></div></div>`).join('')}</div>`;
  openSheet('Detalhes do ciclo', html);
}

/* ---------------- Comparar ---------------- */
function viewCompare(view) {
  const v = activeVehicle();
  if (!v) return noVehicle(view);
  const a = getAnalysis();
  const s = a.stats;
  let html = `<div class="h2-row"><h1>Comparação de combustíveis</h1>${detailChip()}</div>`;
  if (!s.overall.count) {
    html += `<div class="alert info">${ICON.info}<div>Ainda não há ciclos válidos. São necessários pelo menos dois abastecimentos completos.</div></div>`;
  }
  const keys = ['G', 'E', 'M', 'U'];
  html += `<div class="card"><div class="table-wrap"><table>
    <thead><tr><th>Consumido</th><th>Ciclos</th><th>km</th><th>Litros</th><th>km/L</th><th>L/100km</th><th>R$/km</th></tr></thead><tbody>
    ${keys.map((k) => {
      const tr = (label, b, sub = false) => `<tr${sub ? ' class="sub"' : ''}><td><span class="dot ${k}"></span> ${esc(label)}</td><td>${b.count}</td><td>${fmt(b.distance, 0)}</td><td>${fmt(b.volume, 1)}</td><td><b>${fmt(b.kmpl, 2)}</b></td><td>${fmt(b.l100, 2)}</td><td>${fmt(b.costPerKm, 3)}</td></tr>`;
      if (k !== 'G' && k !== 'E') return tr(CLASSES[k].label, s.byClass[k]);
      return tr(CAT_TOTAL[k], s.byClass[k]) + (detailed()
        ? subRowsOf(k).map((fk) => tr(FUELS[fk].label, s.bySub[fk], true)).join('') + (s.mixedSub[k].count ? tr('tipos misturados', s.mixedSub[k], true) : '')
        : '');
    }).join('')}
    <tr><td><b>Todos válidos</b></td><td>${s.overall.count}</td><td>${fmt(s.overall.distance, 0)}</td><td>${fmt(s.overall.volume, 1)}</td><td><b>${fmt(s.overall.kmpl, 2)}</b></td><td>${fmt(s.overall.l100, 2)}</td><td>${fmt(s.overall.costPerKm, 3)}</td></tr>
    </tbody></table></div>
    <p class="xs muted" style="margin:8px 0 0">Médias ponderadas pelo volume (Σ km ÷ Σ L). ${s.cyclesTotal - s.cyclesValid} ciclo(s) inválido(s) excluído(s).</p></div>`;

  html += '<h2>Eficiência relativa</h2><div class="card">';
  if (Number.isFinite(s.ratio)) {
    const ref = state.settings.defaultRatio;
    html += `<div class="fuel-row"><div class="name"><b>Etanol rende</b><div class="xs muted">do que rende a gasolina neste veículo</div></div><div class="big">${pct(s.ratio, 1)}</div></div>
      <div class="fuel-row"><div class="name"><b>Referência usual</b><div class="xs muted">regra dos 70%</div></div><div class="big">${pct(ref, 0)}</div></div>
      <p class="small muted" style="margin:8px 0 0">${s.ratio > ref ? 'O etanol rende proporcionalmente mais que a referência neste veículo: ele compensa até um preço relativo mais alto.' : 'O etanol rende proporcionalmente menos que a referência neste veículo: exija uma diferença de preço maior.'}
      ${s.ratioReliable ? '' : ' <b>Valor preliminar</b>: recomenda-se ao menos 3 ciclos de cada combustível.'}</p>`;
  } else {
    html += '<p class="small muted" style="margin:0">É necessário ao menos um ciclo válido de gasolina e um de etanol (não contam ciclos de transição) para medir a relação real.</p>';
  }
  html += '</div>';

  if (Object.keys(s.byFuel).length) {
    const tr = (cat, label, b, sub = false) => `<tr${sub ? ' class="sub"' : ''}><td><span class="dot ${cat}"></span> ${esc(label)}</td><td>${b ? b.count : 0}</td><td>${fmt(b ? b.volume : 0, 1)}</td><td>${fmt(b ? b.total : 0, 2)}</td><td>${fmt(b ? b.avgPrice : NaN, 3)}</td></tr>`;
    html += `<h2>Compras por tipo</h2><div class="card"><div class="table-wrap"><table><thead><tr><th>Combustível</th><th>Abast.</th><th>Litros</th><th>Total</th><th>R$/L médio</th></tr></thead><tbody>
      ${['G', 'E'].map((cat) => tr(cat, CAT_TOTAL[cat], s.byCat[cat]) + (detailed() ? subRowsOf(cat).map((fk) => tr(cat, FUELS[fk].label, s.byFuel[fk], true)).join('') : '')).join('')}
      </tbody></table></div><p class="xs muted" style="margin:8px 0 0">Preço médio ponderado pelo volume. Compras não equivalem ao consumo de cada combustível.</p></div>`;
  }
  html += stationRankingCard(a);
  html += methodology();
  view.innerHTML = html;
  bindDetailChips(view);
  const det = $('#rankBox', view);
  if (det) {
    det.addEventListener('toggle', () => { ui.rank.open = det.open; });
    $$('[data-rk]', det).forEach((b) => b.addEventListener('click', () => { ui.rank.filter = b.dataset.rk; ui.rank.open = true; render(); }));
  }
}

/** Ranking de postos: informação extra, recolhida por padrão e só exibida se houver postos informados. */
function stationRankingCard(a) {
  if (!a.fuelings.some((f) => f.station)) return '';
  const opts = detailed() ? [...FUELS_BY_CAT.G, ...FUELS_BY_CAT.E] : ['G', 'E'];
  if (!opts.includes(ui.rank.filter)) {
    const cur = ui.rank.filter;
    ui.rank.filter = FUELS[cur] ? FUELS[cur].cat : FUELS_BY_CAT[cur === 'E' ? 'E' : 'G'][0];
  }
  const f = ui.rank.filter;
  const optLabel = (k) => (FUELS[k] ? FUELS[k].short : k === 'G' ? 'Gasolina' : 'Etanol');
  const optCat = (k) => (FUELS[k] ? FUELS[k].cat : k);
  const rows = stationRanking(a.fuelings, a.cycles, f);
  const best = rows[0] && rows[0].reliable ? rows[0].key : null;
  const body = rows.length ? `<div class="table-wrap"><table><thead><tr><th>Posto</th><th>R$/L</th><th>km/L</th><th>R$/km</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${esc(r.name)}${r.key === best ? ' 🥇' : ''}<div class="xs muted">${r.count} abast.${r.cycles ? ` · ${r.cycles} ciclo(s)` : ''}</div>${r.cycles && !r.reliable ? '<div class="xs" style="color:var(--warn)">poucos dados</div>' : ''}</td>
      <td>${fmt(r.avgPrice, 2)}</td><td>${fmt(r.kmpl, 1)}</td><td>${Number.isFinite(r.costPerKm) ? `<b>${fmt(r.costPerKm, 3)}</b>` : '—'}</td></tr>`).join('')}
    </tbody></table></div>` : `<p class="small muted" style="margin:0">Nenhum abastecimento de ${esc(optLabel(f).toLowerCase())} com posto informado.</p>`;
  return `<h2>Postos</h2><details class="card method" id="rankBox" ${ui.rank.open ? 'open' : ''}><summary>Ranking de postos</summary>
    <div class="chips" style="margin:10px 0">${opts.map((k) => `<button class="chip ${k === f ? 'on' : ''}" data-rk="${k}"><span class="dot ${optCat(k)}"></span>${esc(optLabel(k))}</button>`).join('')}</div>
    ${body}
    <p class="xs muted" style="margin:8px 0 0">Ordenado pelo custo por km. R$/L considera todas as compras no posto; km/L e R$/km, só os ciclos puros abastecidos nele (≥ 80% do volume do trecho). Com menos de ${STATION_MIN_CYCLES} ciclos a média ainda não é confiável e o posto fica depois. Preencha o campo opcional “Posto” ao abastecer para alimentar o ranking.</p></details>`;
}

function methodology() {
  return `<h2>Metodologia</h2><details class="card method"><summary>Como os cálculos são feitos</summary>
    <p><b>Consumo real.</b> Calculado somente entre dois abastecimentos completos consecutivos: diferença de hodômetro ÷ soma dos litros abastecidos depois do primeiro tanque cheio até o segundo (inclusive), contando os parciais intermediários. Parciais isolados não geram consumo.</p>
    <p><b>Combustível consumido ≠ combustível comprado.</b> O trecho é percorrido com o que estava no tanque. O AutoLab simula a mistura no tanque (capacidade informada, mistura homogênea, consumo proporcional à distância) e registra a fração de etanol hidratado como um intervalo [mínimo, máximo].</p>
    <p><b>Classificação.</b> Gasolina ou Etanol quando o intervalo está dentro da tolerância de pureza (${pct(state.settings.purityTol)}); Mistura quando o intervalo é estreito (≤ 15 pontos); Incerta quando a composição não pode ser determinada (ex.: início sem histórico ou abastecimento não registrado). Somente ciclos puros entram nas médias de gasolina e de etanol.</p>
    <p><b>Custo por km.</b> Cada ciclo é valorado pelo custo médio do combustível que estava no tanque (média ponderada dos preços pagos), e não pelo preço do combustível comprado no fechamento. O valor pago no ciclo também é exibido.</p>
    <p><b>Médias.</b> Sempre ponderadas pelo volume: Σ km ÷ Σ L. Nunca a média simples dos valores de km/L.</p>
    <p><b>Integridade.</b> Hodômetro repetido, consumo implausível (fora de ${DEFAULTS.minKmpl}–${DEFAULTS.maxKmpl} km/L) ou abastecimento não registrado invalidam o ciclo afetado, que fica visível mas fora das médias.</p>
    <p><b>Tipos (comum, aditivada, Podium).</b> Os totais de gasolina e de etanol somam todos os tipos. No detalhamento, um ciclo puro é atribuído a um tipo quando ele responde por pelo menos 80% do volume que abasteceu o trecho (o tanque cheio inicial e os parciais); se não, aparece como “tipos misturados”. Registros antigos sem tipo contam como comum.</p>
    <p><b>Gasolina.</b> A gasolina comum brasileira já contém etanol anidro por lei; aqui “etanol” refere-se ao etanol hidratado vendido na bomba.</p></details>`;
}

/* ---------------- Calculadora ---------------- */
function viewCalc(view) {
  const v = activeVehicle();
  const a = v ? getAnalysis() : null;
  const s = a ? a.stats : null;
  // Com o detalhamento ligado, compara os tipos escolhidos (ex.: Podium × etanol aditivado).
  const det = detailed();
  const gKey = det ? ui.calc.gKey : null;
  const eKey = det ? ui.calc.eKey : null;
  const kG = s && gKey && Number.isFinite(s.bySub[gKey].kmpl) ? s.bySub[gKey] : null;
  const kE = s && eKey && Number.isFinite(s.bySub[eKey].kmpl) ? s.bySub[eKey] : null;
  const bySubType = !!(kG && kE);
  const mG = bySubType ? kG : s && s.byClass.G;
  const mE = bySubType ? kE : s && s.byClass.E;
  const mRatio = mG && mE && Number.isFinite(mG.kmpl) && Number.isFinite(mE.kmpl) ? mE.kmpl / mG.kmpl : NaN;
  const measured = Number.isFinite(mRatio);
  if (!ui.calc.mode) ui.calc.mode = measured ? 'measured' : 'default';
  if (ui.calc.mode === 'measured' && !measured) ui.calc.mode = 'default';
  const priceOf = (cat, key) => (s && ((key && s.lastPrice[key]) || s.lastPrice[cat])) || null;
  if (!ui.calc.pG && priceOf('G', gKey)) ui.calc.pG = inputNum(priceOf('G', gKey).price, 2);
  if (!ui.calc.pE && priceOf('E', eKey)) ui.calc.pE = inputNum(priceOf('E', eKey).price, 2);
  const nameG = gKey ? FUELS[gKey].short : 'Gasolina';
  const nameE = eKey ? FUELS[eKey].short : 'Etanol';

  view.innerHTML = `<h1>Gasolina ou etanol?</h1>
    <div class="card">
      ${det ? `<div class="field"><span>Tipos a comparar</span>
        <div class="chips" id="cGKey">${FUELS_BY_CAT.G.map((k) => `<button class="chip ${k === gKey ? 'on' : ''}" data-gk="${k}"><span class="dot G"></span>${esc(FUELS[k].short)}</button>`).join('')}</div>
        <div class="chips" id="cEKey" style="margin-top:6px">${FUELS_BY_CAT.E.map((k) => `<button class="chip ${k === eKey ? 'on' : ''}" data-ek="${k}"><span class="dot E"></span>${esc(FUELS[k].short)}</button>`).join('')}</div></div>` : ''}
      <div class="row-2">
        <label class="field"><span><span class="dot G"></span> ${esc(nameG)}</span><div class="input-affix pre"><span class="affix">R$</span><input id="cG" inputmode="decimal" placeholder="0,00" value="${esc(ui.calc.pG)}"></div></label>
        <label class="field"><span><span class="dot E"></span> ${esc(nameE)}</span><div class="input-affix pre"><span class="affix">R$</span><input id="cE" inputmode="decimal" placeholder="0,00" value="${esc(ui.calc.pE)}"></div></label>
      </div>
      <div class="field"><span>Relação de rendimento etanol/gasolina</span>
        <div class="chips" id="cMode">
          ${measured ? `<button class="chip ${ui.calc.mode === 'measured' ? 'on' : ''}" data-m="measured">Medida: ${pct(mRatio, 1)}</button>` : ''}
          <button class="chip ${ui.calc.mode === 'default' ? 'on' : ''}" data-m="default">Referência ${pct(state.settings.defaultRatio)}</button>
          <button class="chip ${ui.calc.mode === 'custom' ? 'on' : ''}" data-m="custom">Personalizada</button>
        </div>
        <div class="input-affix ${ui.calc.mode === 'custom' ? '' : 'hidden'}" style="margin-top:8px"><input id="cR" inputmode="decimal" placeholder="70" value="${esc(ui.calc.custom)}"><span class="affix">%</span></div>
        ${measured ? (det && !bySubType ? '<div class="hint">Ainda não há ciclos medidos dos dois tipos escolhidos: a relação medida usa gasolina total × etanol total.</div>' : '') : '<div class="hint">A relação medida aparece quando houver ciclos válidos de gasolina e de etanol.</div>'}
      </div>
    </div>
    <div id="cOut" style="margin-top:12px"></div>`;

  const out = $('#cOut');
  const update = () => {
    ui.calc.pG = $('#cG').value; ui.calc.pE = $('#cE').value;
    if ($('#cR')) ui.calc.custom = $('#cR').value;
    const pG = parseNum(ui.calc.pG); const pE = parseNum(ui.calc.pE);
    let o = {};
    if (ui.calc.mode === 'measured') o = { kmplG: mG.kmpl, kmplE: mE.kmpl };
    else if (ui.calc.mode === 'custom') { const r = parseNum(ui.calc.custom); o = { ratio: r > 1 ? r / 100 : r, source: 'custom' }; }
    else o = { ratio: state.settings.defaultRatio, source: 'default' };
    if (ui.calc.mode === 'custom' && !(o.ratio > 0.3 && o.ratio < 1.2)) { out.innerHTML = '<p class="small muted">Informe uma relação entre 30% e 120%.</p>'; return; }
    const r = viability(pG, pE, o);
    if (!r) { out.innerHTML = '<p class="small muted">Informe os dois preços por litro.</p>'; return; }
    const C = v && v.tankCapacity;
    const label = r.best === 'E' ? nameE : r.best === 'G' ? nameG : 'Indiferente';
    const diffPct = Math.abs(1 - (r.priceRatio / r.ratio));
    out.innerHTML = `<div class="verdict ${r.best}"><div class="small muted">Mais econômico</div><div class="big">${label}</div>
        <div class="small">Preço do etanol = ${pct(r.priceRatio, 1)} do da gasolina · limite ${pct(r.ratio, 1)}</div>
        ${r.best !== 'equal' ? `<div class="xs muted" style="margin-top:4px">${esc(label)} ≈ ${pct(diffPct, 1)} mais barato por km</div>` : ''}</div>
      <div class="card" style="margin-top:10px">
        <div class="fuel-row"><div class="name"><b>Etanol compensa até</b><div class="xs muted">com a gasolina a ${brl(pG)}</div></div><div class="big">${brl(r.breakEvenE)}</div></div>
        <div class="fuel-row"><div class="name"><b>Gasolina compensa até</b><div class="xs muted">com o etanol a ${brl(pE)}</div></div><div class="big">${brl(r.breakEvenG)}</div></div>
        ${Number.isFinite(r.costKmG) ? `
        <div class="fuel-row"><span class="dot G"></span><div class="name"><b>Custo por km — ${esc(nameG)}</b><div class="xs muted">${fmt(mG.kmpl, 2)} km/L medidos</div></div><div class="big">${brl(r.costKmG, 3)}</div></div>
        <div class="fuel-row"><span class="dot E"></span><div class="name"><b>Custo por km — ${esc(nameE)}</b><div class="xs muted">${fmt(mE.kmpl, 2)} km/L medidos</div></div><div class="big">${brl(r.costKmE, 3)}</div></div>
        <div class="fuel-row"><div class="name"><b>Economia a cada 1.000 km</b></div><div class="big">${brl(r.saving1000, 2)}</div></div>` : ''}
        ${C ? `<div class="fuel-row"><div class="name"><b>Encher o tanque (${fmt(C, 0)} L)</b><div class="xs muted">gasolina / etanol</div></div><div class="big small">${brl(C * pG, 0)} / ${brl(C * pE, 0)}</div></div>` : ''}
      </div>
      <p class="xs muted" style="margin:10px 2px">${r.source === 'measured' ? 'Usa o consumo real medido neste veículo, somente ciclos puros.' : 'Usa uma relação de referência; registre ciclos de ambos os combustíveis para usar o valor real do seu veículo.'} Lembre-se: ao trocar de combustível, os próximos ciclos serão de mistura.</p>`;
  };
  ['#cG', '#cE'].forEach((id) => $(id).addEventListener('input', update));
  if ($('#cR')) $('#cR').addEventListener('input', update);
  const pickType = (field, priceField, key, cat) => {
    ui.calc[field] = key;
    const lp = priceOf(cat, key);
    ui.calc[priceField] = lp ? inputNum(lp.price, 2) : '';
    if (ui.calc.mode === 'measured') ui.calc.mode = null;
    render();
  };
  $$('[data-gk]', view).forEach((b) => b.addEventListener('click', () => { ui.calc.pE = $('#cE').value; pickType('gKey', 'pG', b.dataset.gk, 'G'); }));
  $$('[data-ek]', view).forEach((b) => b.addEventListener('click', () => { ui.calc.pG = $('#cG').value; pickType('eKey', 'pE', b.dataset.ek, 'E'); }));
  $$('#cMode .chip').forEach((b) => b.addEventListener('click', () => { ui.calc.mode = b.dataset.m; ui.calc.pG = $('#cG').value; ui.calc.pE = $('#cE').value; render(); }));
  update();
}

/* ---------------- Mais ---------------- */
async function viewMore(view) {
  const t = state.settings.theme;
  view.innerHTML = `${storageBanner()}<h1>Mais</h1>
    <h2>Preferências</h2>
    <div class="card">
      <label class="switch-row" style="padding:0 0 12px"><div class="txt"><b>Detalhar tipos de combustível</b><small>Além de Gasolina total e Etanol total, mostra comum, aditivada e Podium no Painel, Histórico, Comparar e Calculadora</small></div>
        <span class="switch"><input type="checkbox" id="detailSw" ${detailed() ? 'checked' : ''}><span class="tr"></span></span></label>
      <div class="field"><span>Tema</span><div class="chips" id="themeChips">
        <button class="chip ${t === 'system' ? 'on' : ''}" data-t="system">Automático</button>
        <button class="chip ${t === 'light' ? 'on' : ''}" data-t="light">Claro</button>
        <button class="chip ${t === 'dark' ? 'on' : ''}" data-t="dark">Escuro</button></div></div>
      <label class="field"><span>Tolerância para combustível “puro”</span>
        <select id="tol">${[0.02, 0.05, 0.1].map((x) => `<option value="${x}" ${state.settings.purityTol === x ? 'selected' : ''}>${pct(x)} de outro combustível</option>`).join('')}</select>
        <div class="hint">Ciclos com mais resíduo do outro combustível são classificados como mistura.</div></label>
      <label class="field" style="margin-bottom:0"><span>Relação de referência etanol/gasolina</span>
        <div class="input-affix"><input id="refRatio" inputmode="decimal" value="${esc(inputNum(state.settings.defaultRatio * 100, 1))}"><span class="affix">%</span></div></label>
    </div>

    <h2>Veículos</h2>
    <div class="list">${state.vehicles.map((v) => {
      const n = state.fuelings.filter((f) => f.vehicleId === v.id).length;
      return `<button class="item" data-v="${esc(v.id)}"><span style="color:var(--text-3)">${ICON.car.replace('<svg', '<svg width="22" height="22"')}</span>
        <div class="main"><div class="title">${esc(v.name)} ${v.id === state.settings.activeVehicleId ? '<span class="badge full">ativo</span>' : ''}</div>
        <div class="meta">${[v.model, v.year, v.plate].filter(Boolean).map(esc).join(' · ') || '—'} · ${v.tankCapacity ? `${fmt(v.tankCapacity, 0)} L` : 'tanque não informado'} · ${n} registro(s)</div></div></button>`;
    }).join('') || '<div class="item static"><div class="main muted">Nenhum veículo cadastrado.</div></div>'}</div>
    <button class="btn block" id="addV" style="margin-top:10px">+ Adicionar veículo</button>

    <h2>Exportar</h2>
    <div class="card stack">
      <div class="btn-row"><button class="btn" id="csvF">${ICON.download} CSV abastecimentos</button><button class="btn" id="csvC">${ICON.download} CSV ciclos</button></div>
      <p class="xs muted" style="margin:0">CSV com separador “;” e vírgula decimal (abre direto no Excel/Planilhas). Inclui todos os veículos.</p>
    </div>

    <h2>Backup e restauração</h2>
    <div class="card stack">
      <button class="btn primary block" id="bkp">${ICON.download} Fazer backup completo (.json)</button>
      <label class="btn block" for="restoreFile">${ICON.upload} Restaurar de arquivo</label>
      <input type="file" id="restoreFile" accept=".json,application/json" class="hidden">
      <p class="xs muted" style="margin:0">O backup inclui soma de verificação SHA-256. Antes de qualquer restauração, um ponto de restauração interno é criado automaticamente.</p>
    </div>
    <h2>Pontos de restauração internos</h2>
    <div class="list" id="snaps"><div class="item static"><div class="main muted small">Carregando…</div></div></div>
    <p class="xs muted" style="margin:6px 2px">Criados diariamente e antes de operações destrutivas. Ficam neste aparelho: não substituem o backup em arquivo.</p>

    <h2>Armazenamento</h2>
    <div class="card small">
      <div>Local: <b>${esc(storeInfo.kind)}</b></div>
      <div>Persistência garantida pelo navegador: <b>${storeInfo.persisted ? 'sim' : 'não confirmada'}</b></div>
      <div>Funcionamento offline: <b>${'serviceWorker' in navigator && navigator.serviceWorker.controller ? 'ativo' : 'disponível após recarregar'}</b></div>
      <div class="muted xs" style="margin-top:6px">Os dados ficam apenas neste aparelho. Faça backups periódicos.</div>
    </div>
    ${methodology()}
    <p class="xs muted" style="text-align:center;margin-top:24px">AutoLab · dados locais · v${APP_VERSION}</p>`;

  $$('[data-v]', view).forEach((b) => b.addEventListener('click', () => vehicleForm(state.vehicles.find((v) => v.id === b.dataset.v))));
  $('#addV').onclick = () => vehicleForm();
  $('#csvF').onclick = exportFuelingsCSV;
  $('#csvC').onclick = exportCyclesCSV;
  $('#bkp').onclick = doBackup;
  $('#restoreFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) restoreFromFile(f); };
  $$('#themeChips .chip').forEach((b) => b.addEventListener('click', () => commit((s) => { s.settings.theme = b.dataset.t; })));
  $('#detailSw').onchange = (e) => commit((s) => { s.settings.detailSubtypes = e.target.checked; });
  $('#tol').onchange = (e) => commit((s) => { s.settings.purityTol = Number(e.target.value); });
  $('#refRatio').onchange = (e) => {
    const r = parseNum(e.target.value) / 100;
    if (r > 0.5 && r < 1) commit((s) => { s.settings.defaultRatio = round(r, 4); });
    else { toast('Informe um valor entre 50% e 100%.'); e.target.value = inputNum(state.settings.defaultRatio * 100, 1); }
  };

  const snaps = await listSnapshots();
  const box = $('#snaps');
  if (!box) return;
  box.innerHTML = snaps.length ? snaps.map((sn) => `<button class="item" data-snap="${sn.id}">
      <div class="main"><div class="title small">${new Date(sn.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</div>
      <div class="meta">${esc(sn.reason)} · ${sn.counts.vehicles} veículo(s), ${sn.counts.fuelings} abastecimento(s)</div></div>
      <div class="right small" style="color:var(--accent)">Restaurar</div></button>`).join('')
    : '<div class="item static"><div class="main muted small">Nenhum ponto de restauração ainda.</div></div>';
  $$('[data-snap]', box).forEach((b) => b.addEventListener('click', async () => {
    const data = await getSnapshot(Number(b.dataset.snap));
    if (!data) return toast('Ponto de restauração não encontrado.');
    const ok = await confirmSheet('Restaurar ponto interno', `<p>Os dados atuais serão substituídos por <b>${data.vehicles.length} veículo(s)</b> e <b>${data.fuelings.length} abastecimento(s)</b>.</p><p>Um novo ponto de restauração com os dados atuais será criado antes.</p>`, 'Restaurar');
    if (ok) replaceAll(data, 'antes de restaurar ponto interno');
  }));
}

/* ======================= formulário de abastecimento ======================= */
function fuelingForm(existing) {
  const v = existing ? state.vehicles.find((x) => x.id === existing.vehicleId) : activeVehicle();
  if (!v) { vehicleForm(); return; }
  const mine = sortFuelings(state.fuelings.filter((f) => f.vehicleId === v.id && (!existing || f.id !== existing.id)));
  const last = mine[mine.length - 1];
  const stations = [...new Set(state.fuelings.map((f) => f.station).filter(Boolean))].slice(-40);
  const f = existing || {
    date: todayISO(), fuel: last ? last.fuel : 'gasolina', full: true, missedBefore: false,
    unitPrice: last ? (mine.filter((x) => x.fuel === (last.fuel)).pop() || {}).unitPrice : undefined, station: last ? last.station : '',
  };

  const html = `<form id="ff" novalidate>
    <div class="row-2">
      <label class="field"><span>Data</span><input type="date" name="date" value="${esc(f.date)}" max="${todayISO()}" required></label>
      <label class="field"><span>Hodômetro</span><div class="input-affix"><input name="odometer" inputmode="decimal" autocomplete="off" placeholder="${last ? esc(fmt(last.odometer, 0)) : '0'}" value="${esc(inputNum(f.odometer, 1))}"><span class="affix">km</span></div>
        ${last && !existing ? `<div class="hint">Último: ${km(last.odometer)} (${fdate(last.date)})</div>` : ''}</label>
    </div>
    <div class="field"><span>Combustível</span><div class="chips" id="fuelChips">
      ${Object.entries(FUELS).map(([k, x]) => `<button type="button" class="chip ${f.fuel === k ? 'on' : ''}" data-fuel="${k}"><span class="dot ${x.cat}"></span>${esc(x.short)}</button>`).join('')}</div></div>
    <div class="row-3">
      <label class="field"><span>Volume</span><div class="input-affix"><input name="volume" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(inputNum(f.volume, 3))}"><span class="affix">L</span></div></label>
      <label class="field"><span>Preço/L</span><div class="input-affix pre"><span class="affix">R$</span><input name="unitPrice" inputmode="decimal" autocomplete="off" placeholder="0,000" value="${esc(inputNum(f.unitPrice, 3))}"></div></label>
      <label class="field"><span>Total</span><div class="input-affix pre"><span class="affix">R$</span><input name="total" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(inputNum(existing ? f.total : undefined, 2))}"></div></label>
    </div>
    <div class="hint" style="margin:-6px 0 10px;font-size:12px;color:var(--text-3)">Preencha dois dos três valores; o terceiro é calculado.</div>
    <div class="card" style="padding:4px 14px;margin-bottom:12px">
      <label class="switch-row"><div class="txt"><b>Tanque cheio</b><small>Completou até o desarme automático da bomba</small></div>
        <span class="switch"><input type="checkbox" name="full" ${f.full ? 'checked' : ''}><span class="tr"></span></span></label>
      <label class="switch-row" style="border-top:1px solid var(--border)"><div class="txt"><b>Houve abastecimento não registrado antes</b><small>Invalida o ciclo atual e reinicia a contagem</small></div>
        <span class="switch"><input type="checkbox" name="missedBefore" ${f.missedBefore ? 'checked' : ''}><span class="tr"></span></span></label>
    </div>
    <label class="field"><span>Posto</span><input name="station" list="stationList" autocomplete="off" maxlength="80" value="${esc(f.station)}" placeholder="Opcional"><datalist id="stationList">${stations.map((s) => `<option value="${esc(s)}">`).join('')}</datalist></label>
    <label class="field"><span>Observações</span><textarea name="notes" maxlength="500" placeholder="Opcional">${esc(f.notes)}</textarea></label>
    <div id="ffMsg"></div>
    <div class="btn-row">
      ${existing ? '<button type="button" class="btn danger" id="delF">Excluir</button>' : ''}
      <button type="submit" class="btn primary">${existing ? 'Salvar alterações' : 'Registrar'}</button>
    </div></form>`;

  openSheet(existing ? 'Editar abastecimento' : `Abastecimento · ${v.name}`, html, (sh) => {
    const form = $('#ff', sh);
    let fuel = f.fuel;
    $$('#fuelChips .chip', sh).forEach((b) => b.addEventListener('click', () => {
      fuel = b.dataset.fuel;
      $$('#fuelChips .chip', sh).forEach((x) => x.classList.toggle('on', x === b));
      if (!existing && !form.unitPrice.value) {
        const lp = mine.filter((x) => x.fuel === fuel).pop();
        if (lp && lp.unitPrice) { form.unitPrice.value = inputNum(lp.unitPrice, 3); recalc('unitPrice'); }
      }
    }));
    // cálculo automático do terceiro valor
    const order = existing ? ['volume', 'unitPrice'] : (f.unitPrice ? ['unitPrice'] : []);
    function recalc(changed) {
      if (changed) { const i = order.indexOf(changed); if (i >= 0) order.splice(i, 1); order.unshift(changed); }
      const vals = { volume: parseNum(form.volume.value), unitPrice: parseNum(form.unitPrice.value), total: parseNum(form.total.value) };
      const known = order.filter((k) => Number.isFinite(vals[k]) && vals[k] > 0).slice(0, 2);
      if (known.length < 2) return;
      const target = ['volume', 'unitPrice', 'total'].find((k) => !known.includes(k));
      let val;
      if (target === 'total') val = inputNum(vals.volume * vals.unitPrice, 2);
      else if (target === 'unitPrice') val = inputNum(vals.total / vals.volume, 3);
      else val = inputNum(vals.total / vals.unitPrice, 3);
      form[target].value = val;
    }
    ['volume', 'unitPrice', 'total'].forEach((k) => form[k].addEventListener('input', () => recalc(k)));
    if (!existing) recalc();

    let confirmedWarnings = false;
    form.addEventListener('input', () => { confirmedWarnings = false; });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const rec = {
        date: form.date.value,
        odometer: parseOdometer(form.odometer.value),
        fuel,
        volume: parseNum(form.volume.value),
        unitPrice: parseNum(form.unitPrice.value),
        total: parseNum(form.total.value),
        full: form.full.checked,
        missedBefore: form.missedBefore.checked,
        station: form.station.value.trim(),
        notes: form.notes.value.trim(),
      };
      if (!Number.isFinite(rec.total) && rec.volume > 0 && rec.unitPrice > 0) rec.total = round(rec.volume * rec.unitPrice, 2);
      if (!Number.isFinite(rec.unitPrice) && rec.volume > 0 && rec.total > 0) rec.unitPrice = round(rec.total / rec.volume, 3);
      const errors = [];
      const warnings = [];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.date)) errors.push('Informe a data.');
      if (rec.date > todayISO()) errors.push('A data não pode estar no futuro.');
      if (!Number.isFinite(rec.odometer) || rec.odometer < 0) errors.push('Informe o hodômetro.');
      if (!(rec.volume > 0)) errors.push('Informe o volume abastecido.');
      if (!(rec.unitPrice > 0) || !(rec.total > 0)) errors.push('Informe o preço por litro ou o valor total.');
      if (Number.isFinite(rec.odometer)) {
        const dup = mine.find((x) => x.odometer === rec.odometer);
        if (dup) errors.push(`Já existe um registro com hodômetro ${km(rec.odometer)} (${fdate(dup.date)}).`);
        const before = mine.filter((x) => x.odometer < rec.odometer).pop();
        const after = mine.find((x) => x.odometer > rec.odometer);
        if (before && rec.date < before.date) warnings.push(`O registro de ${fdate(before.date)} tem hodômetro menor (${km(before.odometer)}) mas data posterior.`);
        if (after && rec.date > after.date) warnings.push(`Já há um registro anterior (${fdate(after.date)}) com hodômetro maior (${km(after.odometer)}). Confira o valor.`);
        if (before && rec.odometer - before.odometer > 2500) warnings.push(`${km(rec.odometer - before.odometer)} desde o abastecimento anterior. Confira o hodômetro.`);
      }
      if (v.tankCapacity && rec.volume > v.tankCapacity * 1.1) warnings.push(`Volume maior que a capacidade do tanque (${fmt(v.tankCapacity, 0)} L).`);
      if (rec.volume > 0 && rec.unitPrice > 0 && rec.total > 0 && Math.abs(rec.volume * rec.unitPrice - rec.total) > Math.max(0.05, rec.total * 0.01)) {
        warnings.push(`Volume × preço (${brl(rec.volume * rec.unitPrice)}) difere do total (${brl(rec.total)}).`);
      }
      if (rec.unitPrice > 0 && (rec.unitPrice < 1.5 || rec.unitPrice > 15)) warnings.push(`Preço por litro incomum: ${brl(rec.unitPrice, 3)}.`);

      const msg = $('#ffMsg', sh);
      if (errors.length) {
        msg.innerHTML = `<div class="alert err" style="margin-bottom:12px">${ICON.warn}<div>${errors.map(esc).join('<br>')}</div></div>`;
        msg.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }
      if (warnings.length && !confirmedWarnings) {
        confirmedWarnings = true;
        msg.innerHTML = `<div class="alert warn" style="margin-bottom:12px">${ICON.warn}<div>${warnings.map(esc).join('<br>')}<br><b>Toque em salvar novamente para confirmar.</b></div></div>`;
        msg.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }
      rec.volume = round(rec.volume, 3);
      rec.unitPrice = round(rec.unitPrice, 3);
      rec.total = round(rec.total, 2);
      await commit((s) => {
        if (existing) {
          const i = s.fuelings.findIndex((x) => x.id === existing.id);
          s.fuelings[i] = { ...s.fuelings[i], ...rec, updatedAt: Date.now() };
        } else {
          s.fuelings.push({ id: uid(), vehicleId: v.id, createdAt: Date.now(), ...rec });
        }
      });
      closeSheet();
      toast(existing ? 'Abastecimento atualizado' : 'Abastecimento registrado');
    });
    if (existing) {
      $('#delF', sh).onclick = async () => {
        const ok = await confirmSheet('Excluir abastecimento', `<p>Excluir o registro de <b>${fdate(existing.date)}</b> (${km(existing.odometer)}, ${fmt(existing.volume, 2)} L)?</p><p>Os ciclos vizinhos serão recalculados. ${existing.full ? '' : 'Excluir um parcial faz o consumo do ciclo parecer melhor do que foi: prefira editar se o registro for real.'}</p>`, 'Excluir', true);
        if (!ok) return;
        await commit((s) => { s.fuelings = s.fuelings.filter((x) => x.id !== existing.id); }, { snapshotReason: 'antes de excluir abastecimento' });
        toast('Abastecimento excluído');
      };
    }
  });
}

/* ======================= formulário de veículo ======================= */
function vehicleForm(existing) {
  const v = existing || { initialFuel: 'unknown' };
  const html = `<form id="vf" novalidate>
    <label class="field"><span>Nome / apelido *</span><input name="name" maxlength="60" required value="${esc(v.name)}" placeholder="Ex.: Onix prata"></label>
    <div class="row-2">
      <label class="field"><span>Modelo</span><input name="model" maxlength="80" value="${esc(v.model)}" placeholder="Opcional"></label>
      <label class="field"><span>Ano</span><input name="year" maxlength="9" inputmode="numeric" value="${esc(v.year)}" placeholder="Opcional"></label>
    </div>
    <div class="row-2">
      <label class="field"><span>Placa</span><input name="plate" maxlength="10" value="${esc(v.plate)}" placeholder="Opcional" style="text-transform:uppercase"></label>
      <label class="field"><span>Capacidade do tanque *</span><div class="input-affix"><input name="tankCapacity" inputmode="decimal" value="${esc(inputNum(v.tankCapacity, 1))}" placeholder="Ex.: 44"><span class="affix">L</span></div></label>
    </div>
    <div class="hint" style="margin:-6px 0 12px;font-size:12px;color:var(--text-3)">A capacidade é usada para estimar a mistura de combustíveis no tanque.</div>
    <label class="field"><span>Combustível no tanque antes do 1º registro</span>
      <select name="initialFuel">
        <option value="unknown" ${v.initialFuel === 'unknown' ? 'selected' : ''}>Desconhecido</option>
        <option value="gasolina" ${v.initialFuel === 'gasolina' ? 'selected' : ''}>Somente gasolina</option>
        <option value="etanol" ${v.initialFuel === 'etanol' ? 'selected' : ''}>Somente etanol</option>
      </select><div class="hint">Se desconhecido, os primeiros ciclos podem ficar com composição incerta.</div></label>
    <div id="vfMsg"></div>
    <div class="btn-row">
      ${existing ? '<button type="button" class="btn danger" id="delV">Excluir</button>' : ''}
      ${existing && existing.id !== state.settings.activeVehicleId ? '<button type="button" class="btn" id="actV">Tornar ativo</button>' : ''}
      <button type="submit" class="btn primary">${existing ? 'Salvar' : 'Cadastrar'}</button>
    </div></form>`;
  openSheet(existing ? 'Editar veículo' : 'Novo veículo', html, (sh) => {
    const form = $('#vf', sh);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const rec = {
        name: form.name.value.trim(),
        model: form.model.value.trim(),
        year: form.year.value.trim(),
        plate: form.plate.value.trim().toUpperCase(),
        tankCapacity: parseNum(form.tankCapacity.value),
        initialFuel: form.initialFuel.value,
      };
      const errs = [];
      if (!rec.name) errs.push('Informe um nome para o veículo.');
      if (!(rec.tankCapacity >= 10 && rec.tankCapacity <= 200)) errs.push('Informe a capacidade do tanque (entre 10 e 200 L).');
      if (errs.length) { $('#vfMsg', sh).innerHTML = `<div class="alert err" style="margin-bottom:12px">${ICON.warn}<div>${errs.join('<br>')}</div></div>`; return; }
      await commit((s) => {
        if (existing) {
          const i = s.vehicles.findIndex((x) => x.id === existing.id);
          s.vehicles[i] = { ...s.vehicles[i], ...rec };
        } else {
          const id = uid();
          s.vehicles.push({ id, createdAt: Date.now(), ...rec });
          s.settings.activeVehicleId = id;
        }
      });
      closeSheet();
      toast(existing ? 'Veículo atualizado' : 'Veículo cadastrado');
    });
    if (existing && $('#actV', sh)) $('#actV', sh).onclick = async () => { await commit((s) => { s.settings.activeVehicleId = existing.id; }); closeSheet(); };
    if (existing) {
      $('#delV', sh).onclick = async () => {
        const n = state.fuelings.filter((f) => f.vehicleId === existing.id).length;
        const ok = await confirmSheet('Excluir veículo', `<p>Excluir <b>${esc(existing.name)}</b> e seus <b>${n} abastecimento(s)</b>?</p><p>Um ponto de restauração interno será criado antes.</p>`, 'Excluir veículo', true);
        if (!ok) return;
        await commit((s) => {
          s.vehicles = s.vehicles.filter((x) => x.id !== existing.id);
          s.fuelings = s.fuelings.filter((f) => f.vehicleId !== existing.id);
          if (s.settings.activeVehicleId === existing.id) s.settings.activeVehicleId = s.vehicles[0] ? s.vehicles[0].id : null;
        }, { snapshotReason: `antes de excluir ${existing.name}` });
        toast('Veículo excluído');
      };
    }
  });
}

/* ======================= exportação / backup ======================= */
function download(name, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const stamp = () => todayISO();
const csvNum = (x, d) => (Number.isFinite(x) ? String(round(x, d)).replace('.', ',') : '');
const csvCell = (x) => { const s = String(x ?? ''); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCSV = (rows) => `﻿${rows.map((r) => r.map(csvCell).join(';')).join('\r\n')}\r\n`;

function exportFuelingsCSV() {
  if (!state.fuelings.length) return toast('Não há abastecimentos para exportar.');
  const rows = [['veiculo', 'data', 'hodometro_km', 'combustivel', 'combustivel_total', 'tipo', 'volume_l', 'preco_l', 'total_rs', 'posto', 'abastecimento_anterior_nao_registrado', 'fecha_ciclo_km_l', 'classe_ciclo', 'observacoes']];
  for (const v of state.vehicles) {
    const a = analyze(v, state.fuelings, calcOpts());
    const byEnd = new Map(a.cycles.map((c) => [c.endId, c]));
    for (const f of a.fuelings) {
      const c = byEnd.get(f.id);
      rows.push([v.name, f.date, csvNum(f.odometer, 1), FUELS[f.fuel].label, fuelName(f.fuel, false), f.full ? 'completo' : 'parcial', csvNum(f.volume, 3), csvNum(f.unitPrice, 3), csvNum(fuelingTotal(f), 2), f.station, f.missedBefore ? 'sim' : 'nao',
        c && c.valid ? csvNum(c.kmpl, 3) : '', c ? CLASSES[c.cls].label : '', f.notes]);
    }
  }
  download(`autolab-abastecimentos-${stamp()}.csv`, toCSV(rows), 'text/csv;charset=utf-8');
  toast('CSV exportado');
}

function exportCyclesCSV() {
  const rows = [['veiculo', 'data_inicio', 'data_fim', 'hodometro_inicio', 'hodometro_fim', 'distancia_km', 'volume_l', 'km_l', 'l_100km', 'custo_consumido_rs', 'pago_no_ciclo_rs', 'rs_km', 'parciais', 'combustivel_consumido', 'tipo_consumido', 'etanol_min_pct', 'etanol_max_pct', 'valido', 'observacoes']];
  for (const v of state.vehicles) {
    const a = analyze(v, state.fuelings, calcOpts());
    for (const c of a.cycles) {
      rows.push([v.name, c.startDate, c.endDate, csvNum(c.startOdo, 1), csvNum(c.endOdo, 1), csvNum(c.distance, 1), csvNum(c.volume, 3), csvNum(c.kmpl, 3), csvNum(c.l100, 3), csvNum(c.cost, 2), csvNum(c.purchased, 2), csvNum(c.costPerKm, 4), c.partials,
        CLASSES[c.cls].label, c.fuelKey ? FUELS[c.fuelKey].label : ((c.cls === 'G' || c.cls === 'E') ? 'misturado' : ''), csvNum(c.burned.lo * 100, 1), csvNum(c.burned.hi * 100, 1), c.valid ? 'sim' : 'nao', c.flags.join(' | ')]);
    }
  }
  if (rows.length === 1) return toast('Ainda não há ciclos para exportar.');
  download(`autolab-ciclos-${stamp()}.csv`, toCSV(rows), 'text/csv;charset=utf-8');
  toast('CSV exportado');
}

async function doBackup() {
  const txt = await buildBackup(state);
  download(`autolab-backup-${stamp()}.json`, txt, 'application/json');
  try { localStorage.setItem('autolab.lastBackup', String(Date.now())); } catch { /* opcional */ }
  toast('Backup gerado');
}

async function restoreFromFile(file) {
  let parsed;
  try {
    if (file.size > 20 * 1024 * 1024) throw new Error('Arquivo grande demais.');
    parsed = await parseBackup(await file.text());
  } catch (e) {
    openSheet('Não foi possível restaurar', `<div class="alert err">${ICON.warn}<div>${esc(e.message)}</div></div><p class="small muted">Nenhum dado foi alterado.</p>`);
    return;
  }
  const { state: data, errors, checksum } = parsed;
  const ck = { ok: '<span class="badge ok">integridade verificada</span>', absent: '<span class="badge warn">sem soma de verificação</span>', unverifiable: '<span class="badge warn">verificação indisponível neste navegador</span>' }[checksum];
  const ok = await confirmSheet('Restaurar backup', `<p>${ck}</p>
    <p>O arquivo contém <b>${data.vehicles.length} veículo(s)</b> e <b>${data.fuelings.length} abastecimento(s)</b>.</p>
    ${errors.length ? `<div class="alert warn">${ICON.warn}<div>${errors.slice(0, 8).map(esc).join('<br>')}${errors.length > 8 ? `<br>… e mais ${errors.length - 8}` : ''}</div></div>` : ''}
    <p><b>Todos os dados atuais serão substituídos.</b> Um ponto de restauração interno será criado antes.</p>`, 'Substituir dados');
  if (ok) replaceAll(data, 'antes de restaurar backup');
}

async function replaceAll(data, reason) {
  await commit((s) => {
    s.vehicles = data.vehicles;
    s.fuelings = data.fuelings;
    s.settings = { ...data.settings };
  }, { snapshotReason: reason });
  toast('Dados restaurados');
}

/* ======================= inicialização ======================= */
async function init() {
  storeInfo = await openStore();
  state = await loadState();
  if (!state.settings.activeVehicleId && state.vehicles[0]) state.settings.activeVehicleId = state.vehicles[0].id;

  $('#vehicleSelect').addEventListener('change', (e) => commit((s) => { s.settings.activeVehicleId = e.target.value; }));
  $('#themeBtn').addEventListener('click', () => {
    const next = { system: 'light', light: 'dark', dark: 'system' }[state.settings.theme];
    commit((s) => { s.settings.theme = next; });
    toast(`Tema ${next === 'light' ? 'claro' : next === 'dark' ? 'escuro' : 'automático'}`);
  });
  $$('#nav button').forEach((b) => b.addEventListener('click', () => { ui.view = b.dataset.view; render(); window.scrollTo(0, 0); }));
  $('#fab').addEventListener('click', () => (activeVehicle() ? fuelingForm() : vehicleForm()));

  let rt;
  let lastW = window.innerWidth;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => { if (ui.view === 'dashboard' && Math.abs(window.innerWidth - lastW) > 20) { lastW = window.innerWidth; render(); } }, 200);
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  render();
  autoSnapshot(state).catch(() => {});

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // Quando uma versão nova do app é publicada, o service worker novo assume e a
    // página recarrega uma vez sozinha (só se já havia uma versão anterior ativa).
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then((reg) => { reg.update().catch(() => {}); document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); }); })
      .catch(() => {});
  }
}

init().catch((e) => {
  console.error(e);
  document.getElementById('view').innerHTML = `<div class="alert err">Falha ao iniciar o AutoLab: ${esc(e.message)}</div>`;
});

// para testes manuais no console
window.__autolab = { get state() { return state; }, classify };
