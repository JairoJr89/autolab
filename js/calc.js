/**
 * AutoLab — motor de cálculo (funções puras, sem dependência de interface).
 *
 * Regras fundamentais:
 *  1. Consumo real só existe entre DOIS abastecimentos completos consecutivos:
 *       km/L = (hodômetro_final − hodômetro_inicial) / Σ volumes abastecidos
 *       depois do 1º tanque cheio até o 2º (inclusive), parciais incluídos.
 *  2. O combustível consumido num trecho é o que estava NO TANQUE, não o que foi
 *     comprado no fim do trecho. A composição é rastreada por um modelo de mistura
 *     com intervalos [mín, máx] da fração de etanol hidratado (E100) no tanque.
 *  3. Médias agregadas são ponderadas pelo volume: Σ km / Σ L (nunca média de km/L).
 *  4. Um abastecimento marcado como "houve abastecimento não registrado antes"
 *     quebra a cadeia: o ciclo que o contém é descartado e a composição volta a
 *     ser desconhecida.
 */

export const FUELS = {
  // As chaves são gravadas nos registros e nos backups: não renomear.
  // Registros antigos ("gasolina", "etanol") continuam válidos e contam como "comum".
  gasolina: { label: 'Gasolina comum', short: 'Gas. comum', cat: 'G', sub: 'comum', e: 0 },
  gasolina_aditivada: { label: 'Gasolina aditivada', short: 'Gas. aditivada', cat: 'G', sub: 'aditivada', e: 0 },
  gasolina_premium: { label: 'Gasolina Podium', short: 'Gas. Podium', cat: 'G', sub: 'podium', e: 0 },
  etanol: { label: 'Etanol comum', short: 'Etanol comum', cat: 'E', sub: 'comum', e: 1 },
  etanol_aditivado: { label: 'Etanol aditivado', short: 'Etanol aditivado', cat: 'E', sub: 'aditivada', e: 1 },
};

/** Tipos de cada categoria, na ordem de exibição. */
export const FUELS_BY_CAT = {
  G: Object.keys(FUELS).filter((k) => FUELS[k].cat === 'G'),
  E: Object.keys(FUELS).filter((k) => FUELS[k].cat === 'E'),
};

/** Nome de exibição: categoria (Gasolina/Etanol) ou o tipo detalhado. */
export const fuelName = (key, detailed = true) => {
  const f = FUELS[key];
  if (!f) return '—';
  return detailed ? f.short : (f.cat === 'G' ? 'Gasolina' : 'Etanol');
};

/** Fração mínima do volume para atribuir um ciclo puro a um único tipo. */
export const SUBTYPE_SHARE = 0.8;

export const CLASSES = {
  G: { label: 'Gasolina', desc: 'Tanque com gasolina (fração de etanol hidratado dentro da tolerância).' },
  E: { label: 'Etanol', desc: 'Tanque com etanol hidratado (fração de gasolina dentro da tolerância).' },
  M: { label: 'Mistura', desc: 'Ciclo de transição ou mistura com composição estimada.' },
  U: { label: 'Incerta', desc: 'Composição desconhecida: intervalo estimado largo demais.' },
};

export const DEFAULTS = {
  purityTol: 0.05,       // tolerância para classificar como combustível "puro"
  mixMaxWidth: 0.15,     // largura máxima do intervalo para considerar a mistura conhecida
  minKmpl: 2,            // limites de plausibilidade
  maxKmpl: 40,
  defaultRatio: 0.7,     // relação etanol/gasolina de referência
};

const EPS = 1e-9;

export const round = (x, d = 2) => {
  if (!Number.isFinite(x)) return x;
  const f = 10 ** d;
  return Math.round((x + Math.sign(x) * EPS) * f) / f;
};

export const fuelCat = (fuel) => (FUELS[fuel] ? FUELS[fuel].cat : null);

/** Ordenação canônica: hodômetro, depois data, depois criação. */
export function sortFuelings(list) {
  return [...list].sort((a, b) =>
    (a.odometer - b.odometer) ||
    String(a.date).localeCompare(String(b.date)) ||
    ((a.createdAt || 0) - (b.createdAt || 0)) ||
    String(a.id).localeCompare(String(b.id)));
}

