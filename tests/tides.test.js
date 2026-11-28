const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../ksiezyc/js/tides.js');

test('położenie Księżyca zgodne z przykładem Meeusa 47.a', () => {
  const p = T.moonEclipticJde(2448724.5); // 12 IV 1992, 0h TD
  assert.ok(Math.abs(p.lon - 133.162655) < 0.01, `lon ${p.lon}`);
  assert.ok(Math.abs(p.lat - -3.229126) < 0.01, `lat ${p.lat}`);
  assert.ok(Math.abs(p.distKm - 368409.7) < 50, `dist ${p.distKm}`);
});

test('położenie Słońca i czas gwiazdowy zgodne z Meeusem (25.a, 12.a)', () => {
  const s = T.sunEclipticJde(2448908.5);
  assert.ok(Math.abs(s.lon - 199.90988) < 0.001);
  assert.ok(Math.abs(s.distKm / 149597870.7 - 0.99766) < 0.00002);
  assert.ok(Math.abs(T.gmst(new Date('1987-04-10T00:00:00Z')) - 197.693195) < 1e-5);
});

test('pływ: maksimum w zenicie i nadirze, minimum 90° dalej, amplitudy fizycznie poprawne', () => {
  const d = new Date('2026-11-28T12:00:00Z');
  const f = T.field(d);
  const zen = T.valueAt(f, f.moon.lat, f.moon.lon).moon;
  const nad = T.valueAt(f, -f.moon.lat, T.norm180(f.moon.lon + 180)).moon;
  assert.ok(Math.abs(zen - nad) < 1e-6);
  assert.ok(Math.abs(zen - 2 * f.moonAmp) < 1e-6);
  // Księżyc: ok. 110 µGal w średniej odległości; Słońce: ok. 50 µGal
  assert.ok(f.moonAmp * 2 > 95 && f.moonAmp * 2 < 135, `moon ${f.moonAmp * 2}`);
  assert.ok(f.sunAmp * 2 > 48 && f.sunAmp * 2 < 54, `sun ${f.sunAmp * 2}`);
  const pole = T.valueAt(f, f.moon.lat - 90 < -90 ? f.moon.lat + 90 : f.moon.lat - 90, f.moon.lon).moon;
  assert.ok(Math.abs(pole + f.moonAmp) < 1e-6);
});

test('globalMax nie jest mniejszy niż wartość w żadnym punkcie siatki', () => {
  for (const iso of ['2026-11-28T12:00:00Z', '2026-12-24T01:30:00Z', '2027-03-03T07:00:00Z']) {
    const d = new Date(iso);
    const f = T.field(d);
    const best = T.globalMax(d, f);
    let grid = -Infinity;
    for (let lat = -90; lat <= 90; lat += 2) for (let lon = -180; lon < 180; lon += 2) grid = Math.max(grid, T.valueAt(f, lat, lon).total);
    assert.ok(best.total >= grid - 0.05, `${iso}: ${best.total} < ${grid}`);
  }
});

test('perygeum i apogeum co ok. 27,5 dnia, w granicach 356–407 tys. km', () => {
  const ev = T.perigeeApogee(new Date('2026-01-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z'));
  const per = ev.filter((e) => e.key === 'perigee');
  assert.ok(per.length >= 13 && per.length <= 14);
  for (const e of ev) assert.ok(e.distKm > 356000 && e.distKm < 407000, `${e.key} ${e.distKm}`);
  for (let i = 1; i < per.length; i++) {
    const gap = (per[i].date - per[i - 1].date) / 86400000;
    assert.ok(gap > 23 && gap < 32, `odstęp ${gap}`);
  }
});

test('górowanie i dołowanie Księżyca naprzemiennie co ok. 12 h 25 min', () => {
  const tr = T.moonTransits(21.01, new Date('2026-11-28T00:00:00Z'), new Date('2026-12-05T00:00:00Z'));
  assert.ok(tr.length >= 13);
  for (let i = 1; i < tr.length; i++) {
    assert.notEqual(tr[i].key, tr[i - 1].key);
    const h = (tr[i].date - tr[i - 1].date) / 3600000;
    assert.ok(h > 11.8 && h < 13.2, `odstęp ${h} h`);
  }
});

test('isLand rozpoznaje ląd i ocean', () => {
  global.self = global;
  require('../ksiezyc/js/land.js');
  const rings = global.LAND_RINGS.map((s) => s.split(',').map(Number));
  assert.equal(T.isLand(rings, 52.23, 21.01), true);   // Warszawa
  assert.equal(T.isLand(rings, -25, 135), true);       // Australia
  assert.equal(T.isLand(rings, 30, -40), false);       // Atlantyk
  assert.equal(T.isLand(rings, 0, -150), false);       // Pacyfik
});
