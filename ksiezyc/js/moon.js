/*
 * Fazy Księżyca — obliczenia astronomiczne (bez zależności).
 *
 * Momenty faz głównych (nów, I kwadra, pełnia, III kwadra): J. Meeus, „Astronomical Algorithms”, rozdz. 49
 * (pełny szereg poprawek, dokładność ok. 1 minuty dla lat 1800–2200).
 * Oświetlona część tarczy: Meeus, rozdz. 48 (kąt fazowy z uproszczonych położeń Słońca i Księżyca, ±0,3 p.p.).
 *
 * Nazwa fazy dla dnia: jeśli w danym dniu (czasu lokalnego) wypada moment fazy głównej — ta faza;
 * w przeciwnym razie faza pośrednia wynikająca z ostatniej fazy głównej przed tym dniem.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Moon = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY_MS = 86400000;
  const SYNODIC = 29.530588861;
  const RAD = Math.PI / 180;
  const sin = (deg) => Math.sin(deg * RAD);
  const cos = (deg) => Math.cos(deg * RAD);

  // Kolejność jak w cyklu. Fazy główne mają `main: true` i indeks typu 0–3 (nów, I kw., pełnia, III kw.).
  const PHASES = {
    new:            { name: 'Nów',               short: 'nów',               main: true,  type: 0 },
    waxingCrescent: { name: 'Przybywający sierp', short: 'przybywający sierp', main: false },
    firstQuarter:   { name: 'Pierwsza kwadra',   short: 'I kwadra',          main: true,  type: 1 },
    waxingGibbous:  { name: 'Przybywający garb', short: 'przybywający garb', main: false },
    full:           { name: 'Pełnia',            short: 'pełnia',            main: true,  type: 2 },
    waningGibbous:  { name: 'Ubywający garb',    short: 'ubywający garb',    main: false },
    lastQuarter:    { name: 'Ostatnia kwadra',   short: 'III kwadra',        main: true,  type: 3 },
    waningCrescent: { name: 'Ubywający sierp',   short: 'ubywający sierp',   main: false },
  };
  const MAIN_KEYS = ['new', 'firstQuarter', 'full', 'lastQuarter'];
  const AFTER_MAIN = ['waxingCrescent', 'waxingGibbous', 'waningGibbous', 'waningCrescent'];

  const jdFromDate = (date) => date.getTime() / DAY_MS + 2440587.5;
  const dateFromJd = (jd) => new Date(Math.round((jd - 2440587.5) * DAY_MS));

  /** ΔT = TD − UT w sekundach (wielomiany Espenaka i Meeusa). */
  function deltaT(year) {
    let t;
    if (year >= 2005 && year < 2050) { t = year - 2000; return 62.92 + 0.32217 * t + 0.005589 * t * t; }
    if (year >= 1986 && year < 2005) {
      t = year - 2000;
      return 63.86 + 0.3345 * t - 0.060374 * t ** 2 + 0.0017275 * t ** 3 + 0.000651814 * t ** 4 + 0.00002373599 * t ** 5;
    }
    if (year >= 1961 && year < 1986) { t = year - 1975; return 45.45 + 1.067 * t - t ** 2 / 260 - t ** 3 / 718; }
    if (year >= 1941 && year < 1961) { t = year - 1950; return 29.07 + 0.407 * t - t ** 2 / 233 + t ** 3 / 2547; }
    if (year >= 1920 && year < 1941) { t = year - 1920; return 21.2 + 0.84493 * t - 0.0761 * t ** 2 + 0.0020936 * t ** 3; }
    if (year >= 1900 && year < 1920) {
      t = year - 1900;
      return -2.79 + 1.494119 * t - 0.0598939 * t ** 2 + 0.0061966 * t ** 3 - 0.000197 * t ** 4;
    }
    const u = (year - 1820) / 100;
    if (year >= 2050 && year < 2150) return -20 + 32 * u * u - 0.5628 * (2150 - year);
    return -20 + 32 * u * u;
  }

  /**
   * Moment fazy głównej (JDE, czas dynamiczny TD) dla lunacji k (k = 0 → nów 6 I 2000).
   * type: 0 nów, 1 I kwadra, 2 pełnia, 3 III kwadra.
   */
  function phaseJde(k, type) {
    const kk = k + type / 4;
    const T = kk / 1236.85;
    const T2 = T * T, T3 = T2 * T, T4 = T3 * T;
    let jde = 2451550.09766 + SYNODIC * kk + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4;
    const E = 1 - 0.002516 * T - 0.0000074 * T2;
    const E2 = E * E;
    const M = 2.5534 + 29.1053567 * kk - 0.0000014 * T2 - 0.00000011 * T3;
    const Mp = 201.5643 + 385.81693528 * kk + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4;
    const F = 160.7108 + 390.67050284 * kk - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4;
    const Om = 124.7746 - 1.56375588 * kk + 0.0020672 * T2 + 0.00000215 * T3;

    let c;
    if (type === 0 || type === 2) {
      const n = type === 0;
      c = (n ? -0.4072 : -0.40614) * sin(Mp)
        + (n ? 0.17241 : 0.17302) * E * sin(M)
        + (n ? 0.01608 : 0.01614) * sin(2 * Mp)
        + (n ? 0.01039 : 0.01043) * sin(2 * F)
        + (n ? 0.00739 : 0.00734) * E * sin(Mp - M)
        + (n ? -0.00514 : -0.00515) * E * sin(Mp + M)
        + (n ? 0.00208 : 0.00209) * E2 * sin(2 * M)
        - 0.00111 * sin(Mp - 2 * F)
        - 0.00057 * sin(Mp + 2 * F)
        + 0.00056 * E * sin(2 * Mp + M)
        - 0.00042 * sin(3 * Mp)
        + 0.00042 * E * sin(M + 2 * F)
        + 0.00038 * E * sin(M - 2 * F)
        - 0.00024 * E * sin(2 * Mp - M)
        - 0.00017 * sin(Om)
        - 0.00007 * sin(Mp + 2 * M)
        + 0.00004 * sin(2 * Mp - 2 * F)
        + 0.00004 * sin(3 * M)
        + 0.00003 * sin(Mp + M - 2 * F)
        + 0.00003 * sin(2 * Mp + 2 * F)
        - 0.00003 * sin(Mp + M + 2 * F)
        + 0.00003 * sin(Mp - M + 2 * F)
        - 0.00002 * sin(Mp - M - 2 * F)
        - 0.00002 * sin(3 * Mp + M)
        + 0.00002 * sin(4 * Mp);
    } else {
      c = -0.62801 * sin(Mp)
        + 0.17172 * E * sin(M)
        - 0.01183 * E * sin(Mp + M)
        + 0.00862 * sin(2 * Mp)
        + 0.00804 * sin(2 * F)
        + 0.00454 * E * sin(Mp - M)
        + 0.00204 * E2 * sin(2 * M)
        - 0.0018 * sin(Mp - 2 * F)
        - 0.0007 * sin(Mp + 2 * F)
        - 0.0004 * sin(3 * Mp)
        - 0.00034 * E * sin(2 * Mp - M)
        + 0.00032 * E * sin(M + 2 * F)
        + 0.00032 * E * sin(M - 2 * F)
        - 0.00028 * E2 * sin(Mp + 2 * M)
        + 0.00027 * E * sin(2 * Mp + M)
        - 0.00017 * sin(Om)
        - 0.00005 * sin(Mp - M - 2 * F)
        + 0.00004 * sin(2 * Mp + 2 * F)
        - 0.00004 * sin(Mp + M + 2 * F)
        + 0.00004 * sin(Mp - 2 * M)
        + 0.00003 * sin(Mp + M - 2 * F)
        + 0.00003 * sin(3 * M)
        + 0.00002 * sin(2 * Mp - 2 * F)
        + 0.00002 * sin(Mp - M + 2 * F)
        - 0.00002 * sin(3 * Mp + M);
      const W = 0.00306 - 0.00038 * E * cos(M) + 0.00026 * cos(Mp)
        - 0.00002 * cos(Mp - M) + 0.00002 * cos(Mp + M) + 0.00002 * cos(2 * F);
      c += type === 1 ? W : -W;
    }

    // Poprawki planetarne (wspólne dla wszystkich faz).
    const A = [
      [0.000325, 299.77 + 0.107408 * kk - 0.009173 * T2],
      [0.000165, 251.88 + 0.016321 * kk],
      [0.000164, 251.83 + 26.651886 * kk],
      [0.000126, 349.42 + 36.412478 * kk],
      [0.00011, 84.66 + 18.206239 * kk],
      [0.000062, 141.74 + 53.303771 * kk],
      [0.00006, 207.14 + 2.453732 * kk],
      [0.000056, 154.84 + 7.30686 * kk],
      [0.000047, 34.52 + 27.261239 * kk],
      [0.000042, 207.19 + 0.121824 * kk],
      [0.00004, 291.34 + 1.844379 * kk],
      [0.000037, 161.72 + 24.198154 * kk],
      [0.000035, 239.56 + 25.513099 * kk],
      [0.000023, 331.55 + 3.592518 * kk],
    ];
    for (const [coef, arg] of A) c += coef * sin(arg);
    return jde + c;
  }

  /** Moment fazy głównej jako Date (UT). */
  function phaseDate(k, type) {
    const jde = phaseJde(k, type);
    const year = 2000 + (jde - 2451545) / 365.25;
    return dateFromJd(jde - deltaT(year) / 86400);
  }

  /** Numer lunacji k, której nów jest ostatnim nowiem w chwili `date` lub przed nią. */
  function lunationAt(date) {
    const t = date.getTime();
    let k = Math.floor((jdFromDate(date) - 2451550.09766) / SYNODIC);
    while (phaseDate(k, 0).getTime() > t) k--;
    while (phaseDate(k + 1, 0).getTime() <= t) k++;
    return k;
  }

  /** Fazy główne w przedziale [from, to), posortowane. */
  function phaseEvents(from, to) {
    const out = [];
    const t0 = from.getTime(), t1 = to.getTime();
    for (let k = lunationAt(from); ; k++) {
      let done = false;
      for (let type = 0; type < 4; type++) {
        const d = phaseDate(k, type);
        const t = d.getTime();
        if (t >= t1) { done = true; break; }
        if (t >= t0) out.push({ key: MAIN_KEYS[type], type, k, date: d });
      }
      if (done) break;
    }
    return out;
  }

  /** Ostatnia faza główna w chwili `date` lub przed nią. */
  function lastMainPhase(date) {
    const t = date.getTime();
    const k = lunationAt(date);
    for (let type = 3; type >= 0; type--) {
      const d = phaseDate(k, type);
      if (d.getTime() <= t) return { key: MAIN_KEYS[type], type, k, date: d };
    }
    return { key: 'new', type: 0, k, date: phaseDate(k, 0) }; // nieosiągalne: nów k jest ≤ t
  }

  /** Następne `count` faz głównych po chwili `date` (ściśle później). */
  function nextMainPhases(date, count) {
    const out = [];
    const t = date.getTime();
    for (let k = lunationAt(date); out.length < count; k++) {
      for (let type = 0; type < 4 && out.length < count; type++) {
        const d = phaseDate(k, type);
        if (d.getTime() > t) out.push({ key: MAIN_KEYS[type], type, k, date: d });
      }
    }
    return out;
  }

  /**
   * Oświetlenie tarczy w chwili `date`.
   * Zwraca { fraction 0–1, phaseAngle (°, 0 = pełnia, 180 = nów), elongation (° 0–360, 0 = nów) }.
   */
  function illumination(date) {
    const jd = jdFromDate(date);
    const year = 2000 + (jd - 2451545) / 365.25;
    const jde = jd + deltaT(year) / 86400;
    const T = (jde - 2451545) / 36525;
    const D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T * T + T ** 3 / 545868 - T ** 4 / 113065000;
    const M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T * T + T ** 3 / 24490000;
    const Mp = 134.9633964 + 477198.8675055 * T + 0.0087414 * T * T + T ** 3 / 69699 - T ** 4 / 14712000;
    const i = 180 - D
      - 6.289 * sin(Mp)
      + 2.1 * sin(M)
      - 1.274 * sin(2 * D - Mp)
      - 0.658 * sin(2 * D)
      - 0.214 * sin(2 * Mp)
      - 0.11 * sin(D);
    const norm = ((i % 360) + 360) % 360; // 0–360; 180 = nów
    const phaseAngle = norm > 180 ? 360 - norm : norm;
    return {
      fraction: (1 + cos(norm)) / 2,
      phaseAngle,
      elongation: (540 - norm) % 360,
    };
  }

  const startOfLocalDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const startOfNextLocalDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);

  /**
   * Faza dla dnia kalendarzowego (czasu lokalnego), w którym leży `date`.
   * Zwraca { key, name, event } — event to faza główna wypadająca tego dnia (albo null).
   */
  function dayPhase(date) {
    const start = startOfLocalDay(date);
    const events = phaseEvents(start, startOfNextLocalDay(date));
    if (events.length) {
      const ev = events[0];
      return { key: ev.key, name: PHASES[ev.key].name, event: ev };
    }
    const last = lastMainPhase(start);
    const key = AFTER_MAIN[last.type];
    return { key, name: PHASES[key].name, event: null };
  }

  /** Pełny opis stanu Księżyca w chwili `date`. */
  function moonInfo(date) {
    const k = lunationAt(date);
    const prevNew = phaseDate(k, 0);
    const nextNew = phaseDate(k + 1, 0);
    const full = phaseDate(k, 2);
    const ill = illumination(date);
    const day = dayPhase(date);
    const t = date.getTime();
    return {
      date,
      key: day.key,
      name: day.name,
      eventToday: day.event,
      fraction: ill.fraction,
      phaseAngle: ill.phaseAngle,
      waxing: t < full.getTime(),
      age: (t - prevNew.getTime()) / DAY_MS,
      lunationLength: (nextNew.getTime() - prevNew.getTime()) / DAY_MS,
      progress: (t - prevNew.getTime()) / (nextNew.getTime() - prevNew.getTime()),
      lunation: k,
      prevNew,
      nextNew,
      quarters: [0, 1, 2, 3].map((type) => ({ key: MAIN_KEYS[type], type, date: phaseDate(k, type) })),
    };
  }

  return {
    PHASES, MAIN_KEYS, SYNODIC,
    jdFromDate, dateFromJd, deltaT, phaseJde, phaseDate, lunationAt, phaseEvents,
    lastMainPhase, nextMainPhases, illumination, dayPhase, moonInfo,
  };
});