/** Valor total efetivo: usa o total informado; se ausente, volume × preço. */
export function fuelingTotal(f) {
  if (Number.isFinite(f.total) && f.total > 0) return f.total;
  if (Number.isFinite(f.volume) && Number.isFinite(f.unitPrice)) return round(f.volume * f.unitPrice, 2);
  return 0;
}

/* ---------- intervalos de composição (fração de etanol E100) ---------- */

const iv = (lo, hi = lo) => ({ lo, hi });
const UNKNOWN = () => iv(0, 1);
const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** Mistura ponderada de um intervalo (peso wa) com um combustível puro e (peso wb). */
function mixIv(a, wa, e, wb) {
  const w = wa + wb;
  if (w <= EPS) return iv(e);
  return iv(clamp01((a.lo * wa + e * wb) / w), clamp01((a.hi * wa + e * wb) / w));
}

/** Envoltória convexa: usado quando o nível do tanque é desconhecido. */
function hullIv(a, e) {
  return iv(Math.min(a.lo, e), Math.max(a.hi, e));
}

/**
 * Tanque cheio com nível anterior desconhecido: o resíduo r ∈ [0, C − v].
 * A composição resultante é combinação convexa de e (r = 0) e do resíduo máximo.
 */
function fullFillUnknownLevel(a, C, v, e) {
  const resid = Math.max(0, C - v);
  const m = mixIv(a, resid, e, v);
  return iv(Math.min(e, m.lo), Math.max(e, m.hi));
}

export function initialComposition(vehicle) {
  const init = vehicle && vehicle.initialFuel;
  if (init === 'gasolina') return iv(0);
  if (init === 'etanol') return iv(1);
  return UNKNOWN();
}

export function classify(comp, opts = {}) {
  const tol = opts.purityTol ?? DEFAULTS.purityTol;
  const maxW = opts.mixMaxWidth ?? DEFAULTS.mixMaxWidth;
  if (comp.hi <= tol + EPS) return 'G';
  if (comp.lo >= 1 - tol - EPS) return 'E';
  if (comp.hi - comp.lo <= maxW + EPS) return 'M';
  return 'U';
}

/* ---------- validação de registros ---------- */

export function validateFueling(f, vehicle) {
  const errors = [];
  const warnings = [];
  if (!f.date || !/^\d{4}-\d{2}-\d{2}$/.test(f.date)) errors.push('Data inválida.');
  if (!Number.isFinite(f.odometer) || f.odometer < 0) errors.push('Hodômetro inválido.');
  if (!FUELS[f.fuel]) errors.push('Combustível inválido.');
  if (!Number.isFinite(f.volume) || f.volume <= 0) errors.push('Volume deve ser maior que zero.');
  if (Number.isFinite(f.unitPrice) && f.unitPrice <= 0) errors.push('Preço por litro deve ser maior que zero.');
  if (Number.isFinite(f.total) && f.total < 0) errors.push('Valor total não pode ser negativo.');
  if (Number.isFinite(f.volume) && Number.isFinite(f.unitPrice) && Number.isFinite(f.total) && f.total > 0) {
    const expected = f.volume * f.unitPrice;
    const diff = Math.abs(expected - f.total);
    if (diff > Math.max(0.05, f.total * 0.01)) {
      warnings.push(`Total informado (R$ ${f.total.toFixed(2)}) difere de volume × preço (R$ ${expected.toFixed(2)}).`);
    }
  }
  const C = vehicle && vehicle.tankCapacity;
  if (C && Number.isFinite(f.volume) && f.volume > C * 1.1) {
    warnings.push(`Volume (${f.volume} L) excede a capacidade do tanque (${C} L).`);
  }
  return { errors, warnings };
}

/**
 * Análise completa de um veículo.
 * @returns {{ fuelings, cycles, stats, issues }}
 */
