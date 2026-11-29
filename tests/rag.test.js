const test = require('node:test');
const assert = require('node:assert/strict');
const Rag = require('../js/rag.js');
const KpiData = require('../js/data.js');

const START = 2020 * 4; // 2020-Q1

// Deterministyczny szum (LCG), żeby testy były powtarzalne.
function noise(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296 - 0.5;
  };
}

function series(n, { base = 100, amp = 4, trend = 0, seasonal = [0, 0, 0, 0], seed = 3 } = {}) {
  const rnd = noise(seed);
  return Array.from({ length: n }, (_, i) => base + trend * i + seasonal[i % 4] + amp * rnd());
}

const kpi = (values, extra) => ({ name: 'Test', unit: '', direction: 'up', decimals: 1, values, ...extra });
const codes = (r) => r.findings.map((f) => f.code);

test('classify: granice stref dla obu kierunków', () => {
  const up = { direction: 'up', green: 10, red: 5 };
  assert.equal(Rag.classify(10, up), 'G');
  assert.equal(Rag.classify(9.99, up), 'A');
  assert.equal(Rag.classify(5, up), 'A');
  assert.equal(Rag.classify(4.99, up), 'R');
  const down = { direction: 'down', green: 5, red: 10 };
  assert.equal(Rag.classify(5, down), 'G');
  assert.equal(Rag.classify(10, down), 'A');
  assert.equal(Rag.classify(10.01, down), 'R');
  assert.equal(Rag.classify(null, up), null);
  // green = red: brak strefy bursztynowej
  const flat = { direction: 'up', green: 7, red: 7 };
  assert.equal(Rag.classify(7, flat), 'G');
  assert.equal(Rag.classify(6.9, flat), 'R');
});

test('validate i inferDirection', () => {
  assert.equal(Rag.validate({ direction: 'up', green: 10, red: 5 }), null);
  assert.match(Rag.validate({ direction: 'up', green: 5, red: 10 }), /nie może być wyższy/);
  assert.match(Rag.validate({ direction: 'down', green: 10, red: 5 }), /nie może być niższy/);
  assert.match(Rag.validate({ direction: null, green: 1, red: 0 }), /kierunek/);
  assert.match(Rag.validate({ direction: 'up', green: NaN, red: 0 }), /oba progi/);
  assert.equal(Rag.inferDirection(10, 5), 'up');
  assert.equal(Rag.inferDirection(5, 10), 'down');
  assert.equal(Rag.inferDirection(5, 5), null);
});

