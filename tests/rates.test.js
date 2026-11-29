const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/rates.js');
const { parseCsv } = require('../js/data.js');
const Rag = require('../js/rag.js');

test('przedział Wilsona: wartości referencyjne i skrajne przypadki', () => {
  // 52/1240: referencja (statsmodels proportion_confint, method="wilson") ≈ 3,21–5,46%
  const [lo, hi] = R.wilson(52, 1240);
  assert.ok(Math.abs(lo - 3.211) < 0.01 && Math.abs(hi - 5.463) < 0.01, `${lo} ${hi}`);
  const [l0, h0] = R.wilson(0, 50);
  assert.equal(l0, 0);
  assert.ok(h0 > 5 && h0 < 8);
  assert.deepEqual(R.wilson(1, 0).map(Number.isNaN), [true, true]);
});

test('błąd z bazy i potrzebna baza', () => {
  assert.ok(Math.abs(R.se(4, 100) - 1.9596) < 1e-3);
  assert.ok(Math.abs(R.se(4, 10000) - 0.19596) < 1e-4);
  // 4%, strefa 1 p.p.: (0,04·0,96)/0,01² = 384; zalecana ×4
  assert.equal(R.requiredBase(4, 1, 1), 384);
  assert.equal(R.requiredBase(4, 1, 2), 1536);
});

test('rozkład zmiany na licznik i bazę sumuje się do całej zmiany', () => {
  const d = R.decompose(62, 2000, 52, 1240);
  assert.ok(Math.abs(d.fromNum + d.fromDen - d.total) < 1e-12);
  assert.ok(Math.abs(d.total - (100 * 52 / 1240 - 100 * 62 / 2000)) < 1e-12);
  assert.ok(d.fromDen > 0 && d.fromNum < 0);
  assert.ok(Math.abs(d.denChange + 0.38) < 1e-12);
  assert.ok(d.test.p > 0.05 && d.test.p < 0.2, String(d.test.p));
  // ta sama baza: cała zmiana z licznika
  const same = R.decompose(10, 1000, 20, 1000);
  assert.ok(Math.abs(same.fromDen) < 1e-12);
  assert.ok(Math.abs(same.fromNum - 1) < 1e-12);
});

test('test dwóch odsetków: duża baza — istotne, mała — nie', () => {
  assert.ok(R.twoProportion(300, 10000, 400, 10000).p < 0.001);
  assert.ok(R.twoProportion(3, 100, 4, 100).p > 0.5);
});

test('parseCsv: licznik i mianownik zamiast wartości, walidacja', () => {
  const d = parseCsv('wskaznik;kierunek;kwartal;licznik;mianownik;jednostka_mianownika\nX;niżej;2025-Q1;52;1240;transakcji\nX;niżej;2025-Q2;5;0;\nX;niżej;2025-Q3;7;5;\n');
  const x = d.kpis[0];
  assert.equal(x.unit, '%');
  assert.ok(Math.abs(x.values[0] - 100 * 52 / 1240) < 1e-12);
  assert.equal(x.counts.denUnit, 'transakcji');
  // odrzucone wiersze nie tworzą kwartałów
  assert.deepEqual(x.counts.den, [1240]);
  assert.equal(d.errors.length, 2);
});

test('RAG z bazą: kolor gorszy tylko przy pewnym przekroczeniu; potrzebna baza', () => {
  // 12 kwartałów ~3,5% przy 2000, jeden mały kwartał 5,5% przy 200 (w błędzie) i jeden 6,5% przy 4000 (pewnie > 5%;
  // 5,5% przy 4000 nie wystarczy: przedział 4,8–6,3%)
  const num = [];
  const den = [];
  for (let i = 0; i < 12; i++) { den.push(2000); num.push(70 + (i % 3) - 1); }
  den[5] = 200; num[5] = 11;
  den[9] = 4000; num[9] = 260;
  const values = num.map((k, i) => (100 * k) / den[i]);
  const kpi = { name: 'X', unit: '%', direction: 'down', decimals: 1, values, counts: { num, den, valNum: [], valDen: [], denUnit: 'transakcji' } };
  const r = Rag.evaluate(kpi, 2024 * 4, { direction: 'down', green: 4, red: 5 });
  assert.equal(r.statuses[5], 'R');
  assert.equal(r.rate.aware[5], 'G');
  assert.equal(r.rate.uncertain[5], true);
  assert.equal(r.statuses[9], 'R');
  assert.equal(r.rate.aware[9], 'R');
  assert.ok(r.findings.some((f) => f.code === 'kolor-z-proby'));
});
