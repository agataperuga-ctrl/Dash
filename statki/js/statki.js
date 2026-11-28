/*
 * Logika gry w statki (bez DOM) — plansza 10x10, polska flota:
 * 1×4, 2×3, 3×2, 4×1. Statki nie mogą się stykać (również rogami).
 * Trafienie daje kolejny strzał. Po zatopieniu pola wokół statku
 * są oznaczane jako puste (i tak nie może tam być innego statku).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Statki = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const N = 10;
  const FLEET = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];
  // Stan pola z punktu widzenia strzelającego.
  const UNKNOWN = 0, MISS = 1, HIT = 2, SUNK = 3, AUTO = 4;

  const idx = (r, c) => r * N + c;
  const inside = (r, c) => r >= 0 && r < N && c >= 0 && c < N;

  function neighbors8(i) {
    const r = Math.floor(i / N), c = i % N, out = [];
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++)
        if ((dr || dc) && inside(r + dr, c + dc)) out.push(idx(r + dr, c + dc));
    return out;
  }

  function neighbors4(i) {
    const r = Math.floor(i / N), c = i % N, out = [];
    [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dr, dc]) => {
      if (inside(r + dr, c + dc)) out.push(idx(r + dr, c + dc));
    });
    return out;
  }

  /** Komórki statku o długości len od (r,c); null, gdy wychodzi poza planszę. */
  function shipCells(r, c, len, horizontal) {
    const cells = [];
    for (let k = 0; k < len; k++) {
      const rr = horizontal ? r : r + k, cc = horizontal ? c + k : c;
      if (!inside(rr, cc)) return null;
      cells.push(idx(rr, cc));
    }
    return cells;
  }

  function emptyBoard() {
    return { owner: new Array(N * N).fill(-1), shots: new Array(N * N).fill(UNKNOWN), ships: [] };
  }

  function canPlace(board, cells) {
    return cells.every((i) => board.owner[i] === -1 && neighbors8(i).every((j) => board.owner[j] === -1));
  }

  function addShip(board, cells) {
    const id = board.ships.length;
    board.ships.push({ cells: cells.slice(), hits: 0, sunk: false });
    cells.forEach((i) => { board.owner[i] = id; });
  }

  /** Losowe ustawienie floty zgodne z zasadą „statki się nie stykają”. */
  function randomBoard(rand = Math.random, fleet = FLEET) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const board = emptyBoard();
      let ok = true;
      for (const len of fleet) {
        let placed = false;
        for (let t = 0; t < 500 && !placed; t++) {
          const horizontal = rand() < 0.5;
          const cells = shipCells(Math.floor(rand() * N), Math.floor(rand() * N), len, horizontal);
          if (cells && canPlace(board, cells)) { addShip(board, cells); placed = true; }
        }
        if (!placed) { ok = false; break; }
      }
      if (ok) return board;
    }
    throw new Error('Nie udało się ustawić floty');
  }

  /**
   * Strzał w pole i. Zwraca { result: 'invalid'|'miss'|'hit'|'sunk', ship?, auto? }.
   * auto — pola oznaczone automatycznie wokół zatopionego statku.
   */
  function fire(board, i) {
    if (i < 0 || i >= N * N || board.shots[i] !== UNKNOWN) return { result: 'invalid' };
    const id = board.owner[i];
    if (id === -1) { board.shots[i] = MISS; return { result: 'miss' }; }
    const ship = board.ships[id];
    board.shots[i] = HIT;
    ship.hits++;
    if (ship.hits < ship.cells.length) return { result: 'hit', ship };
    ship.sunk = true;
    const auto = [];
    ship.cells.forEach((c) => {
      board.shots[c] = SUNK;
      neighbors8(c).forEach((j) => {
        if (board.shots[j] === UNKNOWN) { board.shots[j] = AUTO; auto.push(j); }
      });
    });
    return { result: 'sunk', ship, auto };
  }

  const allSunk = (board) => board.ships.every((s) => s.sunk);
  const remainingLengths = (board) => board.ships.filter((s) => !s.sunk).map((s) => s.cells.length);

  function pickRandom(list, rand) {
    return list[Math.floor(rand() * list.length)];
  }

  /**
   * Wybór strzału komputera. Widzi tylko board.shots i długości niezatopionych statków
   * (tę informację ma też gracz — lista floty jest jawna).
   * level: 'easy' — losowo; 'normal' — tryb dobijania + mapa prawdopodobieństwa.
   */
  function aiChoose(board, level = 'normal', rand = Math.random) {
    const shots = board.shots;
    const unknown = [];
    for (let i = 0; i < N * N; i++) if (shots[i] === UNKNOWN) unknown.push(i);
    if (!unknown.length) return -1;
    if (level === 'easy') return pickRandom(unknown, rand);

    const lengths = remainingLengths(board);
    const hits = [];
    for (let i = 0; i < N * N; i++) if (shots[i] === HIT) hits.push(i);

    // Tryb dobijania. Statki się nie stykają, więc wszystkie trafione-niezatopione
    // pola należą do jednego statku (komputer strzela tylko obok trafień).
    if (hits.length) {
      let candidates = [];
      if (hits.length >= 2) {
        const horizontal = Math.floor(hits[0] / N) === Math.floor(hits[1] / N);
        const sorted = hits.slice().sort((a, b) => a - b);
        const step = horizontal ? 1 : N;
        const first = sorted[0], last = sorted[sorted.length - 1];
        const before = first - step, after = last + step;
        const sameLine = (a, b) => (horizontal ? Math.floor(a / N) === Math.floor(b / N) : true);
        if (before >= 0 && sameLine(before, first) && shots[before] === UNKNOWN) candidates.push(before);
        if (after < N * N && sameLine(after, last) && shots[after] === UNKNOWN) candidates.push(after);
      }
      if (!candidates.length) {
        hits.forEach((h) => neighbors4(h).forEach((j) => { if (shots[j] === UNKNOWN) candidates.push(j); }));
      }
      if (candidates.length) return bestByDensity(board, candidates, lengths, hits, rand);
    }

    return bestByDensity(board, unknown, lengths, [], rand);
  }

  /**
   * Mapa prawdopodobieństwa: dla każdego niezatopionego statku zlicza ułożenia
   * mieszczące się w polach nieznanych (i trafionych, gdy dobijamy), wybiera kandydata
   * z największą liczbą ułożeń.
   */
  function bestByDensity(board, candidates, lengths, hits, rand) {
    const shots = board.shots;
    const score = new Array(N * N).fill(0);
    const hitSet = new Set(hits);
    const open = (i) => shots[i] === UNKNOWN || hitSet.has(i);
    for (const len of lengths) {
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (const horizontal of [true, false]) {
        if (len === 1 && !horizontal) continue;
        const cells = shipCells(r, c, len, horizontal);
        if (!cells || !cells.every(open)) continue;
        if (hits.length && !hits.every((h) => cells.includes(h))) continue;
        cells.forEach((i) => { if (shots[i] === UNKNOWN) score[i]++; });
      }
    }
    let best = -1, top = [];
    candidates.forEach((i) => {
      if (score[i] > best) { best = score[i]; top = [i]; } else if (score[i] === best) top.push(i);
    });
    return pickRandom(top, rand);
  }

  const coordLabel = (i) => 'ABCDEFGHIJ'[i % N] + (Math.floor(i / N) + 1);

  return {
    N, FLEET, UNKNOWN, MISS, HIT, SUNK, AUTO,
    idx, neighbors8, neighbors4, shipCells, emptyBoard, canPlace, addShip,
    randomBoard, fire, allSunk, remainingLengths, aiChoose, coordLabel,
  };
});
