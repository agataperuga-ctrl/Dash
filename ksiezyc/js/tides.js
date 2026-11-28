/*
 * Siła pływowa Księżyca i Słońca (bez zależności poza moon.js).
 *
 * Położenie Księżyca: J. Meeus, „Astronomical Algorithms”, rozdz. 47 — główne wyrazy szeregów
 * (dokładność ok. 0,05° w długości i ok. 100 km w odległości). Słońce: rozdz. 25 (ok. 0,01°).
 * Czas gwiazdowy Greenwich: rozdz. 12.
 *
 * Pływowe przyspieszenie pionowe w punkcie odległym o kąt θ od punktu podksiężycowego:
 *   a = (GM · R / d³) · (3 cos²θ − 1)
 * Największe (skierowane w górę) w punkcie, nad którym Księżyc stoi w zenicie, i w punkcie przeciwległym;
 * najmniejsze (w dół, o połowę słabsze) na okręgu 90° od nich. Wyniki w µGal (1 µGal = 10⁻⁸ m/s²).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./moon.js'));
  else root.Tides = factory(root.Moon);
})(typeof self !== 'undefined' ? self : this, function (Moon) {
  'use strict';

  const RAD = Math.PI / 180;
  const sin = (deg) => Math.sin(deg * RAD);
  const cos = (deg) => Math.cos(deg * RAD);
  const norm360 = (x) => ((x % 360) + 360) % 360;
  const norm180 = (x) => { const v = norm360(x); return v > 180 ? v - 360 : v; };

  const GM_MOON = 4902.800;        // km³/s²
  const GM_SUN = 1.32712440018e11; // km³/s²
  const R_EARTH = 6371.0;          // km
  const AU = 149597870.7;          // km
  const KM_S2_TO_UGAL = 1e3 * 1e8; // km/s² → m/s² → µGal

  // Tabela 47.A (D, M, M', F, Σl, Σr) — wyrazy o amplitudzie ≥ 0,002° lub ≥ 2 km.
  const LR = [
    [0, 0, 1, 0, 6288774, -20905355], [2, 0, -1, 0, 1274027, -3699111], [2, 0, 0, 0, 658314, -2955968],
    [0, 0, 2, 0, 213618, -569925], [0, 1, 0, 0, -185116, 48888], [0, 0, 0, 2, -114332, -3149],
    [2, 0, -2, 0, 58793, 246158], [2, -1, -1, 0, 57066, -152138], [2, 0, 1, 0, 53322, -170733],
    [2, -1, 0, 0, 45758, -204586], [0, 1, -1, 0, -40923, -129620], [1, 0, 0, 0, -34720, 108743],
    [0, 1, 1, 0, -30383, 104755], [2, 0, 0, -2, 15327, 10321], [0, 0, 1, 2, -12528, 0],
    [0, 0, 1, -2, 10980, 79661], [4, 0, -1, 0, 10675, -34782], [0, 0, 3, 0, 10034, -23210],
    [4, 0, -2, 0, 8548, -21636], [2, 1, -1, 0, -7888, 24208], [2, 1, 0, 0, -6766, 30824],
    [1, 0, -1, 0, -5163, -8379], [1, 1, 0, 0, 4987, -16675], [2, -1, 1, 0, 4036, -12831],
    [2, 0, 2, 0, 3994, -10445], [4, 0, 0, 0, 3861, -11650], [2, 0, -3, 0, 3665, 14403],
    [0, 1, -2, 0, -2689, -7003], [2, 0, -1, 2, -2602, 0], [2, -1, -2, 0, 2390, 10056],
    [1, 0, 1, 0, -2348, 6322], [2, -2, 0, 0, 2236, -9884],
  ];
  // Tabela 47.B (D, M, M', F, Σb).
  const B = [
    [0, 0, 0, 1, 5128122], [0, 0, 1, 1, 280602], [0, 0, 1, -1, 277693], [2, 0, 0, -1, 173237],
    [2, 0, -1, 1, 55413], [2, 0, -1, -1, 46271], [2, 0, 0, 1, 32573], [0, 0, 2, 1, 17198],
    [2, 0, 1, -1, 9266], [0, 0, 2, -1, 8822], [2, -1, 0, -1, 8216], [2, 0, -2, -1, 4324],
    [2, 0, 1, 1, 4200], [2, 1, 0, -1, -3359],
  ];

  const centuries = (jde) => (jde - 2451545) / 36525;

  /** Dla Date (UT) → JDE (czas dynamiczny). */
  function jdeOf(date) {
    const jd = Moon.jdFromDate(date);
    return jd + Moon.deltaT(2000 + (jd - 2451545) / 365.25) / 86400;
  }

  /** Geocentryczne współrzędne ekliptyczne Księżyca (°, °, km) dla JDE. */
  function moonEclipticJde(jde) {
    const T = centuries(jde);
    const T2 = T * T, T3 = T2 * T, T4 = T3 * T;
    const Lp = 218.3164477 + 481267.88123421 * T - 0.0015786 * T2 + T3 / 538841 - T4 / 65194000;
    const D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T2 + T3 / 545868 - T4 / 113065000;
    const M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T2 + T3 / 24490000;
    const Mp = 134.9633964 + 477198.8675055 * T + 0.0087414 * T2 + T3 / 69699 - T4 / 14712000;
    const F = 93.272095 + 483202.0175233 * T - 0.0036539 * T2 - T3 / 3526000 + T4 / 863310000;
    const A1 = 119.75 + 131.849 * T, A2 = 53.09 + 479264.29 * T, A3 = 313.45 + 481266.484 * T;
    const E = 1 - 0.002516 * T - 0.0000074 * T2;
    const ecc = (m) => (m === 0 ? 1 : Math.abs(m) === 1 ? E : E * E);

    let sl = 0, sr = 0, sb = 0;
    for (const [d, m, mp, f, l, r] of LR) {
      const arg = d * D + m * M + mp * Mp + f * F;
      const e = ecc(m);
      sl += l * e * sin(arg);
      sr += r * e * cos(arg);
    }
    for (const [d, m, mp, f, b] of B) sb += b * ecc(m) * sin(d * D + m * M + mp * Mp + f * F);
    sl += 3958 * sin(A1) + 1962 * sin(Lp - F) + 318 * sin(A2);
    sb += -2235 * sin(Lp) + 382 * sin(A3) + 175 * sin(A1 - F) + 175 * sin(A1 + F) + 127 * sin(Lp - Mp) - 115 * sin(Lp + Mp);
    return { lon: norm360(Lp + sl / 1e6), lat: sb / 1e6, distKm: 385000.56 + sr / 1000 };
  }

  /** Geocentryczne współrzędne ekliptyczne Słońca (°, °, km) dla JDE. */
  function sunEclipticJde(jde) {
    const T = centuries(jde);
    const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
    const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
    const e = 0.016708634 - 0.000042037 * T - 0.0000001267 * T * T;
    const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * sin(M) + (0.019993 - 0.000101 * T) * sin(2 * M) + 0.000289 * sin(3 * M);
    const nu = M + C;
    const R = (1.000001018 * (1 - e * e)) / (1 + e * cos(nu));
    return { lon: norm360(L0 + C), lat: 0, distKm: R * AU };
  }

  /** Ekliptyczne → równikowe (rektascensja i deklinacja w °). */
  function toEquatorial(lon, lat, jde) {
    const T = centuries(jde);
    const eps = 23.4392911 - 0.0130042 * T;
    const ra = Math.atan2(sin(lon) * cos(eps) - Math.tan(lat * RAD) * sin(eps), cos(lon)) / RAD;
    const dec = Math.asin(sin(lat) * cos(eps) + cos(lat) * sin(eps) * sin(lon)) / RAD;
    return { ra: norm360(ra), dec };
  }

  /** Średni czas gwiazdowy Greenwich (°) dla Date (UT). */
  function gmst(date) {
    const jd = Moon.jdFromDate(date);
    const T = (jd - 2451545) / 36525;
    return norm360(280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * T * T - (T * T * T) / 38710000);
  }

  /**
   * Punkt na Ziemi, nad którym ciało stoi w zenicie, oraz jego odległość.
   * body: 'moon' | 'sun'. Zwraca { lat, lon, distKm, ra, dec }.
   */
  function subPoint(date, body) {
    const jde = jdeOf(date);
    const ecl = body === 'moon' ? moonEclipticJde(jde) : sunEclipticJde(jde);
    const eq = toEquatorial(ecl.lon, ecl.lat, jde);
    return { lat: eq.dec, lon: norm180(eq.ra - gmst(date)), distKm: ecl.distKm, ra: eq.ra, dec: eq.dec };
  }

  /** Wektor jednostkowy dla szerokości i długości geograficznej. */
  const unit = (lat, lon) => [cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat)];

  /** Amplituda (GM·R/d³) w µGal. Wartość pionowa w zenicie to 2× amplituda. */
  const amplitude = (gm, distKm) => (gm * R_EARTH / distKm ** 3) * KM_S2_TO_UGAL;

  /**
   * Stan pola pływowego w chwili `date`: punkty podksiężycowy/podsłoneczny i amplitudy.
   * Wyliczany raz i używany do szybkiego liczenia wartości w wielu punktach (mapa).
   */
  function field(date) {
    const moon = subPoint(date, 'moon');
    const sun = subPoint(date, 'sun');
    return {
      date, moon, sun,
      moonAmp: amplitude(GM_MOON, moon.distKm),
      sunAmp: amplitude(GM_SUN, sun.distKm),
      moonVec: unit(moon.lat, moon.lon),
      sunVec: unit(sun.lat, sun.lon),
    };
  }

  /** Pionowe przyspieszenie pływowe (µGal, + w górę) w punkcie, dla gotowego pola. */
  function valueAt(f, lat, lon) {
    const p = unit(lat, lon);
    const cm = p[0] * f.moonVec[0] + p[1] * f.moonVec[1] + p[2] * f.moonVec[2];
    const cs = p[0] * f.sunVec[0] + p[1] * f.sunVec[1] + p[2] * f.sunVec[2];
    const moon = f.moonAmp * (3 * cm * cm - 1);
    const sun = f.sunAmp * (3 * cs * cs - 1);
    return { moon, sun, total: moon + sun };
  }

  /** Pionowe przyspieszenie pływowe w miejscu (lat, lon) w chwili `date`. */
  const tideAt = (lat, lon, date) => valueAt(field(date), lat, lon);

  /**
   * Najsilniejsze pływowe przyspieszenie w górę na całej Ziemi w chwili `date` i gdzie ono wypada.
   * Pole jest sumą dwóch funkcji typu 3cos²θ − 1, więc maksimum leży na łuku między punktem
   * podksiężycowym (lub antypodycznym) a punktem podsłonecznym (lub antypodycznym) — szukamy go na tych łukach.
   */
  function globalMax(date, f = field(date)) {
    const m = f.moon, s = f.sun;
    let best = { total: -Infinity };
    for (const [mlat, mlon] of [[m.lat, m.lon], [-m.lat, norm180(m.lon + 180)]]) {
      for (const [slat, slon] of [[s.lat, s.lon], [-s.lat, norm180(s.lon + 180)]]) {
        const a = unit(mlat, mlon), b = unit(slat, slon);
        for (let i = 0; i <= 60; i++) {
          const t = i / 60;
          // interpolacja wzdłuż cięciwy i rzut na sferę — wystarczająco gęsto dla 0,1 µGal
          const v = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
          const n = Math.hypot(v[0], v[1], v[2]);
          if (n < 1e-9) continue;
          const lat = Math.asin(v[2] / n) / RAD;
          const lon = Math.atan2(v[1], v[0]) / RAD;
          const val = valueAt(f, lat, lon);
          if (val.total > best.total) best = { ...val, lat, lon };
        }
      }
    }
    return best;
  }

  /** Lokalne ekstrema funkcji próbkowanej co `stepMs` w [from, to); doprecyzowane parabolą. */
  function extrema(fn, from, to, stepMs) {
    const out = [];
    const t0 = from.getTime(), t1 = to.getTime();
    let a = fn(t0 - stepMs), b = fn(t0);
    for (let t = t0; t < t1; t += stepMs) {
      const c = fn(t + stepMs);
      if ((b < a && b <= c) || (b > a && b >= c)) {
        const denom = a - 2 * b + c;
        const off = denom === 0 ? 0 : (0.5 * (a - c)) / denom;
        const tt = t + off * stepMs;
        if (tt >= t0 && tt < t1) out.push({ kind: b < a ? 'min' : 'max', date: new Date(tt), value: fn(tt) });
      }
      a = b; b = c;
    }
    return out;
  }

  /** Perygea i apogea Księżyca w przedziale (dokładność kilku minut i ~100 km). */
  function perigeeApogee(from, to) {
    const dist = (t) => moonEclipticJde(jdeOf(new Date(t))).distKm;
    return extrema(dist, from, to, 3 * 3600000).map((e) => ({
      key: e.kind === 'min' ? 'perigee' : 'apogee', date: e.date, distKm: e.value,
    }));
  }

  /**
   * Górowanie Księżyca (kąt godzinny 0°) i dołowanie (180°) w miejscu o długości `lon` w przedziale.
   * Wtedy pływ od Księżyca w tym miejscu jest najsilniejszy.
   */
  function moonTransits(lon, from, to) {
    const out = [];
    const ha = (t) => { const d = new Date(t); return norm180(gmst(d) + lon - subPoint(d, 'moon').ra); };
    const step = 20 * 60000;
    for (let t = from.getTime(); t < to.getTime(); t += step) {
      const h0 = ha(t), h1 = ha(t + step);
      for (const [target, key] of [[0, 'upper'], [180, 'lower']]) {
        const d0 = norm180(h0 - target), d1 = norm180(h1 - target);
        if (d0 < 0 && d1 >= 0 && d1 - d0 < 90) {
          let lo = t, hi = t + step;
          for (let i = 0; i < 20; i++) {
            const mid = (lo + hi) / 2;
            if (norm180(ha(mid) - target) < 0) lo = mid; else hi = mid;
          }
          out.push({ key, date: new Date((lo + hi) / 2) });
        }
      }
    }
    return out.sort((x, y) => x.date - y.date);
  }

  /** Czy punkt leży na lądzie — test parzystości dla pierścieni lądów (lon/lat w dziesiątych stopnia). */
  function isLand(rings, lat, lon) {
    const x = lon * 10, y = lat * 10;
    let inside = false;
    for (const r of rings) {
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  }

  return {
    GM_MOON, GM_SUN, R_EARTH,
    jdeOf, moonEclipticJde, sunEclipticJde, toEquatorial, gmst, subPoint, amplitude,
    field, valueAt, tideAt, globalMax, perigeeApogee, moonTransits, isLand, norm180,
  };
});