export function analyze(vehicle, fuelingsInput, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const C = Number(vehicle && vehicle.tankCapacity) || 0;
  const fl = sortFuelings(fuelingsInput.filter((f) => f.vehicleId === vehicle.id));
  const issues = [];               // { fuelingId, level: 'error'|'warning', msg }
  const perFueling = new Map();    // id → { compAfter, cycleId, warnings }

  // ---- validação individual e de sequência ----
  for (let i = 0; i < fl.length; i++) {
    const f = fl[i];
    const v = validateFueling(f, vehicle);
    v.errors.forEach((msg) => issues.push({ fuelingId: f.id, level: 'error', msg }));
    v.warnings.forEach((msg) => issues.push({ fuelingId: f.id, level: 'warning', msg }));
    if (i > 0) {
      const p = fl[i - 1];
      if (f.odometer === p.odometer) {
        issues.push({ fuelingId: f.id, level: 'error', msg: `Hodômetro repetido (${f.odometer} km) em relação ao registro de ${p.date}.` });
      }
      if (String(f.date) < String(p.date)) {
        issues.push({ fuelingId: f.id, level: 'warning', msg: `Data (${f.date}) anterior à de um registro com hodômetro menor (${p.date}). Verifique hodômetro ou data.` });
      }
    }
  }
  const hasError = new Set(issues.filter((x) => x.level === 'error').map((x) => x.fuelingId));

  // ---- identificação de ciclos e simulação da composição ----
  let comp = initialComposition(vehicle);
  let tankPrice = NaN;      // custo médio estimado (R$/L) do combustível no tanque
  let lastFullIdx = -1;     // índice do último tanque cheio de uma cadeia válida
  const cycles = [];

  for (let i = 0; i < fl.length; i++) {
    const f = fl[i];
    const e = FUELS[f.fuel] ? FUELS[f.fuel].e : 0.5;
    const info = { compBefore: comp, cycleId: null };
    const price = unitPriceOf(f);
    // Fora de ciclo o nível é desconhecido: estima-se o resíduo como C − v.
    const mixPriceUnknownLevel = () => {
      if (!Number.isFinite(price)) return;
      if (!Number.isFinite(tankPrice) || !(C > 0)) { tankPrice = price; return; }
      const r = Math.max(0, C - f.volume);
      tankPrice = (r * tankPrice + f.volume * price) / (r + f.volume);
    };

    if (f.missedBefore) {
      // Combustível de origem/quantidade desconhecida entrou no tanque.
      comp = UNKNOWN();
      lastFullIdx = -1;
      info.compBefore = comp;
    }

    if (f.full && lastFullIdx >= 0) {
      // Fecha ciclo: (lastFullIdx, i]
      const cyc = buildCycle(fl, lastFullIdx, i, comp, tankPrice, C, opts, hasError);
      cycles.push(cyc);
      comp = cyc.tankAfter;
      tankPrice = cyc.tankPriceAfter;
      for (let j = lastFullIdx + 1; j <= i; j++) {
        const pj = perFueling.get(fl[j].id);
        if (pj) pj.cycleId = cyc.id;
      }
      info.cycleId = cyc.id;
      lastFullIdx = i;
    } else if (f.full) {
      // Primeiro tanque cheio da cadeia: nível anterior desconhecido.
      comp = C > 0 ? fullFillUnknownLevel(comp, C, f.volume, e) : hullIv(comp, e);
      mixPriceUnknownLevel();
      lastFullIdx = i;
    } else if (lastFullIdx < 0) {
      // Parcial fora de ciclo: nível anterior desconhecido (entre 0 e C − v).
      comp = C > 0 ? fullFillUnknownLevel(comp, C, f.volume, e) : hullIv(comp, e);
      mixPriceUnknownLevel();
    }
    // Parcial dentro de ciclo: a composição é resolvida quando o ciclo fecha.

    info.compAfter = comp;
    perFueling.set(f.id, info);
  }

  // Parciais após o último tanque cheio (ciclo em aberto): nível desconhecido,
  // resíduo entre 0 e C − v → intervalo conservador.
  if (lastFullIdx >= 0 && lastFullIdx < fl.length - 1) {
    let c = perFueling.get(fl[lastFullIdx].id).compAfter;
    for (let j = lastFullIdx + 1; j < fl.length; j++) {
      const e = FUELS[fl[j].fuel] ? FUELS[fl[j].fuel].e : 0.5;
      c = C > 0 ? fullFillUnknownLevel(c, C, fl[j].volume, e) : hullIv(c, e);
      Object.assign(perFueling.get(fl[j].id), { compAfter: c, openCycle: true });
    }
  }

  const stats = computeStats(vehicle, fl, cycles, opts);
  const currentComp = fl.length ? perFueling.get(fl[fl.length - 1].id).compAfter : initialComposition(vehicle);

  return { fuelings: fl, perFueling, cycles, stats, issues, currentComp, currentClass: classify(currentComp, opts) };
}

