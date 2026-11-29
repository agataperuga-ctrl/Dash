const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/controls.js');

const THR = { green: 93, red: 90, confidence: 0.95 };

function csv(rows) {
  return 'produkt;kwartal;srednia;liczba_kontroli;odchylenie;wolumen_rozmow\n' + rows.map((r) => r.join(';')).join('\n');
}

// 3 produkty × 8 kwartałów, stała jakość; nadpisania przez `patch(name, t) -> {mean, n}`.
function dataset(patch) {
  const prods = [['Duży', 95.5, 220, 7, 60000], ['Średni', 94.5, 100, 9, 25000], ['Mały', 94.5, 30, 11, 8000]];
  const rows = [];
  for (const [name, mean, n, sd, vol] of prods) {
    for (let t = 0; t < 8; t++) {
      const p = (patch && patch(name, t)) || {};
      rows.push([name, `${2024 + Math.floor(t / 4)}-Q${(t % 4) + 1}`, String(p.mean ?? mean).replace('.', ','), p.n ?? n, sd, p.vol ?? vol]);
    }
  }
  return C.parseControlsCsv(csv(rows));
}

test('parseControlsCsv: format zagregowany', () => {
  const d = dataset();
  assert.equal(d.mode, 'zagregowane');
  assert.equal(d.products.length, 3);
  assert.equal(d.start, 2024 * 4);
  assert.deepEqual(d.products[0].obs[0], { mean: 95.5, n: 220, sd: 7, volume: 60000 });
});

test('parseControlsCsv: pojedyncze kontrole → średnia, n, odchylenie', () => {
  const d = C.parseControlsCsv('produkt;kwartal;wynik;wolumen_rozmow\nA;2025-Q1;90;1000\nA;2025-Q1;100;\nA;2025-Q1;95;\nB;2025-Q1;80;500\n');
  assert.equal(d.mode, 'pojedyncze');
  const a = d.products.find((p) => p.name === 'A').obs[0];
  assert.equal(a.n, 3);
  assert.equal(a.mean, 95);
  assert.equal(a.sd, 5);
  assert.equal(a.volume, 1000);
});

test('parseControlsCsv: skala 0–1 i błędy', () => {
  const d = C.parseControlsCsv('produkt;kwartal;srednia;liczba_kontroli\nA;2025-Q1;0,95;10\nA;2025-Q2;0,9;0\nA;xx;0,9;10\n');
  assert.equal(d.products[0].obs[0].mean, 95);
  assert.equal(d.notes.length, 1);
  assert.equal(d.errors.length, 2);
  assert.match(C.parseControlsCsv('a;b\n1;2').errors[0], /Brak wymaganych kolumn/);
});

test('kolor z próbą: spadek w granicach błędu nie jest czerwony, pewny spadek jest', () => {
  // Mały: n = 30, sd = 11 → SE ≈ 2,0; 89 < 90, ale górna granica ≈ 92,9 → bursztyn „?”
  // Mały, n = 200: SE ≈ 0,78; 86 → górna granica ≈ 87,5 → czerwony
  const d = dataset((name, t) => (name === 'Mały' && t === 3 ? { mean: 89 } : name === 'Mały' && t === 6 ? { mean: 86, n: 200 } : null));
  const r = C.analyse(d, THR);
  const q3 = r.products[2].quarters[3];
  assert.equal(q3.naive, 'R');
  assert.equal(q3.aware, 'A');
  assert.equal(q3.uncertain, true);
  assert.ok(Math.abs(q3.se - 11 / Math.sqrt(30)) < 1e-9);
  const q6 = r.products[2].quarters[6];
  assert.equal(q6.naive, 'R');
  assert.equal(q6.aware, 'R');
  assert.equal(q6.uncertain, false);
  assert.ok(r.findings.some((f) => f.code === 'kolor-z-proby'));
});

