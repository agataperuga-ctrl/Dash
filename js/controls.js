/*
 * Kontrole jakości rozmów: RAG z uwzględnieniem wielkości próby.
 *
 * Wskaźnik w raporcie (średnia ocena punktowa kontroli, 0–100, więcej = lepiej) składa się z produktów.
 * Każdy produkt ma w kwartale własną próbę kontroli (n), więc jego wynik obarczony jest błędem
 * SE = odchylenie ocen pojedynczych rozmów / √n. Moduł:
 *   - liczy dla produktu kolor „bez próby” (sama średnia) i „z próbą” (górna granica przedziału ufności:
 *     czerwony tylko wtedy, gdy wynik jest pewnie poniżej progu); różnica = kolor wynikający z losowania rozmów,
 *   - liczy wynik łączny ważony liczbą kontroli i ważony wolumenem rozmów,
 *   - sprawdza, czy wynik łączny w ogóle może zauważyć problem produktu, i jaka próba jest potrzebna.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./anomalies.js'), require('./data.js'), require('./rag.js'));
  else root.Controls = factory(root.Anomalies, root.KpiData, root.Rag);
})(typeof self !== 'undefined' ? self : this, function (Anomalies, KpiData, Rag) {
  'use strict';

  const { median, parseQuarter, quarterLabel } = Anomalies;

  const Z = { 0.9: 1.6449, 0.95: 1.96, 0.99: 2.5758 };
  const CHI2_1_MEDIAN = 0.4549; // mediana rozkładu χ²(1) — do szacowania odchylenia z wahań między kwartałami

  const RULES = {
    nMinSigma: 1,     // próba minimalna: SE ≤ szerokość bursztynu (bursztyn ≥ 1σ)
    nRecSigma: 2,     // próba zalecana: SE ≤ połowa szerokości bursztynu (bursztyn ≥ 2σ)
    weightDiff: 1,    // ważenie kontrolami vs wolumenem: różnica ≥ 1 p.p. = uwaga
    noiseShare: 0.2,  // kolor „bez próby” różny od „z próbą” w ≥ 20% kwartałów produktu = uwaga
    minQuarters: 4,
    recentQuarters: 4, // ocena wielkości próby: mediana z ostatnich 4 kwartałów (obecna praktyka)
  };

  const RANK = { G: 0, A: 1, R: 2 };
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

  function classifyUp(v, thr) {
    if (!isNum(v)) return null;
    return v >= thr.green ? 'G' : v < thr.red ? 'R' : 'A';
  }

  function worse(a, b) {
    if (!a) return b;
    if (!b) return a;
    return RANK[a] >= RANK[b] ? a : b;
  }

  // ---------- wczytywanie ----------

  const ALIASES = {
    product: ['produkt', 'product', 'wskaznik', 'nazwa'],
    quarter: ['kwartal', 'quarter', 'okres', 'period'],
    mean: ['srednia', 'srednia_ocena', 'wynik', 'ocena', 'wartosc', 'score', 'mean'],
    n: ['liczba_kontroli', 'liczba kontroli', 'kontrole', 'proba', 'n'],
    sd: ['odchylenie', 'odchylenie_standardowe', 'sd', 'std'],
    volume: ['wolumen_rozmow', 'wolumen rozmow', 'wolumen', 'liczba_rozmow', 'rozmowy', 'volume'],
  };

  /*
   * Dwa formaty:
   *  - zagregowany: produkt;kwartal;srednia;liczba_kontroli[;odchylenie][;wolumen_rozmow]
   *  - pojedyncze kontrole (brak kolumny liczba_kontroli): produkt;kwartal;wynik[;wolumen_rozmow]
   *    — średnia, n i odchylenie liczone są z wierszy.
   * Oceny w skali 0–1 są przeliczane na 0–100.
   */
  function parseControlsCsv(text) {
    text = String(text).replace(/^﻿/, '').trim();
    const errors = [];
    const notes = [];
    const firstLine = text.split(/\r?\n/, 1)[0] || '';
    const delimiter = ['\t', ';', ','].reduce((best, d) =>
      firstLine.split(d).length > firstLine.split(best).length ? d : best, ';');
    const rows = KpiData.splitRows(text, delimiter);
    const empty = { products: [], start: null, end: null, errors, notes, mode: null };
    if (rows.length < 2) { errors.push('Plik nie zawiera danych.'); return empty; }
    const header = rows[0].map(KpiData.normalizeHeader);
    const col = {};
    for (const [k, al] of Object.entries(ALIASES)) col[k] = header.findIndex((h) => al.includes(h));
    const missing = ['product', 'quarter', 'mean'].filter((k) => col[k] < 0);
    if (missing.length) {
      errors.push('Brak wymaganych kolumn: ' + missing.map((k) => ALIASES[k][0]).join(', ') + '.');
      return empty;
    }
    const mode = col.n >= 0 ? 'zagregowane' : 'pojedyncze';
    const num = (r, k) => (col[k] >= 0 ? KpiData.parseNumber(r[col[k]] || '').value : NaN);

    const byProduct = new Map();
    const cell = (name, q) => {
      if (!byProduct.has(name)) byProduct.set(name, new Map());
      const m = byProduct.get(name);
      if (!m.has(q)) m.set(q, { scores: [], mean: NaN, n: NaN, sd: NaN, volume: NaN });
      return m.get(q);
    };

    rows.slice(1).forEach((r, i) => {
      const line = i + 2;
      const name = (r[col.product] || '').trim();
      const q = parseQuarter(r[col.quarter] || '');
      const mean = num(r, 'mean');
      if (!name) { errors.push(`Wiersz ${line}: brak nazwy produktu.`); return; }
      if (q === null) { errors.push(`Wiersz ${line}: nierozpoznany kwartał „${r[col.quarter]}”.`); return; }
      if (!isNum(mean)) { errors.push(`Wiersz ${line}: nieprawidłowa ocena „${r[col.mean]}”.`); return; }
      const n = num(r, 'n');
      if (mode === 'zagregowane' && !(n >= 1)) { errors.push(`Wiersz ${line}: nieprawidłowa liczba kontroli.`); return; }
      // komórka powstaje dopiero dla poprawnego wiersza — odrzucony nie zostawia pustego kwartału
      const c = cell(name, q);
      const vol = num(r, 'volume');
      if (isNum(vol) && !isNum(c.volume)) c.volume = vol;
      if (mode === 'pojedyncze') {
        c.scores.push(mean);
      } else {
        if (isNum(c.mean)) errors.push(`Wiersz ${line}: zdublowany kwartał ${quarterLabel(q)} dla „${name}” — użyto ostatniego.`);
        c.mean = mean;
        c.n = Math.round(n);
        c.sd = num(r, 'sd');
      }
    });

    if (mode === 'pojedyncze') {
      for (const m of byProduct.values()) {
        for (const c of m.values()) {
          const n = c.scores.length;
          c.n = n;
          c.mean = c.scores.reduce((a, b) => a + b, 0) / n;
          c.sd = n > 1 ? Math.sqrt(c.scores.reduce((a, b) => a + (b - c.mean) ** 2, 0) / (n - 1)) : NaN;
        }
      }
    }

    // skala 0–1 → 0–100
    const all = [...byProduct.values()].flatMap((m) => [...m.values()]);
    if (all.length && all.every((c) => c.mean <= 1)) {
      for (const c of all) { c.mean *= 100; if (isNum(c.sd)) c.sd *= 100; }
      notes.push('Oceny były w skali 0–1 — przeliczono na 0–100.');
    }

    const qs = all.length ? [...byProduct.values()].flatMap((m) => [...m.keys()]) : [];
    if (!qs.length) return { ...empty, errors };
    const start = Math.min(...qs);
    const end = Math.max(...qs);
    const products = [...byProduct.entries()].map(([name, m]) => ({
      name,
      obs: Array.from({ length: end - start + 1 }, (_, t) => {
        const c = m.get(start + t);
        return c ? { mean: c.mean, n: c.n, sd: c.sd, volume: c.volume } : null;
      }),
    }));
    return { products, start, end, errors, notes, mode };
  }

  // ---------- analiza ----------

  /*
   * Odchylenie ocen pojedynczych rozmów dla produktu.
   * Gdy w danych go nie ma: jeśli jakość się nie zmienia, n·(średnia − m)² ~ σ²·χ²(1), więc
   * σ² ≈ mediana(n·(x − m)²) / 0,4549. Gdy jakość się zmieniała, szacunek jest zawyżony (ostrożny).
   */
  function productSd(obs) {
    const given = obs.filter((o) => o && isNum(o.sd) && o.sd > 0).map((o) => o.sd);
    if (given.length) return { sd: median(given), estimated: false, perQuarter: true };
    const pts = obs.filter((o) => o && isNum(o.mean) && o.n >= 1);
    if (pts.length < RULES.minQuarters) return { sd: NaN, estimated: true, perQuarter: false };
    const m = median(pts.map((o) => o.mean));
    const s2 = median(pts.map((o) => o.n * (o.mean - m) ** 2)) / CHI2_1_MEDIAN;
    return { sd: Math.sqrt(s2), estimated: true, perQuarter: false };
  }

  function requiredN(sd, width, k) {
    if (!isNum(sd) || !(width > 0)) return NaN;
    return Math.ceil(((k * sd) / width) ** 2);
  }

  /*
   * data: wynik parseControlsCsv
   * cfg: { green, red, confidence: 0.9 | 0.95 | 0.99, rule: 'lacznie' | 'najgorszy' | 'lagodny' }
   */
  function analyse(data, cfg) {
    const thr = { green: cfg.green, red: cfg.red };
    if (!isNum(thr.green) || !isNum(thr.red)) return { valid: false, error: 'Podaj oba progi.' };
    if (thr.red > thr.green) return { valid: false, error: 'Próg czerwony nie może być wyższy niż zielony (więcej = lepiej).' };
    const z = Z[cfg.confidence] || Z[0.95];
    const width = thr.green - thr.red;
    const n = data.end - data.start + 1;

    const products = data.products.map((p) => {
      const sdInfo = productSd(p.obs);
      const quarters = p.obs.map((o) => {
        if (!o) return null;
        const sd = sdInfo.perQuarter && isNum(o.sd) && o.sd > 0 ? o.sd : sdInfo.sd;
        const se = isNum(sd) ? sd / Math.sqrt(o.n) : NaN;
        const lo = isNum(se) ? Math.max(0, o.mean - z * se) : NaN;
        const hi = isNum(se) ? Math.min(100, o.mean + z * se) : NaN;
        const naive = classifyUp(o.mean, thr);
        // Z próbą: kolor górnej granicy przedziału — czerwony/bursztynowy tylko przy pewnym spadku.
        const aware = isNum(hi) ? classifyUp(hi, thr) : naive;
        return {
          ...o, sd, se, lo, hi, naive, aware,
          uncertain: RANK[naive] > RANK[aware],          // kolor bez próby to (prawdopodobnie) efekt losowania
          greenUnsure: naive === 'G' && isNum(lo) && lo < thr.red, // zielony, ale próba nie wyklucza czerwonego
        };
      });
      const qs = quarters.filter(Boolean);
      const ns = qs.map((q) => q.n);
      const medN = median(ns);
      const recentN = Math.round(median(ns.slice(-RULES.recentQuarters)));
      const nMin = requiredN(sdInfo.sd, width, RULES.nMinSigma);
      const nRec = requiredN(sdInfo.sd, width, RULES.nRecSigma);
      return {
        name: p.name, quarters, sd: sdInfo.sd, sdEstimated: sdInfo.estimated,
        medianN: medN, recentN, nMin, nRec,
        typical: median(qs.map((q) => q.mean)),
        uncertainCount: qs.filter((q) => q.uncertain).length,
        greenUnsureCount: qs.filter((q) => q.greenUnsure).length,
        observed: qs.length,
      };
    });

    const hasVolume = data.products.every((p) => p.obs.every((o) => !o || (isNum(o.volume) && o.volume > 0)));

    // Wynik łączny w każdym kwartale.
    const aggregate = [];
    for (let t = 0; t < n; t++) {
      const parts = products.map((p, i) => ({ i, q: p.quarters[t] })).filter((x) => x.q);
      if (!parts.length) { aggregate.push(null); continue; }
      const N = parts.reduce((a, x) => a + x.q.n, 0);
      const bySample = parts.reduce((a, x) => a + x.q.n * x.q.mean, 0) / N;
      const seSample = Math.sqrt(parts.reduce((a, x) => a + (x.q.n * x.q.se) ** 2, 0)) / N;
      let byVolume = NaN;
      let seVolume = NaN;
      let weights = parts.map((x) => ({ i: x.i, sample: x.q.n / N, volume: NaN }));
      if (hasVolume) {
        const V = parts.reduce((a, x) => a + x.q.volume, 0);
        byVolume = parts.reduce((a, x) => a + (x.q.volume / V) * x.q.mean, 0);
        seVolume = Math.sqrt(parts.reduce((a, x) => a + ((x.q.volume / V) * x.q.se) ** 2, 0));
        weights = parts.map((x) => ({ i: x.i, sample: x.q.n / N, volume: x.q.volume / V }));
      }
      const primary = hasVolume ? byVolume : bySample;
      const sePrimary = hasVolume ? seVolume : seSample;
      const hi = Math.min(100, primary + z * sePrimary);
      const complete = parts.length === products.length;
      const productAware = parts.map((x) => x.q.aware);
      const worstProduct = productAware.reduce(worse, null);
      const aggAware = classifyUp(hi, thr);
      const report = {
        // dziś zwykle: suma punktów / liczba kontroli, kolor z samej średniej
        obecnie: classifyUp(bySample, thr),
        lacznie: aggAware,
        najgorszy: worse(aggAware, worstProduct),
        lagodny: worstProduct === 'R' ? worse(aggAware, 'A') : aggAware,
      };
      aggregate.push({
        index: data.start + t, bySample, seSample, byVolume, seVolume, primary, sePrimary, hi,
        naive: classifyUp(primary, thr), aware: aggAware, weights, complete, report, worstProduct,
      });
    }

    // Czułość: o ile musiałby spaść produkt, żeby wynik łączny (typowy) wyszedł z zielonego.
    const aggTypical = median(aggregate.filter(Boolean).map((a) => a.primary));
    for (const [i, p] of products.entries()) {
      const w = median(aggregate.filter(Boolean).map((a) => (a.weights.find((x) => x.i === i) || {})[hasVolume ? 'volume' : 'sample']).filter(isNum));
      p.weight = w;
      // udział w kontrolach z ostatnich kwartałów — rozdział kontroli bywa zmieniany
      p.sampleShare = median(aggregate.filter(Boolean).slice(-RULES.recentQuarters).map((a) => (a.weights.find((x) => x.i === i) || {}).sample).filter(isNum));
      p.dropToAmber = w > 0 ? (aggTypical - thr.green) / w : Infinity;
      // Czy produkt może być czerwony, a wynik łączny nadal zielony?
      p.dropToRed = p.typical - thr.red;
      p.blind = isNum(p.dropToAmber) && p.dropToRed >= 0 && p.dropToRed * w < aggTypical - thr.green;
    }

    const findings = diagnose({ products, aggregate, thr, hasVolume, start: data.start, aggTypical, z, cfg });

    // Kalibracja wyniku łącznego w czasie (to samo narzędzie co dla innych wskaźników).
    let calibration = null;
    if (Rag) {
      const kpi = { name: 'Wynik łączny', unit: 'pkt', direction: 'up', decimals: 1, values: aggregate.map((a) => (a ? a.primary : null)) };
      calibration = Rag.evaluate(kpi, data.start, { direction: 'up', green: thr.green, red: thr.red }, { noSuggest: true });
    }

    return { valid: true, thr, z, confidence: cfg.confidence, products, aggregate, hasVolume, aggTypical, findings, calibration };
  }

  function kontrole(n) {
    const d = n % 10;
    const dd = n % 100;
    const w = n === 1 ? 'kontrola' : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? 'kontrole' : 'kontroli';
    return `${n} ${w}`;
  }

  const fmt = (v, d = 1) => (isNum(v) ? v.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−') : '—');
  const pc = (x) => Math.round(x * 100) + '%';
  const STATUS_NAME = { G: 'zielony', A: 'bursztynowy', R: 'czerwony' };

  function diagnose(c) {
    const out = [];
    const add = (level, code, title, text) => out.push({ level, code, title, text });
    const { products, aggregate, thr } = c;
    const Q = (t) => quarterLabel(c.start + t);

    // 1. Problem produktu ukryty w zielonym wyniku łącznym (status w raporcie liczony dziś).
    const hidden = [];
    aggregate.forEach((a, t) => {
      if (!a || a.report.obecnie !== 'G') return;
      products.forEach((p) => {
        const q = p.quarters[t];
        if (q && q.aware !== 'G') hidden.push({ t, p: p.name, s: q.aware, mean: q.mean, n: q.n });
      });
    });
    if (hidden.length) {
      const red = hidden.filter((h) => h.s === 'R');
      add(red.length ? 'problem' : 'uwaga', 'ukryty-problem', 'Problem produktu ukryty w zielonym wyniku łącznym',
        `W ${hidden.length} ${hidden.length === 1 ? 'przypadku' : 'przypadkach'} wynik łączny był zielony, a produkt — także po uwzględnieniu próby — `
        + 'pewnie poniżej progu: '
        + hidden.slice(0, 6).map((h) => `${h.p} ${Q(h.t)} (${fmt(h.mean)} pkt, n = ${h.n}, ${STATUS_NAME[h.s]})`).join('; ')
        + (hidden.length > 6 ? '; …' : '') + '.');
    }

    // 2. Wynik łączny ślepy na produkt.
    for (const p of products) {
      if (!p.blind) continue;
      add('uwaga', 'slepy-wynik', `Wynik łączny nie zauważy problemu: ${p.name}`,
        `Udział produktu w wyniku łącznym to ${pc(p.weight)}. Spadek z typowych ${fmt(p.typical)} pkt do czerwonego progu (${fmt(thr.red)})`
        + ` obniżyłby wynik łączny tylko o ${fmt(p.dropToRed * p.weight)} pkt — wciąż zielony (typowo ${fmt(c.aggTypical)}).`
        + ` Żeby wynik łączny wyszedł z zielonego, produkt musiałby spaść o ${fmt(p.dropToAmber)} pkt.`);
    }

    // 3. Za mała próba.
    for (const p of products) {
      if (!isNum(p.nMin)) continue;
      const src = p.sdEstimated ? ' (odchylenie oszacowane z wahań między kwartałami — może być zawyżone)' : '';
      const nTxt = `W ostatnich ${RULES.recentQuarters} kw. typowo ${kontrole(p.recentN)} na kwartał`;
      if (p.recentN < p.nMin) {
        add('problem', 'mala-proba', `Za mała próba: ${p.name}`,
          `${nTxt} przy odchyleniu ocen ${fmt(p.sd)} pkt${src}: błąd wyniku ±${fmt(p.sd / Math.sqrt(p.recentN))} pkt (1σ)`
          + ` przy strefie bursztynowej ${fmt(thr.green - thr.red)} pkt. Kolor zależy od losowania rozmów.`
          + ` Minimum: ${p.nMin} kontroli/kw., zalecane: ${p.nRec} (lub ocena za dłuższy okres).`);
      } else if (p.recentN < p.nRec) {
        add('uwaga', 'mala-proba', `Próba na granicy: ${p.name}`,
          `${nTxt}${src}: wystarcza na minimum (${p.nMin}), ale do pewnego odróżnienia zielonego od czerwonego`
          + ` zalecane jest ${p.nRec} kontroli/kw.`);
      }
    }

    // 4. Kolor zależny od próby.
    for (const p of products) {
      const share = p.observed ? p.uncertainCount / p.observed : 0;
      if (p.uncertainCount) {
        const qs = p.quarters.map((q, t) => (q && q.uncertain ? Q(t) : null)).filter(Boolean);
        add(share >= RULES.noiseShare ? 'uwaga' : 'info', 'kolor-z-proby', `Kolor z losowania: ${p.name}`,
          `${qs.join(', ')}: `
          + 
          `sama średnia dawała gorszy kolor niż wynik po uwzględnieniu próby (${p.uncertainCount} z ${p.observed} kw.)`
          + ' — spadek mieścił się w błędzie próby. Bez uwzględnienia próby wyglądają na problem, choć nie muszą nim być.');
      }
    }

    // 5. Ważenie.
    if (c.hasVolume) {
      const diffs = aggregate.map((a, t) => (a ? { t, d: a.bySample - a.byVolume, a } : null)).filter(Boolean);
      const maxD = diffs.reduce((m, x) => (Math.abs(x.d) > Math.abs(m.d) ? x : m), { d: 0 });
      const colorDiff = diffs.filter((x) => classifyUp(x.a.bySample, thr) !== classifyUp(x.a.byVolume, thr));
      if (Math.abs(maxD.d) >= RULES.weightDiff || colorDiff.length) {
        const a = maxD.a;
        const shares = a ? a.weights.map((w) => `${products[w.i].name}: ${pc(w.sample)} kontroli vs ${pc(w.volume)} rozmów`).join(', ') : '';
        add(colorDiff.length ? 'problem' : 'uwaga', 'wazenie', 'Wynik łączny zależy od rozdziału kontroli',
          `Ważony liczbą kontroli różni się od ważonego wolumenem rozmów nawet o ${fmt(Math.abs(maxD.d))} pkt (${Q(maxD.t)}; ${shares}).`
          + (colorDiff.length ? ` Kolor różni się w ${colorDiff.length} kw.: ${colorDiff.map((x) => Q(x.t)).join(', ')}.` : '')
          + ' Jeśli wskaźnik ma opisywać jakość wszystkich rozmów, licz go z wagami wolumenu.');
      }
    }

    if (!out.some((f) => f.level !== 'info')) add('ok', 'ok', 'Bez zastrzeżeń', 'Próby wystarczają, wynik łączny widzi problemy produktów, ważenie nie zmienia obrazu.');
    return out;
  }

  return { parseControlsCsv, analyse, productSd, requiredN, classifyUp, Z, RULES };
});
