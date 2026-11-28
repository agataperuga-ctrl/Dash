const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../prosument/js/prosument.js');

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

function base(system, { imp = 300, exp = 250, zones = 1 } = {}) {
  const months = P.emptyInput(zones);
  months.forEach((m) => { m.cur.imp.fill(imp); m.cur.exp.fill(exp); });
  return {
    system,
    startMonth: '2026-03',
    prices: {
      zones: Array.from({ length: zones }, (_, i) => ({ name: `S${i + 1}`, energy: 0.5, distVar: 0.3 })),
      quality: 0.1, oze: 0, cogeneration: 0,
      fixed: { trade: 10, networkFixed: 5, transition: 0, subscription: 5, capacity: 0 },
      vatPct: 23,
    },
    netMetering: { coef: 0.8, carryKWh: [] },
    netBilling: { coef: 1, startDeposit: 0, depositCovers: 'brutto', defaultPrice: null },
    forecast: { consumptionChangePct: 0, productionChangePct: 0 },
    months,
    paymentsGross: 0,
  };
}

test('okres rozliczeniowy przechodzi przez koniec roku', () => {
  const m = P.periodMonths('2026-03');
  assert.equal(m.length, 12);
  assert.equal(m[0].key, '2026-03');
  assert.equal(m[11].key, '2027-02');
  assert.equal(P.periodMonths('2026-13'), null);
});

test('net-metering: opust 0,8, płatna tylko energia ponad opust', () => {
  const inp = base('net-metering');
  inp.paymentsGross = 1500;
  const r = P.calculate(inp);
  assert.ok(r.ok, r.errors);
  const z = r.zones[0];
  close(z.imp, 3600); close(z.credit, 2400); close(z.paid, 1200); close(z.carryOut, 0);
  close(r.totals.energyNet, 600);   // 1200 × 0,5
  close(r.totals.distVarNet, 480);  // 1200 × (0,3 + 0,1)
  close(r.totals.fixedNet, 240);    // 20 zł × 12
  close(r.totals.totalGross, 1320 * 1.23);
  close(r.totals.balance, 1623.6 - 1500); // dopłata
  assert.equal(r.readMonths, 12);
});

test('net-metering: najpierw nadwyżka z poprzedniego okresu, reszta przechodzi dalej', () => {
  const inp = base('net-metering', { imp: 100 });
  inp.netMetering.carryKWh = [500];
  const r = P.calculate(inp);
  const z = r.zones[0];
  close(z.covered, 1200); close(z.paid, 0);
  close(z.carryOut, 2400 - 700);
  close(r.netMetering.unusedOldCarryKWh, 0);
  close(r.totals.totalGross, 240 * 1.23); // tylko opłaty stałe
});

test('net-metering: niewykorzystana stara nadwyżka jest raportowana', () => {
  const inp = base('net-metering', { imp: 100 });
  inp.netMetering.carryKWh = [2000];
  const r = P.calculate(inp);
  close(r.netMetering.unusedOldCarryKWh, 800);
  close(r.zones[0].carryOut, 2400); // nowy opust nietknięty
  assert.ok(r.warnings.some((w) => /przepada/.test(w)));
});

test('net-metering: strefy G12 bilansowane osobno', () => {
  const inp = base('net-metering', { zones: 2 });
  inp.months.forEach((m) => { m.cur.imp = [100, 0]; m.cur.exp = [0, 100]; });
  const r = P.calculate(inp);
  close(r.zones[0].paid, 1200);
  close(r.zones[1].carryOut, 960);
});

test('net-billing: depozyt pokrywa energię czynną brutto, dystrybucja płatna w całości', () => {
  const inp = base('net-billing');
  inp.netBilling.defaultPrice = 400; // zł/MWh
  inp.netBilling.startDeposit = 100;
  const r = P.calculate(inp);
  close(r.totals.energyNet, 1800);
  close(r.totals.distVarNet, 1440);
  close(r.totals.totalGross, 3480 * 1.23);
  close(r.netBilling.credited, 1200); // 250 kWh × 0,40 zł × 12
  close(r.netBilling.used, 1300);
  close(r.totals.payable, 3480 * 1.23 - 1300);
  close(r.netBilling.balanceAfter, 0);
});

test('net-billing: depozyt na netto, nadwyżka przechodzi na kolejny okres', () => {
  const inp = base('net-billing');
  inp.netBilling.defaultPrice = 1000;
  inp.netBilling.depositCovers = 'netto';
  const r = P.calculate(inp);
  close(r.netBilling.used, 1800);
  close(r.netBilling.balanceAfter, 1200);
  close(r.totals.payable, 3480 * 1.23 - 1800);
});

test('net-billing: kwota depozytu z konta ma pierwszeństwo, współczynnik 1,23', () => {
  const inp = base('net-billing');
  inp.netBilling.coef = 1.23;
  inp.months.forEach((m) => { m.price = 400; });
  inp.months[0].deposit = 50;
  const r = P.calculate(inp);
  assert.equal(r.months[0].depositSource, 'konto');
  close(r.months[1].deposit, 250 * 0.4 * 1.23);
  close(r.netBilling.credited, 50 + 11 * 123);
});

test('prognoza z roku poprzedniego ze zmianą %, braki ostrzegają', () => {
  const inp = base('net-metering');
  inp.forecast.consumptionChangePct = 10;
  inp.forecast.productionChangePct = -20;
  inp.months[5].cur = { imp: [null], exp: [null] };
  inp.months[5].prev = { imp: [200], exp: [500] };
  inp.months[6].cur = { imp: [null], exp: [null] };
  const r = P.calculate(inp);
  assert.equal(r.months[5].source, 'prognoza');
  close(r.months[5].imp[0], 220);
  close(r.months[5].exp[0], 400);
  assert.equal(r.months[6].source, 'brak');
  assert.equal(r.readMonths, 10);
  assert.ok(r.warnings.some((w) => /wrzesień 2026/.test(w)));
});

test('walidacja danych wejściowych', () => {
  const inp = base('net-metering');
  inp.netMetering.coef = 1.5;
  inp.prices.zones[0].energy = null;
  const r = P.calculate(inp);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /opustu/.test(e)));
  assert.ok(r.errors.some((e) => /energii czynnej/.test(e)));
});

test('net-metering: odtwarza rozliczenie z faktury Enea (bilansowanie 870 kWh, opust 0,8)', () => {
  // Faktura IV 2025 – III 2026: pobrana 5728, oddana 4859, po bilansowaniu 4858 / 3989, płatne 1667 kWh.
  const inp = base('net-metering', { imp: 0, exp: 0 });
  inp.months[0].cur = { imp: [5728], exp: [4859] };
  inp.netMetering.balancedKWh = [870];
  inp.prices.quality = 0.0332; inp.prices.oze = 0.0073; inp.prices.cogeneration = 0.003;
  const r = P.calculate(inp);
  const z = r.zones[0];
  close(z.impBalanced, 4858);
  close(z.paid, 4858 - 0.8 * 3989); // 1666,8 ≈ 1667 na fakturze
  close(r.totals.distVarNet, z.paid * (0.3 + 0.0332) + 4858 * (0.0073 + 0.003));
});