function unitPriceOf(f) {
  if (Number.isFinite(f.unitPrice) && f.unitPrice > 0) return f.unitPrice;
  const t = fuelingTotal(f);
  return f.volume > 0 && t > 0 ? t / f.volume : NaN;
}

function buildCycle(fl, a, b, compStart, priceStart, C, opts, hasError) {
  const start = fl[a];
  const end = fl[b];
  const fills = fl.slice(a + 1, b + 1);
  const distance = end.odometer - start.odometer;
  const volume = fills.reduce((s, f) => s + (f.volume || 0), 0);
  const purchased = fills.reduce((s, f) => s + fuelingTotal(f), 0);
  const flags = [];
  let valid = true;

  if (fills.some((f) => hasError.has(f.id)) || hasError.has(start.id)) {
    valid = false;
    flags.push('Contém registro com erro.');
  }
  if (!(distance > 0)) { valid = false; flags.push('Distância nula ou negativa.'); }
  if (!(volume > 0)) { valid = false; flags.push('Volume nulo.'); }

  const kmpl = distance > 0 && volume > 0 ? distance / volume : NaN;
  if (Number.isFinite(kmpl) && (kmpl < opts.minKmpl || kmpl > opts.maxKmpl)) {
    valid = false;
    flags.push(`Consumo implausível (${kmpl.toFixed(1)} km/L): confira hodômetro, volume ou se o tanque estava realmente cheio.`);
  }

  // ---- simulação do tanque durante o ciclo ----
  // Hipótese: consumo proporcional à distância dentro do ciclo; tanque bem misturado.
  let burned = { lo: 0, hi: 0 };
  let burnedTotal = 0;
  let tankAfter;
  let modelWarn = false;
  let burnedCost = 0;
  let cost = purchased;           // sem capacidade: custo de reposição
  let tankPriceAfter = unitPriceOf(end);
  if (C > 0 && distance > 0 && volume > 0) {
    let L = C;
    let c = compStart;
    let p = Number.isFinite(priceStart) ? priceStart : unitPriceOf(fills[0]);
    let prevOdo = start.odometer;
    for (const f of fills) {
      const e = FUELS[f.fuel] ? FUELS[f.fuel].e : 0.5;
      let bseg = volume * (f.odometer - prevOdo) / distance;
      if (bseg > L + EPS) { modelWarn = true; bseg = L; }
      L -= bseg;
      burned.lo += bseg * c.lo;
      burned.hi += bseg * c.hi;
      burnedTotal += bseg;
      burnedCost += bseg * p;
      if (L + f.volume > C * 1.02) modelWarn = true;
      c = mixIv(c, L, e, f.volume);
      const pf = unitPriceOf(f);
      if (Number.isFinite(pf)) p = L + f.volume > 0 ? (L * p + f.volume * pf) / (L + f.volume) : pf;
      L = Math.min(C, L + f.volume);
      prevOdo = f.odometer;
    }
    tankAfter = c;
    tankPriceAfter = p;
    cost = burnedTotal > 0 ? burnedCost * (volume / burnedTotal) : purchased;
    burned = burnedTotal > 0 ? iv(burned.lo / burnedTotal, burned.hi / burnedTotal) : compStart;
  } else {
    // Sem capacidade: composição do que foi queimado = composição no início do ciclo,
    // apenas se não houver parciais com outro combustível; senão, envoltória.
    burned = compStart;
    for (const f of fills.slice(0, -1)) burned = hullIv(burned, FUELS[f.fuel] ? FUELS[f.fuel].e : 0.5);
    tankAfter = burned;
    const eEnd = FUELS[end.fuel] ? FUELS[end.fuel].e : 0.5;
    tankAfter = hullIv(tankAfter, eEnd);
    flags.push('Capacidade do tanque não informada: composição estimada de forma conservadora.');
  }
  if (modelWarn) flags.push('Volumes incompatíveis com a capacidade do tanque: composição estimada com menor precisão.');

  const cls = classify(burned, opts);
  const transition = cls === 'M' || cls === 'U';
  // Combustível comprado no fechamento ≠ combustível efetivamente consumido no trecho
  const endCat = fuelCat(end.fuel);
  const fuelKey = cycleFuelKey(start, fills, cls);
  const station = cycleStation(start, fills);
  const boughtDiffers = (cls === 'G' || cls === 'E') && endCat && endCat !== cls;

  return {
    id: `${start.id}>${end.id}`,
    startId: start.id,
    endId: end.id,
    startDate: start.date,
    endDate: end.date,
    startOdo: start.odometer,
    endOdo: end.odometer,
    fillIds: fills.map((f) => f.id),
    partials: fills.length - 1,
    distance,
    volume,
    cost,          // valor do combustível efetivamente consumido (custo médio do tanque)
    purchased,     // valor pago nos abastecimentos do ciclo (reposição)
    kmpl,
    l100: distance > 0 ? (volume / distance) * 100 : NaN,
    costPerKm: distance > 0 ? cost / distance : NaN,
    compStart,
    burned,
    tankAfter,
    tankPriceAfter,
    cls,
    station,       // posto que abasteceu o trecho, se identificável; senão null
    fuelKey,       // tipo (comum/aditivada/Podium) consumido, se identificável; senão null
    transition,
    boughtDiffers,
    valid,
    flags,
  };
}

