// Executar: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, aggregate, viability, parseNum, parseOdometer, classify } from '../js/calc.js';

const V = { id: 'v1', tankCapacity: 50, initialFuel: 'unknown' };
let n = 0;
const F = (odometer, volume, fuel, full = true, extra = {}) => ({
  id: `f${++n}`, vehicleId: 'v1', date: `2026-01-${String(10 + n).padStart(2, '0')}`,
  odometer, volume, fuel, full, unitPrice: fuel === 'etanol' ? 4 : 6, total: undefined, createdAt: n, ...extra,
});

test('consumo entre dois cheios inclui parciais intermediários', () => {
  n = 0;
  const list = [F(1000, 40, 'gasolina'), F(1200, 15, 'gasolina', false), F(1500, 25, 'gasolina')];
  const r = analyze(V, list);
  assert.equal(r.cycles.length, 1);
  const c = r.cycles[0];
  assert.equal(c.distance, 500);
  assert.equal(c.volume, 40);          // 15 + 25 (o 1º cheio NÃO entra)
  assert.equal(c.kmpl, 12.5);
  assert.equal(c.partials, 1);
});

test('nenhum ciclo antes do segundo cheio; parciais anteriores ao 1º cheio ignorados', () => {
  n = 0;
  const list = [F(900, 10, 'gasolina', false), F(1000, 40, 'gasolina'), F(1100, 10, 'gasolina', false)];
  const r = analyze(V, list);
  assert.equal(r.cycles.length, 0);
});

test('média ponderada pelo volume, não média aritmética de km/L', () => {
  n = 0;
  const list = [F(0, 40, 'gasolina'), F(100, 20, 'gasolina'), F(1100, 50, 'gasolina')];
  // ciclo 1: 100 km / 20 L = 5 km/L ; ciclo 2: 1000 km / 50 L = 20 km/L
  // aritmética = 12.5 ; correta = 1100 / 70 = 15.714...
  const r = analyze({ ...V, initialFuel: 'gasolina' }, list);
  const agg = aggregate(r.cycles);
  assert.ok(Math.abs(agg.kmpl - 1100 / 70) < 1e-9);
});

test('combustível comprado no fim do trecho não é atribuído ao trecho', () => {
  n = 0;
  const list = [
    F(0, 45, 'gasolina'), F(500, 45, 'gasolina'), F(1000, 45, 'gasolina'),
    F(1500, 45, 'etanol'),              // trecho 1000→1500 rodou com gasolina
  ];
  const r = analyze({ ...V, initialFuel: 'gasolina' }, list);
  const last = r.cycles[2];
  assert.equal(last.cls, 'G');
  assert.equal(last.boughtDiffers, true);
  // tanque após: 5 L gasolina + 45 L etanol = 0.9 de etanol
  assert.ok(Math.abs(last.tankAfter.lo - 0.9) < 1e-9);
});

test('ciclo de transição é separado das médias puras', () => {
  n = 0;
  const list = [
    F(0, 45, 'gasolina'), F(500, 45, 'gasolina'),
    F(1000, 45, 'etanol'),   // trecho G
    F(1350, 45, 'etanol'),   // trecho com 90% etanol → Mistura
    F(1700, 45, 'etanol'),   // 0.9*0.1... tanque 0.99 → trecho com 0.99 → Etanol
  ];
  const r = analyze({ ...V, initialFuel: 'gasolina' }, list);
  assert.deepEqual(r.cycles.map((c) => c.cls), ['G', 'G', 'M', 'E']);
  assert.equal(r.stats.byClass.G.count, 2);
  assert.equal(r.stats.byClass.E.count, 1);
  assert.equal(r.stats.byClass.M.count, 1);
  assert.ok(Math.abs(r.cycles[2].burned.lo - 0.9) < 1e-9);
});

