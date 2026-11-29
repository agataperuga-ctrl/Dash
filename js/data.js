/*
 * Wczytywanie danych wskaźników z CSV w formacie "długim":
 *   wskaznik;jednostka;kierunek;kwartal;wartosc
 * Separator ; , lub tabulator (wykrywany z nagłówka). Kolumny jednostka i kierunek są opcjonalne.
 * kierunek: "wyżej" (więcej = lepiej), "niżej" (mniej = lepiej) lub puste (neutralny).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./anomalies.js'));
  else root.KpiData = factory(root.Anomalies);
})(typeof self !== 'undefined' ? self : this, function (Anomalies) {
  'use strict';

  const COLUMN_ALIASES = {
    name: ['wskaznik', 'kpi', 'nazwa', 'metric', 'indicator'],
    unit: ['jednostka', 'unit'],
    direction: ['kierunek', 'direction', 'cel'],
    quarter: ['kwartal', 'quarter', 'okres', 'period'],
    value: ['wartosc', 'value'],
    green: ['prog_zielony', 'prog zielony', 'zielony', 'green'],
    red: ['prog_czerwony', 'prog czerwony', 'czerwony', 'red'],
    num: ['licznik', 'numerator'],
    den: ['mianownik', 'denominator', 'baza'],
    denUnit: ['jednostka_mianownika', 'jednostka mianownika'],
    valNum: ['licznik_wartosc', 'licznik wartosc'],
    valDen: ['mianownik_wartosc', 'mianownik wartosc'],
  };

  function normalizeHeader(h) {
    return h.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
  }

  function splitRows(text, delimiter) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') quoted = false;
        else field += c;
      } else if (c === '"') quoted = true;
      else if (c === delimiter) { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.some((f) => f.trim() !== '')) rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field);
    if (row.some((f) => f.trim() !== '')) rows.push(row);
    return rows;
  }

  function parseNumber(raw) {
    let s = String(raw).replace(/[\s\u00a0%]/g, '');
    if (s === '') return { value: NaN, decimals: 0 };
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else if (lastComma >= 0) s = s.replace(/,/g, '');
    const value = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s) ? Number(s) : NaN;
    const dot = s.indexOf('.');
    return { value, decimals: dot >= 0 ? s.length - dot - 1 : 0 };
  }

  function parseDirection(raw) {
    const s = normalizeHeader(raw || '');
    if (['wyzej', 'wzrost', 'up', 'higher', '+', 'max'].includes(s)) return 'up';
    if (['nizej', 'spadek', 'down', 'lower', '-', 'min'].includes(s)) return 'down';
    return null;
  }

  function parseCsv(text) {
    text = String(text).replace(/^\uFEFF/, '').trim();
    const errors = [];
    const firstLine = text.split(/\r?\n/, 1)[0] || '';
    const delimiter = ['\t', ';', ','].reduce((best, d) =>
      firstLine.split(d).length > firstLine.split(best).length ? d : best, ';');
    const rows = splitRows(text, delimiter);
    if (rows.length < 2) return { kpis: [], start: null, end: null, errors: ['Plik nie zawiera danych.'] };

    const header = rows[0].map(normalizeHeader);
    const col = {};
    for (const [key, aliases] of Object.entries(COLUMN_ALIASES)) {
      col[key] = header.findIndex((h) => aliases.includes(h));
    }
    // wartosc nie jest wymagana, gdy są licznik i mianownik — procent liczony jest z nich
    const hasCounts = col.num >= 0 && col.den >= 0;
    const missing = ['name', 'quarter', 'value'].filter((k) => col[k] < 0 && !(k === 'value' && hasCounts));
    if (missing.length) {
      return {
        kpis: [], start: null, end: null,
        errors: ['Brak wymaganych kolumn: ' + missing.map((k) => COLUMN_ALIASES[k][0]).join(', ') + '.'],
      };
    }

    const byName = new Map();
    rows.slice(1).forEach((r, i) => {
      const line = i + 2;
      const name = (r[col.name] || '').trim();
      const q = Anomalies.parseQuarter(r[col.quarter] || '');
      const cnt = (c) => (c >= 0 ? parseNumber(r[c] || '').value : NaN);
      const kNum = cnt(col.num);
      const kDen = cnt(col.den);
      const isRate = Number.isFinite(kNum) && Number.isFinite(kDen);
      let num = parseNumber(col.value >= 0 ? r[col.value] || '' : '');
      if (!name) { errors.push(`Wiersz ${line}: brak nazwy wskaźnika.`); return; }
      if (q === null) { errors.push(`Wiersz ${line}: nierozpoznany kwartał „${r[col.quarter]}”.`); return; }
      if (isRate) {
        if (!(kDen > 0) || kNum < 0 || kNum > kDen) { errors.push(`Wiersz ${line}: licznik musi być w zakresie 0 – mianownik, a mianownik > 0.`); return; }
        // procent z licznika i mianownika (kolumna wartosc, jeśli jest, jest ignorowana)
        num = { value: (100 * kNum) / kDen, decimals: 1 };
      }
      if (!Number.isFinite(num.value)) { errors.push(`Wiersz ${line}: nieprawidłowa wartość „${col.value >= 0 ? r[col.value] : ''}”.`); return; }
      if (!byName.has(name)) {
        byName.set(name, { name, unit: '', direction: null, decimals: 0, obs: new Map(), thr: new Map(), counts: new Map(), denUnit: '' });
      }
      const k = byName.get(name);
      if (isRate) {
        k.counts.set(q, { num: kNum, den: kDen, valNum: cnt(col.valNum), valDen: cnt(col.valDen) });
        if (!k.unit) k.unit = '%';
        if (col.denUnit >= 0 && r[col.denUnit] && !k.denUnit) k.denUnit = r[col.denUnit].trim();
      }
      if (col.unit >= 0 && r[col.unit] && !k.unit) k.unit = r[col.unit].trim();
      if (col.direction >= 0 && !k.direction) k.direction = parseDirection(r[col.direction]);
      k.decimals = Math.min(2, Math.max(k.decimals, num.decimals));
      if (k.obs.has(q)) errors.push(`Wiersz ${line}: zdublowany kwartał ${Anomalies.quarterLabel(q)} dla „${name}” — użyto ostatniej wartości.`);
      k.obs.set(q, num.value);
      // Opcjonalne progi RAG w kolumnach prog_zielony / prog_czerwony (zapamiętywane per kwartał).
      const g = col.green >= 0 ? parseNumber(r[col.green] || '').value : NaN;
      const rd = col.red >= 0 ? parseNumber(r[col.red] || '').value : NaN;
      if (Number.isFinite(g) || Number.isFinite(rd)) k.thr.set(q, { green: g, red: rd });
    });

    const all = [...byName.values()].flatMap((k) => [...k.obs.keys()]);
    if (!all.length) return { kpis: [], start: null, end: null, errors };
    const start = Math.min(...all);
    const end = Math.max(...all);
    const kpis = [...byName.values()].map((k) => {
      const values = [];
      for (let q = start; q <= end; q++) values.push(k.obs.has(q) ? k.obs.get(q) : null);
      const out = { name: k.name, unit: k.unit, direction: k.direction, decimals: k.decimals, values };
      if (k.counts.size) {
        // wskaźnik licznik / mianownik: liczby na osi kwartałów (null = brak)
        const at = (q, f) => (k.counts.has(q) && Number.isFinite(k.counts.get(q)[f]) ? k.counts.get(q)[f] : null);
        out.counts = { num: [], den: [], valNum: [], valDen: [], denUnit: k.denUnit || 'obserwacji' };
        for (let q = start; q <= end; q++) for (const f of ['num', 'den', 'valNum', 'valDen']) out.counts[f].push(at(q, f));
        out.counts.hasValue = out.counts.valNum.some((v, i) => v !== null && out.counts.valDen[i] > 0);
      }
      if (k.thr.size) {
        const latest = k.thr.get(Math.max(...k.thr.keys()));
        const sig = (t) => t.green + '|' + t.red;
        out.thresholds = { green: latest.green, red: latest.red, varied: new Set([...k.thr.values()].map(sig)).size > 1 };
        if (out.thresholds.varied) {
          // historia: kwartały, w których progi się zmieniły
          const qs = [...k.thr.keys()].sort((a, b) => a - b);
          const history = [];
          for (const q of qs) {
            const t = k.thr.get(q);
            const last = history[history.length - 1];
            if (!last || sig(last) !== sig(t)) history.push({ fromQ: q, green: t.green, red: t.red });
          }
          out.thresholds.history = history;
        }
      }
      return out;
    });
    return { kpis, start, end, errors };
  }

  return { parseCsv, parseNumber, parseDirection, splitRows, normalizeHeader };
});