/**
 * Tipo de combustível (subtipo) rodado num ciclo puro. O trecho é percorrido com o
 * que entrou no tanque cheio inicial e nos parciais intermediários (o fechamento
 * só repõe). Se um único tipo da mesma categoria soma ≥ 80% desse volume, o ciclo
 * é atribuído a ele; caso contrário fica como "tipos misturados" (null).
 */
export function cycleFuelKey(start, fills, cls) {
  if (cls !== 'G' && cls !== 'E') return null;
  const src = [start, ...fills.slice(0, -1)];
  const vol = {};
  let tot = 0;
  for (const f of src) {
    const w = f.volume > 0 ? f.volume : 0;
    tot += w;
    if (fuelCat(f.fuel) === cls) vol[f.fuel] = (vol[f.fuel] || 0) + w;
  }
  if (!(tot > 0)) return null;
  let best = null;
  for (const k of Object.keys(vol)) if (!best || vol[k] > vol[best]) best = k;
  return best && vol[best] / tot >= SUBTYPE_SHARE - EPS ? best : null;
}

/** Chave do posto: ignora maiúsculas, acentos e espaços extras ("Shell  Centro" = "shell centro"). */
export const stationKey = (name) => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .trim().replace(/\s+/g, ' ').toLowerCase();

/** Posto do ciclo: o que forneceu ≥ 80% do volume que abasteceu o trecho (mesma regra do tipo). */
export function cycleStation(start, fills) {
  const src = [start, ...fills.slice(0, -1)];
  const vol = {};
  let tot = 0;
  for (const f of src) {
    const w = f.volume > 0 ? f.volume : 0;
    tot += w;
    const k = stationKey(f.station);
    if (k) vol[k] = (vol[k] || 0) + w;
  }
  if (!(tot > 0)) return null;
  let best = null;
  for (const k of Object.keys(vol)) if (!best || vol[k] > vol[best]) best = k;
  return best && vol[best] / tot >= SUBTYPE_SHARE - EPS ? best : null;
}

/** Mínimo de ciclos medidos para o km/L de um posto ser considerado confiável. */
export const STATION_MIN_CYCLES = 3;

/**
 * Ranking de postos para uma categoria (G/E) ou um tipo (ex.: gasolina_aditivada).
 * R$/L vem de todas as compras no posto; km/L e R$/km, dos ciclos puros válidos
 * abastecidos nele. Ordena por R$/km (os com poucos ciclos vão depois), e os sem
 * medição por R$/L.
 */
