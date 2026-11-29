(function () {
  'use strict';

  const { quarterLabel } = window.Anomalies;
  const { parseCsv } = window.KpiData;
  const Rag = window.Rag;
  const M = window.Management;

  const STATUS = { G: { letter: 'Z', name: 'zielony' }, A: { letter: 'B', name: 'bursztynowy' }, R: { letter: 'C', name: 'czerwony' } };
  const STORE = 'dash-zarzad:';

  const state = { data: null, thr: new Map(), source: '', thrSource: '', quarter: null, rule: 'potwierdzenie', report: null };
  const $ = (s) => document.querySelector(s);
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

  function el(tag, attrs, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    for (const c of children) if (c != null) n.append(c);
    return n;
  }

  // ---------- pamięć przeglądarki (tylko wygoda; strona działa bez niej) ----------
  function load(key) {
    try { return JSON.parse(localStorage.getItem(STORE + key) || 'null'); } catch (e) { return null; }
  }
  function save(key, val) {
    try { localStorage.setItem(STORE + key, JSON.stringify(val)); } catch (e) { /* tryb prywatny itp. */ }
  }
  function clearQuarter(q) {
    try {
      const pref = STORE + q + '|';
      Object.keys(localStorage).filter((k) => k.startsWith(pref) || k === STORE + 'headline|' + q).forEach((k) => localStorage.removeItem(k));
    } catch (e) { /* ignoruj */ }
  }

  // ---------- dane ----------
  function loadData(text, source, thrText, thrSource) {
    const d = parseCsv(text);
    $('#messages').replaceChildren();
    if (!d.kpis.length) {
      $('#messages').append(el('p', { class: 'msg msg-error', text: 'Nie udało się wczytać danych. ' + d.errors.join(' ') }));
      return;
    }
    if (d.errors.length) $('#messages').append(el('p', { class: 'msg msg-warn', text: `Dane: pominięto lub poprawiono ${d.errors.length} wierszy.` }));
    state.data = d;
    state.source = source;
    // progi z kolumn pliku danych
    const thr = new Map();
    for (const k of d.kpis) {
      if (k.thresholds && isNum(k.thresholds.green) && isNum(k.thresholds.red)) {
        thr.set(k.name, { direction: k.direction || Rag.inferDirection(k.thresholds.green, k.thresholds.red), green: k.thresholds.green, red: k.thresholds.red, history: k.thresholds.history });
      } else if (state.thr.has(k.name)) thr.set(k.name, state.thr.get(k.name));
    }
    state.thr = thr;
    if (thrText) loadThresholds(thrText, thrSource, true);
    state.quarter = d.end;
    const sel = $('#quarter');
    sel.replaceChildren();
    for (let q = d.end; q >= d.start; q--) sel.append(el('option', { value: String(q), text: quarterLabel(q) }));
    sel.value = String(state.quarter);
    run();
  }

  function loadThresholds(text, source, silent) {
    const { map, errors } = Rag.parseThresholdsCsv(text, window.KpiData);
    if (errors.length) $('#messages').append(el('p', { class: 'msg msg-warn', text: 'Progi: ' + errors.slice(0, 3).join(' ') }));
    for (const k of state.data.kpis) {
      const t = map.get(k.name);
      if (t) state.thr.set(k.name, { ...t, direction: t.direction || k.direction });
    }
    state.thrSource = source;
    if (!silent) run();
  }

  // ---------- raport ----------
  function run() {
    if (!state.data) return;
    state.report = M.buildReport(state.data, state.thr, state.quarter, { rule: state.rule });
    $('#source').textContent = state.source;
    $('#thr-source').textContent = state.thrSource || 'kolumny pliku danych / brak';
    render();
  }

  const key = (row) => `${state.quarter}|${row.name}`;

  function fieldValues(row) {
    const saved = load(key(row)) || {};
    return {
      comment: saved.comment ?? row.parts.join(' '),
      owner: saved.owner ?? '',
      due: saved.due ?? '',
      decision: saved.decision ?? (row.suggestDecision || ''),
    };
  }

  function editable(row, field, value, label) {
    return el('div', {
      class: 'editable', contenteditable: 'true', role: 'textbox', 'aria-label': `${label}: ${row.name}`, 'data-field': field,
      oninput: (e) => {
        const cur = { ...fieldValues(row), [field]: e.target.textContent.trim() };
        save(key(row), cur);
        if (field === 'decision') updateHeadline(false);
      },
    }, value);
  }

  function statusCell(row) {
    const s = STATUS[row.status];
    const flags = row.flags.map((f) => el('span', { class: 'chip chip-small ' + (f === 'anomalia' ? 'chip-anomalia' : 'chip-obserwacja') },
      el('span', { class: 'chip-icon', 'aria-hidden': 'true', text: f === 'anomalia' ? '!' : '?' }), el('span', { text: f })));
    return el('td', { 'data-label': 'Status' },
      el('span', { class: 'status-cell' }, el('span', { class: 'strip-chip st-bg-' + row.status, 'aria-hidden': 'true', text: s.letter }), s.name,
        row.change ? el('span', { class: 'muted', text: row.change === 'lepiej' ? ' (było gorzej)' : ' (było lepiej)' }) : null),
      flags.length ? el('div', { class: 'flags' }, ...flags) : null);
  }

  function valueText(row) {
    const k = row.kpi;
    const v = row.value.toLocaleString('pl-PL', { minimumFractionDigits: k.decimals, maximumFractionDigits: k.decimals });
    const u = k.unit ? (k.unit === '%' ? '%' : ' ' + k.unit) : '';
    return v + u;
  }

  function render() {
    const rep = state.report;
    const q = state.quarter;
    $('#sheet-title').textContent = `Raport wskaźników — ${quarterLabel(q)}`;
    $('#sheet-sub').textContent = `Stan na ${new Date().toLocaleDateString('pl-PL')} · ${rep.rows.length} wskaźników`;

    const exceptions = rep.rows.filter((r) => r.exception);
    const others = rep.rows.filter((r) => !r.exception && r.status);
    const noThr = rep.rows.filter((r) => r.noThresholds || r.missing);

    const tbody = $('#exceptions tbody');
    tbody.replaceChildren();
    if (!exceptions.length) {
      tbody.append(el('tr', {}, el('td', { colspan: '9', class: 'empty', text: 'Brak wyjątków — wszystkie wskaźniki w normie.' })));
    }
    for (const row of exceptions) {
      const f = fieldValues(row);
      tbody.append(el('tr', { class: 'row-' + row.status },
        el('th', { scope: 'row' }, row.name),
        el('td', { class: 'num', 'data-label': 'Wynik' }, valueText(row), row.counts
          ? el('div', { class: 'muted counts', text: `${row.counts.num.toLocaleString('pl-PL')} z ${row.counts.den.toLocaleString('pl-PL')}` }) : null),
        statusCell(row),
        el('td', { 'data-label': 'Kierunek', text: row.trend ? `${row.trendArrow} ${row.trend}` : '—', class: row.trend === 'poprawa' ? 'tone-good' : row.trend === 'pogorszenie' ? 'tone-bad' : 'muted' }),
        el('td', { 'data-label': 'Cel / ścieżka', text: row.path === 'G' ? 'na ścieżce' : row.pathText || '—', class: row.path === 'R' ? 'tone-bad' : row.path ? '' : 'muted' }),
        el('td', { class: 'comment', 'data-label': 'Komentarz' }, editable(row, 'comment', f.comment, 'Komentarz')),
        el('td', { 'data-label': 'Właściciel' }, editable(row, 'owner', f.owner, 'Właściciel')),
        el('td', { 'data-label': 'Termin' }, editable(row, 'due', f.due, 'Termin')),
        el('td', { class: 'decision', 'data-label': 'Decyzja' }, editable(row, 'decision', f.decision, 'Decyzja'))));
    }

    const greenTxt = others.map((r) => r.name + (r.trend === 'poprawa' ? ' ↗' : '') + (r.flags.length ? ` (${r.flags.join(', ')})` : ''));
    $('#greens').replaceChildren(
      el('span', { class: 'strip-chip st-bg-G', 'aria-hidden': 'true', text: 'Z' }),
      el('strong', { text: ` W normie (${others.length}): ` }), greenTxt.join(', ') || '—');

    const c = rep.counts;
    const decisions = decisionList();
    $('#counter').replaceChildren(
      `${rep.rows.length} wskaźników: `,
      el('span', { class: 'strip-chip st-bg-G', text: 'Z' }), ` ${c.G}  `,
      el('span', { class: 'strip-chip st-bg-A', text: 'B' }), ` ${c.A}  `,
      el('span', { class: 'strip-chip st-bg-R', text: 'C' }), ` ${c.R}`,
      ` · anomalie: ${rep.anomalies} · decyzje: `, el('span', { id: 'decision-count', text: String(decisions.length) }));

    const notes = [];
    notes.push(state.rule === 'potwierdzenie' ? 'Kolory z potwierdzeniem przez 2 kwartały (anomalia zmienia kolor od razu).'
      : state.rule === 'histereza' ? 'Kolory z histerezą 0,5σ (powrót do lepszego koloru dopiero wyraźnie za progiem).' : 'Kolory bez reguły zmiany.');
    const changed = [];
    for (const [name, t] of state.thr) {
      if (!t.history) continue;
      for (const e of t.history.slice(1)) if (e.fromQ > q - 4 && e.fromQ <= q) changed.push(`${name} (od ${quarterLabel(e.fromQ)})`);
    }
    if (changed.length) notes.push(`Zmiana progów w ostatnich 4 kw.: ${changed.join(', ')}.`);
    if (noThr.length) notes.push(`Bez oceny (brak progów lub danych): ${noThr.map((r) => r.name).join(', ')}.`);
    notes.push('Szczegóły i metoda: narzędzie „Kalibracja progów RAG”.');
    $('#footnote').textContent = notes.join(' ');

    updateHeadline(true);
  }

  function decisionList() {
    return state.report.rows.filter((r) => r.exception).map((r) => ({ name: r.name, text: fieldValues(r).decision })).filter((d) => d.text);
  }

  function updateHeadline(force) {
    const hk = 'headline|' + state.quarter;
    const saved = load(hk);
    const box = $('#headline');
    const decisions = decisionList();
    const dc = $('#decision-count');
    if (dc) dc.textContent = String(decisions.length);
    if (saved && saved.edited) {
      if (force) box.textContent = saved.text;
      return;
    }
    box.textContent = M.headline(state.report, decisions);
  }

  // ---------- tekst do maila ----------
  function asText() {
    const rep = state.report;
    const lines = [`Raport wskaźników — ${quarterLabel(state.quarter)}`, '', $('#headline').textContent.trim(), '', $('#counter').textContent.replace(/\s+/g, ' ').trim(), ''];
    for (const row of rep.rows.filter((r) => r.exception)) {
      const f = fieldValues(row);
      const extra = [row.trend ? `${row.trendArrow} ${row.trend}` : '', row.path === 'G' ? 'na ścieżce' : row.pathText || '', row.flags.join(', ')].filter(Boolean).join('; ');
      lines.push(`• ${row.name}: ${valueText(row)}${row.counts ? ` (${row.counts.num} z ${row.counts.den})` : ''} — ${STATUS[row.status].name}${extra ? ` (${extra})` : ''}`);
      if (f.comment) lines.push(`  ${f.comment}`);
      const who = [f.owner && `właściciel: ${f.owner}`, f.due && `termin: ${f.due}`, f.decision && `decyzja: ${f.decision}`].filter(Boolean).join(' · ');
      if (who) lines.push(`  ${who}`);
    }
    lines.push('', $('#greens').textContent.replace(/^Z\s*/, '').trim(), '', $('#footnote').textContent);
    return lines.join('\n');
  }

  async function copyText() {
    const text = asText();
    try {
      await navigator.clipboard.writeText(text);
      flash('Skopiowano raport jako tekst.');
    } catch (e) {
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const a = el('a', { href: URL.createObjectURL(blob), download: `raport-${quarterLabel(state.quarter)}.txt` });
      document.body.append(a); a.click(); a.remove();
      flash('Schowek niedostępny — pobrano plik tekstowy.');
    }
  }

  function flash(msg) {
    const p = el('p', { class: 'msg msg-ok', text: msg });
    $('#messages').replaceChildren(p);
    setTimeout(() => p.remove(), 3000);
  }

  function readFile(input, cb) {
    const f = input.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => cb(rd.result, f.name);
    rd.readAsText(f, 'utf-8');
    input.value = '';
  }

  function init() {
    document.querySelectorAll('[data-term]').forEach((a) => {
      const t = window.Glossary && window.Glossary.get(a.dataset.term);
      if (t) { a.title = `${t.term}: ${t.def}`; a.target = '_blank'; a.rel = 'noopener'; }
    });
    $('#quarter').addEventListener('change', (e) => { state.quarter = Number(e.target.value); run(); });
    $('#rule').addEventListener('change', (e) => { state.rule = e.target.value; run(); });
    $('#file').addEventListener('change', (e) => readFile(e.target, (t, n) => loadData(t, n)));
    $('#thr-file').addEventListener('change', (e) => readFile(e.target, (t, n) => loadThresholds(t, n)));
    $('#reset').addEventListener('click', () => loadData(window.SAMPLE_CSV, 'Przykładowe dane', window.SAMPLE_RAG_CSV, 'przykładowe'));
    $('#print').addEventListener('click', () => window.print());
    $('#copy').addEventListener('click', copyText);
    $('#clear').addEventListener('click', () => { clearQuarter(state.quarter); run(); flash('Przywrócono szkice dla tego kwartału.'); });
    $('#headline').addEventListener('input', (e) => save('headline|' + state.quarter, { edited: true, text: e.target.textContent }));
    loadData(window.SAMPLE_CSV, 'Przykładowe dane', window.SAMPLE_RAG_CSV, 'przykładowe');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
