/* Interfejs prognozy rozliczenia prosumenta. Logika obliczeń: prosument.js */
(function () {
  'use strict';
  const P = window.Prosument;
  const STORE_KEY = 'prosument-v1';
  const $ = (id) => document.getElementById(id);

  const zł = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' });
  const kwh = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
  const fmtKWh = (x) => `${kwh.format(x)} kWh`;

  const ZONE_NAMES = { 1: ['całodobowa'], 2: ['dzienna', 'nocna'] };
  const SCALAR_FIELDS = ['quality', 'oze', 'cogeneration', 'vatPct', 'trade', 'networkFixed', 'transition',
    'subscription', 'capacity', 'consumptionChangePct', 'productionChangePct', 'paymentsGross',
    'startDeposit', 'defaultPrice', 'carry0', 'carry1', 'balanced0', 'balanced1', 'energy0', 'energy1', 'dist0', 'dist1'];

  function parseNum(s) {
    const t = String(s == null ? '' : s).replace(/\s/g, '').replace(',', '.');
    if (t === '') return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  const showNum = (n) => (n == null ? '' : String(n).replace('.', ','));

  function thisMonthMinus(n) {
    const d = new Date();
    d.setMonth(d.getMonth() - n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function blankState() {
    return {
      system: 'net-metering', startMonth: thisMonthMinus(8), tariff: '1',
      nmCoef: '0.8', nbCoef: '1', depositCovers: 'brutto',
      fields: { vatPct: 23 },
      months: P.emptyInput(2),
    };
  }

  function exampleState() {
    const s = blankState();
    const prevExp = [250, 480, 620, 650, 640, 560, 380, 200, 60, 20, 40, 120];
    const prevImp = [330, 240, 190, 170, 180, 200, 250, 330, 420, 480, 470, 400];
    const curExp = [270, 500, 600, 680, 610, 590, 360, 210];
    const curImp = [320, 250, 200, 165, 190, 195, 260, 340];
    s.months.forEach((m, i) => {
      m.prev.exp[0] = prevExp[i]; m.prev.imp[0] = prevImp[i];
      if (i < curExp.length) { m.cur.exp[0] = curExp[i]; m.cur.imp[0] = curImp[i]; }
    });
    s.fields = {
      energy0: 0.5, dist0: 0.33, quality: 0.0335, oze: 0.0073, cogeneration: 0.003, vatPct: 23,
      trade: 10, networkFixed: 9.5, transition: 0.3, subscription: 1.5, capacity: 11,
      consumptionChangePct: 0, productionChangePct: 0, paymentsGross: 600, defaultPrice: 300, startDeposit: 0,
    };
    return s;
  }

  let state = load() || blankState();
  let structureKey = '';

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      return raw ? sanitize(JSON.parse(raw)) : null;
    } catch (e) { return null; }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* brak pamięci przeglądarki */ }
  }

  // Dane z pliku: przyjmujemy tylko znane pola i liczby.
  function sanitize(o) {
    if (!o || typeof o !== 'object') return null;
    const s = blankState();
    for (const k of ['system', 'startMonth', 'tariff', 'nmCoef', 'nbCoef', 'depositCovers']) {
      if (typeof o[k] === 'string') s[k] = o[k];
    }
    if (o.fields && typeof o.fields === 'object') {
      for (const k of SCALAR_FIELDS) if (typeof o.fields[k] === 'number' && Number.isFinite(o.fields[k])) s.fields[k] = o.fields[k];
    }
    const n = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    if (Array.isArray(o.months)) {
      s.months.forEach((m, i) => {
        const src = o.months[i]; if (!src) return;
        for (const g of ['cur', 'prev']) for (const f of ['imp', 'exp']) {
          for (let z = 0; z < 2; z++) m[g][f][z] = n(src[g] && src[g][f] && src[g][f][z]);
        }
        m.deposit = n(src.deposit); m.price = n(src.price);
      });
    }
    return s;
  }

  function zoneCount() { return state.tariff === '2' ? 2 : 1; }

  function toInput() {
    const Z = zoneCount(); const f = state.fields;
    const zn = ZONE_NAMES[Z];
    return {
      system: state.system,
      startMonth: state.startMonth,
      prices: {
        zones: zn.map((name, z) => ({ name, energy: f[`energy${z}`], distVar: f[`dist${z}`] })),
        quality: f.quality, oze: f.oze, cogeneration: f.cogeneration, vatPct: f.vatPct,
        fixed: { trade: f.trade, networkFixed: f.networkFixed, transition: f.transition, subscription: f.subscription, capacity: f.capacity },
      },
      netMetering: { coef: +state.nmCoef, carryKWh: zn.map((_, z) => f[`carry${z}`]), balancedKWh: zn.map((_, z) => f[`balanced${z}`]) },
      netBilling: { coef: +state.nbCoef, startDeposit: f.startDeposit, depositCovers: state.depositCovers, defaultPrice: f.defaultPrice },
      forecast: { consumptionChangePct: f.consumptionChangePct, productionChangePct: f.productionChangePct },
      months: state.months.map((m) => ({
        cur: { imp: m.cur.imp.slice(0, Z), exp: m.cur.exp.slice(0, Z) },
        prev: { imp: m.prev.imp.slice(0, Z), exp: m.prev.exp.slice(0, Z) },
        deposit: m.deposit, price: m.price,
      })),
      paymentsGross: f.paymentsGross,
    };
  }

  // ---------- formularz ----------
  function fillForm() {
    for (const k of ['system', 'startMonth', 'tariff', 'nmCoef', 'nbCoef', 'depositCovers']) $(k).value = state[k];
    for (const k of SCALAR_FIELDS) $(k).value = showNum(state.fields[k]);
    applyVisibility();
    renderTable(true);
  }

  function applyVisibility() {
    const Z = zoneCount(); const zn = ZONE_NAMES[Z];
    document.querySelectorAll('[data-only]').forEach((el) => { el.hidden = el.dataset.only !== state.system; });
    document.querySelectorAll('[data-zone]').forEach((el) => {
      const z = +el.dataset.zone;
      el.hidden = z >= Z;
      const name = el.querySelector('.zname');
      if (name) name.textContent = Z > 1 && zn[z] ? `(${zn[z]})` : '';
    });
  }

  function renderTable(force) {
    const Z = zoneCount();
    const nb = state.system === 'net-billing';
    const key = `${Z}|${nb}|${state.startMonth}`;
    if (!force && key === structureKey) return;
    structureKey = key;

    const labels = P.periodMonths(state.startMonth) || P.periodMonths(thisMonthMinus(0));
    const zn = Z > 1 ? ZONE_NAMES[Z].map((n) => ` ${n}`) : [''];
    const cols = [];
    for (const g of ['cur', 'prev']) for (const f of ['imp', 'exp']) for (let z = 0; z < Z; z++) {
      cols.push({ g, f, z, title: `${f === 'imp' ? 'Pobrana' : 'Oddana'}${zn[z]}` });
    }
    const span = 2 * Z;
    const thead = $('months-table').tHead;
    thead.innerHTML = `<tr><th rowspan="2">Miesiąc</th><th rowspan="2">Status</th>
      <th colspan="${span}">Bieżący okres (odczyt)</th><th colspan="${span}" class="grp-prev">Rok wcześniej (do prognozy)</th>
      ${nb ? '<th colspan="2">Net-billing</th>' : ''}</tr>
      <tr>${cols.map((c) => `<th${c.g === 'prev' ? ' class="grp-prev"' : ''}>${c.title}</th>`).join('')}
      ${nb ? '<th>Depozyt z konta, zł</th><th>Cena, zł/MWh</th>' : ''}</tr>`;

    const tbody = $('months-table').tBodies[0];
    tbody.innerHTML = '';
    labels.forEach((lab, i) => {
      const m = state.months[i];
      const tr = document.createElement('tr');
      tr.id = `row-${i}`;
      const cells = cols.map((c) => `<td${c.g === 'prev' ? ' class="grp-prev"' : ''}><input inputmode="decimal" aria-label="${lab.label}: ${c.title} ${c.g === 'cur' ? 'bieżący' : 'rok wcześniej'}, kWh"
        data-i="${i}" data-g="${c.g}" data-f="${c.f}" data-z="${c.z}" value="${showNum(m[c.g][c.f][c.z])}"></td>`).join('');
      const nbCells = nb ? `<td><input inputmode="decimal" aria-label="${lab.label}: depozyt, zł" data-i="${i}" data-f="deposit" value="${showNum(m.deposit)}"></td>
        <td><input inputmode="decimal" aria-label="${lab.label}: cena energii oddanej, zł/MWh" data-i="${i}" data-f="price" value="${showNum(m.price)}"></td>` : '';
      tr.innerHTML = `<td>${lab.label}</td><td id="status-${i}"></td>${cells}${nbCells}`;
      tbody.appendChild(tr);
    });
  }

  function onTableInput(e) {
    const t = e.target; if (!t.dataset || t.dataset.i == null) return;
    const m = state.months[+t.dataset.i]; const v = parseNum(t.value);
    if (t.dataset.f === 'deposit' || t.dataset.f === 'price') m[t.dataset.f] = v;
    else m[t.dataset.g][t.dataset.f][+t.dataset.z] = v;
    update();
  }

  // ---------- wynik ----------
  function row(label, value, cls) { return `<tr${cls ? ` class="${cls}"` : ''}><td>${label}</td><td>${value}</td></tr>`; }

  function renderResult(r) {
    const el = $('result');
    if (!r.ok) {
      el.innerHTML = `<h2>Wynik</h2><p class="muted">Uzupełnij dane, aby zobaczyć prognozę:</p><ul class="errors">${r.errors.map((e) => `<li>${e}</li>`).join('')}</ul>`;
      return;
    }
    const t = r.totals;
    const pay = t.balance > 0.005; const refund = t.balance < -0.005;
    const vatPct = state.fields.vatPct || 0;
    const nbx = r.netBilling;

    const cost = [
      row('Energia czynna (netto)', zł.format(t.energyNet)),
      row('Sieciowa zmienna, jakościowa, OZE, kogeneracyjna (netto)', zł.format(t.distVarNet)),
      row(`Opłaty stałe: ${zł.format(t.fixedMonthly)} × 12 (netto)`, zł.format(t.fixedNet)),
      row('Razem netto', zł.format(t.totalNet)),
      row(`VAT ${showNum(vatPct)}%`, zł.format(t.vat)),
      row('Razem brutto', zł.format(t.totalGross)),
      nbx ? row('Pokryte z depozytu prosumenckiego', `−${zł.format(t.depositUsed)}`) : '',
      row('Koszt okresu do zapłaty', zł.format(t.payable), 'total'),
      row('Wpłaty prognozowe', `−${zł.format(t.payments)}`),
      row(pay ? 'Dopłata' : refund ? 'Nadpłata' : 'Saldo', zł.format(Math.abs(t.balance)), 'total'),
    ].join('');

    let energy;
    if (r.system === 'net-metering') {
      energy = r.zones.map((z) => `<tr><td>${z.name}</td><td>${fmtKWh(z.imp)}</td><td>${fmtKWh(z.exp)}</td><td>${fmtKWh(z.balanced)}</td><td>${fmtKWh(z.credit + z.oldCarry)}</td><td>${fmtKWh(z.paid)}</td><td>${fmtKWh(z.carryOut)}</td></tr>`).join('');
      energy = `<table><thead><tr><th>Strefa</th><th>Pobrana</th><th>Oddana</th><th>Bilansowanie</th><th>Do odebrania (opust + nadwyżka)</th><th>Płatna</th><th>Nadwyżka dalej</th></tr></thead><tbody>${energy}</tbody></table>
        <p class="muted small">Nadwyżka przechodzi na kolejny okres i wygasa po 12 miesiącach od wprowadzenia do sieci.</p>`;
    } else {
      energy = r.zones.map((z) => `<tr><td>${z.name}</td><td>${fmtKWh(z.imp)}</td><td>${fmtKWh(z.exp)}</td></tr>`).join('');
      energy = `<table><thead><tr><th>Strefa</th><th>Pobrana</th><th>Oddana</th></tr></thead><tbody>${energy}</tbody></table>
        <table style="margin-top:12px"><tbody>
        ${row('Depozyt na początku okresu', zł.format(nbx.startDeposit))}
        ${row('Wartość energii oddanej w okresie', zł.format(nbx.credited))}
        ${row(`Należność za energię czynną (${state.depositCovers})`, zł.format(nbx.coverable))}
        ${row('Wykorzystano', zł.format(nbx.used))}
        ${row('Depozyt pozostały na kolejny okres', zł.format(nbx.balanceAfter), 'total')}
        </tbody></table>
        <p class="muted small">Środki z depozytu są ważne 12 miesięcy od przypisania; po tym czasie zwrot do 20% wartości energii z danego miesiąca.</p>`;
    }

    el.innerHTML = `<h2>Wynik</h2>
      <div class="tiles">
        <div class="tile"><div class="label">Koszt okresu do zapłaty</div><div class="value">${zł.format(t.payable)}</div><div class="note">średnio ${zł.format(t.avgMonthly)} / mies.</div></div>
        <div class="tile"><div class="label">Wpłaty prognozowe</div><div class="value">${zł.format(t.payments)}</div></div>
        <div class="tile ${pay ? 'pay' : refund ? 'refund' : ''}"><div class="label">${pay ? 'Prognozowana dopłata' : refund ? 'Prognozowana nadpłata' : 'Saldo'}</div><div class="value">${zł.format(Math.abs(t.balance))}</div>
          <div class="note">${r.readMonths} z 12 mies. z odczytu, reszta prognozowana</div></div>
      </div>
      <div class="grid-2">
        <div><h3>Koszty</h3><table><tbody>${cost}</tbody></table></div>
        <div><h3>Bilans energii (${fmtKWh(t.impKWh)} pobrane, ${fmtKWh(t.expKWh)} oddane)</h3><div class="table-wrap">${energy}</div></div>
      </div>
      ${r.warnings.length ? `<ul class="warnings">${r.warnings.map((w) => `<li>${w}</li>`).join('')}</ul>` : ''}`;
  }

  function renderStatuses(r) {
    if (!r.ok) return;
    r.months.forEach((m, i) => {
      const cell = $(`status-${i}`); if (!cell) return;
      const cls = m.source === 'prognoza' ? 'tag tag-forecast' : m.source === 'brak' ? 'tag tag-missing' : 'tag';
      let txt = `<span class="${cls}">${m.source}</span>`;
      if (r.system === 'net-billing' && m.deposit > 0) txt += ` <span class="muted">${zł.format(m.deposit)}</span>`;
      cell.innerHTML = txt;
      $(`row-${i}`).classList.toggle('is-forecast', m.source !== 'odczyt');
    });
  }

  function update() {
    renderTable(false);
    const r = P.calculate(toInput());
    renderResult(r);
    renderStatuses(r);
    save();
  }

  // ---------- zdarzenia ----------
  for (const k of ['system', 'startMonth', 'tariff', 'nmCoef', 'nbCoef', 'depositCovers']) {
    $(k).addEventListener('change', () => { state[k] = $(k).value; applyVisibility(); update(); });
  }
  for (const k of SCALAR_FIELDS) {
    $(k).addEventListener('input', () => { state.fields[k] = parseNum($(k).value); update(); });
  }
  $('months-table').addEventListener('input', onTableInput);

  $('btn-example').addEventListener('click', () => { state = exampleState(); fillForm(); update(); });
  function msg(text, isError) {
    const el = $('msg');
    el.textContent = text;
    el.classList.toggle('errors', !!isError);
  }

  // Czyszczenie w dwóch krokach (okna confirm() bywają zablokowane).
  let clearArmed = null;
  $('btn-clear').addEventListener('click', () => {
    const btn = $('btn-clear');
    if (!clearArmed) {
      btn.textContent = 'Na pewno wyczyścić?';
      clearArmed = setTimeout(() => { clearArmed = null; btn.textContent = 'Wyczyść'; }, 4000);
      return;
    }
    clearTimeout(clearArmed); clearArmed = null; btn.textContent = 'Wyczyść';
    state = blankState(); fillForm(); update();
    msg('Wyczyszczono dane.');
  });

  $('btn-save').addEventListener('click', () => {
    const text = JSON.stringify(state);
    const fallback = () => {
      $('paste-box').hidden = false;
      $('btn-paste-toggle').setAttribute('aria-expanded', 'true');
      const ta = $('paste-text');
      ta.value = text; ta.focus(); ta.select();
      msg('Nie udało się skopiować automatycznie — dane są zaznaczone w polu poniżej, skopiuj je ręcznie.');
    };
    try {
      navigator.clipboard.writeText(text)
        .then(() => msg('Skopiowano dane. Wklej je np. do notatki, a potem przyciskiem „Wklej dane” na innym urządzeniu.'))
        .catch(fallback);
    } catch (e) { fallback(); }
  });

  $('btn-paste-toggle').addEventListener('click', () => {
    const box = $('paste-box');
    box.hidden = !box.hidden;
    $('btn-paste-toggle').setAttribute('aria-expanded', String(!box.hidden));
    if (!box.hidden) $('paste-text').focus();
  });

  function loadText(text, what) {
    let s = null;
    try { s = sanitize(JSON.parse(text)); } catch (e) { s = null; }
    if (!s) { msg(`Nie udało się wczytać ${what} — to nie są dane z tego kalkulatora.`, true); return false; }
    state = s; fillForm(); update();
    msg('Wczytano dane.');
    return true;
  }

  $('btn-paste-load').addEventListener('click', () => {
    if (loadText($('paste-text').value, 'wklejonego tekstu')) {
      $('paste-text').value = ''; $('paste-box').hidden = true;
      $('btn-paste-toggle').setAttribute('aria-expanded', 'false');
    }
  });

  $('file-load').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    loadText(await file.text(), 'pliku');
    e.target.value = '';
  });

  fillForm();
  update();
})();