test('composição inicial desconhecida é sinalizada como incerta', () => {
  n = 0;
  const list = [F(0, 20, 'gasolina'), F(400, 30, 'gasolina')];
  const r = analyze({ ...V, initialFuel: 'unknown' }, list);
  // após 1º cheio: resíduo de até 30 L desconhecido → [0, 0.6]
  assert.equal(r.cycles[0].cls, 'U');
  assert.ok(Math.abs(r.cycles[0].burned.hi - 0.6) < 1e-9);
});

test('abastecimento não registrado quebra a cadeia', () => {
  n = 0;
  const list = [F(0, 40, 'gasolina'), F(500, 40, 'gasolina', true, { missedBefore: true }), F(900, 35, 'gasolina')];
  const r = analyze({ ...V, initialFuel: 'gasolina' }, list);
  assert.equal(r.cycles.length, 1);
  assert.equal(r.cycles[0].startOdo, 500);
});

test('parcial com outro combustível no meio do ciclo gera mistura', () => {
  n = 0;
  const list = [F(0, 45, 'gasolina'), F(250, 20, 'etanol', false), F(500, 20, 'gasolina')];
  const r = analyze({ ...V, initialFuel: 'gasolina' }, list);
  const c = r.cycles[0];
  // metade do trecho a gasolina pura; depois do parcial: 30 L G + 20 L E → 0.4; média queimada 0.2
  assert.ok(Math.abs(c.burned.lo - 0.2) < 1e-9);
  assert.equal(c.cls, 'M');
  assert.equal(c.kmpl, 500 / 40);
});

test('consumo implausível invalida o ciclo', () => {
  n = 0;
  const list = [F(0, 40, 'gasolina'), F(5000, 40, 'gasolina')];
  const r = analyze({ ...V, initialFuel: 'gasolina' }, list);
  assert.equal(r.cycles[0].valid, false);
  assert.equal(r.stats.overall.count, 0);
});

test('hodômetro repetido gera erro e invalida ciclo', () => {
  n = 0;
  const list = [F(0, 40, 'gasolina'), F(400, 30, 'gasolina'), F(400, 30, 'gasolina')];
  const r = analyze({ ...V, initialFuel: 'gasolina' }, list);
  assert.ok(r.issues.some((i) => i.level === 'error'));
  assert.ok(r.cycles.some((c) => !c.valid));
});

test('viabilidade com relação medida', () => {
  const v = viability(6, 4, { kmplG: 12, kmplE: 8.4 });
  assert.ok(Math.abs(v.ratio - 0.7) < 1e-9);
  assert.equal(v.best, 'E');               // 4/6 = 0.667 < 0.7
  assert.ok(Math.abs(v.breakEvenE - 4.2) < 1e-9);
  assert.ok(Math.abs(v.costKmG - 0.5) < 1e-9);
});

test('números em formato brasileiro', () => {
  assert.equal(parseNum('5,49'), 5.49);
  assert.equal(parseNum('1.234,56'), 1234.56);
  assert.equal(parseNum('5.49'), 5.49);
  assert.equal(parseOdometer('45.320'), 45320);
  assert.equal(parseOdometer('45320,5'), 45320.5);
  assert.ok(Number.isNaN(parseNum('abc')));
});

test('classificação', () => {
  assert.equal(classify({ lo: 0, hi: 0.03 }), 'G');
  assert.equal(classify({ lo: 0.97, hi: 1 }), 'E');
  assert.equal(classify({ lo: 0.4, hi: 0.5 }), 'M');
  assert.equal(classify({ lo: 0, hi: 1 }), 'U');
});

test('custo do ciclo usa o preço do combustível consumido, não o comprado no fechamento', () => {
  n = 0;
  const list = [
    F(0, 44, 'etanol'), F(300, 40, 'etanol'), F(600, 40, 'etanol'),
    F(900, 40, 'gasolina'),          // trecho 600→900 rodou com etanol (R$ 4)
  ];
  const r = analyze({ ...V, tankCapacity: 44, initialFuel: 'etanol' }, list);
  const last = r.cycles[2];
  assert.equal(last.cls, 'E');
  assert.ok(Math.abs(last.cost - 160) < 1e-6);       // 40 L × R$ 4
  assert.ok(Math.abs(last.purchased - 240) < 1e-6);  // 40 L × R$ 6 pago
});

