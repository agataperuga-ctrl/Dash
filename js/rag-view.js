(function () {
  'use strict';

  const { quarterLabel, parseQuarter } = window.Anomalies;
  const { parseCsv, parseNumber } = window.KpiData;
  const Rag = window.Rag;

  const VERDICT = {
    dobra: { label: 'Dobrze skalibrowany', chip: 'norma', icon: '✓' },
    korekta: { label: 'Do przeglądu', chip: 'obserwacja', icon: '?' },
    zla: { label: 'Źle skalibrowany', chip: 'anomalia', icon: '!' },
    brak: { label: 'Brak oceny', chip: 'brak', icon: '–' },
  };
  const LEVEL = {
    problem: { icon: '!', label: 'Problem' },
    uwaga: { icon: '?', label: 'Uwaga' },
    info: { icon: 'i', label: 'Informacja' },
    ok: { icon: '✓', label: 'W porządku' },
  };
  const PATH_STATUS = {
    G: { label: 'Na ścieżce', chip: 'norma', icon: '✓', name: 'na ścieżce lub lepiej' },
    A: { label: 'Lekko za ścieżką', chip: 'obserwacja', icon: '?', name: 'lekko za ścieżką' },
    R: { label: 'Wyraźnie za ścieżką', chip: 'anomalia', icon: '!', name: 'wyraźnie za ścieżką' },
  };
  const STATUS = {
    G: { letter: 'Z', name: 'zielony' },
    A: { letter: 'B', name: 'bursztynowy' },
    R: { letter: 'C', name: 'czerwony' },
  };

  const state = {
    data: null,
    source: '',
    thrSource: '',
    original: new Map(), // nazwa -> progi wejściowe (z pliku)
    thr: new Map(),      // nazwa -> progi bieżące (edytowane)
    results: new Map(),
    window: 0,
    method: 'szum',
    rule: 'brak',
    target: { G: 0.7, A: 0.2, R: 0.1 },
    rows: new Map(),
  };

  const $ = (sel) => document.querySelector(sel);

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of children) if (c != null) node.append(c);
    return node;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text != null) node.textContent = text;
    return node;
  }

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

  // ---------- słownik: odnośniki i podpowiedzi ----------
  function termLink(text, id) {
    const t = window.Glossary && window.Glossary.get(id);
    if (!t) return text;
    return el('a', { class: 'term', href: 'slownik.html#' + id, target: '_blank', rel: 'noopener', title: `${t.term}: ${t.def}` }, text);
  }

  function decorateHelp() {
    if (!window.Glossary) return;
    document.querySelectorAll('[data-term]').forEach((a) => {
      const t = window.Glossary.get(a.dataset.term);
      if (!t) return;
      a.href = 'slownik.html#' + t.id;
      a.target = '_blank';
      a.rel = 'noopener';
      a.title = `${t.term}: ${t.def}`;
      if (!a.getAttribute('aria-label')) a.setAttribute('aria-label', 'Słownik: ' + t.term);
    });
  }


  // ---------- formatowanie ----------

  function fmt(value, kpi) {
    if (!isNum(value)) return '—';
    const d = kpi.decimals;
    return value.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−');
  }

  // Progi mogą mieć więcej miejsc po przecinku niż dane — bez zer na końcu.
  function fmtThr(value) {
    if (!isNum(value)) return '';
    return value.toLocaleString('pl-PL', { maximumFractionDigits: 4, useGrouping: false }).replace('-', '−');
  }

  function withUnit(text, kpi) {
    if (text === '—' || !kpi.unit) return text;
    return kpi.unit === '%' ? text + '%' : text + ' ' + kpi.unit;
  }

  function sigmaText(x) {
    return isNum(x) ? x.toLocaleString('pl-PL', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + 'σ' : '—';
  }

  const pct = (x) => (isNum(x) ? Math.round(x * 100) + '%' : '—');

  function plural(n, one, few, many) {
    if (n === 1) return one;
    const d = n % 10;
    const dd = n % 100;
    return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many;
  }

  // Progi przeliczone (sezonowe) zaokrąglone do precyzji danych.
  function ruleRounded(thr, kpi) {
    const d = Math.max(kpi.decimals, 0);
    const f = Math.pow(10, d);
    const r = (v) => Math.round(v * f) / f;
    return rule({ ...thr, green: r(thr.green), red: r(thr.red) });
  }

  function rule(thr) {
    if (!thr || !isNum(thr.green) || !isNum(thr.red)) return '—';
    return thr.direction === 'down'
      ? `Z ≤ ${fmtThr(thr.green)} · C > ${fmtThr(thr.red)}`
      : `Z ≥ ${fmtThr(thr.green)} · C < ${fmtThr(thr.red)}`;
  }

  function pText(p) {
    return p < 0.001 ? 'p < 0,001' : 'p = ' + p.toFixed(3).replace('.', ',');
  }

  function slopeText(v, kpi) {
    if (!isNum(v)) return '—';
    const a = Math.abs(v);
    const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 0.1 ? 2 : 3;
    const u = kpi.unit === '%' ? ' p.p.' : kpi.unit ? ' ' + kpi.unit : '';
    return (v > 0 ? '+' : v < 0 ? '−' : '') + a.toLocaleString('pl-PL', { maximumFractionDigits: d }) + u + '/kw.';
  }

  // Trend: strzałka + słowo (nie sam kolor); „brak” = nieistotny statystycznie albo znikomy wobec szumu.
  function trendBadge(kpi, r) {
    const t = r.trend;
    if (!t) return el('span', { class: 'muted', text: '—' });
    if (!t.relevant) {
      return el('span', { class: 'trend trend-none', title: t.significant ? 'Istotny statystycznie, ale mniejszy niż 2σ szumu' : `Brak istotnego trendu (${pText(t.p)})` },
        el('span', { 'aria-hidden': 'true', text: '→ ' }), 'brak');
    }
    const good = t.favourable;
    const arrow = t.slope > 0 ? '↗' : '↘';
    return el('span', { class: 'trend tone-' + (good === null ? 'neutral' : good ? 'good' : 'bad'), title: slopeText(t.slope, kpi) + ` (${pText(t.p)})` },
      el('span', { 'aria-hidden': 'true', text: arrow + ' ' }), good === null ? slopeText(t.slope, kpi) : good ? 'poprawa' : 'pogorszenie');
  }

  function verdictChip(verdict, small) {
    const v = VERDICT[verdict] || VERDICT.brak;
    return el('span', { class: 'chip chip-' + v.chip + (small ? ' chip-small' : '') },
      el('span', { class: 'chip-icon', 'aria-hidden': 'true', text: v.icon }),
      el('span', { text: v.label }));
  }

  function distBar(shares) {
    const wrap = el('span', { class: 'dist' });
    const bar = el('span', { class: 'dist-bar', role: 'img',
      'aria-label': `zielony ${pct(shares.G)}, bursztynowy ${pct(shares.A)}, czerwony ${pct(shares.R)}` });
    for (const k of ['G', 'A', 'R']) {
      if (shares[k] > 0) bar.append(el('span', { class: 'dist-seg rag-' + k, style: `flex-grow:${shares[k]}` }));
    }
    wrap.append(bar, el('span', { class: 'dist-text', text: ['G', 'A', 'R'].map((k) => Math.round((shares[k] || 0) * 100)).join(' / ') }));
    return wrap;
  }

  // ---------- model ----------

  function evaluateOne(kpi) {
    const thr = state.thr.get(kpi.name);
    const r = Rag.evaluate(kpi, state.data.start, thr,
      { window: state.window, method: state.method, target: state.target, rule: state.rule, path: thr && thr.path ? thr.path : null });
    state.results.set(kpi.name, r);
    return r;
  }

  function evaluateAll() {
    for (const kpi of state.data.kpis) evaluateOne(kpi);
  }

  function clone(t) {
    return { ...t, path: t.path ? { ...t.path } : undefined, history: t.history ? t.history.map((h) => ({ ...h })) : undefined };
  }

  function blankThr(kpi) {
    return { direction: kpi.direction, green: NaN, red: NaN };
  }

  function showMessages(errors, prefix, kind) {
    if (!errors.length) return;
    const details = el('details', { class: 'msg msg-' + (kind || 'warn') },
      el('summary', { text: `${prefix}: ${errors.length} ${plural(errors.length, 'uwaga', 'uwagi', 'uwag')} — szczegóły` }));
    const list = el('ul');
    errors.slice(0, 50).forEach((e) => list.append(el('li', { text: e })));
    details.append(list);
    $('#messages').append(details);
  }

  function loadData(text, source, thresholdsText) {
    const data = parseCsv(text);
    $('#messages').replaceChildren();
    if (!data.kpis.length) {
      $('#messages').append(el('p', { class: 'msg msg-error', text: 'Nie udało się wczytać danych. ' + data.errors.join(' ') }));
      return;
    }
    showMessages(data.errors, 'Dane');
    const prev = state.thr;
    state.data = data;
    state.source = source;
    state.thr = new Map();
    state.original = new Map();
    let fromColumns = 0;
    let carried = 0;
    const notes = [];
    for (const kpi of data.kpis) {
      let t = null;
      if (kpi.thresholds && isNum(kpi.thresholds.green) && isNum(kpi.thresholds.red)) {
        const { green, red } = kpi.thresholds;
        t = { direction: kpi.direction || Rag.inferDirection(green, red), green, red };
        if (kpi.thresholds.history) t.history = kpi.thresholds.history;
        fromColumns++;
        if (kpi.thresholds.varied) notes.push(`„${kpi.name}”: progi zmieniały się w czasie — ocena kalibracji używa obecnych, kolory z tamtego czasu są na pasku „Wtedy”.`);
      } else if (!thresholdsText && prev.has(kpi.name)) {
        t = { ...prev.get(kpi.name) };
        carried++;
      }
      state.thr.set(kpi.name, t || blankThr(kpi));
      state.original.set(kpi.name, clone(t || blankThr(kpi)));
    }
    state.thrSource = fromColumns ? 'kolumny w pliku danych' : carried ? state.thrSource : 'brak — wpisz w tabeli lub wczytaj plik';
    showMessages(notes, 'Progi', 'warn');
    if (thresholdsText) loadThresholds(thresholdsText, 'przykładowe', true);
    evaluateAll();
    $('#source').textContent = state.source;
    $('#thr-source').textContent = state.thrSource;
    buildTable();
    renderAll();
  }

  function loadThresholds(text, source, silent) {
    const { map, errors } = Rag.parseThresholdsCsv(text, window.KpiData);
    if (!silent) $('#messages').replaceChildren();
    showMessages(errors, 'Progi');
    if (!state.data) return;
    const names = new Set(state.data.kpis.map((k) => k.name));
    const unknown = [...map.keys()].filter((n) => !names.has(n));
    let matched = 0;
    for (const kpi of state.data.kpis) {
      const t = map.get(kpi.name);
      if (!t) continue;
      matched++;
      const thr = { ...t, direction: t.direction || kpi.direction };
      if (!thr.path && state.thr.get(kpi.name) && state.thr.get(kpi.name).path) thr.path = state.thr.get(kpi.name).path;
      state.thr.set(kpi.name, thr);
      state.original.set(kpi.name, clone(thr));
    }
    if (unknown.length) showMessages(unknown.map((n) => `Brak wskaźnika „${n}” w danych — pominięto.`), 'Progi');
    if (!matched && !silent) {
      $('#messages').append(el('p', { class: 'msg msg-error', text: 'Plik progów nie pasuje do żadnego wskaźnika (porównywane są nazwy w kolumnie „wskaznik”).' }));
    }
    state.thrSource = source;
    if (!silent) {
      $('#thr-source').textContent = source;
      evaluateAll();
      buildTable();
      renderAll();
    }
  }

  // ---------- tabela progów ----------

  function buildTable() {
    const tbody = $('#thr-table tbody');
    tbody.replaceChildren();
    state.rows.clear();
    for (const kpi of state.data.kpis) {
      const thr = state.thr.get(kpi.name);
      const dir = el('select', { 'aria-label': `Kierunek: ${kpi.name}` },
        el('option', { value: '', text: '— wybierz —' }),
        el('option', { value: 'up', text: 'więcej = lepiej' }),
        el('option', { value: 'down', text: 'mniej = lepiej' }));
      dir.value = thr.direction || '';
      const green = el('input', { class: 'thr-input', inputmode: 'decimal', autocomplete: 'off', value: fmtThr(thr.green), 'aria-label': `Próg zielony: ${kpi.name}` });
      const red = el('input', { class: 'thr-input', inputmode: 'decimal', autocomplete: 'off', value: fmtThr(thr.red), 'aria-label': `Próg czerwony: ${kpi.name}` });
      const seasonal = el('input', { type: 'checkbox' });
      seasonal.checked = !!thr.seasonal;
      const onEdit = () => {
        const parse = (s) => parseNumber(String(s).replace('−', '-')).value;
        const prev = state.thr.get(kpi.name) || {};
        state.thr.set(kpi.name, { ...prev, direction: dir.value || null, green: parse(green.value), red: parse(red.value), seasonal: seasonal.checked });
        refresh(kpi);
      };
      dir.addEventListener('change', onEdit);
      seasonal.addEventListener('change', onEdit);
      green.addEventListener('input', onEdit);
      red.addEventListener('input', onEdit);

      const cells = {
        dist: el('td', { 'data-label': 'Rozkład Z / B / C' }), changes: el('td', { class: 'num', 'data-label': 'Zmiany' }),
        trend: el('td', { 'data-label': 'Trend' }),
        verdict: el('td', { 'data-label': 'Ocena' }), sugg: el('td', { class: 'sugg', 'data-label': 'Sugestia' }),
      };
      const nameCell = el('th', { scope: 'row' },
        el('a', { href: '#karta-' + slug(kpi.name), text: kpi.name }),
        kpi.unit ? el('span', { class: 'muted unit', text: ' ' + kpi.unit }) : null);
      const tr = el('tr', {}, nameCell, el('td', { 'data-label': 'Kierunek' }, dir,
        el('label', { class: 'season-toggle', title: 'Progi dotyczą poziomu bez sezonowości; w każdym kwartale przesuwa je indeks sezonowy' }, seasonal, ' progi sezonowe')),
        el('td', { class: 'num', 'data-label': 'Próg zielony' }, green), el('td', { class: 'num', 'data-label': 'Próg czerwony' }, red),
        cells.dist, cells.changes, cells.trend, cells.verdict, cells.sugg);
      tbody.append(tr);
      state.rows.set(kpi.name, { tr, dir, green, red, seasonal, cells });
    }
  }

  function setInputs(kpi) {
    const row = state.rows.get(kpi.name);
    const thr = state.thr.get(kpi.name);
    row.dir.value = thr.direction || '';
    row.green.value = fmtThr(thr.green);
    row.red.value = fmtThr(thr.red);
    row.seasonal.checked = !!thr.seasonal;
  }

  function applySuggestion(kpi) {
    const r = state.results.get(kpi.name);
    if (!r.suggestion || r.suggestion.blocked) return;
    const { direction, green, red } = r.suggestion;
    state.thr.set(kpi.name, { ...state.thr.get(kpi.name), direction, green, red });
    setInputs(kpi);
    refresh(kpi);
  }

  function updateRow(kpi) {
    const r = state.results.get(kpi.name);
    const { cells, tr } = state.rows.get(kpi.name);
    tr.classList.toggle('has-error', !r.valid);
    cells.dist.replaceChildren(r.valid ? distBar(r.all.shares) : el('span', { class: 'row-error', text: r.error }));
    cells.changes.textContent = r.valid ? `${r.changes} / ${r.pairs}` : '—';
    cells.verdict.replaceChildren(verdictChip(r.verdict, true));
    cells.trend.replaceChildren(trendBadge(kpi, r));
    cells.sugg.replaceChildren();
    const sg = r.suggestion;
    if (sg) {
      const same = r.valid && sg.green === r.thresholds.green && sg.red === r.thresholds.red && sg.direction === r.thresholds.direction;
      if (sg.blocked) {
        cells.sugg.append(el('span', { class: 'sugg-rule muted', text: rule(sg) }), el('span', { class: 'sugg-line' },
          el('span', { class: 'chip chip-brak chip-small', title: sg.blocked },
            el('span', { class: 'chip-icon', 'aria-hidden': 'true', text: '–' }), el('span', { text: 'Nie zalecana' }))));
      } else {
        cells.sugg.append(el('span', { class: 'sugg-rule', text: rule(sg) }), el('span', { class: 'sugg-line' }, verdictChip(sg.verdict, true), el('button', {
          type: 'button', class: 'button button-small', disabled: same ? '' : null,
          text: same ? 'Zastosowano' : 'Zastosuj', onclick: () => applySuggestion(kpi),
          title: `Ustaw sugerowane progi dla „${kpi.name}”`,
        })));
      }
    } else {
      cells.sugg.append(el('span', { class: 'muted', text: r.direction ? 'za mało danych' : 'wybierz kierunek' }));
    }
  }

  // ---------- podgląd raportu: ostatni kwartał ----------

  function distanceText(kpi, r, i) {
    const v = kpi.values[i];
    const t = r.thresholdsByIndex[i];
    const sign = t.direction === 'up' ? 1 : -1;
    const st = r.statuses[i];
    const unitTxt = (d) => {
      const u = kpi.unit === '%' ? ' p.p.' : kpi.unit ? ' ' + kpi.unit : '';
      const sg = isNum(r.sigma) && r.sigma > 0 ? ` (${(Math.abs(d) / r.sigma).toLocaleString('pl-PL', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}σ)` : '';
      return fmt(Math.abs(d), kpi) + u + sg;
    };
    if (st === 'G') return `${unitTxt(sign * (v - t.green))} nad progiem zielonym`;
    if (st === 'A') return `${unitTxt(sign * (t.green - v))} do zielonego, ${unitTxt(sign * (v - t.red))} nad czerwonym`;
    return `${unitTxt(sign * (t.red - v))} do wyjścia z czerwonego`;
  }

  function renderReport() {
    const tbody = $('#report-table tbody');
    tbody.replaceChildren();
    let lastQ = null;
    for (const kpi of state.data.kpis) {
      const r = state.results.get(kpi.name);
      let i = kpi.values.length - 1;
      while (i >= 0 && !isNum(kpi.values[i])) i--;
      if (i < 0) continue;
      lastQ = Math.max(lastQ === null ? -Infinity : lastQ, state.data.start + i);
      const cells = [];
      if (!r.valid) {
        cells.push(el('td', { colspan: '7', class: 'muted', text: r.error }));
      } else {
        const raw = r.statuses[i];
        const shown = r.ruled ? r.ruled.statuses[i] : raw;
        const p = r.detection.enough ? r.detection.points[i] : null;
        const notes = [];
        if (r.ruled && shown !== raw) notes.push(`bez reguły: ${STATUS[raw].name}`);
        if (r.amberRun && r.amberRun.open && r.amberRun.len >= 2) notes.push(`bursztyn od ${r.amberRun.len} kw.`);
        if (r.seasonalThresholds) notes.push('progi sezonowe');
        if (r.history && r.history.statuses[i] !== raw) notes.push(`wg progów z tamtego czasu: ${STATUS[r.history.statuses[i]].name}`);
        if (r.rate && r.rate.uncertain[i]) notes.push(`w granicach błędu z bazy (z bazą: ${STATUS[r.rate.aware[i]].name})`);
        let anomaly = el('span', { class: 'muted', text: '—' });
        if (p && (p.severity === 'anomalia' || p.severity === 'obserwacja')) {
          const bad = isNum(p.expected) && (r.direction === 'up' ? p.value < p.expected : p.value > p.expected);
          anomaly = el('span', { class: 'chip chip-small chip-' + (p.severity === 'anomalia' ? 'anomalia' : 'obserwacja') },
            el('span', { class: 'chip-icon', 'aria-hidden': 'true', text: p.severity === 'anomalia' ? '!' : '?' }),
            el('span', { text: (p.severity === 'anomalia' ? 'anomalia' : 'do obserwacji') + (bad ? ', niekorzystna' : ', korzystna') }));
        }
        let pathTxt = el('span', { class: 'muted', text: '—' });
        if (r.path && r.path.valid && r.path.statuses[i]) {
          const ps = PATH_STATUS[r.path.statuses[i]];
          pathTxt = el('span', { class: 'chip chip-small chip-' + ps.chip },
            el('span', { class: 'chip-icon', 'aria-hidden': 'true', text: ps.icon }), el('span', { text: ps.label }));
        }
        cells.push(
          el('td', { 'data-label': 'Status' }, el('span', { class: 'status-cell' },
            el('span', { class: 'strip-chip st-bg-' + shown, 'aria-hidden': 'true', text: STATUS[shown].letter }), STATUS[shown].name)),
          el('td', { 'data-label': 'Trend' }, trendBadge(kpi, r)),
          el('td', { 'data-label': 'Odległość od progu' }, distanceText(kpi, r, i)),
          el('td', { 'data-label': 'Ścieżka' }, pathTxt),
          el('td', { 'data-label': 'Anomalia' }, anomaly),
          el('td', { 'data-label': 'Uwagi', class: 'notes-cell', text: notes.join('; ') || '—' }));
      }
      tbody.append(el('tr', {},
        el('th', { scope: 'row' }, kpi.name),
        el('td', { class: 'num', 'data-label': 'Wynik' }, withUnit(fmt(kpi.values[i], kpi), kpi),
          kpi.counts && kpi.counts.den[i] > 0 ? el('span', { class: 'muted note', text: ` ${kpi.counts.num[i].toLocaleString('pl-PL')} z ${kpi.counts.den[i].toLocaleString('pl-PL')}` }) : null,
          i < kpi.values.length - 1 ? el('span', { class: 'muted note', text: ` (${quarterLabel(state.data.start + i)})` }) : null),
        ...cells));
    }
    $('#report-quarter').textContent = lastQ !== null ? quarterLabel(lastQ) : '';
    $('#report-rule').textContent = state.rule === 'potwierdzenie' ? 'kolor z potwierdzeniem przez 2 kw.'
      : state.rule === 'histereza' ? 'kolor z histerezą 0,5σ' : 'kolor bez reguły zmiany';
  }

  // ---------- podsumowanie ----------

  function renderSummary() {
    const counts = { dobra: 0, korekta: 0, zla: 0, brak: 0 };
    for (const r of state.results.values()) counts[r.verdict]++;
    const n = state.results.size;
    const parts = ['zla', 'korekta', 'dobra', 'brak'].filter((k) => counts[k]).map((k) => {
      const v = VERDICT[k];
      return el('span', { class: 'chip chip-' + v.chip },
        el('span', { class: 'chip-icon', 'aria-hidden': 'true', text: v.icon }),
        el('span', { text: `${v.label}: ${counts[k]}` }));
    });
    const win = state.window ? `ostatnie ${state.window} kw.` : 'cała historia';
    $('#summary').replaceChildren(
      el('h2', { text: `Wynik testu: ${n} ${plural(n, 'wskaźnik', 'wskaźniki', 'wskaźników')}` }),
      el('p', { class: 'summary-line' }, ...parts,
        el('span', { class: 'muted', text: `okno: ${win} · ${quarterLabel(state.data.start)} – ${quarterLabel(state.data.end)}` })));
  }

  // ---------- karty ----------

  function slug(s) {
    return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  function renderCards() {
    const grid = $('#cards');
    grid.replaceChildren();
    for (const kpi of state.data.kpis) {
      const card = el('article', { class: 'rag-card', id: 'karta-' + slug(kpi.name) },
        el('div', { class: 'rag-card-body' }), pathForm(kpi));
      grid.append(card);
      renderCard(kpi, card);
    }
  }

  function renderCard(kpi, card) {
    card = card || document.getElementById('karta-' + slug(kpi.name));
    const r = state.results.get(kpi.name);
    const host = el('div', { class: 'chart-host' });
    // Formularz ścieżki jest poza przerysowywaną częścią karty, żeby pisanie nie gubiło fokusu.
    card.querySelector('.rag-card-body').replaceChildren(...[
      el('header', { class: 'rag-card-head' },
        el('div', {},
          el('h3', { class: 'chart-title', text: kpi.name }),
          el('p', { class: 'muted', text: [kpi.unit, r.direction === 'up' ? 'więcej = lepiej' : r.direction === 'down' ? 'mniej = lepiej' : '', r.valid ? rule(r.thresholds) : ''].filter(Boolean).join(' · ') })),
        verdictChip(r.verdict)),
      host,
      metrics(kpi, r),
      thresholdNotes(kpi, r),
      findingsList(r),
      pathSummary(kpi, r)].filter(Boolean));
    drawChart(host, kpi, r);
  }

  function metrics(kpi, r) {
    if (!r.valid) return el('p', { class: 'row-error', text: r.error + (r.suggestion ? ' Poniżej sugestia na podstawie historii.' : '') });
    const items = [
      ['Kwartały w oknie', String(r.n)],
      ['Rozkład Z / B / C', distBar(r.all.shares)],
      ['Zmiany statusu', `${r.changes} z ${r.pairs}`, `losowo ≈ ${pct(r.randomChangeRate)}`],
      ['Bursztyn → czerwony', r.amberEvents ? `${r.amberThenRed} z ${r.amberEvents}` : '—', 'w ciągu 2 kw.'],
      ['Czerwony po bursztynie', r.intoRed ? `${r.intoRedFromAmber} z ${r.intoRed}` : '—', 'wejść w czerwony'],
      ['Trend', trendBadge(kpi, r), r.trend ? `${slopeText(r.trend.slope, kpi)}, ${pText(r.trend.p)}` : ''],
      ['Szerokość bursztynu', sigmaText(r.amberRatio), isNum(r.sigma) ? `σ ≈ ${withUnit(fmt(r.sigma, { ...kpi, decimals: Math.max(kpi.decimals, 1) }), kpi)}` : ''],
    ];
    const dl = el('dl', { class: 'metrics' });
    if (r.rate) {
      const b = r.rate;
      items.push(
        ['Baza (ost. 4 kw.)', `${b.recentMin.toLocaleString('pl-PL')}–${b.recentMax.toLocaleString('pl-PL')}`, b.denUnit],
        ['Błąd z bazy (1σ)', `±${b.seMin.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} p.p.`, 'w najmniejszym kwartale'],
        ['Potrzebna baza', isNum(b.nMin) ? `${b.nMin.toLocaleString('pl-PL')} / ${b.nRec.toLocaleString('pl-PL')}` : '—', 'minimum / zalecana'],
      );
    }
    const TERM = { 'Baza (ost. 4 kw.)': 'baza', 'Błąd z bazy (1σ)': 'blad-z-bazy', 'Potrzebna baza': 'minimalna-proba', 'Rozkład Z / B / C': 'rozklad-docelowy', 'Zmiany statusu': 'migotanie', 'Bursztyn → czerwony': 'strefa-bursztynowa',
      'Trend': 'trend', 'Szerokość bursztynu': 'strefa-bursztynowa' };
    for (const [label, value, note] of items) {
      dl.append(el('div', {},
        el('dt', {}, TERM[label] ? termLink(label, TERM[label]) : label),
        el('dd', {}, value, note ? el('span', { class: 'muted note', text: note }) : null)));
    }
    return dl;
  }

  function findingsList(r) {
    const wrap = el('div', { class: 'findings' });
    const ul = el('ul');
    for (const f of r.findings) {
      ul.append(el('li', { class: 'finding finding-' + f.level },
        el('span', { class: 'finding-icon', 'aria-hidden': 'true', text: LEVEL[f.level].icon }),
        el('div', {},
          el('strong', {}, window.Glossary && window.Glossary.forCode(f.code) ? termLink(f.title, window.Glossary.CODE_TO_TERM[f.code]) : f.title),
          el('span', { class: 'sr-only', text: ` (${LEVEL[f.level].label})` }),
          el('p', { text: f.text }))));
    }
    if (r.findings.length) wrap.append(ul);
    const sg = r.suggestion;
    if (sg && sg.blocked) {
      wrap.append(el('p', { class: 'sugg-note' }, el('strong', { text: 'Sugestia nie jest zalecana: ' }),
        `${sg.blocked} (Gdyby ją zastosować: ${rule(sg)}.)`));
    } else if (sg) {
      const better = rank(sg.verdict) > rank(r.verdict);
      const issues = sg.findings.filter((f) => f.level === 'problem' || f.level === 'uwaga').map((f) => f.title.toLowerCase());
      wrap.append(el('p', { class: 'sugg-note' },
        el('strong', { text: 'Sugestia: ' }),
        `${rule(sg)} (${sg.method === 'szum' ? 'metoda szumu' : 'kwantyle'}, ${sg.n} kw. od ${quarterLabel(state.data.start + sg.fromIndex)}). `,
        `W oknie dałaby rozkład ${['G', 'A', 'R'].map((k) => pct(sg.shares[k])).join(' / ')}; ocena: ${VERDICT[sg.verdict].label.toLowerCase()}`,
        issues.length ? ` (${issues.join(', ')})` : '',
        r.valid && !better && sg.verdict !== 'dobra' ? '. Sama zmiana wartości progów nie rozwiązuje problemu.' : '.'));
    }
    return wrap;
  }

  // Reguła zmiany koloru, progi sezonowe i historia progów — krótkie notki pod metrykami.
  function thresholdNotes(kpi, r) {
    if (!r.valid) return null;
    const notes = [];
    if (r.ruled) {
      const name = r.ruled.rule === 'potwierdzenie' ? 'Potwierdzenie przez 2 kw.' : 'Histereza 0,5σ';
      notes.push(el('p', {}, el('strong', { text: `${name}: ` }),
        `zmiany statusu ${r.changes} → ${r.ruled.changes} (w oknie). `
        + `W ${r.ruled.later} kw. gorszy kolor pojawił się później lub wcale (odfiltrowany szum albo opóźnienie reakcji), `
        + `w ${r.ruled.longer} kw. gorszy kolor utrzymał się dłużej (brak przedwczesnego „powrotu do zielonego”).`));
    }
    if (r.seasonalThresholds) {
      const q = [0, 1, 2, 3].map((k) => {
        const i = r.thresholdsByIndex.findIndex((_, j) => (state.data.start + j) % 4 === k);
        return i < 0 ? null : `Q${k + 1}: ${ruleRounded(r.thresholdsByIndex[i], kpi)}`;
      }).filter(Boolean);
      notes.push(el('p', {}, el('strong', { text: 'Progi sezonowe: ' }), q.join('; ') + '.'));
    }
    if (r.history) {
      const entries = r.history.entries.map((e, k, a) => {
        const t = k === a.length - 1 ? r.thresholds : { ...r.thresholds, green: e.green, red: e.red };
        return `od ${quarterLabel(e.fromQ)}: ${rule(t)}`;
      });
      notes.push(el('p', {}, el('strong', { text: 'Historia progów: ' }), entries.join('; ') + '. ',
        el('span', { class: 'muted', text: 'Ocena kalibracji używa obecnych progów; pasek „Wtedy” pokazuje kolory z progów obowiązujących w danym kwartale.' })));
    }
    return notes.length ? el('div', { class: 'thr-notes' }, ...notes) : null;
  }

  // ---------- ścieżka dojścia do celu ----------

  function pathForm(kpi) {
    const thr = state.thr.get(kpi.name) || {};
    const path = thr.path || {};
    const qText = (q) => (isNum(q) ? quarterLabel(q) : '');
    const target = el('input', { class: 'thr-input', inputmode: 'decimal', autocomplete: 'off', value: fmtThr(path.target), placeholder: 'np. 15' });
    const deadline = el('input', { class: 'q-input', autocomplete: 'off', value: qText(path.targetQ), placeholder: 'np. 2027-Q4' });
    const startQ = el('input', { class: 'q-input', autocomplete: 'off', value: qText(path.startQ), placeholder: quarterLabel(Math.max(state.data.start, state.data.end - 8)) });
    const tol = el('input', { class: 'thr-input tol-input', type: 'number', min: '0', step: '0.5', value: String(isNum(path.tolerance) ? path.tolerance : Rag.RULES.pathTolerance) });
    const err = el('p', { class: 'row-error path-error', 'aria-live': 'polite' });
    const apply = () => {
      const tv = parseNumber(String(target.value).replace('−', '-')).value;
      const dq = parseQuarter(deadline.value);
      const sqRaw = startQ.value.trim();
      const sq = sqRaw ? parseQuarter(sqRaw) : Math.max(state.data.start, state.data.end - 8);
      const tl = Number(tol.value);
      const cur = state.thr.get(kpi.name) || blankThr(kpi);
      err.textContent = '';
      if (!target.value.trim() && !deadline.value.trim()) {
        delete cur.path;
      } else if (!isNum(tv) || dq === null || sq === null) {
        err.textContent = !isNum(tv) ? 'Podaj wartość celu.' : 'Kwartał w formacie 2027-Q4.';
        return;
      } else {
        cur.path = { target: tv, targetQ: dq, startQ: sq, tolerance: Number.isFinite(tl) && tl >= 0 ? tl : Rag.RULES.pathTolerance };
      }
      state.thr.set(kpi.name, cur);
      refresh(kpi);
    };
    for (const i of [target, deadline, startQ, tol]) i.addEventListener('change', apply);
    const clear = el('button', { type: 'button', class: 'button button-small button-ghost', text: 'Usuń ścieżkę', onclick: () => {
      target.value = ''; deadline.value = ''; startQ.value = ''; apply();
    } });
    const field = (label, input, hint) => el('label', { class: 'path-field' }, el('span', { text: label }), input, hint ? el('span', { class: 'muted', text: hint }) : null);
    return el('details', { class: 'path-box', open: thr.path ? '' : null },
      el('summary', { text: 'Ścieżka dojścia do celu' }),
      el('p', { class: 'muted path-help', text: 'Liniowo od wartości w kwartale startu do celu w terminie. Kwartał jest zielony, gdy wynik jest na ścieżce lub lepszy, bursztynowy, gdy jest gorszy o mniej niż tolerancja, czerwony przy większym odchyleniu.' }),
      el('div', { class: 'path-fields' },
        field('Cel', target, kpi.unit || null),
        field('Termin', deadline),
        field('Start ścieżki', startQ),
        field('Tolerancja', tol, '× σ szumu'),
        clear),
      err);
  }

  function pathSummary(kpi, r) {
    const p = r.path;
    if (!p) return null;
    if (!p.valid) return el('p', { class: 'row-error', text: 'Ścieżka: ' + p.error });
    const L = p.last;
    const ps = PATH_STATUS[L.status];
    const u = (v) => withUnit(fmt(v, { ...kpi, decimals: Math.max(kpi.decimals, 1) }), kpi);
    const diff = (v) => (kpi.unit === '%' ? fmt(Math.abs(v), { ...kpi, decimals: Math.max(kpi.decimals, 1) }) + ' p.p.' : u(Math.abs(v)));
    const pr = p.projection;
    const lastQ = state.data.start + L.index;
    const parts = [
      `${quarterLabel(lastQ)}: ${u(L.value)} wobec ścieżki ${u(L.path)} — `
        + (Math.abs(L.gap) < 0.5 * Math.pow(10, -Math.max(kpi.decimals, 1)) ? 'dokładnie na ścieżce'
          : L.gap > 0 ? `lepiej o ${diff(L.gap)}` : `gorzej o ${diff(L.gap)}`)
        + ` (tolerancja ${diff(p.tol)}).`,
    ];
    if (isNum(pr.requiredSlope)) {
      parts.push(`Do celu ${u(p.target)} w ${quarterLabel(p.targetQ)} potrzeba ${slopeText(pr.requiredSlope, kpi)}`
        + (isNum(pr.slope) ? `, bieżące tempo to ${slopeText(pr.slope, kpi)}.` : '.'));
      if (isNum(pr.atTarget)) {
        parts.push(`Przy obecnym tempie w ${quarterLabel(p.targetQ)} ok. ${u(pr.atTarget)} — `
          + (pr.onTrack ? 'cel w zasięgu.' : 'cel nie zostanie osiągnięty w terminie'
            + (pr.reachQ ? ` (przy tym tempie: ${quarterLabel(pr.reachQ)}).` : ', bo trend nie zmierza w stronę celu.')));
      }
    } else {
      parts.push(`Termin celu (${quarterLabel(p.targetQ)}) minął: ` + (sign(r) * (L.value - p.target) >= 0 ? 'cel osiągnięty.' : 'cel nieosiągnięty.'));
    }
    const c = p.counts.counts;
    parts.push(`Od ${quarterLabel(p.startQ)}: na ścieżce ${c.G}, lekko za ${c.A}, wyraźnie za ${c.R} kw.`);
    return el('div', { class: 'path-summary' },
      el('div', { class: 'path-head' }, el('strong', { text: 'Względem ścieżki' }),
        el('span', { class: 'chip chip-small chip-' + ps.chip }, el('span', { class: 'chip-icon', 'aria-hidden': 'true', text: ps.icon }), el('span', { text: ps.label }))),
      el('p', { text: parts.join(' ').replace(/\.\./g, '.') }));
  }

  function sign(r) {
    return r.direction === 'up' ? 1 : -1;
  }

  function rank(v) {
    return { brak: 0, zla: 1, korekta: 2, dobra: 3 }[v];
  }

  // ---------- wykres ----------

  function niceTicks(min, max, count) {
    if (min === max) { min -= 1; max += 1; }
    const step0 = (max - min) / count;
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const norm = step0 / mag;
    const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
    return { lo, hi, ticks };
  }

  function drawChart(host, kpi, r) {
    const values = kpi.values;
    const n = values.length;
    const width = Math.max(260, host.clientWidth || 380);
    const stripH = 16;
    const hasPath = !!(r.path && r.path.valid);
    // paski statusów: RAG, po regule zmiany koloru, według progów z tamtego czasu, względem ścieżki
    const strips = [{ label: 'RAG', statuses: r.statuses }];
    if (r.ruled) strips.push({ label: 'Po regule', statuses: r.ruled.statuses });
    if (r.rate) strips.push({ label: 'Z bazą', statuses: r.rate.aware });
    if (r.history) strips.push({ label: 'Wtedy', statuses: r.history.statuses });
    if (hasPath) strips.push({ label: 'Ścieżka', statuses: r.path.statuses, sparse: true });
    const extra = (strips.length - 1) * (stripH + 4);
    const height = 220 + extra;
    const m = { top: 10, right: 34, bottom: 26 + stripH + 6 + extra, left: strips.length > 1 ? 68 : 52 };
    const iw = width - m.left - m.right;
    const ih = height - m.top - m.bottom;

    const vals = values.filter(isNum);
    const vLo = Math.min(...vals);
    const vHi = Math.max(...vals);
    const range = vHi - vLo || Math.abs(vHi) || 1;
    // Progi daleko od danych nie mogą spłaszczyć wykresu: oś sięga najwyżej o 1 zakres danych poza nie.
    const thrVals = [];
    if (r.valid) for (const t of r.thresholdsByIndex) thrVals.push(t.green, t.red);
    if (r.history) for (const t of r.history.thresholdsByIndex) thrVals.push(t.green, t.red);
    if (r.suggestion && !r.suggestion.blocked) thrVals.push(r.suggestion.green, r.suggestion.red);
    if (hasPath) thrVals.push(...r.path.values.filter(isNum));
    const lim = [vLo - range, vHi + range];
    const inRange = thrVals.filter(isNum).map((v) => Math.min(Math.max(v, lim[0]), lim[1]));
    const lo0 = Math.min(vLo, ...inRange) - range * 0.08;
    const hi0 = Math.max(vHi, ...inRange) + range * 0.08;
    const { lo: yLo, hi: yHi, ticks } = niceTicks(lo0, hi0, 4);

    const x = (i) => m.left + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
    const y = (v) => m.top + ih - ((Math.min(Math.max(v, yLo), yHi) - yLo) / (yHi - yLo)) * ih;
    const step = n > 1 ? iw / (n - 1) : iw;

    const root = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img',
      'aria-label': `${kpi.name}: wartości kwartalne na tle stref RAG` + (r.valid ? `, ${rule(r.thresholds)}` : '') });
    const clipId = 'clip-' + Math.random().toString(36).slice(2);
    const defs = svg('defs');
    const clip = svg('clipPath', { id: clipId });
    clip.append(svg('rect', { x: m.left - step / 2, y: m.top, width: iw + step, height: ih }));
    defs.append(clip);
    root.append(defs);
    const plot = svg('g', { 'clip-path': `url(#${clipId})` });
    root.append(plot);

    // strefy RAG
    const left = m.left - step / 2;
    const zoneW = iw + step;
    const zonesFor = (t, x0, w) => {
      const yG = y(t.green);
      const yR = y(t.red);
      const top = m.top;
      const bottom = m.top + ih;
      const zones = t.direction === 'up'
        ? [['G', top, yG], ['A', yG, yR], ['R', yR, bottom]]
        : [['R', top, yR], ['A', yR, yG], ['G', yG, bottom]];
      for (const [k, a, b] of zones) {
        if (b - a > 0.5) plot.append(svg('rect', { x: x0, y: a, width: w, height: b - a, class: 'zone zone-' + k }));
      }
    };
    if (r.valid) {
      // progi sezonowe: strefy kwartał po kwartale; stałe: jeden prostokąt (bez szwów)
      if (r.seasonalThresholds) r.thresholdsByIndex.forEach((t, i) => zonesFor(t, x(i) - step / 2, step + 0.5));
      else zonesFor(r.thresholds, left, zoneW);
    }

    // siatka i oś Y
    for (const t of ticks) {
      root.append(svg('line', { x1: m.left, x2: m.left + iw, y1: y(t), y2: y(t), class: t === yLo ? 'axis' : 'grid grid-rag' }));
      root.append(svg('text', { x: m.left - 8, y: y(t), class: 'tick', 'text-anchor': 'end', 'dominant-baseline': 'middle' },
        t.toLocaleString('pl-PL', { maximumFractionDigits: 3 })));
    }

    // progi bieżące (linie + etykiety po prawej) i sugerowane (przerywane)
    const labelYs = [];
    const thrLine = (v, cls, label) => {
      const yy = y(v);
      const clipped = v > yHi || v < yLo;
      if (!clipped) plot.append(svg('line', { x1: left, x2: left + zoneW, y1: yy, y2: yy, class: cls }));
      if (label) {
        // Etykiety Z / C nie mogą na siebie nachodzić przy bliskich progach.
        let ly = yy;
        for (const other of labelYs) if (Math.abs(ly - other) < 11) ly = other + (ly >= other ? 11 : -11);
        labelYs.push(ly);
        root.append(svg('text', { x: m.left + iw + step / 2 + 4, y: ly, class: 'thr-label', 'dominant-baseline': 'middle' },
          (clipped ? (v > yHi ? '↑' : '↓') : '') + label));
      }
    };
    if (r.suggestion && !r.suggestion.blocked) {
      thrLine(r.suggestion.green, 'thr-sugg', null);
      thrLine(r.suggestion.red, 'thr-sugg', null);
    }
    // ścieżka dojścia do celu
    if (hasPath) {
      let pd = '';
      r.path.values.forEach((pv, i) => { if (isNum(pv)) pd += (pd ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(pv).toFixed(1); });
      plot.append(svg('path', { d: pd, class: 'path-line' }));
    }
    // progi zmienne w czasie (sezonowe / z tamtego czasu): linie schodkowe
    const stepLine = (arr, key, cls) => {
      let d = '';
      arr.forEach((t, i) => { d += `${i ? 'L' : 'M'}${(x(i) - step / 2).toFixed(1)},${y(t[key]).toFixed(1)}H${(x(i) + step / 2).toFixed(1)}`; });
      plot.append(svg('path', { d, class: cls }));
    };
    if (r.history) {
      stepLine(r.history.thresholdsByIndex, 'green', 'thr-hist');
      stepLine(r.history.thresholdsByIndex, 'red', 'thr-hist');
    }
    if (r.valid) {
      const lastT = r.thresholdsByIndex[n - 1];
      if (r.seasonalThresholds) {
        stepLine(r.thresholdsByIndex, 'green', 'thr-line');
        stepLine(r.thresholdsByIndex, 'red', 'thr-line');
        thrLine(lastT.green, 'thr-none', 'Z');
        if (lastT.red !== lastT.green) thrLine(lastT.red, 'thr-none', 'C');
      } else {
        thrLine(r.thresholds.green, 'thr-line', 'Z');
        if (r.thresholds.red !== r.thresholds.green) thrLine(r.thresholds.red, 'thr-line', 'C');
      }
    }

    // linia wartości
    let d = '';
    let pen = false;
    values.forEach((v, i) => {
      if (!isNum(v)) { pen = false; return; }
      d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1);
      pen = true;
    });
    plot.append(svg('path', { d, class: 'value' }));

    // punkty: kolor = status, pierścień = anomalia
    const det = r.detection;
    values.forEach((v, i) => {
      if (!isNum(v)) return;
      const s = r.statuses[i];
      if (det.enough && det.points[i].severity === 'anomalia') {
        root.append(svg('circle', { cx: x(i), cy: y(v), r: 7.5, class: 'mark-ring' }));
      }
      root.append(svg('circle', { cx: x(i), cy: y(v), r: 4, class: 'mark-status ' + (s ? 'st-' + s : 'st-none') }));
    });

    // oś X: lata przy Q1
    const yearEvery = Math.ceil((n / 4) / Math.max(1, Math.floor(iw / 48)));
    const axisY = m.top + ih;
    for (let i = 0; i < n; i++) {
      const q = state.data.start + i;
      const isQ1 = q % 4 === 0;
      root.append(svg('line', { x1: x(i), x2: x(i), y1: axisY, y2: axisY + (isQ1 ? 5 : 3), class: 'axis' }));
      const year = Math.floor(q / 4);
      if (isQ1 && year % yearEvery === 0) {
        root.append(svg('text', { x: x(i), y: axisY + 16, class: 'tick', 'text-anchor': i === 0 ? 'start' : 'middle' }, String(year)));
      }
    }

    // paski statusów: RAG i (opcjonalnie) względem ścieżki
    const stripY = axisY + 26;
    const cellW = Math.max(1, step - 2);
    const showLetters = cellW >= 11;
    const strip = (statuses, yy, label, sparse) => {
      if (label) root.append(svg('text', { x: m.left - step / 2 - 6, y: yy + stripH / 2 + 0.5, class: 'tick strip-label', 'text-anchor': 'end', 'dominant-baseline': 'middle' }, label));
      for (let i = 0; i < n; i++) {
        const st = statuses[i];
        if (!st && sparse) continue;
        const cx = x(i);
        root.append(svg('rect', { x: cx - cellW / 2, y: yy, width: cellW, height: stripH, rx: 2, class: 'strip ' + (st ? 'st-' + st : 'st-none') }));
        if (st && showLetters) {
          root.append(svg('text', { x: cx, y: yy + stripH / 2 + 0.5, class: 'strip-letter st-text-' + st, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, STATUS[st].letter));
        }
      }
    };
    strips.forEach((sp, k) => strip(sp.statuses, stripY + k * (stripH + 4), strips.length > 1 ? sp.label : null, sp.sparse));

    // kwartały poza oknem analizy
    if (r.from > 0) {
      root.append(svg('rect', { x: 0, y: 0, width: x(r.from) - step / 2, height: height, class: 'outside' }));
    }

    // interakcja
    const cross = svg('line', { y1: m.top, y2: stripY + stripH + extra, class: 'crosshair', visibility: 'hidden' });
    root.append(cross);
    const hit = svg('rect', { x: m.left - step / 2, y: 0, width: iw + step, height, fill: 'transparent', tabindex: '0', class: 'hit' });
    root.append(hit);
    const idxFromEvent = (e) => {
      const box = root.getBoundingClientRect();
      const px = ((e.clientX - box.left) / box.width) * width;
      return Math.max(0, Math.min(n - 1, Math.round(((px - m.left) / iw) * (n - 1))));
    };
    let focusIdx = n - 1;
    const show = (i, cx, cy) => {
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      cross.setAttribute('visibility', 'visible');
      showTooltip(kpi, r, i, cx, cy);
    };
    const showAt = (i) => {
      const b = root.getBoundingClientRect();
      show(i, b.left + (x(i) / width) * b.width, b.top + m.top);
    };
    const hide = () => { cross.setAttribute('visibility', 'hidden'); $('#tooltip').hidden = true; };
    hit.addEventListener('pointermove', (e) => show(idxFromEvent(e), e.clientX, e.clientY));
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('focus', () => showAt(focusIdx));
    hit.addEventListener('blur', hide);
    hit.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      focusIdx = Math.max(0, Math.min(n - 1, focusIdx + (e.key === 'ArrowLeft' ? -1 : 1)));
      showAt(focusIdx);
    });

    host.replaceChildren(root);
  }

  function showTooltip(kpi, r, i, clientX, clientY) {
    const tip = $('#tooltip');
    const v = kpi.values[i];
    const s = r.statuses[i];
    const p = r.detection.enough ? r.detection.points[i] : null;
    const rows = [
      el('div', { class: 'tip-head' }, el('span', { text: quarterLabel(state.data.start + i) }),
        i < r.from ? el('span', { class: 'muted', text: 'poza oknem' }) : null),
      tipRow(withUnit(fmt(v, kpi), kpi), 'Wartość'),
      tipRow(s ? STATUS[s].name : '—', 'Status', s ? 'rag-dot rag-' + s : null),
    ];
    if (r.valid && (r.seasonalThresholds || r.history)) rows.push(tipRow(ruleRounded(r.thresholdsByIndex[i], kpi), 'Progi (obecne)'));
    if (kpi.counts && kpi.counts.den[i] > 0) {
      rows.push(tipRow(`${kpi.counts.num[i].toLocaleString('pl-PL')} z ${kpi.counts.den[i].toLocaleString('pl-PL')}`, kpi.counts.denUnit));
      if (r.rate && isNum(r.rate.lo[i])) rows.push(tipRow(`${fmt(r.rate.lo[i], { decimals: 1 })} – ${fmt(r.rate.hi[i], { decimals: 1 })}%`, 'Przedział 95%'));
      if (r.rate && r.rate.aware[i] && r.rate.aware[i] !== s) rows.push(tipRow(STATUS[r.rate.aware[i]].name, 'Z bazą', 'rag-dot rag-' + r.rate.aware[i]));
    }
    if (r.ruled && r.ruled.statuses[i] && r.ruled.statuses[i] !== s) rows.push(tipRow(STATUS[r.ruled.statuses[i]].name, 'Po regule', 'rag-dot rag-' + r.ruled.statuses[i]));
    if (r.history && r.history.statuses[i]) {
      rows.push(tipRow(ruleRounded(r.history.thresholdsByIndex[i], kpi), 'Progi wtedy'));
      if (r.history.statuses[i] !== s) rows.push(tipRow(STATUS[r.history.statuses[i]].name, 'Kolor wtedy', 'rag-dot rag-' + r.history.statuses[i]));
    }
    if (r.path && r.path.valid && isNum(r.path.values[i])) {
      rows.push(tipRow(withUnit(fmt(r.path.values[i], { ...kpi, decimals: Math.max(kpi.decimals, 1) }), kpi), 'Ścieżka', 'key-path'));
      const ps = r.path.statuses[i];
      if (ps) rows.push(tipRow(PATH_STATUS[ps].name, 'Względem ścieżki', 'rag-dot rag-' + ps));
    }
    if (r.suggestion && !r.suggestion.blocked && isNum(v)) {
      const ss = Rag.classify(v, r.suggestion);
      if (ss) rows.push(tipRow(STATUS[ss].name, 'Przy sugestii', 'rag-dot rag-' + ss));
    }
    if (p && p.severity === 'anomalia') rows.push(tipRow(`z = ${p.z.toLocaleString('pl-PL', { maximumFractionDigits: 1, minimumFractionDigits: 1 }).replace('-', '−')}`, 'Anomalia'));
    tip.replaceChildren(...rows);
    tip.hidden = false;
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    let leftPx = clientX + 14;
    if (leftPx + w > window.innerWidth - 8) leftPx = clientX - w - 14;
    let top = clientY - h - 10;
    if (top < 8) top = clientY + 16;
    tip.style.left = Math.max(8, leftPx) + 'px';
    tip.style.top = top + 'px';
  }

  function tipRow(value, label, keyClass) {
    return el('div', { class: 'tip-row' },
      el('span', { class: 'tip-key ' + (keyClass || ''), 'aria-hidden': 'true' }),
      el('strong', { text: value }),
      el('span', { class: 'muted', text: label }));
  }

  // ---------- odświeżanie ----------

  function refresh(kpi) {
    evaluateOne(kpi);
    updateRow(kpi);
    renderCard(kpi);
    renderSummary();
    renderReport();
  }

  function renderAll() {
    for (const kpi of state.data.kpis) updateRow(kpi);
    renderSummary();
    renderReport();
    renderCards();
  }

  function rerun() {
    evaluateAll();
    renderAll();
  }

  function readTarget() {
    const get = (k) => Math.max(0, Number($('#t-' + k).value) || 0);
    const t = { G: get('G'), A: get('A'), R: get('R') };
    const sum = t.G + t.A + t.R;
    const box = $('#target-msg');
    if (box) box.remove();
    if (Math.round(sum) !== 100) {
      $('.target').after(el('p', { id: 'target-msg', class: 'msg msg-warn target-msg', text: `Udziały sumują się do ${sum}% — przeskalowano do 100%.` }));
    }
    state.target = sum > 0 ? { G: t.G / sum, A: t.A / sum, R: t.R / sum } : { ...Rag.DEFAULT_TARGET };
  }

  function exportThresholds() {
    const lines = ['wskaznik;kierunek;prog_zielony;prog_czerwony;od_kwartalu;progi_sezonowe;cel;termin_celu;start_sciezki;tolerancja_sigma'];
    const q = (s) => (/[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
    const num = (v) => (isNum(v) ? String(v).replace('.', ',') : '');
    for (const kpi of state.data.kpis) {
      const t = state.thr.get(kpi.name);
      const pth = t.path;
      const dir = t.direction === 'up' ? 'wyżej' : t.direction === 'down' ? 'niżej' : '';
      const tail = [t.seasonal ? 'tak' : '',
        pth ? num(pth.target) : '', pth ? quarterLabel(pth.targetQ) : '', pth && isNum(pth.startQ) ? quarterLabel(pth.startQ) : '',
        pth ? num(pth.tolerance) : ''];
      // historia progów: wiersz na każdy wpis, ostatni = progi bieżące (także po edycji w tabeli)
      const entries = t.history && t.history.length > 1 ? t.history : [{ fromQ: null }];
      entries.forEach((e, k) => {
        const last = k === entries.length - 1;
        lines.push([q(kpi.name), dir, num(last ? t.green : e.green), num(last ? t.red : e.red),
          isNum(e.fromQ) ? quarterLabel(e.fromQ) : '', ...(last ? tail : ['', '', '', '', ''])].join(';'));
      });
    }
    download('\uFEFF' + lines.join('\n') + '\n', 'progi-rag.csv');
  }


  function download(text, name) {
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function readFile(input, cb) {
    const file = input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => cb(reader.result, file.name);
    reader.readAsText(file, 'utf-8');
    input.value = '';
  }

  function init() {
    $('#window').addEventListener('change', (e) => { state.window = Number(e.target.value); rerun(); });
    $('#method').addEventListener('change', (e) => { state.method = e.target.value; rerun(); });
    $('#rule').addEventListener('change', (e) => { state.rule = e.target.value; rerun(); });
    for (const k of ['G', 'A', 'R']) $('#t-' + k).addEventListener('change', () => { readTarget(); rerun(); });
    $('#file').addEventListener('change', (e) => readFile(e.target, (text, name) => loadData(text, name)));
    $('#thr-file').addEventListener('change', (e) => readFile(e.target, (text, name) => loadThresholds(text, name)));
    $('#reset').addEventListener('click', () => { state.thrSource = ''; loadData(window.SAMPLE_CSV, 'Przykładowe dane', window.SAMPLE_RAG_CSV); });
    $('#export').addEventListener('click', exportThresholds);
    $('#apply-all').addEventListener('click', () => {
      for (const kpi of state.data.kpis) {
        const r = state.results.get(kpi.name);
        if (!r.suggestion || r.suggestion.blocked) continue;
        const { direction, green, red } = r.suggestion;
        state.thr.set(kpi.name, { ...state.thr.get(kpi.name), direction, green, red });
        setInputs(kpi);
      }
      rerun();
    });
    $('#restore').addEventListener('click', () => {
      for (const kpi of state.data.kpis) {
        state.thr.set(kpi.name, clone(state.original.get(kpi.name)));
        setInputs(kpi);
      }
      rerun();
    });

    let lastWidth = 0;
    new ResizeObserver(() => {
      const w = $('#cards').clientWidth;
      if (state.data && w !== lastWidth) { lastWidth = w; renderCards(); }
    }).observe($('#cards'));

    decorateHelp();
    loadData(window.SAMPLE_CSV, 'Przykładowe dane', window.SAMPLE_RAG_CSV);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