export function stationRanking(fuelings, cycles, filter) {
  const match = (fuel) => (FUELS[filter] ? fuel === filter : fuelCat(fuel) === filter);
  const map = new Map();
  const get = (k) => {
    if (!map.has(k)) map.set(k, { key: k, name: '', lastDate: '', count: 0, volume: 0, total: 0, cycles: [] });
    return map.get(k);
  };
  for (const f of fuelings) {
    const k = stationKey(f.station);
    if (!k || !match(f.fuel)) continue;
    const r = get(k);
    r.count += 1;
    r.volume += f.volume || 0;
    r.total += fuelingTotal(f);
    if (String(f.date) >= r.lastDate) { r.lastDate = String(f.date); r.name = String(f.station).trim(); }
  }
  for (const c of cycles) {
    if (!c.valid || !c.station || !map.has(c.station)) continue;
    const ok = FUELS[filter] ? c.fuelKey === filter : c.cls === filter;
    if (ok) map.get(c.station).cycles.push(c);
  }
  const rows = [...map.values()].map((r) => {
    const a = aggregate(r.cycles);
    return {
      key: r.key, name: r.name, count: r.count, volume: r.volume, total: r.total,
      avgPrice: r.volume > 0 ? r.total / r.volume : NaN,
      cycles: a.count, distance: a.distance, kmpl: a.kmpl, costPerKm: a.costPerKm,
      reliable: a.count >= STATION_MIN_CYCLES,
    };
  });
  const tier = (r) => (Number.isFinite(r.costPerKm) ? (r.reliable ? 0 : 1) : 2);
  return rows.sort((a, b) => (tier(a) - tier(b))
    || (tier(a) < 2 ? a.costPerKm - b.costPerKm : (a.avgPrice || Infinity) - (b.avgPrice || Infinity))
    || a.name.localeCompare(b.name));
}

/** Agregação ponderada: Σ km / Σ L. */
export function aggregate(cycles) {
  const d = cycles.reduce((s, c) => s + c.distance, 0);
  const v = cycles.reduce((s, c) => s + c.volume, 0);
  const cost = cycles.reduce((s, c) => s + c.cost, 0);
  return {
    count: cycles.length,
    distance: d,
    volume: v,
    cost,
    kmpl: v > 0 ? d / v : NaN,
    l100: d > 0 ? (v / d) * 100 : NaN,
    costPerKm: d > 0 ? cost / d : NaN,
  };
}

function computeStats(vehicle, fl, cycles, opts) {
  const valid = cycles.filter((c) => c.valid);
  const byClass = {};
  for (const k of Object.keys(CLASSES)) byClass[k] = aggregate(valid.filter((c) => c.cls === k));
  const overall = aggregate(valid);
  // Por tipo (comum/aditivada/Podium), só ciclos puros atribuídos a um único tipo
  const bySub = {};
  for (const k of Object.keys(FUELS)) bySub[k] = aggregate(valid.filter((c) => c.fuelKey === k));
  const mixedSub = {};
  for (const k of ['G', 'E']) mixedSub[k] = aggregate(valid.filter((c) => c.cls === k && !c.fuelKey));

  const C = Number(vehicle.tankCapacity) || 0;
  const autonomy = {};
  for (const k of ['G', 'E']) autonomy[k] = C > 0 && Number.isFinite(byClass[k].kmpl) ? C * byClass[k].kmpl : NaN;
  for (const k of Object.keys(FUELS)) autonomy[k] = C > 0 && Number.isFinite(bySub[k].kmpl) ? C * bySub[k].kmpl : NaN;

  const ratio = Number.isFinite(byClass.G.kmpl) && Number.isFinite(byClass.E.kmpl) ? byClass.E.kmpl / byClass.G.kmpl : NaN;

  // Despesas (todos os abastecimentos, independentemente de ciclo)
  const totalSpent = fl.reduce((s, f) => s + fuelingTotal(f), 0);
  const totalVolume = fl.reduce((s, f) => s + (f.volume || 0), 0);
  const byMonth = {};
  const byFuel = {};
  for (const f of fl) {
    const m = String(f.date).slice(0, 7);
    byMonth[m] = byMonth[m] || { total: 0, volume: 0, G: 0, E: 0, byFuel: {} };
    const t = fuelingTotal(f);
    byMonth[m].total += t;
    byMonth[m].volume += f.volume || 0;
    const cat = fuelCat(f.fuel);
    if (cat) byMonth[m][cat] += t;
    if (FUELS[f.fuel]) byMonth[m].byFuel[f.fuel] = (byMonth[m].byFuel[f.fuel] || 0) + t;
    byFuel[f.fuel] = byFuel[f.fuel] || { total: 0, volume: 0, count: 0 };
    byFuel[f.fuel].total += t;
    byFuel[f.fuel].volume += f.volume || 0;
    byFuel[f.fuel].count += 1;
  }
  for (const k of Object.keys(byFuel)) byFuel[k].avgPrice = byFuel[k].volume > 0 ? byFuel[k].total / byFuel[k].volume : NaN;
  // Compras por categoria (Gasolina total / Etanol total)
  const byCat = {};
  for (const cat of ['G', 'E']) {
    const b = { total: 0, volume: 0, count: 0 };
    for (const k of FUELS_BY_CAT[cat]) if (byFuel[k]) { b.total += byFuel[k].total; b.volume += byFuel[k].volume; b.count += byFuel[k].count; }
    b.avgPrice = b.volume > 0 ? b.total / b.volume : NaN;
    byCat[cat] = b;
  }

  const lastPrice = {};
  for (const f of fl) {
    const cat = fuelCat(f.fuel);
    const p = Number.isFinite(f.unitPrice) && f.unitPrice > 0 ? f.unitPrice : (f.volume > 0 ? fuelingTotal(f) / f.volume : NaN);
    if (cat && Number.isFinite(p)) {
      // chave da categoria (G/E) e do tipo (gasolina_aditivada…)
      for (const k of [cat, f.fuel]) if (!lastPrice[k] || String(f.date) >= lastPrice[k].date) lastPrice[k] = { price: p, date: f.date };
    }
  }

  return {
    overall,
    byClass,
    bySub,
    mixedSub,
    autonomy,
    ratio,
    ratioReliable: byClass.G.count >= 3 && byClass.E.count >= 3,
    totalSpent,
    totalVolume,
    distanceRecorded: fl.length > 1 ? fl[fl.length - 1].odometer - fl[0].odometer : 0,
    byMonth,
    byFuel,
    byCat,
    lastPrice,
    cyclesTotal: cycles.length,
    cyclesValid: valid.length,
    cyclesTransition: valid.filter((c) => c.cls === 'M' || c.cls === 'U').length,
  };
}

