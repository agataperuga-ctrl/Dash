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
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./anomalies.js'), require('./rates.js'));
  else root.Rag = factory(root.Anomalies, root.Rates);
})(typeof self !== 'undefined' ? self : this, function (Anomalies, Rates) {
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
    farSigma: 3,
    trendAlpha: 0.05,       // test Manna–Kendalla na szeregu oczyszczonym z sezonowości
    trendMinObs: 6,
    trendCurrent: 8,        // bieżące tempo (do prognoz): ostatnie 8 kwartałów okna
    trendRecent: 4,         // tempo z ostatnich 4 kwartałów — do oceny, czy poprawa zwalnia
    trendMaterial: 2,       // trend liczy się, gdy zmiana w bieżącym okresie (tempo × kwartały) ≥ 2σ szumu
    trendSlowing: 0.5,      // tempo z ostatnich 4 kw. < 50% bieżącego = „tempo wyraźnie słabnie”
    mostlyGreen: 0.8,       // „pogorszenie w zielonym”: zielony w ≥ 80% okna
    pathTolerance: 1,
    longAmber: 3,           // „długi bursztyn”: co najmniej 3 kwartały bursztynu z rzędu
    hysteresis: 0.5,        // histereza: poprawa koloru dopiero o 0,5σ za progiem
    confirm: 2,             // potwierdzenie: zmiana koloru po 2 kolejnych kwartałach       // ścieżka: bursztyn, gdy wynik gorszy od ścieżki o mniej niż 1σ            // „zawsze zielony” jest problemem, gdy typowa wartość leży ≥ 3σ od progu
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

  // Dystrybuanta rozkładu normalnego (Abramowitz–Stegun 7.1.26, błąd < 1,5e-7).
  function normalCdf(z) {
    const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t
      * Math.exp(-(z * z) / 2);
    return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
  }

  // Test Manna–Kendalla (dwustronny) z poprawką na wartości powtarzające się.
  function mannKendall(ys) {
    const n = ys.length;
    let S = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) S += Math.sign(ys[j] - ys[i]);
    const ties = new Map();
    for (const y of ys) ties.set(y, (ties.get(y) || 0) + 1);
    let tieTerm = 0;
    for (const c of ties.values()) if (c > 1) tieTerm += c * (c - 1) * (2 * c + 5);
    const variance = (n * (n - 1) * (2 * n + 5) - tieTerm) / 18;
    if (!(variance > 0)) return { S, z: 0, p: 1 };
    const z = S > 0 ? (S - 1) / Math.sqrt(variance) : S < 0 ? (S + 1) / Math.sqrt(variance) : 0;
    return { S, z, p: Math.min(1, 2 * (1 - normalCdf(Math.abs(z)))) };
  }

  // Prosta Theila–Sena przez punkty [x, y].
  function theilSen(points) {
    const slopes = [];
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        if (points[j][0] !== points[i][0]) slopes.push((points[j][1] - points[i][1]) / (points[j][0] - points[i][0]));
      }
    }
    const slope = median(slopes);
    const intercept = median(points.map(([x, y]) => y - slope * x));
    return { slope, intercept };
  }

  /*
   * Trend w oknie: nachylenie Theila–Sena (na kwartał) i istotność Manna–Kendalla, liczone na szeregu
   * oczyszczonym z sezonowości (indeksy z modelu anomalii). `level` to wartość linii trendu w ostatnim kwartale.
   */
  function trendOf(values, idx, det, start) {
    if (idx.length < RULES.trendMinObs) return null;
    const seas = det.enough && det.seasonal ? det.seasonal : null;
    const adj = (v, i) => {
      if (!seas) return v;
      const sf = seas[(start + i) % 4];
      return det.model === 'mult' ? v / sf : v - sf;
    };
    const pts = idx.map((i) => [i, adj(values[i], i)]);
    const { slope: windowSlope } = theilSen(pts);
    const mk = mannKendall(pts.map((p) => p[1]));
    // Prognozy z bieżącego tempa: prosta przez całe okno myliłaby się po zmianie reżimu (np. lata płasko, potem spadek).
    const cur = theilSen(pts.slice(-RULES.trendCurrent));
    const recentSlope = pts.length >= RULES.trendRecent + 2 ? theilSen(pts.slice(-RULES.trendRecent)).slope : NaN;
    const last = idx[idx.length - 1];
    return {
      slope: cur.slope, windowSlope, recentSlope, p: mk.p, n: pts.length, lastIndex: last,
      currentN: Math.min(RULES.trendCurrent, pts.length),
      level: cur.intercept + cur.slope * last,
      significant: mk.p < RULES.trendAlpha && Math.sign(cur.slope) === Math.sign(windowSlope),
      seasonalAdjusted: !!seas,
    };
  }

  // Za ile kwartałów (od ostatniego) linia trendu przekroczy wartość `to` (0 = już przekroczyła).
  // Wywołujący pyta tylko o wartości leżące w kierunku ruchu trendu.
  function quartersUntil(trend, to) {
    if (!trend || !isNum(to) || !(Math.abs(trend.slope) > 0)) return null;
    const q = (to - trend.level) / trend.slope;
    return q <= 0 ? 0 : Math.ceil(q - 1e-9);
  }

  /*
   * Ścieżka dojścia do celu: liniowo od wartości w kwartale startQ do `target` w kwartale targetQ
   * (dalej stała). Kwartał jest zielony, gdy wynik jest na ścieżce lub lepszy, bursztynowy, gdy jest gorszy
   * o mniej niż tolerance·σ, czerwony przy większym odchyleniu.
   * path: { startQ, target, targetQ, tolerance } — kwartały jako indeksy bezwzględne (rok·4 + kw − 1).
   */
  function evaluatePath(values, start, path, direction, sigma, trend) {
    if (!path) return null;
    const { startQ, target, targetQ } = path;
    const tolerance = isNum(path.tolerance) && path.tolerance >= 0 ? path.tolerance : RULES.pathTolerance;
    const err = (e) => ({ valid: false, error: e });
    if (direction !== 'up' && direction !== 'down') return err('Ścieżka wymaga kierunku wskaźnika.');
    if (!isNum(target)) return err('Podaj wartość celu.');
    if (!isNum(startQ) || !isNum(targetQ)) return err('Podaj kwartał startu i termin celu.');
    if (targetQ <= startQ) return err('Termin celu musi być późniejszy niż start ścieżki.');
    const n = values.length;
    let s0 = startQ - start;
    if (s0 >= n) return err('Start ścieżki jest późniejszy niż ostatnie dane.');
    s0 = Math.max(0, s0);
    while (s0 < n && !isNum(values[s0])) s0++;
    if (s0 >= n) return err('Brak danych od startu ścieżki.');
    const startValue = values[s0];
    const q0 = start + s0;
    const span = targetQ - q0;
    if (span <= 0) return err('Termin celu musi być późniejszy niż pierwszy kwartał ścieżki z danymi.');
    const sign = direction === 'up' ? 1 : -1;
    const at = (q) => startValue + (target - startValue) * Math.min(1, Math.max(0, (q - q0) / span));
    const tol = isNum(sigma) && sigma > 0 ? tolerance * sigma : Math.abs(startValue - target) * 0.05;

    const pathValues = values.map((_, i) => (start + i >= q0 ? at(start + i) : null));
    const statuses = values.map((v, i) => {
      if (pathValues[i] === null || !isNum(v)) return null;
      const gap = sign * (v - pathValues[i]);
      return gap >= 0 ? 'G' : -gap <= tol ? 'A' : 'R';
    });
    const counts = countStatuses(statuses);
    let li = n - 1;
    while (li >= 0 && !isNum(values[li])) li--;
    const last = { index: li, value: values[li], path: pathValues[li], gap: sign * (values[li] - pathValues[li]), status: statuses[li] };
    const lastQ = start + li;
    const remaining = targetQ - lastQ;
    const projection = { requiredSlope: remaining > 0 ? (target - last.value) / remaining : NaN };
    if (trend) {
      projection.slope = trend.slope;
      projection.atTarget = remaining > 0 ? trend.level + trend.slope * remaining : NaN;
      projection.onTrack = isNum(projection.atTarget) ? sign * (projection.atTarget - target) >= -tol : null;
      // Termin osiągnięcia celu tylko dla trendu w dobrą stronę.
      const q = sign * trend.slope > 0 ? quartersUntil(trend, target) : null;
      projection.reachQ = q === null ? null : lastQ + q;
    }
    return {
      valid: true, startQ: q0, startValue, target, targetQ, tolerance, tol,
      values: pathValues, statuses, counts, last, projection,
    };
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
  /*
   * Progi obowiązujące w kwartale i (indeks osi):
   *  - sezonowe (thr.seasonal): progi bazowe dotyczą poziomu bez sezonowości, w kwartale są mnożone
   *    przez indeks sezonowy (model multiplikatywny) lub przesuwane o niego (addytywny),
   *  - historyczne (historical = true): z thr.history [{ fromQ, green, red }] obowiązującego wtedy wpisu;
   *    ostatni wpis to zawsze progi bieżące.
   */
  function thresholdsAt(thr, i, start, det, historical) {
    let green = thr.green;
    let red = thr.red;
    if (historical && Array.isArray(thr.history) && thr.history.length) {
      // ostatni wpis z fromQ ≤ kwartał (przed pierwszym wpisem — pierwszy); ostatni wpis = progi bieżące
      const q = start + i;
      let e = thr.history[0];
      for (const h of thr.history) if (h.fromQ <= q) e = h;
      if (e !== thr.history[thr.history.length - 1]) { green = e.green; red = e.red; }
    }
    if (thr.seasonal && det && det.enough && det.seasonal) {
      const sf = det.seasonal[(start + i) % 4];
      if (det.model === 'mult') { green *= sf; red *= sf; } else { green += sf; red += sf; }
    }
    return { direction: thr.direction, green, red };
  }

  /*
   * Reguła zmiany koloru (na kolejnych kwartałach z danymi):
   *  - 'potwierdzenie': nowy kolor dopiero, gdy surowy status utrzyma się 2 kwartały z rzędu
   *    (wyjątek: kwartał-anomalia zmienia kolor od razu — szok to nie szum),
   *  - 'histereza': pogorszenie od razu, poprawa dopiero gdy wartość jest o 0,5σ za progiem.
   */
  function applyRule(rule, values, raw, thrAt, sigma, direction, isAnomaly) {
    const out = raw.slice();
    if (!rule || rule === 'brak') return out;
    const sign = direction === 'up' ? 1 : -1;
    const RANKS = { G: 0, A: 1, R: 2 };
    let prev = null;
    let lastRaw = null; // surowy status poprzedniego kwartału z danymi
    for (let i = 0; i < values.length; i++) {
      const s = raw[i];
      if (!s) continue;
      if (prev === null) { out[i] = s; prev = s; lastRaw = s; continue; }
      if (rule === 'potwierdzenie') {
        // Zmiana, gdy 2 kolejne kwartały są po tej samej stronie obecnego koloru; nowy kolor = ostrożniejszy z dwóch
        // (przy poprawie gorszy, przy pogorszeniu łagodniejszy). Kwartał-anomalia pogarsza kolor od razu.
        const d = Math.sign(RANKS[s] - RANKS[prev]);
        const dPrev = lastRaw === null ? 0 : Math.sign(RANKS[lastRaw] - RANKS[prev]);
        if (d > 0 && isAnomaly(i)) prev = s;
        else if (d !== 0 && d === dPrev) {
          const pick = d < 0 ? Math.max(RANKS[s], RANKS[lastRaw]) : Math.min(RANKS[s], RANKS[lastRaw]);
          prev = STATUSES[pick];
        }
        out[i] = prev;
        lastRaw = s;
      } else if (rule === 'histereza') {
        if (RANKS[s] >= RANKS[prev] || !isNum(sigma)) { out[i] = s; prev = s; continue; }
        // poprawa: oceniamy wartość przesuniętą o h w złą stronę
        const shifted = classify(values[i] - sign * RULES.hysteresis * sigma, thrAt(i));
        const st = RANKS[shifted] > RANKS[prev] ? prev : shifted;
        out[i] = st;
        prev = st;
      }
    }
    return out;
  }

  function countChanges(list, idx) {
    let c = 0;
    let prev = null;
    for (const i of idx) {
      const s = list[i];
      if (!s) continue;
      if (prev !== null && s !== prev) c++;
      prev = s;
    }
    return c;
  }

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
    // wskaźnik licznik/mianownik: anomalie w granicach błędu z bazy obniżone o poziom
    if (kpi.counts && Rates) Rates.adjustDetection(det, kpi.counts);
    const sigma = noiseSigma(det, from);

    const seasonalOn = !!(thr && thr.seasonal && det.enough && det.seasonal);
    let suggestion = null;
    if (!o.noSuggest) {
      // Przy progach sezonowych sugestia dotyczy poziomu bez sezonowości.
      const base0 = seasonalOn
        ? values.map((v, i) => (v === null ? null : det.model === 'mult' ? v / det.seasonal[(start + i) % 4] : v - det.seasonal[(start + i) % 4]))
        : values;
      suggestion = suggest(base0.slice(from), direction, { target, decimals, sigma, method: o.method });
      if (suggestion) {
        suggestion.fromIndex += from;
        if (seasonalOn) suggestion.seasonal = true;
        // Sugestia przechodzi ten sam test co progi użytkownika.
        const check = evaluate(kpi, start, suggestion, { ...o, noSuggest: true, path: null, rule: 'brak' });
        suggestion = { ...suggestion, verdict: check.verdict, findings: check.findings };
      }
    }
    const trend = trendOf(values, idx, det, start);
    if (trend) {
      trend.favourable = direction ? (direction === 'up' ? trend.slope > 0 : trend.slope < 0) : null;
      // Istotny statystycznie, ale znikomy wobec szumu trend nie zmienia oceny progów.
      trend.change = Math.abs(trend.slope) * trend.currentN;
      trend.material = isNum(sigma) && sigma > 0 ? trend.change >= RULES.trendMaterial * sigma : true;
      trend.relevant = trend.significant && trend.material;
    }
    const path = o.path ? evaluatePath(values, start, o.path, direction, sigma, trend) : null;
    const base = {
      name: kpi.name, unit: kpi.unit || '', start, direction, target, window, from,
      n: idx.length, sigma, detection: det, suggestion, trend, path,
    };

    const error = validate(thr && { ...thr, direction });
    if (error) return { ...base, valid: false, error, statuses: values.map(() => null), findings: [], verdict: 'brak' };
    const t = { direction, green: thr.green, red: thr.red };
    const thrFull = { ...thr, direction };
    const thrAt = (i) => thresholdsAt(thrFull, i, start, det, false);

    // Przy istotnym trendzie sugestia luzująca próg czerwony goniłaby wynik — zamiast kalibrować, przesuwałaby poprzeczkę.
    if (suggestion && trend && trend.relevant) {
      const loosens = direction === 'up' ? suggestion.red < t.red : suggestion.red > t.red;
      if (loosens) {
        suggestion = { ...suggestion, blocked: 'Wskaźnik ma istotny trend — ta sugestia poluzowałaby próg czerwony pod obecny wynik.'
          + ' Zamiast przesuwać progi, oceniaj postęp względem ścieżki dojścia do celu.' };
        base.suggestion = suggestion;
      }
    }

    const statuses = values.map((v, i) => classify(v, thrAt(i))); // cała oś — do wykresu
    const thresholdsByIndex = values.map((_, i) => thrAt(i));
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

    // Najdłuższa seria bursztynu w oknie.
    let amberRun = { len: 0, from: null, to: null };
    for (let k = 0, run = 0, runFrom = null; k < seq.length; k++) {
      if (seq[k].s === 'A') {
        if (!run) runFrom = seq[k].i;
        run++;
        if (run > amberRun.len) amberRun = { len: run, from: runFrom, to: seq[k].i, open: k === seq.length - 1 };
      } else run = 0;
    }
    if (amberRun.len && amberRun.to !== seq[seq.length - 1].i) amberRun.open = false;

    // Reguła zmiany koloru: podgląd, jak zmieniłaby historię.
    const rule = o.rule && o.rule !== 'brak' ? o.rule : null;
    let ruled = null;
    if (rule) {
      const st = applyRule(rule, values, statuses, thrAt, sigma, direction, anomalyAt);
      const RANKS = { G: 0, A: 1, R: 2 };
      let later = 0;
      let longer = 0;
      for (const { i } of seq) {
        if (!st[i] || !statuses[i] || st[i] === statuses[i]) continue;
        if (RANKS[st[i]] < RANKS[statuses[i]]) later++; else longer++;
      }
      ruled = { rule, statuses: st, changes: countChanges(st, idx), later, longer };
    }

    // Historia progów: kolor według progów obowiązujących wtedy vs według obecnych.
    let history = null;
    if (Array.isArray(thr.history) && thr.history.length > 1) {
      const hAt = (i) => thresholdsAt(thrFull, i, start, det, true);
      const hst = values.map((v, i) => classify(v, hAt(i)));
      const differ = seq.filter((x) => hst[x.i] !== statuses[x.i]).map((x) => x.i);
      // zmiany koloru w kwartale zmiany progów przy niewielkiej zmianie wyniku
      const artefacts = [];
      for (const e of thr.history.slice(1)) {
        const i = e.fromQ - start;
        if (i <= 0 || i >= values.length || !isNum(values[i])) continue;
        let j = i - 1;
        while (j >= 0 && !isNum(values[j])) j--;
        if (j < 0) continue;
        const small = !isNum(sigma) || Math.abs(values[i] - values[j]) < sigma;
        if (hst[i] !== hst[j] && small) artefacts.push({ i, from: hst[j], to: hst[i] });
      }
      history = { statuses: hst, thresholdsByIndex: values.map((_, i) => hAt(i)), differ, artefacts, entries: thr.history };
    }

    // Wskaźnik licznik/mianownik: kolor z uwzględnieniem bazy i potrzebna baza.
    let rate = null;
    if (kpi.counts && Rates) {
      const C = kpi.counts;
      const lo = [];
      const hi = [];
      const aware = values.map((v, i) => {
        const n = C.den[i];
        if (!(n > 0) || C.num[i] === null) { lo.push(NaN); hi.push(NaN); return null; }
        const [l, h] = Rates.wilson(C.num[i], n);
        lo.push(l);
        hi.push(h);
        return Rates.classifyWithBase(l, h, thrAt(i), classify);
      });
      const RANKS = { G: 0, A: 1, R: 2 };
      const uncertain = values.map((_, i) => !!(aware[i] && statuses[i] && RANKS[statuses[i]] > RANKS[aware[i]]));
      const ns = idx.map((i) => C.den[i]).filter((n) => n > 0);
      const recentN = Math.round(median(ns.slice(-4)));
      const recentMin = Math.min(...ns.slice(-4)); // najmniejsza baza w ostatnich 4 kw. (np. sezonowo słaby Q1)
      const pTyp = typical;
      const width = Math.abs(t.green - t.red);
      rate = {
        lo, hi, aware, uncertain, recentN, recentMin, medianN: Math.round(median(ns)),
        seMin: Rates.se(typical, recentMin),
        recentMax: Math.max(...ns.slice(-4)),
        minN: Math.min(...ns), maxN: Math.max(...ns),
        seTypical: Rates.se(pTyp, recentN),
        nMin: Rates.requiredBase(pTyp, width, 1),
        nRec: Rates.requiredBase(pTyp, width, 2),
        uncertainIdx: seq.filter((x) => uncertain[x.i]).map((x) => x.i),
        denUnit: C.denUnit,
      };
    }

    const stats = {
      rate,
      amberRun, ruled, history, thresholdsByIndex, seasonalThresholds: seasonalOn,
      all, changes, pairs, changeRate: pairs ? changes / pairs : NaN, randomChangeRate,
      jumps, noiseJumps, intoRed, intoRedFromAmber, redNonAnomaly, amberEvents, amberThenRed,
      amberWidth, amberRatio, typical, marginTypical, season, drift, missed,
      etaAmber: trend && trend.favourable ? quartersUntil(trend, t.red) : null,
      etaGreen: trend && trend.favourable ? quartersUntil(trend, t.green) : null,
      etaWorse: trend && trend.favourable === false ? quartersUntil(trend, t.green) : null,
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

    const tr = base.trend && base.trend.relevant ? base.trend : null;
    const chronicRed = all.counts.G + all.counts.A === 0 || all.shares.R >= RULES.chronicRed;
    if (chronicRed && tr && tr.favourable) {
      const lastQ = base.start + tr.lastIndex;
      const when = (q) => (q === 0 ? 'już teraz (linia trendu)' : `za ok. ${q} kw. (${Anomalies.quarterLabel(lastQ + q)})`);
      const etas = [];
      if (s.etaAmber !== null) etas.push(`wyjście z czerwonego ${when(s.etaAmber)}`);
      if (s.etaGreen !== null) etas.push(`zielony ${when(s.etaGreen)}`);
      add('uwaga', 'poprawa-w-czerwonym', 'Poprawa w czerwonym',
        `Czerwony w ${pc(all.shares.R)} kwartałów, ale wskaźnik istotnie się poprawia (test Manna–Kendalla ${pEq(tr.p)}).`
        + ` Bieżące tempo: ${fmtSlope(tr.slope, base.unit)}/kw. (ostatnie ${tr.currentN} kw.).`
        + (etas.length ? ` Jeśli się utrzyma: ${etas.join(', ')}.` : '')
        + slowingText(tr, base.unit)
        + ' Czerwony mówi tu prawdę o poziomie — nie luzuj progów. Pokaż kierunek (np. „czerwony ↘ poprawa”)'
        + (base.path && base.path.valid ? ' i oceniaj postęp względem ścieżki (niżej).' : ' albo oceniaj postęp względem ścieżki dojścia do celu.'));
    } else if (all.counts.A + all.counts.R === 0) {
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
        `Czerwony w ${pc(all.shares.R)} spośród ${all.n} kwartałów od ${fromLabel}. Czerwony, który świeci stale, przestaje alarmować.`
        + (tr && tr.favourable === false ? ` Do tego wskaźnik dalej się pogarsza: ${fmtSlope(tr.slope, base.unit)}/kw. (${pEq(tr.p)}).` : ''));
    }

    if (tr && tr.favourable === false && all.shares.G >= RULES.mostlyGreen) {
      const q = s.etaWorse;
      add('uwaga', 'pogorszenie-w-zielonym', 'Pogorszenie w zielonym',
        `Zielony w ${pc(all.shares.G)} kwartałów, ale wskaźnik istotnie się pogarsza: ${fmtSlope(tr.slope, base.unit)}/kw.`
        + ` (test Manna–Kendalla ${pEq(tr.p)}).`
        + (q === null ? '' : q === 0 ? ' Linia trendu już przekroczyła próg zielony.' : ` Przy tym tempie wyjście z zielonego za ok. ${q} kw.`)
        + ' Status jeszcze tego nie pokazuje — warto dodać strzałkę trendu albo wcześniejszy próg ostrzegawczy.');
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
        `Poza zielonym: ${pc(s.drift.early)} w pierwszych ${RULES.driftWindow} kwartałach okna vs ${pc(s.drift.late)} w ostatnich ${RULES.driftWindow} (test Fishera ${pEq(s.drift.p)}).`
        + (worse ? ' Wskaźnik systematycznie odpływa od progów.' : ' Wskaźnik „wyrósł” z progów — dziś są zbyt łagodne.')
        + ' Statyczne progi przy trendzie trzeba okresowo przeliczać (zawęź okno analizy) lub wyrażać względem planu.');
    }

    if (s.season.worst && s.season.p < RULES.seasonAlpha) {
      const w = s.season.worst;
      add('uwaga', 'sezonowosc', 'Status zależy od pory roku',
        `W ${QN(w.quarter)} poza zielonym w ${w.offGreen} z ${w.n} lat, w pozostałych kwartałach w ${w.restOff} z ${w.restN}`
        + ` (test Fishera ${pEq(s.season.p)}).`
        + ' Kolor oddaje sezonowość, nie wynik. Rozważ progi osobne dla kwartałów lub ocenę r/r.');
    }

    if (s.missed.length) {
      add('uwaga', 'przeoczone-anomalie', 'Przeoczone anomalie',
        `${s.missed.length === 1 ? 'Niekorzystna anomalia' : `Niekorzystne anomalie (${s.missed.length})`} w `
        + s.missed.map((i) => Anomalies.quarterLabel(base.start + i)).join(', ')
        + ' — RAG pokazał wtedy zielony. Progi są zbyt odległe od typowego poziomu.');
    }

    if (s.rate) {
      const b = s.rate;
      const u = b.denUnit || 'obserwacji';
      if (isNum(b.nMin) && b.recentMin < b.nRec) {
        add(b.recentMin < b.nMin ? 'problem' : 'uwaga', 'mala-baza', b.recentMin < b.nMin ? 'Za mała baza' : 'Baza na granicy',
          `W ostatnich 4 kw. baza od ${b.recentMin} do ${b.recentMax} ${u};`
          + ` w najmniejszym kwartale błąd z bazy to ±${fmtNum(b.seMin)} p.p. (1σ) przy strefie bursztynowej ${fmtNum(Math.abs(t.green - t.red))} p.p.`
          + ` Minimum: ${b.nMin} ${u}/kw., zalecane: ${b.nRec}.`
          + (b.recentMin < b.nMin ? ' Kolor w małych kwartałach zależy w dużej mierze od losowości — oceniaj je łącznie z sąsiednim kwartałem lub z uwzględnieniem bazy.'
            : ' W małych kwartałach kolor jest mniej pewny — patrz pasek „Z bazą”.'));
      }
      if (b.uncertainIdx.length) {
        add(b.uncertainIdx.length / all.n >= 0.2 ? 'uwaga' : 'info', 'kolor-z-proby', 'Kolor w granicach błędu z bazy',
          b.uncertainIdx.map((i) => Anomalies.quarterLabel(base.start + i)).join(', ')
          + `: sam odsetek dawał gorszy kolor, ale przy tej liczbie ${u} mieści się w błędzie z bazy (przedział 95%).`
          + ` Baza waha się od ${b.minN} do ${b.maxN} ${u} — porównuj kolory z uwzględnieniem bazy (pasek „Z bazą”).`);
      }
    }

    if (s.amberRun.len >= RULES.longAmber) {
      const a = s.amberRun;
      add('uwaga', 'dlugi-bursztyn', 'Długi bursztyn',
        `Bursztyn przez ${a.len} kw. z rzędu (${Anomalies.quarterLabel(base.start + a.from)} – ${Anomalies.quarterLabel(base.start + a.to)})`
        + (a.open ? ', nadal trwa' : '') + ' — ani powrót do zielonego, ani eskalacja.'
        + ' Bursztyn bez działania i terminu staje się „parkingiem”: ustal właściciela, działanie i limit (np. 2 kw.), po którym następuje eskalacja albo uzasadniona zmiana progu.');
    }

    if (s.history && s.history.artefacts.length) {
      const GEN = { G: 'zielonego', A: 'bursztynowego', R: 'czerwonego' };
      const NOM = { G: 'zielony', A: 'bursztynowy', R: 'czerwony' };
      add('uwaga', 'zmiana-progow', 'Kolor zmieniony przez zmianę progów',
        s.history.artefacts.map((x) => `${Anomalies.quarterLabel(base.start + x.i)}: z ${GEN[x.from]} na ${NOM[x.to]}`).join('; ')
        + ' — w kwartale zmiany progów, przy zmianie wyniku mniejszej niż typowy szum. To efekt nowych progów, nie zmiana sytuacji;'
        + ' w raporcie zaznacz datę zmiany progów albo porównuj historię jednymi progami.');
    } else if (s.history && s.history.differ.length) {
      add('info', 'zmiana-progow', 'Progi zmieniały się w czasie',
        `W ${s.history.differ.length} kw. kolor według progów obowiązujących wtedy różni się od koloru według obecnych progów.`
        + ' Porównując kolory w czasie, porównujesz też progi — ocena kalibracji używa obecnych.');
    }

    const covered = out.some((f) => ['zawsze-zielony', 'zielony-blisko', 'zawsze-czerwony', 'chronicznie-czerwony', 'poprawa-w-czerwonym'].includes(f.code));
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
    const a = Math.abs(v);
    const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 0.1 ? 2 : 3;
    return v.toLocaleString('pl-PL', { maximumFractionDigits: d, minimumFractionDigits: 0 });
  }

  function fmtSlope(v, unit) {
    const u = unit === '%' ? ' p.p.' : unit ? ' ' + unit : '';
    return (v > 0 ? '+' : v < 0 ? '−' : '') + fmtNum(Math.abs(v)) + u;
  }

  function pEq(p) {
    return p < 0.001 ? 'p < 0,001' : 'p = ' + fmtP(p);
  }

  function slowingText(tr, unit) {
    if (!isNum(tr.recentSlope)) return '';
    const r = `${fmtSlope(tr.recentSlope, unit)}/kw.`;
    if (Math.sign(tr.recentSlope) !== Math.sign(tr.slope)) return ` Uwaga: w ostatnich ${RULES.trendRecent} kw. kierunek się odwrócił (${r}).`;
    if (Math.abs(tr.recentSlope) < RULES.trendSlowing * Math.abs(tr.slope)) {
      return ` Tempo wyraźnie słabnie (ostatnie ${RULES.trendRecent} kw.: ${r}), więc prognoza jest optymistyczna.`;
    }
    return ` Ostatnie ${RULES.trendRecent} kw.: ${r}`;
  }

  function fmtP(p) {
    return p < 0.001 ? '< 0,001' : p.toLocaleString('pl-PL', { maximumFractionDigits: 3, minimumFractionDigits: 3 });
  }

  function fmtSigma(x) {
    return x.toLocaleString('pl-PL', { maximumFractionDigits: 1, minimumFractionDigits: 1 }).replace('-', '−') + 'σ';
  }

  /*
   * Plik progów: wskaznik;kierunek;prog_zielony;prog_czerwony[;cel;termin_celu;start_sciezki;tolerancja_sigma]
   * Zwraca { map: Map(nazwa -> {direction, green, red, path?}), errors }.
   */
  function parseThresholdsCsv(text, KpiData) {
    text = String(text).replace(/^\uFEFF/, '').trim();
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
      dir: find(['kierunek', 'direction']),
      green: find(['prog_zielony', 'prog zielony', 'zielony', 'green']),
      red: find(['prog_czerwony', 'prog czerwony', 'czerwony', 'red']),
      target: find(['cel', 'cel_wartosc', 'target']),
      deadline: find(['termin_celu', 'termin celu', 'termin', 'deadline']),
      pathStart: find(['start_sciezki', 'start sciezki', 'start']),
      tolerance: find(['tolerancja_sigma', 'tolerancja', 'tolerance']),
      fromQ: find(['od_kwartalu', 'od kwartalu', 'obowiazuje_od', 'od', 'from']),
      seasonal: find(['progi_sezonowe', 'progi sezonowe', 'sezonowe', 'seasonal']),
    };
    if (c.name < 0 || c.green < 0 || c.red < 0) {
      return { map, errors: ['Plik progów wymaga kolumn: wskaznik, prog_zielony, prog_czerwony.'] };
    }
    const yes = (v) => ['tak', 't', '1', 'true', 'x', 'yes'].includes(KpiData.normalizeHeader(v || ''));
    const byName = new Map();
    rows.slice(1).forEach((r, i) => {
      const line = i + 2;
      const name = (r[c.name] || '').trim();
      const green = KpiData.parseNumber(r[c.green] || '').value;
      const red = KpiData.parseNumber(r[c.red] || '').value;
      if (!name) return;
      if (!isNum(green) || !isNum(red)) { errors.push(`Wiersz ${line}: nieprawidłowe progi dla „${name}”.`); return; }
      const fromRaw = c.fromQ >= 0 ? (r[c.fromQ] || '').trim() : '';
      const fromQ = fromRaw ? Anomalies.parseQuarter(fromRaw) : null;
      if (fromRaw && fromQ === null) { errors.push(`Wiersz ${line}: nierozpoznany kwartał „${fromRaw}” w od_kwartalu.`); return; }
      const row = { line, green, red, fromQ, direction: (c.dir >= 0 && KpiData.parseDirection(r[c.dir])) || inferDirection(green, red) };
      const target = c.target >= 0 ? KpiData.parseNumber(r[c.target] || '').value : NaN;
      const targetQ = c.deadline >= 0 ? Anomalies.parseQuarter(r[c.deadline] || '') : null;
      if (isNum(target) || targetQ !== null) {
        if (!isNum(target) || targetQ === null) {
          errors.push(`Wiersz ${line}: ścieżka „${name}” wymaga celu i terminu (np. 2027-Q4) — pominięto ścieżkę.`);
        } else {
          const startQ = c.pathStart >= 0 ? Anomalies.parseQuarter(r[c.pathStart] || '') : null;
          const tol = c.tolerance >= 0 ? KpiData.parseNumber(r[c.tolerance] || '').value : NaN;
          row.path = { target, targetQ, startQ, tolerance: isNum(tol) ? tol : RULES.pathTolerance };
        }
      }
      if (c.seasonal >= 0 && yes(r[c.seasonal])) row.seasonal = true;
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(row);
    });
    for (const [name, list] of byName) {
      // Kilka wierszy jednego wskaźnika: historia progów (od_kwartalu); bez od_kwartalu — wygrywa ostatni.
      let entries = list;
      if (list.length > 1) {
        if (list.some((x) => x.fromQ === null)) {
          errors.push(`„${name}”: kilka wierszy bez od_kwartalu — użyto ostatniego.`);
          entries = [list[list.length - 1]];
        } else {
          entries = list.slice().sort((a, b) => a.fromQ - b.fromQ);
        }
      }
      const cur = entries[entries.length - 1];
      const entry = { direction: entries.map((x) => x.direction).filter(Boolean).pop() || null, green: cur.green, red: cur.red };
      const withPath = list.filter((x) => x.path).pop();
      if (withPath) entry.path = withPath.path;
      if (list.some((x) => x.seasonal)) entry.seasonal = true;
      if (entries.length > 1) entry.history = entries.map((x) => ({ fromQ: x.fromQ, green: x.green, red: x.red }));
      map.set(name, entry);
    }
    return { map, errors };
  }


  return {
    classify, validate, inferDirection, quantile, suggest, evaluate, parseThresholdsCsv,
    countStatuses, fisherExact, thresholdsAt, applyRule, mannKendall, theilSen, trendOf, quartersUntil, evaluatePath,
    DEFAULT_TARGET, RULES, MIN_POINTS,
  };
});
