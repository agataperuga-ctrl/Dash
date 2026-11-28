const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../statki/js/statki.js');

function lcg(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

test('losowa flota: właściwe długości, proste statki, brak stykania', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const b = S.randomBoard(lcg(seed));
    assert.deepEqual(b.ships.map((s) => s.cells.length).sort(), S.FLEET.slice().sort());
    b.ships.forEach((s, id) => {
      const rows = new Set(s.cells.map((i) => Math.floor(i / S.N)));
      const cols = new Set(s.cells.map((i) => i % S.N));
      assert.ok(rows.size === 1 || cols.size === 1, 'statek w jednej linii');
      s.cells.forEach((i) => {
        assert.equal(b.owner[i], id);
        S.neighbors8(i).forEach((j) => assert.ok(b.owner[j] === -1 || b.owner[j] === id, 'statki się stykają'));
      });
    });
  }
});

test('strzał: pudło, trafienie, zatopienie z oznaczeniem otoczenia, powtórny strzał', () => {
  const b = S.emptyBoard();
  S.addShip(b, S.shipCells(0, 0, 2, true)); // A1–B1
  assert.equal(S.fire(b, S.idx(5, 5)).result, 'miss');
  assert.equal(S.fire(b, S.idx(5, 5)).result, 'invalid');
  assert.equal(S.fire(b, S.idx(0, 0)).result, 'hit');
  const r = S.fire(b, S.idx(0, 1));
  assert.equal(r.result, 'sunk');
  assert.deepEqual(r.auto.sort((a, c) => a - c), [2, 10, 11, 12]);
  assert.ok(S.allSunk(b));
});

function playGame(level, seed) {
  const rand = lcg(seed);
  const b = S.randomBoard(rand);
  let shots = 0;
  while (!S.allSunk(b)) {
    const i = S.aiChoose(b, level, rand);
    assert.notEqual(S.fire(b, i).result, 'invalid', 'komputer strzelił w pole już ostrzelane');
    shots++;
    assert.ok(shots <= 100);
  }
  return shots;
}

test('komputer kończy każdą grę bez nieprawidłowych strzałów', () => {
  for (let seed = 1; seed <= 100; seed++) { playGame('easy', seed); playGame('normal', seed); }
});

test('poziom normalny jest wyraźnie lepszy od łatwego', () => {
  let easy = 0, normal = 0;
  for (let seed = 1; seed <= 100; seed++) { easy += playGame('easy', seed); normal += playGame('normal', seed); }
  console.log('średnio strzałów — łatwy:', easy / 100, 'normalny:', normal / 100);
  assert.ok(normal < easy * 0.8);
});
