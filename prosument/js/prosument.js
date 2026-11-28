/*
 * Prognoza rozliczenia rocznego prosumenta (Enea): net-metering (system opustów) i net-billing (depozyt).
 *
 * Model — rozliczenie łączne za cały 12-miesięczny okres rozliczeniowy:
 *
 * Net-metering (instalacje przyłączone do 31.03.2022):
 *   najpierw bilansowanie (godzinowe/międzyfazowe): pobrana i oddana maleją o tę samą ilość kWh;
 *   do odebrania w strefie = nadwyżka z poprzedniego okresu (kWh, wciąż ważna) + współczynnik × oddana
 *   po bilansowaniu (0,8 dla mocy ≤ 10 kW, 0,7 dla 10–50 kW). Za energię płatną (ponad opust):
 *   energia czynna, sieciowa zmienna, jakościowa. OZE i kogeneracyjna — od całej pobranej po
 *   bilansowaniu (tak rozlicza faktura Enea). Opłaty stałe (zł/mc) zawsze. VAT od całości do zapłaty.
 *   Strefy taryfy (G12 itp.) bilansowane są osobno.
 *
 * Net-billing (od 1.04.2022):
 *   wszystkie kWh pobrane płatne pełnymi stawkami; depozyt prosumencki (wartość energii oddanej:
 *   kwota z konta albo kWh × cena RCEm/RCE × współczynnik) pomniejsza wyłącznie należność za energię
 *   czynną (brutto lub netto — ustawienie). Niewykorzystany depozyt przechodzi na kolejny okres.
 *
 * Miesiące bez odczytu prognozowane są z tego samego miesiąca roku poprzedniego, skorygowanego o zmianę %.
 * Wartość pusta = null.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Prosument = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MONTHS = 12;
  const MONTH_NAMES = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec',
    'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];

  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const num0 = (x) => (isNum(x) ? x : 0);
  const sum = (a) => a.reduce((s, x) => s + x, 0);

  // Etykiety 12 miesięcy okresu od startMonth ("RRRR-MM").
  function periodMonths(startMonth) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(startMonth || ''));
    if (!m || +m[2] < 1 || +m[2] > 12) return null;
    let y = +m[1];
    let mo = +m[2] - 1;
    const out = [];
    for (let i = 0; i < MONTHS; i++) {
      out.push({ key: `${y}-${String(mo + 1).padStart(2, '0')}`, label: `${MONTH_NAMES[mo]} ${y}` });
      mo++;
      if (mo === 12) { mo = 0; y++; }
    }
    return out;
  }

  // Wartość bieżąca albo prognoza z roku poprzedniego.
  function pick(cur, prev, changePct) {
    if (isNum(cur)) return { value: cur, source: 'odczyt' };
    if (isNum(prev)) return { value: Math.max(0, prev * (1 + num0(changePct) / 100)), source: 'prognoza' };
    return { value: 0, source: 'brak' };
  }

  function emptyInput(zoneCount) {
    const z = () => new Array(zoneCount).fill(null);
    return Array.from({ length: MONTHS }, () => ({
      cur: { imp: z(), exp: z() },
      prev: { imp: z(), exp: z() },
      deposit: null, // net-billing: wartość zaliczona do depozytu z konta Enea, zł
      price: null,   // net-billing: cena energii oddanej, zł/MWh (RCEm lub średnia RCE)
    }));
  }

  function validate(input) {
    const errors = [];
    if (input.system !== 'net-metering' && input.system !== 'net-billing') errors.push('Wybierz system rozliczeń.');
    if (!periodMonths(input.startMonth)) errors.push('Podaj miesiąc początku okresu rozliczeniowego (RRRR-MM).');
    const zones = input.prices && input.prices.zones;
    if (!Array.isArray(zones) || zones.length < 1) errors.push('Brak stref taryfy.');
    else zones.forEach((z, i) => {
      if (!isNum(z.energy) || z.energy < 0) errors.push(`Podaj cenę energii czynnej (strefa ${i + 1}).`);
      if (!isNum(z.distVar) || z.distVar < 0) errors.push(`Podaj stawkę sieciową zmienną (strefa ${i + 1}).`);
    });
    if (!Array.isArray(input.months) || input.months.length !== MONTHS) errors.push('Wymagane dane dla 12 miesięcy.');
    if (input.system === 'net-metering') {
      const c = input.netMetering && input.netMetering.coef;
      if (!isNum(c) || c <= 0 || c > 1) errors.push('Współczynnik opustu musi być w zakresie (0; 1], zwykle 0,8 lub 0,7.');
    }
    if (input.system === 'net-billing') {
      const c = input.netBilling && input.netBilling.coef;
      if (!isNum(c) || c <= 0) errors.push('Współczynnik wartości energii oddanej musi być > 0 (1 dla RCEm, 1,23 dla RCE godzinowej).');
    }
    return errors;
  }

  function calculate(input) {
    const errors = validate(input);
    if (errors.length) return { ok: false, errors };

    const zones = input.prices.zones;
    const Z = zones.length;
    const fc = input.forecast || {};
    const labels = periodMonths(input.startMonth);
    const warnings = [];
    const nb = input.system === 'net-billing';
    const nbCfg = input.netBilling || {};

    // 1. Ilości miesięczne (odczyt / prognoza).
    const months = input.months.map((m, i) => {
      const cur = m.cur || {}; const prev = m.prev || {};
      const imp = []; const exp = []; const sources = new Set();
      for (let z = 0; z < Z; z++) {
        const a = pick((cur.imp || [])[z], (prev.imp || [])[z], fc.consumptionChangePct);
        const b = pick((cur.exp || [])[z], (prev.exp || [])[z], fc.productionChangePct);
        imp.push(a.value); exp.push(b.value);
        sources.add(a.source); sources.add(b.source);
      }
      const source = sources.has('brak') ? 'brak' : sources.has('prognoza') ? 'prognoza' : 'odczyt';
      if (source === 'brak') warnings.push(`${labels[i].label}: brak odczytu i danych z roku poprzedniego — przyjęto 0 kWh.`);

      let deposit = 0; let depositSource = null;
      if (nb) {
        const expSum = sum(exp);
        if (isNum(m.deposit)) {
          deposit = m.deposit; depositSource = 'konto';
        } else {
          const price = isNum(m.price) ? m.price : nbCfg.defaultPrice;
          if (isNum(price)) {
            deposit = expSum * price / 1000 * nbCfg.coef;
            depositSource = isNum(m.price) ? 'cena miesiąca' : 'cena domyślna';
          } else if (expSum > 0) {
            warnings.push(`${labels[i].label}: brak ceny energii oddanej — depozyt z tego miesiąca przyjęto 0 zł.`);
          }
        }
      }
      return { ...labels[i], imp, exp, source, deposit, depositSource };
    });

    // 2. Sumy w strefach.
    const P = zones.map((_, z) => sum(months.map((m) => m.imp[z])));
    const O = zones.map((_, z) => sum(months.map((m) => m.exp[z])));
    const p = input.prices;
    const commonVar = num0(p.quality) + num0(p.oze) + num0(p.cogeneration);
    const f = p.fixed || {};
    const fixedMonthly = num0(f.trade) + num0(f.networkFixed) + num0(f.transition) + num0(f.subscription) + num0(f.capacity);
    const vat = num0(p.vatPct) / 100;

    const zoneRows = [];
    let energyNet = 0; let distVarNet = 0;
    const result = { system: input.system };

    if (!nb) {
      const coef = input.netMetering.coef;
      const carry = input.netMetering.carryKWh || [];
      const balanced = input.netMetering.balancedKWh || [];
      const perPaidKWh = num0(p.quality);                      // jakościowa: od energii płatnej
      const perBalancedKWh = num0(p.oze) + num0(p.cogeneration); // OZE, kogeneracyjna: od pobranej po bilansowaniu
      let newCarry = 0; let lostOldCarry = 0;
      zones.forEach((zone, z) => {
        // Bilansowanie (godzinowe/międzyfazowe) zmniejsza pobraną i oddaną o tę samą ilość, przed opustem.
        const bal = Math.min(Math.max(0, num0(balanced[z])), P[z], O[z]);
        const Pb = P[z] - bal; const Ob = O[z] - bal;
        const old = Math.max(0, num0(carry[z]));
        const credit = coef * Ob;
        const fromOld = Math.min(old, Pb);
        const fromNew = Math.min(credit, Pb - fromOld);
        const paid = Pb - fromOld - fromNew;
        const leftNew = credit - fromNew;
        lostOldCarry += old - fromOld;
        newCarry += leftNew;
        energyNet += paid * zone.energy;
        distVarNet += paid * (zone.distVar + perPaidKWh) + Pb * perBalancedKWh;
        zoneRows.push({ name: zone.name, imp: P[z], exp: O[z], balanced: bal, impBalanced: Pb, credit, oldCarry: old, covered: fromOld + fromNew, paid, carryOut: leftNew });
      });
      result.netMetering = { newCarryKWh: newCarry, unusedOldCarryKWh: lostOldCarry, carryByZone: zoneRows.map((r) => r.carryOut) };
      if (lostOldCarry > 0) warnings.push(`Niewykorzystana nadwyżka z poprzedniego okresu: ${lostOldCarry.toFixed(0)} kWh — po upływie 12 mies. od wprowadzenia przepada.`);
    } else {
      zones.forEach((zone, z) => {
        energyNet += P[z] * zone.energy;
        distVarNet += P[z] * (zone.distVar + commonVar);
        zoneRows.push({ name: zone.name, imp: P[z], exp: O[z], paid: P[z] });
      });
    }

    const fixedNet = fixedMonthly * MONTHS;
    const totalNet = energyNet + distVarNet + fixedNet;
    const totalGross = totalNet * (1 + vat);
    let depositUsed = 0;

    if (nb) {
      const start = Math.max(0, num0(nbCfg.startDeposit));
      const credited = sum(months.map((m) => m.deposit));
      const available = start + credited;
      const coverable = nbCfg.depositCovers === 'netto' ? energyNet : energyNet * (1 + vat);
      depositUsed = Math.min(available, coverable);
      result.netBilling = {
        startDeposit: start, credited, available, coverable, used: depositUsed,
        balanceAfter: available - depositUsed,
      };
    }

    const payable = totalGross - depositUsed;
    const payments = num0(input.paymentsGross);

    return {
      ok: true,
      ...result,
      months,
      zones: zoneRows,
      totals: {
        impKWh: sum(P), expKWh: sum(O),
        energyNet, distVarNet, fixedNet, fixedMonthly, totalNet,
        vat: totalNet * vat, totalGross, depositUsed, payable,
        payments, balance: payable - payments, // > 0 dopłata, < 0 nadpłata
        avgMonthly: payable / MONTHS,
      },
      readMonths: months.filter((m) => m.source === 'odczyt').length,
      warnings,
    };
  }

  return { MONTHS, periodMonths, emptyInput, validate, calculate };
});
