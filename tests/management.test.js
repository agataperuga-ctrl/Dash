const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCsv } = require('../js/data.js');
const KpiData = require('../js/data.js');
const Rag = require('../js/rag.js');
const M = require('../js/management.js');

global.window = {};
require('../js/sample-data.js');
const data = parseCsv(window.SAMPLE_CSV);
const thr = Rag.parseThresholdsCsv(window.SAMPLE_RAG_CSV, KpiData).map;

test('raport za ostatni kwartał: wyjątki, kolejność, zielone zwinięte', () => {
  const rep = M.buildReport(data, thr, data.end, {});
  assert.equal(rep.rule, 'potwierdzenie');
  assert.equal(rep.rows.length, data.kpis.length);
  const exc = rep.rows.filter((r) => r.exception).map((r) => r.name);
  assert.deepEqual(exc, ['Rezygnacja kart 15M', 'Nowi klienci', 'Rotacja pracowników']);
  // czerwone przed bursztynowymi, zielone na końcu
  const order = rep.rows.map((r) => r.status).join('');
  assert.match(order, /^R+A*G+$/);
  const churn = rep.rows.find((r) => r.name === 'Rezygnacja kart 15M');
  assert.equal(churn.trend, 'poprawa');
  assert.equal(churn.path, 'R');
  assert.ok(churn.suggestDecision);
  const nk = rep.rows.find((r) => r.name === 'Nowi klienci');
  assert.ok(nk.flags.includes('anomalia'));
  assert.match(nk.parts[0], /Nietypowe pogorszenie/);
  const sales = rep.rows.find((r) => r.name === 'Sprzedaż poza rynkiem docelowym');
  assert.ok(sales.flags.includes('baza −38%'));
  assert.equal(sales.exception, false);
  assert.deepEqual(sales.counts, { num: 52, den: 1240, unit: 'transakcji' });
});

test('kwartał z przeszłości: dane obcięte do tego kwartału', () => {
  const q = data.end - 4;
  const rep = M.buildReport(data, thr, q, {});
  for (const r of rep.rows) assert.equal(r.kpi.values.length, q - data.start + 1);
  assert.equal(rep.anomalies, 0);
});

test('nagłówek: poprawa, pogorszenie, decyzje — bez podwójnej interpunkcji', () => {
  const rep = M.buildReport(data, thr, data.end, {});
  const h = M.headline(rep, [{ name: 'A', text: 'czy nowy termin?' }, { name: 'B', text: 'audyt.' }]);
  assert.match(h, /^Poprawa: .*Pogorszenie: Nowi klienci\. Decyzje: A — czy nowy termin\?; B — audyt\.$/);
  assert.match(M.headline({ improved: [], worsened: [] }, []), /Bez istotnej poprawy\. Bez istotnego pogorszenia\. Bez decyzji do podjęcia\./);
});
