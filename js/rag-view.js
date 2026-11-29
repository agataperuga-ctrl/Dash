(function () {
  'use strict';

  const { quarterLabel } = window.Anomalies;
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

  function rule(thr) {
    if (!thr || !isNum(thr.green) || !isNum(thr.red)) return '—';
    return thr.direction === 'down'
      ? `Z ≤ ${fmtThr(thr.green)} · C > ${fmtThr(thr.red)}`
      : `Z ≥ ${fmtThr(thr.green)} · C < ${fmtThr(thr.red)}`;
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
    const r = Rag.evaluate(kpi, state.data.start, state.thr.get(kpi.name),
      { window: state.window, method: state.method, target: state.target });
    state.results.set(kpi.name, r);
    return r;
  }

  function evaluateAll() {
    for (const kpi of state.data.kpis) evaluateOne(kpi);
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
        fromColumns++;
        if (kpi.thresholds.varied) notes.push(`„${kpi.name}”: progi zmieniały się w czasie — test używa najnowszych.`);
      } else if (!thresholdsText && prev.has(kpi.name)) {
        t = { ...prev.get(kpi.name) };
        carried++;
      }
      state.thr.set(kpi.name, t || blankThr(kpi));
      state.original.set(kpi.name, { ...(t || blankThr(kpi)) });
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
      state.thr.set(kpi.name, thr);
      state.original.set(kpi.name, { ...thr });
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
      const onEdit = () => {
        const parse = (s) => parseNumber(String(s).replace('−', '-')).value;
        state.thr.set(kpi.name, { direction: dir.value || null, green: parse(green.value), red: parse(red.value) });
        refresh(kpi);
      };
      dir.addEventListener('change', onEdit);
      green.addEventListener('input', onEdit);
      red.addEventListener('input', onEdit);

      const cells = {
        dist: el('td', { 'data-label': 'Rozkład Z / B / C' }), changes: el('td', { class: 'num', 'data-label': 'Zmiany' }),
        verdict: el('td', { 'data-label': 'Ocena' }), sugg: el('td', { class: 'sugg', 'data-label': 'Sugestia' }),
      };
      const nameCell = el('th', { scope: 'row' },
        el('a', { href: '#karta-' + slug(kpi.name), text: kpi.name }),
        kpi.unit ? el('span', { class: 'muted unit', text: ' ' + kpi.unit }) : null);
      const tr = el('tr', {}, nameCell, el('td', { 'data-label': 'Kierunek' }, dir),
        el('td', { class: 'num', 'data-label': 'Próg zielony' }, green), el('td', { class: 'num', 'data-label': 'Próg czerwony' }, red),
        cells.dist, cells.changes, cells.verdict, cells.sugg);
      tbody.append(tr);
      state.rows.set(kpi.name, { tr, dir, green, red, cells });
    }
  }

  function setInputs(kpi) {
    const row = state.rows.get(kpi.name);
    const thr = state.thr.get(kpi.name);
    row.dir.value = thr.direction || '';
    row.green.value = fmtThr(thr.green);
    row.red.value = fmtThr(thr.red);
  }

  function applySuggestion(kpi) {
    const r = state.results.get(kpi.name);
    if (!r.suggestion) return;
    const { direction, green, red } = r.suggestion;
    state.thr.set(kpi.name, { direction, green, red });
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
    cells.sugg.replaceChildren();
    const sg = r.suggestion;
    if (sg) {
      const same = r.valid && sg.green === r.thresholds.green && sg.red === r.thresholds.red && sg.direction === r.thresholds.direction;
      cells.sugg.append(el('span', { class: 'sugg-rule', text: rule(sg) }), el('span', { class: 'sugg-line' }, verdictChip(sg.verdict, true), el('button', {
        type: 'button', class: 'button button-small', disabled: same ? '' : null,
        text: same ? 'Zastosowano' : 'Zastosuj', onclick: () => applySuggestion(kpi),
        title: `Ustaw sugerowane progi dla „${kpi.name}”`,
      })));
    } else {
      cells.sugg.append(el('span', { class: 'muted', text: r.direction ? 'za mało danych' : 'wybierz kierunek' }));
    }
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
      const card = el('article', { class: 'rag-card', id: 'karta-' + slug(kpi.name) });
      grid.append(card);
      renderCard(kpi, card);
    }
  }

  function renderCard(kpi, card) {
    card = card || document.getElementById('karta-' + slug(kpi.name));
    const r = state.results.get(kpi.name);
    const host = el('div', { class: 'chart-host' });
    card.replaceChildren(
      el('header', { class: 'rag-card-head' },
        el('div', {},
          el('h3', { class: 'chart-title', text: kpi.name }),
          el('p', { class: 'muted', text: [kpi.unit, r.direction === 'up' ? 'więcej = lepiej' : r.direction === 'down' ? 'mniej = lepiej' : '', r.valid ? rule(r.thresholds) : ''].filter(Boolean).join(' · ') })),
        verdictChip(r.verdict)),
      host,
      metrics(kpi, r),
      findingsList(r));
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
      ['Szerokość bursztynu', sigmaText(r.amberRatio), isNum(r.sigma) ? `σ ≈ ${withUnit(fmt(r.sigma, { ...kpi, decimals: Math.max(kpi.decimals, 1) }), kpi)}` : ''],
    ];
    const dl = el('dl', { class: 'metrics' });
    for (const [label, value, note] of items) {
      dl.append(el('div', {},
        el('dt', { text: label }),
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
          el('strong', { text: f.title }),
          el('span', { class: 'sr-only', text: ` (${LEVEL[f.level].label})` }),
          el('p', { text: f.text }))));
    }
    if (r.findings.length) wrap.append(ul);
    const sg = r.suggestion;
    if (sg) {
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
    const height = 220;
    const m = { top: 10, right: 34, bottom: 26 + stripH + 6, left: 52 };
    const iw = width - m.left - m.right;
    const ih = height - m.top - m.bottom;

    const vals = values.filter(isNum);
    const vLo = Math.min(...vals);
    const vHi = Math.max(...vals);
    const range = vHi - vLo || Math.abs(vHi) || 1;
    // Progi daleko od danych nie mogą spłaszczyć wykresu: oś sięga najwyżej o 1 zakres danych poza nie.
    const thrVals = [];
    if (r.valid) thrVals.push(r.thresholds.green, r.thresholds.red);
    if (r.suggestion) thrVals.push(r.suggestion.green, r.suggestion.red);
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
    if (r.valid) {
      const { green, red, direction } = r.thresholds;
      const yG = y(green);
      const yR = y(red);
      const top = m.top;
      const bottom = m.top + ih;
      const zones = direction === 'up'
        ? [['G', top, yG], ['A', yG, yR], ['R', yR, bottom]]
        : [['R', top, yR], ['A', yR, yG], ['G', yG, bottom]];
      for (const [k, a, b] of zones) {
        if (b - a > 0.5) plot.append(svg('rect', { x: left, y: a, width: zoneW, height: b - a, class: 'zone zone-' + k }));
      }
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
    if (r.suggestion) {
      thrLine(r.suggestion.green, 'thr-sugg', null);
      thrLine(r.suggestion.red, 'thr-sugg', null);
    }
    if (r.valid) {
      thrLine(r.thresholds.green, 'thr-line', 'Z');
      if (r.thresholds.red !== r.thresholds.green) thrLine(r.thresholds.red, 'thr-line', 'C');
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

    // pasek statusów
    const stripY = axisY + 26;
    const cellW = Math.max(1, step - 2);
    const showLetters = cellW >= 11;
    for (let i = 0; i < n; i++) {
      const s = r.statuses[i];
      const cx = x(i);
      root.append(svg('rect', { x: cx - cellW / 2, y: stripY, width: cellW, height: stripH, rx: 2, class: 'strip ' + (s ? 'st-' + s : 'st-none') }));
      if (s && showLetters) {
        root.append(svg('text', { x: cx, y: stripY + stripH / 2 + 0.5, class: 'strip-letter st-text-' + s, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, STATUS[s].letter));
      }
    }

    // kwartały poza oknem analizy
    if (r.from > 0) {
      root.append(svg('rect', { x: 0, y: 0, width: x(r.from) - step / 2, height: height, class: 'outside' }));
    }

    // interakcja
    const cross = svg('line', { y1: m.top, y2: stripY + stripH, class: 'crosshair', visibility: 'hidden' });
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
    if (r.suggestion && isNum(v)) {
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
  }

  function renderAll() {
    for (const kpi of state.data.kpis) updateRow(kpi);
    renderSummary();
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
    const lines = ['wskaznik;kierunek;prog_zielony;prog_czerwony'];
    const q = (s) => (/[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
    const num = (v) => (isNum(v) ? String(v).replace('.', ',') : '');
    for (const kpi of state.data.kpis) {
      const t = state.thr.get(kpi.name);
      lines.push([q(kpi.name), t.direction === 'up' ? 'wyżej' : t.direction === 'down' ? 'niżej' : '', num(t.green), num(t.red)].join(';'));
    }
    download('﻿' + lines.join('\n') + '\n', 'progi-rag.csv');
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
    for (const k of ['G', 'A', 'R']) $('#t-' + k).addEventListener('change', () => { readTarget(); rerun(); });
    $('#file').addEventListener('change', (e) => readFile(e.target, (text, name) => loadData(text, name)));
    $('#thr-file').addEventListener('change', (e) => readFile(e.target, (text, name) => loadThresholds(text, name)));
    $('#reset').addEventListener('click', () => { state.thrSource = ''; loadData(window.SAMPLE_CSV, 'Przykładowe dane', window.SAMPLE_RAG_CSV); });
    $('#export').addEventListener('click', exportThresholds);
    $('#apply-all').addEventListener('click', () => {
      for (const kpi of state.data.kpis) {
        const r = state.results.get(kpi.name);
        if (!r.suggestion) continue;
        const { direction, green, red } = r.suggestion;
        state.thr.set(kpi.name, { direction, green, red });
        setInputs(kpi);
      }
      rerun();
    });
    $('#restore').addEventListener('click', () => {
      for (const kpi of state.data.kpis) {
        state.thr.set(kpi.name, { ...state.original.get(kpi.name) });
        setInputs(kpi);
      }
      rerun();
    });

    let lastWidth = 0;
    new ResizeObserver(() => {
      const w = $('#cards').clientWidth;
      if (state.data && w !== lastWidth) { lastWidth = w; renderCards(); }
    }).observe($('#cards'));

    loadData(window.SAMPLE_CSV, 'Przykładowe dane', window.SAMPLE_RAG_CSV);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
