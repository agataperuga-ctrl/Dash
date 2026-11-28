const test = require('node:test');
const assert = require('node:assert/strict');
const Moon = require('../ksiezyc/js/moon.js');

const minutesApart = (a, b) => Math.abs(a.getTime() - b.getTime()) / 60000;

test('phaseJde odtwarza przykłady z Meeusa (49.a, 49.b)', () => {
  assert.ok(Math.abs(Moon.phaseJde(-283, 0) - 2443192.65118) < 1e-5); // nów, luty 1977
  assert.ok(Math.abs(Moon.phaseJde(544, 3) - 2467636.49186) < 1e-5); // III kwadra, styczeń 2044
});

test('momenty nowiu i pełni zgadzają się z zaćmieniami (±2 min)', () => {
  const cases = [
    ['2024-04-08T18:21:00Z', 'new'],  // całkowite zaćmienie Słońca
    ['2017-08-21T18:30:00Z', 'new'],
    ['2025-03-14T06:55:00Z', 'full'], // całkowite zaćmienie Księżyca
    ['2022-11-08T11:02:00Z', 'full'],
  ];
  for (const [iso, key] of cases) {
    const ref = new Date(iso);
    const ev = Moon.phaseEvents(new Date(ref.getTime() - 86400000), new Date(ref.getTime() + 86400000))
      .find((e) => e.key === key);
    assert.ok(ev, `brak fazy ${key} przy ${iso}`);
    assert.ok(minutesApart(ev.date, ref) < 2, `${iso}: ${ev.date.toISOString()}`);
  }
});

test('oświetlenie: ~0 w nowiu, ~1 w pełni, ~0,5 w kwadrach', () => {
  for (let k = -100; k <= 100; k += 7) {
    assert.ok(Moon.illumination(Moon.phaseDate(k, 0)).fraction < 0.003);
    assert.ok(Moon.illumination(Moon.phaseDate(k, 2)).fraction > 0.997);
    assert.ok(Math.abs(Moon.illumination(Moon.phaseDate(k, 1)).fraction - 0.5) < 0.02);
    assert.ok(Math.abs(Moon.illumination(Moon.phaseDate(k, 3)).fraction - 0.5) < 0.02);
  }
});

test('fazy główne idą po kolei co ok. 7,4 dnia', () => {
  const ev = Moon.phaseEvents(new Date('1990-01-01T00:00:00Z'), new Date('2060-01-01T00:00:00Z'));
  assert.ok(ev.length > 3400);
  for (let i = 1; i < ev.length; i++) {
    assert.equal(ev[i].type, (ev[i - 1].type + 1) % 4);
    const gap = (ev[i].date - ev[i - 1].date) / 86400000;
    assert.ok(gap > 5.8 && gap < 8.6, `odstęp ${gap} przy ${ev[i].date.toISOString()}`);
  }
});

test('lunationAt wskazuje ostatni nów, także dokładnie w chwili nowiu', () => {
  const nm = Moon.phaseDate(330, 0);
  assert.equal(Moon.lunationAt(nm), 330);
  assert.equal(Moon.lunationAt(new Date(nm.getTime() - 1)), 329);
  assert.equal(Moon.lunationAt(new Date(nm.getTime() + 20 * 86400000)), 330);
});

test('moonInfo: wiek, przybywanie i nazwa fazy pośredniej', () => {
  const nm = Moon.phaseDate(330, 0);
  const t = new Date(nm.getTime() + 4 * 86400000);
  const info = Moon.moonInfo(t);
  assert.ok(Math.abs(info.age - 4) < 1e-9);
  assert.equal(info.waxing, true);
  assert.equal(info.key, 'waxingCrescent');
  assert.ok(info.fraction > 0.05 && info.fraction < 0.4);
  const late = Moon.moonInfo(new Date(Moon.phaseDate(330, 2).getTime() + 3 * 86400000));
  assert.equal(late.waxing, false);
  assert.equal(late.key, 'waningGibbous');
});

test('dayPhase: dzień z fazą główną nosi jej nazwę przez całą dobę', () => {
  const full = Moon.phaseDate(330, 2);
  const dayStart = new Date(full.getFullYear(), full.getMonth(), full.getDate());
  const dayEnd = new Date(full.getFullYear(), full.getMonth(), full.getDate(), 23, 59);
  assert.equal(Moon.dayPhase(dayStart).key, 'full');
  assert.equal(Moon.dayPhase(dayEnd).key, 'full');
  assert.equal(Moon.dayPhase(dayStart).event.date.getTime(), full.getTime());
  const next = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1, 12);
  assert.equal(Moon.dayPhase(next).key, 'waningGibbous');
  const prev = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() - 1, 12);
  assert.equal(Moon.dayPhase(prev).key, 'waxingGibbous');
});

test('nextMainPhases zwraca fazy ściśle po danej chwili', () => {
  const fq = Moon.phaseDate(330, 1);
  const next = Moon.nextMainPhases(fq, 4);
  assert.deepEqual(next.map((e) => e.key), ['full', 'lastQuarter', 'new', 'firstQuarter']);
  assert.ok(next[0].date > fq);
});