test('ukryty problem: produkt pewnie czerwony przy zielonym wyniku łącznym; reguły statusu', () => {
  // n = 40: wynik ważony kontrolami (93,5) i wolumenem (93,9) zielony, produkt pewnie czerwony (górna granica ≈ 83,4)
  const d = dataset((name, t) => (name === 'Mały' && t === 7 ? { mean: 80, n: 40 } : null));
  const r = C.analyse(d, THR);
  const a = r.aggregate[7];
  assert.equal(a.report.obecnie, 'G');
  assert.equal(a.report.lacznie, 'G');
  assert.equal(a.report.najgorszy, 'R');
  assert.equal(a.report.lagodny, 'A');
  assert.ok(r.findings.some((f) => f.code === 'ukryty-problem' && f.level === 'problem'));
});

test('ważenie: wolumen vs liczba kontroli', () => {
  const d = dataset((name, t) => (name === 'Mały' && t >= 4 ? { mean: 85, n: 300 } : null));
  const r = C.analyse(d, THR);
  const a = r.aggregate[5];
  // ręcznie: wolumen 60/25/8 tys., kontrole 220/100/300
  const vol = (60000 * 95.5 + 25000 * 94.5 + 8000 * 85) / 93000;
  const smp = (220 * 95.5 + 100 * 94.5 + 300 * 85) / 620;
  assert.ok(Math.abs(a.byVolume - vol) < 1e-9);
  assert.ok(Math.abs(a.bySample - smp) < 1e-9);
  assert.ok(r.findings.some((f) => f.code === 'wazenie'));
  // bez wolumenów: wynik łączny = ważony kontrolami
  const noVol = C.parseControlsCsv('produkt;kwartal;srednia;liczba_kontroli\nA;2025-Q1;95;100\nB;2025-Q1;85;100\n');
  const r2 = C.analyse(noVol, THR);
  assert.equal(r2.hasVolume, false);
  assert.equal(r2.aggregate[0].primary, 90);
});

test('ślepota wyniku łącznego na mały produkt', () => {
  const r = C.analyse(dataset(), THR);
  const small = r.products[2];
  // udział ≈ 8/93; spadek z 94,5 do 90 obniża łączny o ≈ 0,39 < (≈95,1 − 93)
  assert.equal(small.blind, true);
  assert.ok(small.dropToAmber > 20);
  assert.equal(r.products[0].blind, false);
});

test('wymagana próba: (σ/w)² i (2σ/w)², ocena na ostatnich kwartałach', () => {
  assert.equal(C.requiredN(11, 3, 1), 14);
  assert.equal(C.requiredN(11, 3, 2), 54);
  const r = C.analyse(dataset(), THR);
  const small = r.products[2];
  assert.equal(small.recentN, 30);
  assert.ok(r.findings.some((f) => f.code === 'mala-proba' && f.title.includes('Mały')));
  // zwiększona próba w ostatnich kwartałach usuwa uwagę
  const big = C.analyse(dataset((name, t) => (name === 'Mały' && t >= 4 ? { n: 80 } : null)), THR);
  assert.ok(!big.findings.some((f) => f.code === 'mala-proba' && f.title.includes('Mały')));
});

test('odchylenie szacowane z wahań, gdy brak kolumny', () => {
  // n = 100, średnie ±1 wokół 95 → n·(x − m)² = 100 → σ² ≈ 100 / 0,4549
  const rows = ['produkt;kwartal;srednia;liczba_kontroli'];
  [94, 96, 94, 96, 95, 94, 96, 95].forEach((m, t) => rows.push(`A;${2024 + Math.floor(t / 4)}-Q${(t % 4) + 1};${m};100`));
  const d = C.parseControlsCsv(rows.join('\n'));
  const sd = C.productSd(d.products[0].obs);
  assert.equal(sd.estimated, true);
  assert.ok(Math.abs(sd.sd - Math.sqrt(100 / 0.4549)) < 1e-9);
});

test('walidacja progów', () => {
  assert.equal(C.analyse(dataset(), { green: 90, red: 93 }).valid, false);
  assert.equal(C.analyse(dataset(), { green: NaN, red: 90 }).valid, false);
});