/* ---------- tipos: comum / aditivada / Podium ---------- */

test('registros antigos (gasolina/etanol) continuam válidos e contam como comum', () => {
  n = 0;
  const list = [F(0, 40, 'gasolina'), F(500, 40, 'gasolina'), F(1000, 40, 'gasolina')];
  const r = analyze({ ...V, initialFuel: 'gasolina' }, list);
  assert.equal(r.cycles.length, 2);
  assert.ok(r.cycles.every((c) => c.fuelKey === 'gasolina'));
  assert.equal(r.stats.bySub.gasolina.count, 2);
  assert.equal(r.stats.byClass.G.count, 2);
});

test('ciclo puro é atribuído ao tipo que abasteceu o trecho, não ao do fechamento', () => {
  n = 0;
  const list = [F(0, 40, 'gasolina'), F(500, 40, 'gasolina_premium'), F(1000, 40, 'gasolina_premium'), F(1500, 40, 'gasolina_premium')];
  const r = analyze({ ...V, initialFuel: 'gasolina' }, list);
  assert.deepEqual(r.cycles.map((c) => c.fuelKey), ['gasolina', 'gasolina_premium', 'gasolina_premium']);
  assert.equal(r.stats.bySub.gasolina_premium.count, 2);
  assert.equal(r.stats.byClass.G.count, 3); // total não diferencia
});

test('tipos misturados no trecho ficam fora do detalhamento, mas dentro do total', () => {
  n = 0;
  const list = [F(0, 30, 'gasolina'), F(200, 20, 'gasolina_aditivada', false), F(600, 40, 'gasolina')];
  const r = analyze({ ...V, initialFuel: 'gasolina' }, list);
  assert.equal(r.cycles[0].cls, 'G');
  assert.equal(r.cycles[0].fuelKey, null); // 30 comum + 20 aditivada: nenhum chega a 80%
  assert.equal(r.stats.mixedSub.G.count, 1);
  assert.equal(r.stats.byClass.G.count, 1);
});

test('etanol aditivado: compras por tipo e total por categoria', () => {
  n = 0;
  const list = [F(0, 40, 'etanol'), F(400, 40, 'etanol_aditivado'), F(800, 40, 'etanol_aditivado')];
  const r = analyze({ ...V, initialFuel: 'etanol' }, list);
  assert.equal(r.cycles[1].fuelKey, 'etanol_aditivado');
  assert.equal(r.stats.byCat.E.count, 3);
  assert.equal(r.stats.byFuel.etanol_aditivado.count, 2);
  assert.ok(r.stats.lastPrice.etanol_aditivado && r.stats.lastPrice.E);
});

/* ---------- ranking de postos ---------- */

test('ranking de postos: R$/km dos ciclos abastecidos em cada posto, nomes normalizados', async () => {
  const { stationRanking } = await import('../js/calc.js');
  n = 0;
  const S = (o, v, st, price) => F(o, v, 'gasolina', true, { station: st, unitPrice: price });
  const list = [
    S(0, 40, 'Posto A', 5.7), S(400, 40, 'posto  a', 5.7), S(800, 40, 'Posto B', 5.9), // A: 2 ciclos a 10 km/L
    S(1320, 40, 'Posto B', 5.9), S(1840, 40, 'Posto B', 5.9), S(2360, 40, 'Posto B', 5.9), // B: 3 ciclos a 13 km/L
  ];
  const r = analyze({ ...V, initialFuel: 'gasolina' }, list);
  const rk = stationRanking(r.fuelings, r.cycles, 'G');
  assert.equal(rk.length, 2);
  assert.equal(rk[0].name, 'Posto B');
  assert.equal(rk[0].reliable, true);
  assert.equal(rk[0].kmpl, 13);
  assert.equal(rk[1].count, 2);         // "Posto A" e "posto  a" são o mesmo
  assert.equal(rk[1].reliable, false);  // poucos ciclos
  assert.equal(stationRanking(r.fuelings, r.cycles, 'E').length, 0);
});
