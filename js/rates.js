/*
 * Wskaźniki typu licznik / mianownik (np. transakcje poza rynkiem docelowym / wszystkie transakcje).
 * Procent = 100 · licznik / mianownik. Błąd z bazy (rozkład dwumianowy): SE = √(p(1−p)/n).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Rates = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const Z95 = 1.96;

  // Przedział Wilsona dla odsetka k/n, w procentach. Dobrze działa także przy małych n i odsetkach blisko 0 lub 100%.
  function wilson(k, n, z = Z95) {
    if (!(n > 0) || !isNum(k)) return [NaN, NaN];
    const p = k / n;
    const d = 1 + (z * z) / n;
    const c = (p + (z * z) / (2 * n)) / d;
    const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
    return [Math.max(0, c - h) * 100, Math.min(1, c + h) * 100];
  }

  // Błąd standardowy odsetka w punktach procentowych.
  function se(pPct, n) {
    if (!(n > 0) || !isNum(pPct)) return NaN;
    const p = pPct / 100;
    return Math.sqrt((p * (1 - p)) / n) * 100;
  }

  function normalCdf(z) {
    const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t
      * Math.exp(-(z * z) / 2);
    return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
  }

  // Test różnicy dwóch odsetków (z łączną wariancją). Zwraca z i dwustronne p.
  function twoProportion(k1, n1, k2, n2) {
    if (!(n1 > 0 && n2 > 0)) return { z: NaN, p: NaN };
    const pool = (k1 + k2) / (n1 + n2);
    const s = Math.sqrt(pool * (1 - pool) * (1 / n1 + 1 / n2));
    if (!(s > 0)) return { z: 0, p: 1 };
    const z = (k2 / n2 - k1 / n1) / s;
    return { z, p: 2 * (1 - normalCdf(Math.abs(z))) };
  }

  /*
   * Rozkład zmiany odsetka na wpływ licznika i mianownika (wartość Shapleya dla dwóch czynników —
   * części sumują się dokładnie do całej zmiany). Wynik w punktach procentowych.
   */
  function decompose(k1, n1, k2, n2) {
    if (!(n1 > 0 && n2 > 0)) return null;
    const r = (k, n) => (100 * k) / n;
    const total = r(k2, n2) - r(k1, n1);
    const fromNum = ((r(k2, n1) - r(k1, n1)) + (r(k2, n2) - r(k1, n2))) / 2;
    const fromDen = ((r(k1, n2) - r(k1, n1)) + (r(k2, n2) - r(k2, n1))) / 2;
    return {
      total, fromNum, fromDen,
      numChange: k1 > 0 ? k2 / k1 - 1 : NaN,
      denChange: n2 / n1 - 1,
      test: twoProportion(k1, n1, k2, n2),
    };
  }

  /*
   * Kolor z uwzględnieniem bazy: bierzemy korzystniejszą granicę przedziału ufności
   * (dla „więcej = lepiej” górną, dla „mniej = lepiej” dolną) — gorszy kolor tylko przy pewnym przekroczeniu.
   */
  function classifyWithBase(lo, hi, thr, classify) {
    const v = thr.direction === 'down' ? lo : hi;
    return classify(v, thr);
  }

  // Minimalna / zalecana baza, przy której strefa bursztynowa (szerokość w p.p.) ma ≥ 1 / ≥ 2 błędy standardowe.
  function requiredBase(pPct, widthPct, k) {
    if (!isNum(pPct) || !(widthPct > 0)) return NaN;
    const p = pPct / 100;
    const w = widthPct / 100;
    return Math.ceil(((k * k) * p * (1 - p)) / (w * w));
  }

  /*
   * Model anomalii nie wie, że kwartały mają różną bazę. Dla wskaźników licznik/mianownik sprawdzamy,
   * czy odchylenie od wartości oczekiwanej przekracza błąd z bazy (|z| ≥ 1,96). Jeśli nie — obniżamy
   * ocenę o jeden poziom (anomalia → do obserwacji → norma) i oznaczamy kwartał.
   */
  function adjustDetection(det, counts) {
    if (!det || !det.points || !counts) return det;
    det.points.forEach((p, i) => {
      const n = counts.den[i];
      if (!(n > 0) || !isNum(p.expected)) return;
      const s = se(Math.min(100, Math.max(0, p.expected)), n);
      const z = s > 0 ? (p.value - p.expected) / s : NaN;
      p.sampling = { se: s, z, n };
      if ((p.severity === 'anomalia' || p.severity === 'obserwacja') && isNum(z) && Math.abs(z) < Z95) {
        p.withinSampling = true;
        p.severity = p.severity === 'anomalia' ? 'obserwacja' : 'norma';
      }
    });
    return det;
  }

  return { wilson, se, twoProportion, decompose, classifyWithBase, requiredBase, adjustDetection, normalCdf, Z95 };
});
