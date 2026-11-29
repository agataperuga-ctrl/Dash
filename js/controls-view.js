(function () {
  'use strict';

  const { quarterLabel } = window.Anomalies;
  const { parseNumber } = window.KpiData;
  const C = window.Controls;

  const STATUS = { G: { letter: 'Z', name: 'zielony' }, A: { letter: 'B', name: 'bursztynowy' }, R: { letter: 'C', name: 'czerwony' } };
  const LEVEL = { problem: '!', uwaga: '?', info: 'i', ok: '✓' };
  const LEVEL_LABEL = { problem: 'Problem', uwaga: 'Uwaga', info: 'Informacja', ok: 'W porządku' };
  const VERDICT = {
    dobra: { label: 'Dobrze skalibrowany', chip: 'norma', icon: '✓' },
    korekta: { label: 'Do przeglądu', chip: 'obserwacja', icon: '?' },
    zla: { label: 'Źle skalibrowany', chip: 'anomalia', icon: '!' },
    brak: { label: 'Brak oceny', chip: 'brak', icon: '–' },
  };
  const RULE_LABEL = {
    lacznie: 'Łącznie z próbą',
    lagodny: 'Reguła łagodna',
    najgorszy: 'Najgorszy produkt',
  };

  const state = { data: null, source: '', result: null };
  const $ = (sel) => document.querySelector(sel);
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

  const fmt = (v, d = 1) => (isNum(v) ? v.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−') : '—');
  const pc = (x) => (isNum(x) ? Math.round(x * 100) + '%' : '—');

  function chip(kind, icon, label, small) {
    return el('span', { class: 'chip chip-' + kind + (small ? ' chip-small' : '') },
      el('span', { class: 'chip-icon', 'aria-hidden': 'true', text: icon }), el('span', { text: label }));
  }

  // ---------- dane ----------

  function load(text, source) {
    const data = C.parseControlsCsv(text);
    const msg = $('#messages');
    msg.replaceChildren();
    if (!data.products.length) {
      msg.append(el('p', { class: 'msg msg-error', text: 'Nie udało się wczytać danych. ' + data.errors.join(' ') }));
      return;
    }
    const notes = [...data.notes, ...data.errors];
    if (data.mode === 'pojedyncze') notes.unshift('Wczytano pojedyncze kontrole — średnie, liczby kontroli i odchylenia policzono z wierszy.');
    if (notes.length) {
      const d = el('details', { class: 'msg msg-warn' }, el('summary', { text: `Uwagi do danych: ${notes.length}` }));
      const ul = el('ul');
      notes.slice(0, 50).forEach((e) => ul.append(el('li', { text: e })));
      d.append(ul);
      msg.append(d);
    }
    state.data = data;
    state.source = source;
    $('#source').textContent = source;
    run();
  }

  function cfg() {
    const n = (id) => parseNumber(String($(id).value).replace('−', '-')).value;
    return { green: n('#green'), red: n('#red'), confidence: Number($('#confidence').value), rule: $('#rule').value };
  }

  function run() {
    if (!state.data) return;
    const c = cfg();
    const r = C.analyse(state.data, c);
    for (const id of ['#green', '#red']) $(id).classList.toggle('is-invalid', !r.valid);
    const old = $('#cfg-error');
    if (old) old.remove();
    if (!r.valid) {
      $('#messages').prepend(el('p', { id: 'cfg-error', class: 'msg msg-error', text: r.error }));
      return;
    }
    state.result = r;
    state.rule = c.rule;
    render();
  }

  // ---------- render ----------

  function render() {
    renderSummary();
    renderReport();
    renderProducts();
    renderTable();
  }

  function renderSummary() {
    const r = state.result;
    const counts = { problem: 0, uwaga: 0, info: 0 };
    for (const f of r.findings) if (f.level in counts) counts[f.level]++;
    const nowRed = r.aggregate.filter((a) => a && a.report.obecnie !== 'G').length;
    const ruleOff = r.aggregate.filter((a) => a && a.report[state.rule] !== 'G').length;
    const n = r.aggregate.filter(Boolean).length;
    $('#summary').replaceChildren(
      el('h2', { text: `${r.products.length} ${r.products.length === 1 ? 'produkt' : r.products.length < 5 ? 'produkty' : 'produktów'}, ${n} kw. (${quarterLabel(state.data.start)} – ${quarterLabel(state.data.end)})` }),
      el('p', { class: 'summary-line' },
        counts.problem ? chip('anomalia', '!', `Problemy: ${counts.problem}`) : null,
        counts.uwaga ? chip('obserwacja', '?', `Uwagi: ${counts.uwaga}`) : null,
        !counts.problem && !counts.uwaga ? chip('norma', '✓', 'Bez zastrzeżeń') : null,
        el('span', { class: 'muted', text: `Poza zielonym w raporcie: obecnie ${nowRed} z ${n} kw., według wybranej reguły ${ruleOff} z ${n} kw.`
          + (r.hasVolume ? '' : ' · brak wolumenów — wynik łączny ważony liczbą kontroli') })));
  }

  function findingsList(findings) {
    const ul = el('ul');
    for (const f of findings) {
      ul.append(el('li', { class: 'finding finding-' + f.level },
        el('span', { class: 'finding-icon', 'aria-hidden': 'true', text: LEVEL[f.level] }),
        el('div', {}, el('strong', {}, window.Glossary && window.Glossary.forCode(f.code) ? termLink(f.title, window.Glossary.CODE_TO_TERM[f.code]) : f.title),
          el('span', { class: 'sr-only', text: ` (${LEVEL_LABEL[f.level]})` }), el('p', { text: f.text }))));
    }
    return ul;
  }

  function renderReport() {
    const r = state.result;
    const agg = r.aggregate;
    const series = [{
      values: agg.map((a) => (a ? a.primary : null)),
      lo: agg.map((a) => (a ? a.primary - r.z * a.sePrimary : null)),
      hi: agg.map((a) => (a ? a.hi : null)),
      cls: 'value', band: true,
      label: r.hasVolume ? 'Ważone wolumenem' : 'Ważone liczbą kontroli',
    }];
    if (r.hasVolume) series.push({ values: agg.map((a) => (a ? a.bySample : null)), cls: 'series-sample', label: 'Ważone liczbą kontroli' });
    drawChart($('#report-chart'), {
      title: 'Wynik łączny',
      series,
      strips: [
        { label: 'Obecnie', statuses: agg.map((a) => (a ? a.report.obecnie : null)) },
        { label: RULE_LABEL[state.rule], statuses: agg.map((a) => (a ? a.report[state.rule] : null)) },
      ],
      tooltip: (t) => {
        const a = agg[t];
        if (!a) return [];
        const rows = [['Ważone wolumenem', r.hasVolume ? fmt(a.byVolume) + ' pkt' : '—'], ['Ważone kontrolami', fmt(a.bySample) + ' pkt'],
          ['Obecnie', STATUS[a.report.obecnie].name], [RULE_LABEL[state.rule], STATUS[a.report[state.rule]].name]];
        for (const p of r.products) {
          const q = p.quarters[t];
          if (q) rows.push([p.name, `${fmt(q.mean)} (n = ${q.n})`]);
        }
        return rows;
      },
    });
    $('#findings').replaceChildren(findingsList(r.findings));
    const cal = r.calibration;
    const box = $('#calibration');
    box.replaceChildren();
    if (cal) {
      const v = VERDICT[cal.verdict];
      box.append(el('div', { class: 'path-summary calib-box' },
        el('div', { class: 'path-head' }, el('strong', { text: 'Kalibracja wyniku łącznego w czasie' }), chip(v.chip, v.icon, v.label, true)),
        el('p', { text: cal.findings.map((f) => `${f.title}: ${f.text}`).join(' ') }),
        el('p', { class: 'muted', text: 'Ten sam test co w narzędziu „Kalibracja progów RAG”, wykonany na wyniku łącznym. Nie wie nic o produktach ani próbach — dlatego powyżej osobne diagnozy.' })));
    }
  }

  function renderProducts() {
    const r = state.result;
    const grid = $('#products');
    grid.replaceChildren();
    for (const p of r.products) {
      const host = el('div', { class: 'chart-host' });
      const items = [
        ['Kontrole w kwartale', `${p.recentN}`, 'mediana z ost. 4 kw.'],
        ['Odchylenie ocen', `${fmt(p.sd)} pkt`, p.sdEstimated ? 'szacunek z wahań' : 'z danych'],
        ['Błąd wyniku (1σ)', `±${fmt(p.sd / Math.sqrt(p.recentN))} pkt`, `strefa bursztynowa ${fmt(r.thr.green - r.thr.red)} pkt`],
        ['Potrzebna próba', isNum(p.nMin) ? `${p.nMin} / ${p.nRec}` : '—', 'minimum / zalecana'],
        ['Udział w wyniku', pc(p.weight), r.hasVolume ? `w kontrolach ${pc(p.sampleShare)} (ost. 4 kw.)` : 'wg liczby kontroli'],
        ['Spadek widoczny w łącznym', isNum(p.dropToAmber) ? `${fmt(p.dropToAmber)} pkt` : '—', 'by łączny wyszedł z zielonego'],
      ];
      const dl = el('dl', { class: 'metrics' });
      const TERM = { 'Odchylenie ocen': 'odchylenie-standardowe', 'Błąd wyniku (1σ)': 'blad-proby', 'Potrzebna próba': 'minimalna-proba',
        'Udział w wyniku': 'wazenie', 'Spadek widoczny w łącznym': 'slepota', 'Kontrole w kwartale': 'proba' };
      for (const [l, v, note] of items) dl.append(el('div', {}, el('dt', {}, TERM[l] ? termLink(l, TERM[l]) : l), el('dd', {}, v, el('span', { class: 'muted note', text: note }))));
      const own = r.findings.filter((f) => f.title.endsWith(': ' + p.name) || f.text.includes(p.name + ' '));
      const flags = [];
      if (p.blind) flags.push(chip('obserwacja', '?', 'Niewidoczny w łącznym', true));
      if (isNum(p.nMin) && p.recentN < p.nRec) flags.push(chip(p.recentN < p.nMin ? 'anomalia' : 'obserwacja', p.recentN < p.nMin ? '!' : '?', 'Mała próba', true));
      const card = el('article', { class: 'rag-card' },
        el('header', { class: 'rag-card-head' },
          el('div', {}, el('h3', { class: 'chart-title', text: p.name }),
            el('p', { class: 'muted', text: `typowo ${fmt(p.typical)} pkt` })),
          el('div', { class: 'head-chips' }, ...flags)),
        host, dl,
        own.length ? el('details', { class: 'findings product-findings' }, el('summary', { text: `Diagnozy (${own.length})` }), findingsList(own)) : null);
      grid.append(card);
      drawChart(host, {
        title: p.name,
        series: [{
          values: p.quarters.map((q) => (q ? q.mean : null)),
          lo: p.quarters.map((q) => (q ? q.lo : null)),
          hi: p.quarters.map((q) => (q ? q.hi : null)),
          cls: 'value', bars: true, statuses: p.quarters.map((q) => (q ? q.aware : null)),
        }],
        strips: [
          { label: 'Bez próby', statuses: p.quarters.map((q) => (q ? q.naive : null)) },
          { label: 'Z próbą', statuses: p.quarters.map((q) => (q ? q.aware : null)), uncertain: p.quarters.map((q) => !!(q && q.uncertain)) },
        ],
        tooltip: (t) => {
          const q = p.quarters[t];
          if (!q) return [['Brak danych', '']];
          return [['Średnia', `${fmt(q.mean)} pkt`], ['Kontrole', String(q.n)],
            [`Przedział ${Math.round(r.confidence * 100)}%`, `${fmt(q.lo)} – ${fmt(q.hi)}`],
            ['Bez próby', STATUS[q.naive].name], ['Z próbą', STATUS[q.aware].name + (q.uncertain ? ' (spadek w błędzie próby)' : '')]];
        },
      });
    }
  }

  function renderTable() {
    const r = state.result;
    const t = $('#data-table');
    t.replaceChildren();
    const head = el('tr', {}, el('th', { text: 'Kwartał' }));
    for (const p of r.products) head.append(el('th', { class: 'num', text: `${p.name} (n)` }));
    head.append(el('th', { class: 'num', text: 'Łącznie: wolumen' }), el('th', { class: 'num', text: 'Łącznie: kontrole' }));
    t.append(el('thead', {}, head));
    const body = el('tbody');
    for (let i = r.aggregate.length - 1; i >= 0; i--) {
      const a = r.aggregate[i];
      if (!a) continue;
      const tr = el('tr', {}, el('th', { scope: 'row', text: quarterLabel(a.index) }));
      for (const p of r.products) {
        const q = p.quarters[i];
        const td = el('td', { class: 'num', text: q ? `${fmt(q.mean)} (${q.n})` : '—' });
        if (q && q.aware !== 'G') {
          td.classList.add(q.aware === 'R' ? 'cell-anomalia' : 'cell-obserwacja');
          td.prepend(el('span', { class: 'cell-flag', title: STATUS[q.aware].name, text: STATUS[q.aware].letter + ' ' }));
        } else if (q && q.uncertain) {
          td.prepend(el('span', { class: 'cell-flag', title: 'kolor bez próby gorszy, ale w granicach błędu', text: '? ' }));
        }
        tr.append(td);
      }
      tr.append(el('td', { class: 'num', text: r.hasVolume ? fmt(a.byVolume) : '—' }), el('td', { class: 'num', text: fmt(a.bySample) }));
      body.append(tr);
    }
    t.append(body);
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

  function drawChart(host, spec) {
    const r = state.result;
    const thr = r.thr;
    const n = spec.series[0].values.length;
    const width = Math.max(260, host.clientWidth || 380);
    const stripH = 16;
    const strips = spec.strips || [];
    const stripsH = strips.length * (stripH + 4);
    const plotH = 170;
    const m = { top: 10, right: 34, bottom: 26 + stripsH + 6, left: 64 };
    const height = plotH + m.top + m.bottom;
    const iw = width - m.left - m.right;
    const ih = plotH;

    const vals = spec.series.flatMap((s) => [...s.values, ...(s.lo || []), ...(s.hi || [])]).filter(isNum);
    vals.push(thr.green, thr.red);
    const span = Math.max(...vals) - Math.min(...vals) || 1;
    const { lo: yLo, hi: yHi, ticks } = niceTicks(Math.min(...vals) - span * 0.05, Math.min(100, Math.max(...vals) + span * 0.05), 4);
    const x = (i) => m.left + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
    const y = (v) => m.top + ih - ((Math.min(Math.max(v, yLo), yHi) - yLo) / (yHi - yLo)) * ih;
    const step = n > 1 ? iw / (n - 1) : iw;
    const left = m.left - step / 2;
    const zoneW = iw + step;

    const root = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img',
      'aria-label': `${spec.title}: wyniki kwartalne na tle stref RAG (zielony od ${fmt(thr.green)}, czerwony poniżej ${fmt(thr.red)})` });
    const clipId = 'clip-' + Math.random().toString(36).slice(2);
    const defs = svg('defs');
    const clip = svg('clipPath', { id: clipId });
    clip.append(svg('rect', { x: left, y: m.top, width: zoneW, height: ih }));
    defs.append(clip);
    root.append(defs);
    const plot = svg('g', { 'clip-path': `url(#${clipId})` });
    root.append(plot);

    const yG = y(thr.green);
    const yR = y(thr.red);
    for (const [k, a, b] of [['G', m.top, yG], ['A', yG, yR], ['R', yR, m.top + ih]]) {
      if (b - a > 0.5) plot.append(svg('rect', { x: left, y: a, width: zoneW, height: b - a, class: 'zone zone-' + k }));
    }
    for (const t of ticks) {
      root.append(svg('line', { x1: m.left, x2: m.left + iw, y1: y(t), y2: y(t), class: t === yLo ? 'axis' : 'grid grid-rag' }));
      root.append(svg('text', { x: m.left - 8, y: y(t), class: 'tick', 'text-anchor': 'end', 'dominant-baseline': 'middle' }, t.toLocaleString('pl-PL', { maximumFractionDigits: 2 })));
    }
    for (const [v, label] of [[thr.green, 'Z'], [thr.red, 'C']]) {
      plot.append(svg('line', { x1: left, x2: left + zoneW, y1: y(v), y2: y(v), class: 'thr-line' }));
    }
    const labelGap = Math.abs(yG - yR) < 11 ? 6 : 0;
    root.append(svg('text', { x: m.left + iw + step / 2 + 4, y: yG - labelGap, class: 'thr-label', 'dominant-baseline': 'middle' }, 'Z'));
    root.append(svg('text', { x: m.left + iw + step / 2 + 4, y: yR + labelGap, class: 'thr-label', 'dominant-baseline': 'middle' }, 'C'));

    const pathOf = (arr) => {
      let d = '';
      let pen = false;
      arr.forEach((v, i) => {
        if (!isNum(v)) { pen = false; return; }
        d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1);
        pen = true;
      });
      return d;
    };
    for (const s of spec.series) {
      if (s.band && s.lo) {
        // pasmo przedziału ufności
        const idx = s.values.map((v, i) => (isNum(v) ? i : -1)).filter((i) => i >= 0);
        if (idx.length > 1) {
          const top = idx.map((i) => `${x(i).toFixed(1)},${y(s.hi[i]).toFixed(1)}`);
          const bot = idx.slice().reverse().map((i) => `${x(i).toFixed(1)},${y(s.lo[i]).toFixed(1)}`);
          plot.append(svg('path', { d: 'M' + top.join('L') + 'L' + bot.join('L') + 'Z', class: 'band' }));
        }
      }
      if (s.bars && s.lo) {
        s.values.forEach((v, i) => {
          if (!isNum(v)) return;
          plot.append(svg('line', { x1: x(i), x2: x(i), y1: y(s.lo[i]), y2: y(s.hi[i]), class: 'ci-bar' }));
          for (const yy of [s.lo[i], s.hi[i]]) plot.append(svg('line', { x1: x(i) - 3, x2: x(i) + 3, y1: y(yy), y2: y(yy), class: 'ci-bar' }));
        });
      }
      plot.append(svg('path', { d: pathOf(s.values), class: s.cls }));
      if (s.statuses) {
        s.values.forEach((v, i) => {
          if (isNum(v)) root.append(svg('circle', { cx: x(i), cy: y(v), r: 4, class: 'mark-status st-' + (s.statuses[i] || 'none') }));
        });
      }
    }

    // oś X
    const axisY = m.top + ih;
    const yearEvery = Math.ceil((n / 4) / Math.max(1, Math.floor(iw / 48)));
    for (let i = 0; i < n; i++) {
      const q = state.data.start + i;
      const isQ1 = q % 4 === 0;
      root.append(svg('line', { x1: x(i), x2: x(i), y1: axisY, y2: axisY + (isQ1 ? 5 : 3), class: 'axis' }));
      const year = Math.floor(q / 4);
      if (isQ1 && year % yearEvery === 0) root.append(svg('text', { x: x(i), y: axisY + 16, class: 'tick', 'text-anchor': i === 0 ? 'start' : 'middle' }, String(year)));
    }

    // paski statusów
    const cellW = Math.max(1, step - 2);
    const showLetters = cellW >= 11;
    strips.forEach((st, k) => {
      const yy = axisY + 26 + k * (stripH + 4);
      root.append(svg('text', { x: left - 6, y: yy + stripH / 2 + 0.5, class: 'tick strip-label', 'text-anchor': 'end', 'dominant-baseline': 'middle' }, st.label));
      for (let i = 0; i < n; i++) {
        const s = st.statuses[i];
        if (!s) continue;
        root.append(svg('rect', { x: x(i) - cellW / 2, y: yy, width: cellW, height: stripH, rx: 2, class: 'strip st-' + s }));
        const unc = st.uncertain && st.uncertain[i];
        if (showLetters || unc) {
          root.append(svg('text', { x: x(i), y: yy + stripH / 2 + 0.5, class: 'strip-letter st-text-' + s, 'text-anchor': 'middle', 'dominant-baseline': 'middle' },
            unc ? (showLetters ? STATUS[s].letter + '?' : '?') : STATUS[s].letter));
        }
      }
    });

    // interakcja
    const cross = svg('line', { y1: m.top, y2: axisY + 26 + stripsH, class: 'crosshair', visibility: 'hidden' });
    root.append(cross);
    const hit = svg('rect', { x: left, y: 0, width: zoneW, height, fill: 'transparent', tabindex: '0', class: 'hit' });
    root.append(hit);
    const idxFrom = (e) => {
      const b = root.getBoundingClientRect();
      const px = ((e.clientX - b.left) / b.width) * width;
      return Math.max(0, Math.min(n - 1, Math.round(((px - m.left) / iw) * (n - 1))));
    };
    let focus = n - 1;
    const show = (i, cx, cy) => {
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      cross.setAttribute('visibility', 'visible');
      const tip = $('#tooltip');
      tip.replaceChildren(el('div', { class: 'tip-head' }, el('span', { text: quarterLabel(state.data.start + i) })),
        ...spec.tooltip(i).map(([l, v]) => el('div', { class: 'tip-row tip-row-2' }, el('span', { class: 'muted', text: l }), el('strong', { text: v }))));
      tip.hidden = false;
      const w = tip.offsetWidth;
      const h = tip.offsetHeight;
      let lx = cx + 14;
      if (lx + w > window.innerWidth - 8) lx = cx - w - 14;
      let ty = cy - h - 10;
      if (ty < 8) ty = cy + 16;
      tip.style.left = Math.max(8, lx) + 'px';
      tip.style.top = ty + 'px';
    };
    const showAt = (i) => { const b = root.getBoundingClientRect(); show(i, b.left + (x(i) / width) * b.width, b.top + m.top); };
    const hide = () => { cross.setAttribute('visibility', 'hidden'); $('#tooltip').hidden = true; };
    hit.addEventListener('pointermove', (e) => show(idxFrom(e), e.clientX, e.clientY));
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('focus', () => showAt(focus));
    hit.addEventListener('blur', hide);
    hit.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      focus = Math.max(0, Math.min(n - 1, focus + (e.key === 'ArrowLeft' ? -1 : 1)));
      showAt(focus);
    });
    host.replaceChildren(root);
  }

  // ---------- zdarzenia ----------

  function init() {
    for (const id of ['#green', '#red']) $(id).addEventListener('input', run);
    for (const id of ['#confidence', '#rule']) $(id).addEventListener('change', run);
    $('#file').addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => load(rd.result, f.name);
      rd.readAsText(f, 'utf-8');
      e.target.value = '';
    });
    $('#reset').addEventListener('click', () => load(window.SAMPLE_CONTROLS_CSV, 'Przykładowe dane'));
    $('#template').addEventListener('click', () => {
      const blob = new Blob(['﻿' + window.SAMPLE_CONTROLS_CSV.trim() + '\n'], { type: 'text/csv;charset=utf-8' });
      const a = el('a', { href: URL.createObjectURL(blob), download: 'kontrole-przyklad.csv' });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    let lastW = 0;
    new ResizeObserver(() => {
      const w = $('#products').clientWidth;
      if (state.result && w !== lastW) { lastW = w; render(); }
    }).observe($('#products'));
    decorateHelp();
    load(window.SAMPLE_CONTROLS_CSV, 'Przykładowe dane');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
