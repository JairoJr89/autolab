/**
 * AutoLab — persistência local.
 * IndexedDB (preferencial) → localStorage (alternativa) → memória (último recurso, com aviso).
 * Snapshots automáticos internos permitem desfazer restaurações e exclusões.
 */
import { FUELS } from './calc.js';

export const SCHEMA = 1;
const DB_NAME = 'autolab';
const LS_KEY = 'autolab.state';
const LS_SNAP = 'autolab.snapshots';
const MAX_SNAPSHOTS = 10;

export function emptyState() {
  return {
    schema: SCHEMA,
    vehicles: [],
    fuelings: [],
    settings: { theme: 'system', activeVehicleId: null, purityTol: 0.05, defaultRatio: 0.7, detailSubtypes: false },
    updatedAt: Date.now(),
  };
}

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

/* ---------------- backends ---------------- */

function idbBackend() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) return reject(new Error('sem IndexedDB'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'id', autoIncrement: true });
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = (store, mode, fn) => new Promise((res, rej) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        let out;
        Promise.resolve(fn(s)).then((r) => { out = r; });
        t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
        t.onerror = () => rej(t.error);
        t.onabort = () => rej(t.error || new Error('transação abortada'));
      });
      resolve({
        kind: 'IndexedDB',
        load: () => tx('kv', 'readonly', (s) => s.get('state')),
        save: (state) => tx('kv', 'readwrite', (s) => { s.put(state, 'state'); }),
        listSnapshots: () => tx('snapshots', 'readonly', (s) => s.getAll()),
        addSnapshot: async (snap) => {
          await tx('snapshots', 'readwrite', (s) => { s.add(snap); });
          const all = await tx('snapshots', 'readonly', (s) => s.getAll());
          const extra = all.sort((a, b) => a.createdAt - b.createdAt).slice(0, Math.max(0, all.length - MAX_SNAPSHOTS));
          if (extra.length) await tx('snapshots', 'readwrite', (s) => { extra.forEach((x) => s.delete(x.id)); });
        },
        getSnapshot: (id) => tx('snapshots', 'readonly', (s) => s.get(id)),
      });
    };
  });
}

function lsBackend() {
  const k = '__autolab_test__';
  localStorage.setItem(k, '1');
  localStorage.removeItem(k);
  const snaps = () => JSON.parse(localStorage.getItem(LS_SNAP) || '[]');
  return {
    kind: 'localStorage',
    load: async () => JSON.parse(localStorage.getItem(LS_KEY) || 'null'),
    save: async (state) => localStorage.setItem(LS_KEY, JSON.stringify(state)),
    listSnapshots: async () => snaps(),
    addSnapshot: async (snap) => {
      const all = snaps();
      snap.id = (all.reduce((m, s) => Math.max(m, s.id), 0) || 0) + 1;
      all.push(snap);
      const keep = all.slice(-5); // localStorage é limitado
      try { localStorage.setItem(LS_SNAP, JSON.stringify(keep)); } catch { localStorage.setItem(LS_SNAP, JSON.stringify(keep.slice(-2))); }
    },
    getSnapshot: async (id) => snaps().find((s) => s.id === id),
  };
}

function memoryBackend() {
  let st = null;
  const snaps = [];
  return {
    kind: 'memória (os dados NÃO serão mantidos ao fechar)',
    volatile: true,
    load: async () => st,
    save: async (s) => { st = structuredClone(s); },
    listSnapshots: async () => snaps,
    addSnapshot: async (s) => { s.id = snaps.length + 1; snaps.push(s); },
    getSnapshot: async (id) => snaps.find((s) => s.id === id),
  };
}

let backend = null;

export async function openStore() {
  try { backend = await idbBackend(); } catch {
    try { backend = lsBackend(); } catch { backend = memoryBackend(); }
  }
  let persisted = false;
  try { if (navigator.storage && navigator.storage.persist) persisted = await navigator.storage.persist(); } catch { /* opcional */ }
  return { kind: backend.kind, volatile: !!backend.volatile, persisted };
}

export async function loadState() {
  const raw = await backend.load();
  if (!raw) return emptyState();
  const { state, errors } = normalizeState(raw);
  if (errors.length) console.warn('AutoLab: inconsistências corrigidas ao carregar', errors);
  return state;
}

export async function saveState(state) {
  state.updatedAt = Date.now();
  await backend.save(state);
}

export async function snapshot(state, reason) {
  await backend.addSnapshot({
    createdAt: Date.now(),
    reason,
    counts: { vehicles: state.vehicles.length, fuelings: state.fuelings.length },
    data: structuredClone(state),
  });
}

/** Snapshot diário automático (só se houver dados e mudanças). */
export async function autoSnapshot(state) {
  if (!state.vehicles.length) return;
  const list = await backend.listSnapshots();
  const last = list.filter((s) => s.reason === 'automático').sort((a, b) => b.createdAt - a.createdAt)[0];
  if (!last || (Date.now() - last.createdAt > 24 * 3600e3 && last.data.updatedAt !== state.updatedAt)) {
    await snapshot(state, 'automático');
  }
}

export async function listSnapshots() {
  const l = await backend.listSnapshots();
  return l.map(({ id, createdAt, reason, counts }) => ({ id, createdAt, reason, counts })).sort((a, b) => b.createdAt - a.createdAt);
}

