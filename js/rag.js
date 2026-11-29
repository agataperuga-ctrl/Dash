/*
 * Kalibracja progów RAG (czerwony / bursztynowy / zielony) na danych historycznych.
 *
 * Progi wskaźnika: { direction: 'up' | 'down', green, red }.
 *   direction 'up'   (więcej = lepiej): zielony, gdy v ≥ green; czerwony, gdy v < red; pomiędzy bursztynowy.
 *   direction 'down' (mniej = lepiej):  zielony, gdy v ≤ green; czerwony, gdy v > red; pomiędzy bursztynowy.
 *   green = red oznacza brak strefy bursztynowej.
 *
 * Narzędzie „cofa się w czasie”: nakłada obecne progi na każdy historyczny kwartał i sprawdza,
 * czy wynikające z nich statusy niosą informację — nie są stale zielone lub stale czerwone,
 * nie migoczą, mają działającą strefę bursztynową szerszą niż zwykły szum, nie zależą od pory roku
 * ani od trendu i wychwytują niekorzystne anomalie. Proponuje też progi z kwantyli historii.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./anomalies.js'));
  else root.Rag = factory(root.Anomalies);
})(typeof self !== 'undefined' ? self : this, function (Anomalies) {
  'use strict';

  const { detect, median } = Anomalies;

  const STATUSES = ['G', 'A', 'R'];
  const DEFAULT_TARGET = { G: 0.7, A: 0.2, R: 0.1 };
  const MIN_POINTS = 8;

  // Progi diagnoz — opisane w README i na stronie narzędzia.
  const RULES = {
    chronicRed: 0.5,        // udział czerwonego w ostatnim oknie
    flipProblem: 0.5,       // udział zmian statusu między kolejnymi kwartałami
    flipWarn: 0.35,
    flipMinChanges: 5,
    flipVsRandom: 0.8,      // …i co najmniej 80% tego, co dałyby statusy losowane niezależnie
    amberNoiseProblem: 0.5, // szerokość bursztynu / σ szumu
    amberNoiseWarn: 1,
    distanceWarn: 0.35,     // odległość całkowitej zmienności od rozkładu docelowego
    driftWindow: 8,         // porównanie pierwszych i ostatnich 8 obserwacji
    driftAlpha: 0.05,       // dokładny test Fishera: pierwsze vs ostatnie 8 kwartałów
    seasonMinObs: 3,
    seasonAlpha: 0.05 / 4,  // Fisher: najgorszy kwartał roku vs pozostałe (Bonferroni na wybór z 4)
    lookahead: 2,
    farSigma: 3,            // „zawsze zielony” jest problemem, gdy typowa wartość leży ≥ 3σ od progu
    minAmberSigma: 1,       // sugerowana strefa bursztynowa nie węższa niż 1σ szumu
    noiseAmber: 1,          // metoda „szum”: bursztyn od 1σ…
    noiseRed: 2,            // …czerwony od 2σ od mediany okna           // „bursztyn ostrzega”: czerwony w ciągu 2 kolejnych kwartałów
  };

  // Dwustronny dokładny test Fishera dla tabeli 2×2 [[a, b], [c, d]].
  function fisherExact(a, b, c, d) {
    const lf = (k) => { let x = 0; for (let i = 2; i <= k; i++) x += Math.log(i); return x; };
    const r1 = a + b;
    const r2 = c + d;
    const c1 = a + c;
    const n = r1 + r2;
    const logP = (x) => lf(r1) + lf(r2) + lf(c1) + lf(n - c1) - lf(n) - lf(x) - lf(r1 - x) - lf(c1 - x) - lf(r2 - c1 + x);
    const p0 = logP(a);
    let p = 0;
    for (let x = Math.max(0, c1 - r2); x <= Math.min(r1, c1); x++) {
      const lx = logP(x);
      if (lx <= p0 + 1e-9) p += Math.exp(lx);
    }
    return Math.min(1, p);
  }

  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }

  function classify(v, thr) {
    if (!isNum(v) || !thr || !isNum(thr.green) || !isNum(thr.red)) return null;
    if (thr.direction === 'up') return v >= thr.green ? 'G' : v < thr.red ? 'R' : 'A';
    if (thr.direction === 'down') return v <= thr.green ? 'G' : v > thr.red ? 'R' : 'A';
    return null;
  }

  function validate(thr) {
    if (!thr || (thr.direction !== 'up' && thr.direction !== 'down')) return 'Wybierz kierunek wskaźnika.';
    if (!isNum(thr.green) || !isNum(thr.red)) return 'Podaj oba progi.';
    if (thr.direction === 'up' && thr.red > thr.green) return 'Dla „więcej = lepiej” próg czerwony nie może być wyższy niż zielony.';
    if (thr.direction === 'down' && thr.red < thr.green) return 'Dla „mniej = lepiej” próg czerwony nie może być niższy niż zielony.';
    return null;
  }

  // Kierunek z relacji progów (gdy w danych brak kolumny kierunek).
  function inferDirection(green, red) {
    if (!isNum(green) || !isNum(red) || green === red) return null;
    return green > red ? 'up' : 'down';
  }

  // Kwantyl z interpolacją liniową (typ 7, jak w Excelu PERCENTYL).
  function quantile(xs, p) {
    const s = xs.filter(isNum).sort((a, b) => a - b);
    if (!s.length) return NaN;
    const h = (s.length - 1) * Math.min(1, Math.max(0, p));
    const lo = Math.floor(h);
    return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (h - lo);
  }

  function countStatuses(list) {
    const counts = { G: 0, A: 0, R: 0 };
    for (const s of list) if (s) counts[s]++;
    const n = counts.G + counts.A + counts.R;
    const shares = {};
    for (const k of STATUSES) shares[k] = n ? counts[k] / n : NaN;
    return { n, counts, shares };
  }

  function normalizeTarget(target) {
    const t = { ...DEFAULT_TARGET, ...(target || {}) };
    const sum = t.G + t.A + t.R;
    if (!(sum > 0)) return { ...DEFAULT_TARGET };
    return { G: t.G / sum, A: t.A / sum, R: t.R / sum };
  }

  // Odległość całkowitej zmienności: 0 = identyczne rozkłady, 1 = rozłączne.
  function distance(shares, target) {
    return STATUSES.reduce((a, k) => a + Math.abs((shares[k] || 0) - target[k]), 0) / 2;
  }

  // Zaokrąglenie w górę (dir > 0) lub w dół (dir < 0) do `decimals` miejsc.
  function roundOut(v, decimals, dir) {
    const f = Math.pow(10, Math.max(0, Math.min(6, decimals)));
    const x = +(v * f).toFixed(9);
    return (dir > 0 ? Math.ceil(x) : Math.floor(x)) / f;
  }

  function roundTo(v, decimals) {
    if (!isNum(v)) return v;
    const f = Math.pow(10, Math.max(0, Math.min(6, decimals)));
    return Math.round(v * f) / f;
  }

  /*
   * Progi dopasowane do rozkładu docelowego na oknie ostatnich kwartałów.
   * values: wartości na osi kwartałów, direction: 'up' | 'down'.
   */
  function suggest(values, direction, opts) {
    const o = opts || {};
    const target = normalizeTarget(o.target);
    const finite = values.map((v, t) => [t, v]).filter(([, v]) => isNum(v));
    if (finite.length < MIN_POINTS || (direction !== 'up' && direction !== 'down')) return null;
    let win = o.window > 0 ? finite.slice(-o.window) : finite;
    if (win.length < MIN_POINTS) win = finite.slice(-MIN_POINTS);
    const xs = win.map(([, v]) => v);
    const decimals = isNum(o.decimals) ? o.decimals : 2;
    const method = o.method === 'szum' && isNum(o.sigma) && o.sigma > 0 ? 'szum' : 'kwantyle';
    const sign = direction === 'up' ? 1 : -1;
    let green;
    let red;
    if (method === 'szum') {
      // Karta kontrolna: zielony w granicach 1σ od typowego poziomu, czerwony dalej niż 2σ (w złą stronę).
      const center = median(xs);
      green = center - sign * RULES.noiseAmber * o.sigma;
      red = center - sign * RULES.noiseRed * o.sigma;
    } else if (direction === 'up') {
      red = quantile(xs, target.R);
      green = quantile(xs, target.R + target.A);
    } else {
      red = quantile(xs, 1 - target.R);
      green = quantile(xs, 1 - target.R - target.A);
    }
    // Strefa bursztynowa węższa niż szum oznaczałaby przeskoki zielony↔czerwony — poszerz ją wokół środka.
    const minWidth = isNum(o.sigma) ? RULES.minAmberSigma * o.sigma : 0;
    let widened = false;
    if (Math.abs(green - red) < minWidth) {
      const mid = (green + red) / 2;
      const half = (minWidth / 2) * (direction === 'up' ? 1 : -1);
      green = mid + half;
      red = mid - half;
      widened = true;
    }
    // Zaokrąglenie do precyzji danych; po poszerzeniu — na zewnątrz, żeby nie zwęzić strefy z powrotem.
    const g0 = green;
    const r0 = red;
    green = roundTo(g0, decimals);
    red = roundTo(r0, decimals);
    if (widened || Math.abs(green - red) < minWidth) {
      green = roundOut(g0, decimals, sign);
      red = roundOut(r0, decimals, -sign);
    }
    if (direction === 'up' && red > green) red = green;
    if (direction === 'down' && red < green) red = green;
    const thr = { direction, green, red };
    const fit = countStatuses(xs.map((v) => classify(v, thr)));
    return { ...thr, method, fromIndex: win[0][0], n: win.length, shares: fit.shares, widened };
  }

  /*
   * Ocena kalibracji jednego wskaźnika.
   * kpi: { name, values, direction, decimals } (jak z KpiData.parseCsv)
   * start: indeks kwartału values[0]
   * thr: { direction, green, red } — może być niepełne (wtedy tylko sugestia)
   * opts: { target: {G,A,R}, window: liczba ostatnich kwartałów (0 = całość) }
   */
  function evaluate(kpi, start, thr, opts) {
    const o = opts || {};
    const target = normalizeTarget(o.target);
    const window = o.window > 0 ? o.window : 0;
    const values = kpi.values.map((v) => (isNum(v) ? v : null));
    // Kierunek z progów (także pusty — wtedy trzeba go wybrać), a bez progów z danych.
    const direction = (thr ? thr.direction : kpi.direction) || null;
    const decimals = isNum(kpi.decimals) ? kpi.decimals : 2;

    // Okno analizy: ostatnie `window` kwartałów z danymi (min. MIN_POINTS), 0 = cała historia.
    // Obowiązuje zarówno dla oceny, jak i dla sugestii, żeby obie dotyczyły tego samego okresu.
    const finiteAll = values.map((v, t) => (v === null ? -1 : t)).filter((t) => t >= 0);
    const take = window ? Math.min(finiteAll.length, Math.max(window, MIN_POINTS)) : finiteAll.length;
    const idx = finiteAll.slice(finiteAll.length - take);
    const from = idx.length ? idx[0] : 0;

    // Model anomalii liczony na całej historii (więcej danych = stabilniejsza sezonowość i σ).
    const det = detect(values, start, { sensitivity: 'standardowa' });
    const sigma = noiseSigma(det, from);

    let suggestion = null;
    if (!o.noSuggest) {
      suggestion = suggest(values.slice(from), direction, { target, decimals, sigma, method: o.method });
      if (suggestion) {
        suggestion.fromIndex += from;
        // Sugestia przechodzi ten sam test co progi użytkownika.
        const check = evaluate(kpi, start, suggestion, { ...o, noSuggest: true });
        suggestion = { ...suggestion, verdict: check.verdict, findings: check.findings };
      }
    }
    const base = {
      name: kpi.name, start, direction, target, window, from,
      n: idx.length, sigma, detection: det, suggestion,
    };

    const error = validate(thr && { ...thr, direction });
    if (error) return { ...base, valid: false, error, statuses: values.map(() => null), findings: [], verdict: 'brak' };
    const t = { direction, green: thr.green, red: thr.red };

    const statuses = values.map((v) => classify(v, t)); // cała oś — do wykresu
    const seq = idx.map((i) => ({ i, s: statuses[i], v: values[i] }));
    const all = countStatuses(seq.map((x) => x.s));
    const anomalyAt = (i) => det.enough && det.points[i].severity === 'anomalia';

    // Przejścia między kolejnymi obserwowanymi kwartałami (luki w danych pomijane).
    let changes = 0;
    let jumps = 0;       // bezpośrednie zielony↔czerwony
    let noiseJumps = 0;  // …z wyłączeniem wejść w czerwony w kwartale-anomalii (szok, nie szum)
    let intoRed = 0;
    let intoRedFromAmber = 0;
    for (let k = 1; k < seq.length; k++) {
      const a = seq[k - 1].s;
      const b = seq[k].s;
      if (a === b) continue;
      changes++;
      if ((a === 'G' && b === 'R') || (a === 'R' && b === 'G')) {
        jumps++;
        const redAt = b === 'R' ? seq[k].i : seq[k - 1].i;
        if (!anomalyAt(redAt)) noiseJumps++;
      }
      if (b === 'R') { intoRed++; if (a === 'A') intoRedFromAmber++; }
    }
    const pairs = Math.max(0, seq.length - 1);
    // Odsetek zmian, jakiego należałoby się spodziewać, gdyby statusy kolejnych kwartałów były niezależne.
    const randomChangeRate = 1 - STATUSES.reduce((a, k) => a + (all.shares[k] || 0) ** 2, 0);
    const redNonAnomaly = seq.filter((x) => x.s === 'R' && !anomalyAt(x.i)).length;

    // Czy bursztyn ostrzega: po ilu bursztynowych kwartałach w ciągu `lookahead` przyszedł czerwony.
    let amberEvents = 0;
    let amberThenRed = 0;
    for (let k = 0; k < seq.length; k++) {
      if (seq[k].s !== 'A' || k + 1 >= seq.length) continue;
      amberEvents++;
      if (seq.slice(k + 1, k + 1 + RULES.lookahead).some((x) => x.s === 'R')) amberThenRed++;
    }

    const amberWidth = Math.abs(t.green - t.red);
    const amberRatio = isNum(sigma) && sigma > 0 ? amberWidth / sigma : NaN;

    // Margines: o ile (w σ) typowa wartość leży od granicy zielonego (dodatnio = w zielonym).
    const sign = direction === 'up' ? 1 : -1;
    const winVals = seq.map((x) => x.v);
    const typical = median(winVals);
    const marginTypical = isNum(sigma) && sigma > 0 ? (sign * (typical - t.green)) / sigma : NaN;

    // Sezonowość statusu: udział kwartałów poza zielonym według kwartału roku.
    const byQ = [0, 1, 2, 3].map(() => ({ n: 0, off: 0 }));
    for (const { i, s } of seq) {
      const g = byQ[(start + i) % 4];
      g.n++;
      if (s !== 'G') g.off++;
    }
    const qShares = byQ.map((g) => (g.n >= RULES.seasonMinObs ? g.off / g.n : NaN));
    const season = { byQuarter: byQ.map((g, q) => ({ quarter: q + 1, n: g.n, offGreen: g.off, share: qShares[q] })), worst: null, p: NaN };
    if (qShares.every(isNum)) {
      const w = season.byQuarter.reduce((a, b) => (b.share > a.share ? b : a));
      const restN = all.n - w.n;
      const restOff = all.n - all.counts.G - w.offGreen;
      season.worst = { ...w, restN, restOff, restShare: restN ? restOff / restN : NaN };
      season.p = fisherExact(w.offGreen, w.n - w.offGreen, restOff, restN - restOff);
    }

    // Dryf: pierwsze vs ostatnie obserwacje okna.
    let drift = null;
    if (seq.length >= 2 * RULES.driftWindow) {
      const off = (part) => part.filter((x) => x.s !== 'G').length / part.length;
      const early = seq.slice(0, RULES.driftWindow);
      const late = seq.slice(-RULES.driftWindow);
      drift = { early: off(early), late: off(late), earlyFrom: early[0].i, lateFrom: late[0].i };
      drift.diff = drift.late - drift.early;
      const W = RULES.driftWindow;
      const e = Math.round(drift.early * W);
      const l = Math.round(drift.late * W);
      drift.p = fisherExact(e, W - e, l, W - l);
    }

    // Niekorzystne anomalie, przy których RAG pokazał zielony.
    const missed = [];
    for (const { i } of seq) {
      if (!anomalyAt(i)) continue;
      const p = det.points[i];
      if (!isNum(p.expected)) continue;
      const bad = direction === 'up' ? p.value < p.expected : p.value > p.expected;
      if (bad && statuses[i] === 'G') missed.push(i);
    }

    const stats = {
      all, changes, pairs, changeRate: pairs ? changes / pairs : NaN, randomChangeRate,
      jumps, noiseJumps, intoRed, intoRedFromAmber, redNonAnomaly, amberEvents, amberThenRed,
      amberWidth, amberRatio, typical, marginTypical, season, drift, missed,
      distance: all.n ? distance(all.shares, target) : NaN,
    };
    const findings = diagnose(base, t, stats);
    const verdict = base.n < MIN_POINTS ? 'brak'
      : findings.some((f) => f.level === 'problem') ? 'zla'
        : findings.some((f) => f.level === 'uwaga') ? 'korekta' : 'dobra';
    return { ...base, valid: true, thresholds: t, statuses, ...stats, findings, verdict };
  }

  // σ szumu w jednostkach wskaźnika: odporne odchylenie reszt modelu anomalii (bez samych anomalii),
  // w modelu multiplikatywnym przeskalowane do poziomu w oknie analizy.
  function noiseSigma(det, recentFrom) {
    if (!det.enough) return NaN;
    const pts = det.points.filter((p) => isNum(p.residual) && p.severity !== 'anomalia');
    if (pts.length < 4) return NaN;
    const res = pts.map((p) => p.residual);
    const c = median(res);
    const spread = median(res.map((r) => Math.abs(r - c))) / 0.6745;
    if (det.model === 'add') return spread;
    const level = median(det.points.slice(recentFrom).map((p) => p.expected).filter(isNum));
    return isNum(level) ? spread * Math.abs(level) : NaN;
  }

  const pc = (x) => Math.round(x * 100) + '%';
  const QN = (q) => 'Q' + q;

  function diagnose(base, t, s) {
    const out = [];
    const add = (level, code, title, text) => out.push({ level, code, title, text });
    if (base.n < MIN_POINTS) {
      add('uwaga', 'malo-danych', 'Za mało historii', `Tylko ${base.n} kwartałów z danymi — ocena wymaga co najmniej ${MIN_POINTS}.`);
      return out;
    }
    const { all } = s;
    const fromLabel = Anomalies.quarterLabel(base.start + base.from);
    const period = `${all.n} kwartałach od ${fromLabel}`;
    const mix = `zielony ${pc(all.shares.G)}, bursztynowy ${pc(all.shares.A)}, czerwony ${pc(all.shares.R)}`;

    if (all.counts.A + all.counts.R === 0) {
      const near = isNum(s.marginTypical) && s.marginTypical < RULES.farSigma;
      if (near) {
        add('info', 'zielony-blisko', 'Zawsze zielony, ale progi blisko danych',
          `W ${period} ani razu poza zielonym; typowa wartość leży ${fmtSigma(s.marginTypical)} od progu zielonego,`
          + ' więc wyraźne pogorszenie zostanie zauważone. Historia nie pozwala jednak sprawdzić progów w działaniu.');
      } else {
        add('problem', 'zawsze-zielony', 'Zawsze zielony',
          `W ${period} wskaźnik ani razu nie wyszedł poza zielony`
          + (isNum(s.marginTypical) ? `; typowa wartość leży ${fmtSigma(s.marginTypical)} od progu zielonego.` : '.')
          + ' Progi niczego nie sygnalizują — zaostrz je albo zrezygnuj z RAG dla tego wskaźnika.');
      }
    } else if (all.counts.G + all.counts.A === 0) {
      add('problem', 'zawsze-czerwony', 'Zawsze czerwony',
        `Wszystkie kwartały (${all.n}) są czerwone. Jeśli to cel biznesowy, jest nieosiągalny w obecnych warunkach; jeśli próg ostrzegawczy — jest za ostry.`);
    } else if (all.shares.R >= RULES.chronicRed) {
      add('problem', 'chronicznie-czerwony', 'Chronicznie czerwony',
        `Czerwony w ${pc(all.shares.R)} spośród ${all.n} kwartałów od ${fromLabel}. Czerwony, który świeci stale, przestaje alarmować.`);
    }

    // Bursztyn: liczą się tylko przeskoki przez szum — wejście w czerwony w kwartale-anomalii to szok, który ma być czerwony.
    if (!all.counts.A && all.counts.G > 0 && s.redNonAnomaly > 0) {
      add('problem', 'brak-bursztynu', 'Strefa bursztynowa nie działa',
        `Wskaźnik ${s.jumps}× przeskoczył wprost między zielonym a czerwonym, ani razu nie będąc bursztynowym.`
        + ' Poszerz strefę między progami, żeby dawała wczesne ostrzeżenie.');
    } else if (isNum(s.amberRatio) && s.amberRatio < RULES.amberNoiseWarn && all.counts.G > 0 && s.redNonAnomaly > 0) {
      add(s.amberRatio < RULES.amberNoiseProblem ? 'problem' : 'uwaga', 'waski-bursztyn', 'Bursztyn węższy niż szum',
        `Szerokość strefy bursztynowej to ${fmtSigma(s.amberRatio)} typowego szumu kwartalnego`
        + ` (σ ≈ ${fmtNum(base.sigma)}); bezpośrednich przeskoków zielony↔czerwony: ${s.noiseJumps}.`
        + ' Zwykła losowa zmienność wystarcza, by pominąć bursztyn.');
    }

    if (s.changes >= RULES.flipMinChanges && s.changeRate >= RULES.flipWarn
      && s.changeRate >= RULES.flipVsRandom * s.randomChangeRate) {
      add(s.changeRate >= RULES.flipProblem ? 'problem' : 'uwaga', 'migotanie', 'Migotanie statusu',
        `Status zmieniał się w ${pc(s.changeRate)} kolejnych kwartałów (${s.changes} z ${s.pairs}) — prawie tak często,`
        + ` jak gdyby kolory były losowane niezależnie (${pc(s.randomChangeRate)}).`
        + ' Progi leżą w środku zwykłego zakresu wahań, więc kolor zależy od szumu, nie od sytuacji.');
    }

    if (s.drift && s.drift.p < RULES.driftAlpha) {
      const worse = s.drift.diff > 0;
      add('uwaga', 'dryf', 'Progi nie nadążają za trendem',
        `Poza zielonym: ${pc(s.drift.early)} w pierwszych ${RULES.driftWindow} kwartałach okna vs ${pc(s.drift.late)} w ostatnich ${RULES.driftWindow} (test Fishera p = ${fmtP(s.drift.p)}).`
        + (worse ? ' Wskaźnik systematycznie odpływa od progów.' : ' Wskaźnik „wyrósł” z progów — dziś są zbyt łagodne.')
        + ' Statyczne progi przy trendzie trzeba okresowo przeliczać (zawęź okno analizy) lub wyrażać względem planu.');
    }

    if (s.season.worst && s.season.p < RULES.seasonAlpha) {
      const w = s.season.worst;
      add('uwaga', 'sezonowosc', 'Status zależy od pory roku',
        `W ${QN(w.quarter)} poza zielonym w ${w.offGreen} z ${w.n} lat, w pozostałych kwartałach w ${w.restOff} z ${w.restN}`
        + ` (test Fishera p = ${fmtP(s.season.p)}).`
        + ' Kolor oddaje sezonowość, nie wynik. Rozważ progi osobne dla kwartałów lub ocenę r/r.');
    }

    if (s.missed.length) {
      add('uwaga', 'przeoczone-anomalie', 'Przeoczone anomalie',
        `${s.missed.length === 1 ? 'Niekorzystna anomalia' : `Niekorzystne anomalie (${s.missed.length})`} w `
        + s.missed.map((i) => Anomalies.quarterLabel(base.start + i)).join(', ')
        + ' — RAG pokazał wtedy zielony. Progi są zbyt odległe od typowego poziomu.');
    }

    const covered = out.some((f) => ['zawsze-zielony', 'zielony-blisko', 'zawsze-czerwony', 'chronicznie-czerwony'].includes(f.code));
    if (!covered && isNum(s.distance) && s.distance >= RULES.distanceWarn) {
      add('uwaga', 'rozklad', 'Rozkład odbiega od docelowego',
        `${mix} (cel ${pc(base.target.G)} / ${pc(base.target.A)} / ${pc(base.target.R)}).`);
    }

    if (!out.some((f) => f.level !== 'info')) {
      add('ok', 'ok', 'Progi zachowują się sensownie', `${mix}; zmiany statusu w ${pc(s.changeRate)} kwartałów.`);
    }
    return out;
  }

  function fmtNum(v) {
    if (!isNum(v)) return '—';
    const d = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
    return v.toLocaleString('pl-PL', { maximumFractionDigits: d, minimumFractionDigits: 0 });
  }

  function fmtP(p) {
    return p < 0.001 ? '< 0,001' : p.toLocaleString('pl-PL', { maximumFractionDigits: 3, minimumFractionDigits: 3 });
  }

  function fmtSigma(x) {
    return x.toLocaleString('pl-PL', { maximumFractionDigits: 1, minimumFractionDigits: 1 }).replace('-', '−') + 'σ';
  }

  /*
   * Plik progów: wskaznik;kierunek;prog_zielony;prog_czerwony
   * Zwraca { map: Map(nazwa -> {direction, green, red}), errors }.
   */
  function parseThresholdsCsv(text, KpiData) {
    text = String(text).replace(/^﻿/, '').trim();
    const firstLine = text.split(/\r?\n/, 1)[0] || '';
    const delimiter = ['\t', ';', ','].reduce((best, d) =>
      firstLine.split(d).length > firstLine.split(best).length ? d : best, ';');
    const rows = KpiData.splitRows(text, delimiter);
    const errors = [];
    const map = new Map();
    if (rows.length < 2) return { map, errors: ['Plik progów nie zawiera danych.'] };
    const header = rows[0].map(KpiData.normalizeHeader);
    const find = (aliases) => header.findIndex((h) => aliases.includes(h));
    const c = {
      name: find(['wskaznik', 'kpi', 'nazwa', 'metric', 'indicator']),
      dir: find(['kierunek', 'direction', 'cel']),
      green: find(['prog_zielony', 'prog zielony', 'zielony', 'green']),
      red: find(['prog_czerwony', 'prog czerwony', 'czerwony', 'red']),
    };
    if (c.name < 0 || c.green < 0 || c.red < 0) {
      return { map, errors: ['Plik progów wymaga kolumn: wskaznik, prog_zielony, prog_czerwony.'] };
    }
    rows.slice(1).forEach((r, i) => {
      const name = (r[c.name] || '').trim();
      const green = KpiData.parseNumber(r[c.green] || '').value;
      const red = KpiData.parseNumber(r[c.red] || '').value;
      if (!name) return;
      if (!isNum(green) || !isNum(red)) { errors.push(`Wiersz ${i + 2}: nieprawidłowe progi dla „${name}”.`); return; }
      const direction = (c.dir >= 0 && KpiData.parseDirection(r[c.dir])) || inferDirection(green, red);
      map.set(name, { direction, green, red });
    });
    return { map, errors };
  }

  return {
    classify, validate, inferDirection, quantile, suggest, evaluate, parseThresholdsCsv,
    countStatuses, fisherExact, DEFAULT_TARGET, RULES, MIN_POINTS,
  };
});
