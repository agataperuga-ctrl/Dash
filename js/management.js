/*
 * Widok zarządczy: jedna linia na wskaźnik, wyjątki u góry, zielone zwinięte.
 * Wnioski w języku zarządczym — bez σ, p-value i przedziałów ufności.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./anomalies.js'), require('./rag.js'), require('./rates.js'));
  else root.Management = factory(root.Anomalies, root.Rag, root.Rates);
})(typeof self !== 'undefined' ? self : this, function (Anomalies, Rag, Rates) {
  'use strict';

  const { quarterLabel } = Anomalies;
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const RANK = { G: 0, A: 1, R: 2 };
  const BASE_CHANGE = 0.25; // zmiana bazy ≥ 25% kw/kw = wyjątek

  function fmtNum(v, d) {
    return v.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−');
  }

  function withUnit(v, kpi) {
    const t = fmtNum(v, kpi.decimals);
    if (!kpi.unit) return t;
    return kpi.unit === '%' ? t + '%' : t + ' ' + kpi.unit;
  }

  function diffText(d, kpi) {
    const u = kpi.unit === '%' ? ' p.p.' : kpi.unit ? ' ' + kpi.unit : '';
    return fmtNum(Math.abs(d), Math.max(kpi.decimals, 1)) + u;
  }

  // Dane obcięte do kwartału q (żeby trend i prognozy nie korzystały z przyszłości).
  function truncate(kpi, start, q) {
    const n = q - start + 1;
    const out = { ...kpi, values: kpi.values.slice(0, n) };
    if (kpi.counts) {
      out.counts = { ...kpi.counts };
      for (const f of ['num', 'den', 'valNum', 'valDen']) out.counts[f] = kpi.counts[f].slice(0, n);
    }
    return out;
  }

  /*
   * data: KpiData.parseCsv; thresholds: Map(nazwa -> {direction, green, red, path?, seasonal?, history?});
   * q: indeks kwartału; opts.rule: 'potwierdzenie' | 'histereza' | 'brak'.
   */
  function buildReport(data, thresholds, q, opts) {
    const o = opts || {};
    const rule = o.rule || 'potwierdzenie';
    const rows = [];
    for (const kpi0 of data.kpis) {
      const kpi = truncate(kpi0, data.start, q);
      const i = q - data.start;
      const v = kpi.values[i];
      const thr = thresholds.get(kpi.name);
      const row = { name: kpi.name, kpi, value: v, quarter: q, flags: [], parts: [] };
      rows.push(row);
      if (!isNum(v)) { row.missing = true; continue; }
      const r = Rag.evaluate(kpi, data.start, thr || { direction: kpi.direction, green: NaN, red: NaN },
        { rule, path: thr && thr.path ? thr.path : null, noSuggest: true });
      row.result = r;
      if (kpi.counts && kpi.counts.den[i] > 0) row.counts = { num: kpi.counts.num[i], den: kpi.counts.den[i], unit: kpi.counts.denUnit };
      if (!r.valid) { row.noThresholds = true; continue; }

      const shown = r.ruled ? r.ruled.statuses : r.statuses;
      row.status = shown[i];
      row.rawStatus = r.statuses[i];
      // poprzedni kwartał z danymi
      let j = i - 1;
      while (j >= 0 && !isNum(kpi.values[j])) j--;
      row.prevStatus = j >= 0 ? shown[j] : null;
      // ile kwartałów z rzędu w obecnym kolorze
      let run = 0;
      for (let k = i; k >= 0; k--) { if (!isNum(kpi.values[k])) continue; if (shown[k] === row.status) run++; else break; }
      row.run = run;

      const tr = r.trend && r.trend.relevant ? r.trend : null;
      row.trend = tr ? (tr.favourable ? 'poprawa' : 'pogorszenie') : null;
      row.trendArrow = tr ? (tr.slope > 0 ? '↗' : '↘') : '';

      const p = r.detection.enough ? r.detection.points[i] : null;
      const unfav = p && isNum(p.expected) && (r.direction === 'up' ? p.value < p.expected : p.value > p.expected);
      if (p && p.severity === 'anomalia') {
        row.flags.push('anomalia');
        const rel = p.expected !== 0 ? Math.abs(p.value / p.expected - 1) : NaN;
        row.parts.push(`${unfav ? 'Nietypowe pogorszenie' : 'Nietypowa poprawa'}${isNum(rel) && kpi.unit !== '%' ? ` o ${Math.round(rel * 100)}%` : ` o ${diffText(p.value - p.expected, kpi)}`} wobec oczekiwanych — ${unfav ? 'do wyjaśnienia' : 'sprawdzić, czy trwała'}.`);
        row.anomalyUnfavourable = unfav;
      }

      // licznik / mianownik: zmiana bazy i losowość
      if (row.counts && j >= 0 && kpi.counts.den[j] > 0) {
        const d = Rates.decompose(kpi.counts.num[j], kpi.counts.den[j], row.counts.num, row.counts.den);
        row.decomp = d;
        if (Math.abs(d.denChange) >= BASE_CHANGE) {
          row.flags.push(`baza ${d.denChange > 0 ? '+' : '−'}${Math.round(Math.abs(d.denChange) * 100)}%`);
          if (Math.abs(d.fromDen) > Math.abs(d.fromNum) && Math.abs(d.total) > 0) {
            row.parts.push(`Zmiana wynika głównie ze ${d.denChange < 0 ? 'spadku' : 'wzrostu'} liczby ${row.counts.unit} (${d.denChange > 0 ? '+' : '−'}${Math.round(Math.abs(d.denChange) * 100)}%)${d.test.p >= 0.05 ? ', w granicach losowych wahań' : ''}.`);
          }
        }
      }
      if (r.rate && r.rate.uncertain[i] && !row.parts.some((x) => x.includes('losowych'))) {
        row.parts.push('W granicach losowych wahań — obserwujemy, bez działań.');
        row.uncertain = true;
      }

      // ścieżka do celu
      if (r.path && r.path.valid && r.path.statuses[i]) {
        const ps = r.path.statuses[i];
        const pr = r.path.projection;
        row.path = ps;
        if (ps === 'G') row.parts.push(`Na ścieżce do celu ${withUnit(r.path.target, kpi)} w ${quarterLabel(r.path.targetQ)}.`);
        else {
          const gap = diffText(r.path.last.gap, kpi);
          row.pathText = `${gap} za ścieżką`;
          row.parts.push(`${ps === 'R' ? 'Wyraźnie' : 'Lekko'} za ścieżką do celu ${withUnit(r.path.target, kpi)} w ${quarterLabel(r.path.targetQ)}`
            + (pr.reachQ ? ` (przy obecnym tempie cel w ${quarterLabel(pr.reachQ)})` : '') + '.');
          if (ps === 'R') row.suggestDecision = 'dodatkowe działania czy nowy termin celu?';
        }
      }

      // kierunek przy stałym kolorze
      if (row.status === 'R' && row.trend === 'poprawa') row.parts.push('Nadal poniżej normy, ale wyraźnie się poprawia.');
      if (row.status === 'G' && row.trend === 'pogorszenie') row.parts.push('W normie, ale systematycznie się pogarsza.');
      if (row.status === 'A' && row.run >= 2) row.parts.push(`Bursztyn od ${row.run} kw. — potrzebne działanie lub decyzja.`);
      if (row.status === 'R' && !row.parts.length) row.parts.push('Poniżej normy.');
      if (row.status === 'A' && !row.parts.length) row.parts.push('Blisko granicy normy — obserwujemy.');

      // wyjątek = do omówienia
      row.exception = row.status === 'R' || (row.status === 'A' && row.run >= 2) || (row.flags.includes('anomalia') && row.anomalyUnfavourable)
        || row.path === 'R' || (row.status === 'G' && row.trend === 'pogorszenie') || row.status === 'A';
      row.change = row.prevStatus && row.status !== row.prevStatus ? (RANK[row.status] < RANK[row.prevStatus] ? 'lepiej' : 'gorzej') : null;
    }

    // kolejność: czerwone, bursztynowe, zielone z wyjątkiem; w grupie — dłużej w kolorze wyżej
    rows.sort((a, b) => (RANK[b.status] ?? -1) - (RANK[a.status] ?? -1) || (b.run || 0) - (a.run || 0));

    const counts = { G: 0, A: 0, R: 0 };
    for (const r of rows) if (r.status) counts[r.status]++;
    const anomalies = rows.filter((r) => r.flags.includes('anomalia')).length;
    const improved = rows.filter((r) => r.change === 'lepiej' || (r.trend === 'poprawa' && r.status !== 'G'));
    const worsened = rows.filter((r) => r.change === 'gorzej' || (r.flags.includes('anomalia') && r.anomalyUnfavourable) || (r.status === 'G' && r.trend === 'pogorszenie'));
    return { quarter: q, rule, rows, counts, anomalies, improved, worsened };
  }

  // Szkic nagłówka (3 zdania) — do edycji.
  function headline(report, decisions) {
    const names = (list) => list.map((r) => r.name).join(', ');
    const s1 = report.improved.length ? `Poprawa: ${names(report.improved)}.` : 'Bez istotnej poprawy.';
    const s2 = report.worsened.length ? `Pogorszenie: ${names(report.worsened)}.` : 'Bez istotnego pogorszenia.';
    const end = (t) => (/[.?!]$/.test(t) ? t : t + '.');
    const s3 = decisions.length ? end(`Decyzje: ${decisions.map((d) => `${d.name} — ${d.text.trim().replace(/[.]$/, '')}`).join('; ')}`) : 'Bez decyzji do podjęcia.';
    return [s1, s2, s3].join(' ');
  }

  return { buildReport, headline, truncate };
});