/* ---------- calculadora de viabilidade ---------- */

/**
 * @param {number} pG preço gasolina (R$/L)
 * @param {number} pE preço etanol (R$/L)
 * @param {object} o { kmplG, kmplE, ratio }
 */
export function viability(pG, pE, o = {}) {
  if (!(pG > 0) || !(pE > 0)) return null;
  let ratio = o.ratio;
  let source = 'default';
  if (o.kmplG > 0 && o.kmplE > 0) {
    ratio = o.kmplE / o.kmplG;
    source = 'measured';
  } else if (!(ratio > 0)) {
    ratio = DEFAULTS.defaultRatio;
  } else {
    source = o.source || 'custom';
  }
  const priceRatio = pE / pG;
  const breakEvenE = pG * ratio;
  const best = priceRatio < ratio - EPS ? 'E' : priceRatio > ratio + EPS ? 'G' : 'equal';
  const out = { ratio, source, priceRatio, breakEvenE, breakEvenG: pE / ratio, best };
  if (o.kmplG > 0 && o.kmplE > 0) {
    out.costKmG = pG / o.kmplG;
    out.costKmE = pE / o.kmplE;
    out.saving1000 = Math.abs(out.costKmG - out.costKmE) * 1000;
  } else {
    // custo relativo por km (base gasolina = 1)
    out.relCostE = priceRatio / ratio;
  }
  return out;
}

/* ---------- utilidades de entrada ---------- */

/** Converte número em formato brasileiro ("1.234,56") ou internacional ("1234.56"). */
export function parseNum(input) {
  if (input === null || input === undefined) return NaN;
  if (typeof input === 'number') return input;
  let s = String(input).trim().replace(/\s|R\$/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return /^-?\d*\.?\d+$/.test(s) ? Number(s) : NaN;
}

/** Hodômetro: "45.320" é interpretado como 45320 (separador de milhar). */
export function parseOdometer(input) {
  if (typeof input === 'number') return input;
  const s = String(input ?? '').trim().replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return parseNum(s.replace(/\./g, ''));
  return parseNum(s);
}