export async function getSnapshot(id) {
  const s = await backend.getSnapshot(id);
  return s ? normalizeState(s.data).state : null;
}

/* ---------------- validação / normalização ---------------- */

const num = (x) => (x === null || x === undefined || x === '' ? undefined : Number(x));

/**
 * Valida estrutura importada. Registros irrecuperáveis são descartados e reportados.
 */
export function normalizeState(raw) {
  const errors = [];
  const st = emptyState();
  if (!raw || typeof raw !== 'object') return { state: st, errors: ['Arquivo sem dados.'] };
  if (raw.schema && raw.schema > SCHEMA) errors.push(`Backup de versão mais nova (${raw.schema}). Alguns campos podem ser ignorados.`);

  const vIds = new Set();
  for (const v of Array.isArray(raw.vehicles) ? raw.vehicles : []) {
    if (!v || !v.id || !v.name) { errors.push('Veículo sem identificação descartado.'); continue; }
    if (vIds.has(v.id)) { errors.push(`Veículo duplicado descartado: ${v.name}.`); continue; }
    vIds.add(v.id);
    st.vehicles.push({
      id: String(v.id),
      name: String(v.name).slice(0, 60),
      model: v.model ? String(v.model).slice(0, 80) : '',
      year: v.year ? String(v.year).slice(0, 9) : '',
      plate: v.plate ? String(v.plate).slice(0, 10) : '',
      tankCapacity: num(v.tankCapacity) > 0 ? num(v.tankCapacity) : undefined,
      initialFuel: ['gasolina', 'etanol', 'unknown'].includes(v.initialFuel) ? v.initialFuel : 'unknown',
      createdAt: num(v.createdAt) || Date.now(),
    });
  }

  const fIds = new Set();
  for (const f of Array.isArray(raw.fuelings) ? raw.fuelings : []) {
    if (!f || !f.id || !vIds.has(f.vehicleId)) { errors.push('Abastecimento sem veículo válido descartado.'); continue; }
    if (fIds.has(f.id)) { errors.push('Abastecimento duplicado descartado.'); continue; }
    const rec = {
      id: String(f.id),
      vehicleId: String(f.vehicleId),
      date: String(f.date || '').slice(0, 10),
      odometer: num(f.odometer),
      fuel: FUELS[f.fuel] ? f.fuel : null,
      volume: num(f.volume),
      unitPrice: num(f.unitPrice),
      total: num(f.total),
      station: f.station ? String(f.station).slice(0, 80) : '',
      full: !!f.full,
      missedBefore: !!f.missedBefore,
      notes: f.notes ? String(f.notes).slice(0, 500) : '',
      createdAt: num(f.createdAt) || Date.now(),
      updatedAt: num(f.updatedAt) || undefined,
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.date) || !Number.isFinite(rec.odometer) || !rec.fuel || !(rec.volume > 0)) {
      errors.push(`Abastecimento inválido descartado (${rec.date || 's/ data'}, ${f.odometer ?? '?'} km).`);
      continue;
    }
    fIds.add(rec.id);
    st.fuelings.push(rec);
  }

  const s = raw.settings || {};
  st.settings = {
    theme: ['system', 'light', 'dark'].includes(s.theme) ? s.theme : 'system',
    activeVehicleId: vIds.has(s.activeVehicleId) ? s.activeVehicleId : (st.vehicles[0] ? st.vehicles[0].id : null),
    purityTol: num(s.purityTol) >= 0 && num(s.purityTol) <= 0.2 ? num(s.purityTol) : 0.05,
    defaultRatio: num(s.defaultRatio) > 0.5 && num(s.defaultRatio) < 1 ? num(s.defaultRatio) : 0.7,
    // detalhar comum / aditivada / Podium nas telas (backups antigos: desligado)
    detailSubtypes: s.detailSubtypes === true,
  };
  st.updatedAt = num(raw.updatedAt) || Date.now();
  return { state: st, errors };
}

/* ---------------- backup ---------------- */

async function sha256(text) {
  if (!(globalThis.crypto && crypto.subtle)) return null;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function buildBackup(state) {
  const data = JSON.stringify(state);
  return JSON.stringify({
    app: 'AutoLab',
    format: 'autolab-backup',
    schema: SCHEMA,
    exportedAt: new Date().toISOString(),
    counts: { vehicles: state.vehicles.length, fuelings: state.fuelings.length },
    sha256: await sha256(data),
    data,
  }, null, 1);
}

/** @returns {{ state, errors, checksum: 'ok'|'absent'|'unverifiable' }} */
export async function parseBackup(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error('Arquivo não é um JSON válido.'); }
  if (obj.format !== 'autolab-backup' || typeof obj.data !== 'string') throw new Error('Arquivo não é um backup do AutoLab.');
  let checksum = 'absent';
  if (obj.sha256) {
    const h = await sha256(obj.data);
    if (h === null) checksum = 'unverifiable';
    else if (h !== obj.sha256) throw new Error('Backup corrompido: soma de verificação não confere.');
    else checksum = 'ok';
  }
  let raw;
  try { raw = JSON.parse(obj.data); } catch { throw new Error('Conteúdo do backup ilegível.'); }
  const { state, errors } = normalizeState(raw);
  return { state, errors, checksum };
}