test('quantile (typ 7) i dokładny test Fishera', () => {
  assert.equal(Rag.quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(Rag.quantile([1, 2, 3, 4], 0.25), 1.75);
  // wartości referencyjne z R: fisher.test(matrix(c(a,c,b,d),2))$p.value
  assert.ok(Math.abs(Rag.fisherExact(1, 9, 11, 3) - 0.002759) < 1e-5);
  assert.ok(Math.abs(Rag.fisherExact(7, 1, 1, 7) - 130 / 12870) < 1e-9);
  assert.ok(Math.abs(Rag.fisherExact(6, 2, 2, 6) - 0.131935) < 1e-5);
  assert.ok(Math.abs(Rag.fisherExact(2, 2, 2, 2) - 1) < 1e-9);
});

test('zawsze zielony: problem, gdy progi daleko; informacja, gdy blisko', () => {
  const v = series(20);
  const far = Rag.evaluate(kpi(v), START, { direction: 'up', green: 50, red: 40 });
  assert.ok(codes(far).includes('zawsze-zielony'));
  assert.equal(far.verdict, 'zla');

  const near = Rag.evaluate(kpi(v), START, { direction: 'up', green: Math.min(...v), red: Math.min(...v) - 5 });
  assert.ok(near.marginTypical < 3);
  assert.ok(codes(near).includes('zielony-blisko'));
  assert.equal(near.findings.find((f) => f.code === 'zielony-blisko').level, 'info');
  assert.notEqual(near.verdict, 'zla');
});

test('chronicznie czerwony', () => {
  const v = series(20);
  const r = Rag.evaluate(kpi(v), START, { direction: 'up', green: 110, red: 101 });
  assert.ok(r.all.shares.R >= 0.5);
  assert.ok(codes(r).includes('chronicznie-czerwony'));
});

test('migotanie i wąski bursztyn: progi w środku szumu', () => {
  const v = series(24, { amp: 10 });
  const r = Rag.evaluate(kpi(v), START, { direction: 'up', green: 100.3, red: 99.7 });
  assert.ok(codes(r).includes('migotanie'), codes(r).join());
  // wąski bursztyn albo (gdy nic w nim nie wylądowało) bursztyn martwy — diagnozy się wykluczają
  assert.ok(codes(r).includes('waski-bursztyn') || codes(r).includes('brak-bursztynu'), codes(r).join());
  assert.ok(r.amberRatio < 0.5);
  assert.equal(r.verdict, 'zla');
});

test('przeskok w czerwony w kwartale anomalii nie świadczy o martwym bursztynie', () => {
  const v = series(20, { amp: 2 });
  v[12] = 60; // szok
  const r = Rag.evaluate(kpi(v), START, { direction: 'up', green: 95, red: 90 });
  assert.equal(r.detection.points[12].severity, 'anomalia');
  assert.equal(r.statuses[12], 'R');
  assert.equal(r.all.counts.A, 0);
  assert.equal(r.redNonAnomaly, 0);
  assert.ok(!codes(r).includes('brak-bursztynu'));
  assert.ok(!codes(r).includes('waski-bursztyn'));
});

test('brak bursztynu przy zwykłych spadkach w czerwony', () => {
  const v = series(20, { amp: 10 });
  const r = Rag.evaluate(kpi(v), START, { direction: 'up', green: 98, red: 98 });
  assert.equal(r.all.counts.A, 0);
  assert.ok(r.all.counts.R > 0 && r.all.counts.G > 0);
  assert.ok(codes(r).includes('brak-bursztynu'));
});

test('dryf: statyczne progi przy trendzie', () => {
  const v = series(24, { trend: 2, amp: 2 });
  const r = Rag.evaluate(kpi(v), START, { direction: 'up', green: 120, red: 110 });
  assert.ok(r.drift.p < 0.05);
  assert.ok(codes(r).includes('dryf'));
  // okno ostatnich 8 kwartałów: za krótkie na test dryfu
  const w = Rag.evaluate(kpi(v), START, { direction: 'up', green: 120, red: 110 }, { window: 8 });
  assert.equal(w.n, 8);
  assert.equal(w.drift, null);
});

test('sezonowość statusu', () => {
  const v = series(24, { seasonal: [-15, 0, 0, 0], amp: 2 });
  const r = Rag.evaluate(kpi(v), START, { direction: 'up', green: 95, red: 90 });
  assert.equal(r.season.worst.quarter, 1);
  assert.ok(codes(r).includes('sezonowosc'), codes(r).join());
});

test('przeoczona niekorzystna anomalia', () => {
  const v = series(20, { amp: 2 });
  v[10] = 80;
  const r = Rag.evaluate(kpi(v), START, { direction: 'up', green: 70, red: 60 });
  assert.deepEqual(r.missed, [10]);
  assert.ok(codes(r).includes('przeoczone-anomalie'));
  // korzystna anomalia (w górę) nie jest przeoczeniem
  const up = series(20, { amp: 2 });
  up[10] = 130;
  assert.deepEqual(Rag.evaluate(kpi(up), START, { direction: 'up', green: 70, red: 60 }).missed, []);
});

test('sugestia kwantylowa odtwarza rozkład docelowy', () => {
  const v = Array.from({ length: 20 }, (_, i) => i + 1);
  const up = Rag.suggest(v, 'up', { target: { G: 0.7, A: 0.2, R: 0.1 }, decimals: 2 });
  assert.deepEqual([up.shares.G, up.shares.A, up.shares.R], [0.7, 0.2, 0.1]);
  const down = Rag.suggest(v, 'down', { target: { G: 0.7, A: 0.2, R: 0.1 }, decimals: 2 });
  assert.ok(down.green < down.red);
  assert.deepEqual([down.shares.G, down.shares.A, down.shares.R], [0.7, 0.2, 0.1]);
  assert.equal(Rag.suggest(v.slice(0, 5), 'up', {}), null);
  assert.equal(Rag.suggest(v, null, {}), null);
});

test('sugestia: bursztyn co najmniej 1σ także po zaokrągleniu', () => {
  const v = Array.from({ length: 12 }, (_, i) => 42 + (i % 2));
  const s = Rag.suggest(v, 'up', { decimals: 0, sigma: 1.8 });
  assert.ok(s.widened);
  assert.ok(s.green - s.red >= 1.8, `${s.green} - ${s.red}`);
  assert.ok(Number.isInteger(s.green) && Number.isInteger(s.red));
});

test('sugestia metodą szumu i jej własna ocena', () => {
  const v = series(24, { amp: 6 });
  const r = Rag.evaluate(kpi(v), START, { direction: 'up', green: 100.5, red: 99.5 }, { method: 'szum' });
  const sg = r.suggestion;
  assert.equal(sg.method, 'szum');
  assert.ok(sg.green - sg.red >= r.sigma * 0.99);
  assert.ok(['dobra', 'korekta', 'zla'].includes(sg.verdict));
  assert.ok(Array.isArray(sg.findings));
  // bez progów: ocena „brak”, ale sugestia jest
  const none = Rag.evaluate(kpi(v), START, { direction: 'up', green: NaN, red: NaN });
  assert.equal(none.valid, false);
  assert.equal(none.verdict, 'brak');
  assert.ok(none.suggestion);
});

test('za mało danych', () => {
  const r = Rag.evaluate(kpi([1, 2, 3, 4, 5]), START, { direction: 'up', green: 3, red: 2 });
  assert.equal(r.verdict, 'brak');
  assert.ok(codes(r).includes('malo-danych'));
});

test('parseCsv czyta opcjonalne kolumny progów (najnowsze wartości)', () => {
  const csv = 'wskaznik;kwartal;wartosc;prog_zielony;prog_czerwony\n'
    + 'A;2024-Q1;10;8;6\n'
    + 'A;2024-Q2;11;9;7\n'
    + 'B;2024-Q1;5;;\n';
  const d = KpiData.parseCsv(csv);
  const a = d.kpis.find((k) => k.name === 'A');
  assert.deepEqual(a.thresholds, {
    green: 9, red: 7, varied: true,
    history: [{ fromQ: 2024 * 4, green: 8, red: 6 }, { fromQ: 2024 * 4 + 1, green: 9, red: 7 }],
  });
  assert.equal(d.kpis.find((k) => k.name === 'B').thresholds, undefined);
});

test('parseThresholdsCsv: przecinek dziesiętny, kierunek z danych lub z progów', () => {
  const { map, errors } = Rag.parseThresholdsCsv(
    'Wskaźnik;Kierunek;Próg zielony;Próg czerwony\nNPS;wyżej;43;42\nCAC;;300;350\nRotacja;niżej;3,0;3,2\nZły;;x;1\n', KpiData);
  assert.deepEqual(map.get('NPS'), { direction: 'up', green: 43, red: 42 });
  assert.deepEqual(map.get('CAC'), { direction: 'down', green: 300, red: 350 });
  assert.deepEqual(map.get('Rotacja'), { direction: 'down', green: 3, red: 3.2 });
  assert.equal(errors.length, 1);
  assert.match(Rag.parseThresholdsCsv('a;b\n1;2', KpiData).errors[0], /wymaga kolumn/);
});

// ---------- trend i ścieżka ----------

test('Mann–Kendall i Theil–Sen', () => {
  const up = Rag.mannKendall([1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(up.S, 28);
  assert.ok(up.p < 0.001);
  const flat = Rag.mannKendall([5, 5, 5, 5, 5, 5]);
  assert.equal(flat.p, 1);
  // n = 8, S = 28: var = 8·7·21/18, z = 27/√var = 3,3404, p = erfc(z/√2) = 0,00083663
  assert.ok(Math.abs(up.p - 0.00083663) < 1e-6, String(up.p));
  // jeden punkt odstający na pięć nie zmienia nachylenia (mediana 10 nachyleń par)
  const ts = Rag.theilSen([[0, 1], [1, 3], [2, 5], [3, 7], [4, 100]]);
  assert.equal(ts.slope, 2);
});

test('quartersUntil: 0, gdy linia trendu już przekroczyła próg', () => {
  const tr = { slope: -2, level: 29 };
  assert.equal(Rag.quartersUntil(tr, 25), 2);
  assert.equal(Rag.quartersUntil(tr, 15), 7);
  assert.equal(Rag.quartersUntil(tr, 30), 0);
  assert.equal(Rag.quartersUntil({ slope: 0, level: 29 }, 25), null);
});

// Rezygnacja kart 15M: 3,5 roku płasko ~44–45%, potem spadek do 29% (mniej = lepiej, czerwony > 25, zielony ≤ 15).
const CHURN = [43.8, 44.6, 44.1, 45.2, 44.3, 43.5, 44.9, 45.6, 44.0, 44.8, 45.3, 44.4, 45.1, 44.7,
  45.0, 42.6, 40.1, 38.0, 35.6, 33.8, 32.0, 30.4, 29.0];
const START21 = 2021 * 4;
const churn = { name: 'Rezygnacja kart 15M', unit: '%', direction: 'down', decimals: 1, values: CHURN };
const churnThr = { direction: 'down', green: 15, red: 25 };

test('poprawa w czerwonym zamiast „zawsze czerwony”, z prognozą z bieżącego tempa', () => {
  const r = Rag.evaluate(churn, START21, churnThr, { method: 'szum' });
  assert.equal(r.all.shares.R, 1);
  assert.ok(r.trend.relevant && r.trend.favourable);
  assert.ok(codes(r).includes('poprawa-w-czerwonym'));
  assert.ok(!codes(r).includes('zawsze-czerwony'));
  assert.equal(r.verdict, 'korekta');
  // tempo z ostatnich 8 kw., nie z prostej przez całą historię (ta dałaby ~−0,5 i prognozę na lata 30.)
  assert.ok(r.trend.slope < -1.5 && r.trend.slope > -2.5, String(r.trend.slope));
  assert.ok(r.trend.windowSlope > -1, String(r.trend.windowSlope));
  assert.equal(r.etaAmber, 2);
  assert.equal(r.etaGreen, 7);
  // sugestia luzująca próg czerwony pod obecny wynik jest blokowana
  assert.ok(r.suggestion.red > churnThr.red);
  assert.match(r.suggestion.blocked, /trend/);
});

test('trend istotny statystycznie, ale znikomy wobec szumu, nie zdejmuje „chronicznie czerwony”', () => {
  const v = series(24, { base: 3.3, amp: 0.3, trend: -0.004, seed: 7 });
  const r = Rag.evaluate(kpi(v, { direction: 'down' }), START, { direction: 'down', green: 3.0, red: 3.1 });
  assert.equal(r.trend.relevant, false);
  assert.ok(codes(r).includes('chronicznie-czerwony') || codes(r).includes('zawsze-czerwony'), codes(r).join());
  assert.ok(!codes(r).includes('poprawa-w-czerwonym'));
});

test('pogorszenie w zielonym', () => {
  const v = series(20, { base: 100, amp: 1, trend: -1 });
  const r = Rag.evaluate(kpi(v), START, { direction: 'up', green: 60, red: 50 });
  assert.equal(r.all.shares.G, 1);
  assert.ok(codes(r).includes('pogorszenie-w-zielonym'), codes(r).join());
  assert.ok(r.etaWorse > 0);
});

test('ścieżka dojścia do celu: statusy, tempo potrzebne i prognoza', () => {
  const path = { startQ: 2024 * 4 + 2, target: 15, targetQ: 2027 * 4 + 3, tolerance: 1 };
  const r = Rag.evaluate(churn, START21, churnThr, { path });
  const p = r.path;
  assert.ok(p.valid);
  assert.equal(p.startValue, 45.0);
  // przed startem ścieżki brak oceny
  assert.equal(p.statuses[13], null);
  assert.equal(p.statuses[14], 'G');
  // 2026-Q3: ścieżka 45 − 30·8/13 ≈ 26,54; wynik 29,0 → gorzej o ≈ 2,46 (> 1σ) → czerwony
  assert.ok(Math.abs(p.last.path - (45 - 30 * 8 / 13)) < 1e-9);
  assert.equal(p.last.status, 'R');
  assert.ok(Math.abs(p.projection.requiredSlope - (15 - 29) / 5) < 1e-9);
  assert.equal(p.projection.onTrack, false);
  assert.equal(p.projection.reachQ, 2028 * 4 + 1);
  // dłuższy termin: w zasięgu
  const later = Rag.evaluate(churn, START21, churnThr, { path: { ...path, targetQ: 2028 * 4 + 1 } }).path;
  assert.equal(later.projection.onTrack, true);
  // błędy
  assert.match(Rag.evaluate(churn, START21, churnThr, { path: { ...path, targetQ: path.startQ } }).path.error, /później/);
  assert.match(Rag.evaluate(churn, START21, churnThr, { path: { ...path, target: NaN } }).path.error, /celu/);
});

test('ścieżka: kierunek „więcej = lepiej” i trend w złą stronę', () => {
  const v = series(16, { base: 50, amp: 0.5, trend: -0.5 });
  const r = Rag.evaluate(kpi(v), START, { direction: 'up', green: 60, red: 55 },
    { path: { startQ: START + 8, target: 60, targetQ: START + 20 } });
  assert.ok(r.path.valid);
  assert.equal(r.path.last.status, 'R');
  assert.equal(r.path.projection.reachQ, null);
  assert.equal(r.path.projection.onTrack, false);
});

test('parseThresholdsCsv: kolumny ścieżki', () => {
  const { map, errors } = Rag.parseThresholdsCsv(
    'wskaznik;kierunek;prog_zielony;prog_czerwony;cel;termin_celu;start_sciezki;tolerancja_sigma\n'
    + 'Churn;niżej;15;25;15;2027-Q4;2024-Q3;1,5\n'
    + 'Bez;niżej;15;25;;;;\n'
    + 'Zła;niżej;15;25;15;;;\n', KpiData);
  assert.deepEqual(map.get('Churn').path, { target: 15, targetQ: 2027 * 4 + 3, startQ: 2024 * 4 + 2, tolerance: 1.5 });
  assert.equal(map.get('Bez').path, undefined);
  assert.equal(map.get('Zła').path, undefined);
  assert.equal(errors.length, 1);
});

// ---------- reguły zmiany koloru, długi bursztyn, progi sezonowe i historyczne ----------

const thrAtFixed = () => ({ direction: 'up', green: 10, red: 5 });

test('potwierdzenie: zmiana po 2 kwartałach w tę samą stronę, ostrożniejszy kolor, bez utknięcia', () => {
  const raw = ['G', 'R', 'G', 'R', 'R', 'G', 'A', 'G', 'A'];
  const vals = raw.map(() => 1);
  const out = Rag.applyRule('potwierdzenie', vals, raw, thrAtFixed, 1, 'up', () => false);
  // pojedynczy R nie przełącza; R,R → R; G,A (oba lepsze od R) → A (gorszy z nich); dalej A/G bez dwóch G z rzędu → A
  assert.deepEqual(out, ['G', 'G', 'G', 'G', 'R', 'R', 'A', 'A', 'A']);
  // anomalia pogarsza od razu
  const anom = Rag.applyRule('potwierdzenie', vals, ['G', 'R', 'G'], thrAtFixed, 1, 'up', (i) => i === 1);
  assert.deepEqual(anom, ['G', 'R', 'R']);
});

test('histereza: pogorszenie od razu, poprawa dopiero 0,5σ za progiem', () => {
  const thr = { direction: 'up', green: 10, red: 5 };
  const vals = [12, 4, 5.2, 5.6, 10.2, 10.6];
  const raw = vals.map((v) => Rag.classify(v, thr));
  assert.deepEqual(raw, ['G', 'R', 'A', 'A', 'G', 'G']);
  const out = Rag.applyRule('histereza', vals, raw, () => thr, 1, 'up', () => false);
  // σ = 1, h = 0,5: 5,2 < 5,5 → zostaje R; 5,6 → A; 10,2 < 10,5 → zostaje A; 10,6 → G
  assert.deepEqual(out, ['G', 'R', 'R', 'A', 'A', 'G']);
});

test('reguła w evaluate: mniej zmian, liczniki opóźnień', () => {
  const v = series(24, { amp: 10 });
  const r = Rag.evaluate(kpi(v), START, { direction: 'up', green: 101, red: 97 }, { rule: 'potwierdzenie' });
  assert.ok(r.ruled.changes < r.changes, `${r.ruled.changes} vs ${r.changes}`);
  assert.ok(r.ruled.later + r.ruled.longer > 0);
  assert.equal(Rag.evaluate(kpi(v), START, { direction: 'up', green: 101, red: 97 }).ruled, null);
});

test('długi bursztyn', () => {
  const v = series(16, { amp: 1 });
  for (const i of [9, 10, 11, 12]) v[i] = 92;
  const r = Rag.evaluate(kpi(v), START, { direction: 'up', green: 95, red: 90 });
  assert.equal(r.amberRun.len, 4);
  assert.ok(codes(r).includes('dlugi-bursztyn'));
});

test('progi sezonowe: indeks sezonowy przesuwa progi w kwartale', () => {
  const v = series(24, { seasonal: [-15, 0, 0, 0], amp: 2 });
  const plain = Rag.evaluate(kpi(v), START, { direction: 'up', green: 95, red: 90 });
  const seas = Rag.evaluate(kpi(v), START, { direction: 'up', green: 95, red: 90, seasonal: true });
  assert.ok(codes(plain).includes('sezonowosc'));
  assert.ok(!codes(seas).includes('sezonowosc'), codes(seas).join());
  // w Q1 progi niższe niż w pozostałych kwartałach
  assert.ok(seas.thresholdsByIndex[0].green < seas.thresholdsByIndex[1].green);
  assert.equal(seas.seasonalThresholds, true);
});

test('historia progów: kolor według progów z tamtego czasu i artefakt zmiany progów', () => {
  const v = Array.from({ length: 16 }, () => 100);
  const thr = { direction: 'up', green: 105, red: 95, history: [{ fromQ: START, green: 95, red: 90 }, { fromQ: START + 8, green: 105, red: 95 }] };
  const t = Rag.thresholdsAt(thr, 3, START, null, true);
  assert.equal(t.green, 95);
  assert.equal(Rag.thresholdsAt(thr, 10, START, null, true).green, 105);
  const r = Rag.evaluate(kpi(v.map((x, i) => x + (i % 2) * 0.1)), START, thr);
  assert.equal(r.history.statuses[7], 'G');
  assert.equal(r.history.statuses[8], 'A');
  assert.ok(codes(r).includes('zmiana-progow'));
});

test('parseThresholdsCsv: od_kwartalu i progi_sezonowe', () => {
  const { map, errors } = Rag.parseThresholdsCsv(
    'wskaznik;kierunek;prog_zielony;prog_czerwony;od_kwartalu;progi_sezonowe\n'
    + 'A;wyżej;2600;2400;2024-Q1;tak\n'
    + 'A;wyżej;2400;2200;2021-Q1;\n'
    + 'B;niżej;10;20;;\n'
    + 'B;niżej;11;21;;\n', KpiData);
  const a = map.get('A');
  assert.equal(a.green, 2600);
  assert.equal(a.seasonal, true);
  assert.deepEqual(a.history, [{ fromQ: 2021 * 4, green: 2400, red: 2200 }, { fromQ: 2024 * 4, green: 2600, red: 2400 }]);
  assert.equal(map.get('B').green, 11);
  assert.equal(map.get('B').history, undefined);
  assert.equal(errors.length, 1);
});
