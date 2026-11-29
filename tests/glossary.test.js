const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const G = require('../js/glossary.js');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('słownik: unikalne identyfikatory, znane działy, niepuste definicje', () => {
  const ids = G.TERMS.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  const groups = new Set(G.GROUPS.map((g) => g[0]));
  for (const t of G.TERMS) {
    assert.ok(groups.has(t.group), t.id);
    assert.ok(t.term && t.def.length > 20, t.id);
  }
});

test('każdy kod diagnozy z silników ma hasło w słowniku', () => {
  const codes = new Set();
  for (const f of ['js/rag.js', 'js/controls.js']) {
    for (const m of read(f).matchAll(/add\([^,]+,\s*'([a-z-]+)'/g)) codes.add(m[1]);
  }
  assert.ok(codes.size >= 20, `znaleziono ${codes.size} kodów`);
  for (const c of codes) assert.ok(G.forCode(c), `brak hasła dla kodu „${c}”`);
  for (const id of Object.values(G.CODE_TO_TERM)) assert.ok(G.get(id), id);
});

test('odnośniki data-term w stronach wskazują istniejące hasła', () => {
  for (const f of ['rag.html', 'kontrole.html']) {
    for (const m of read(f).matchAll(/data-term="([a-z-]+)"/g)) assert.ok(G.get(m[1]), `${f}: ${m[1]}`);
  }
  for (const f of ['js/rag-view.js', 'js/controls-view.js']) {
    for (const m of read(f).matchAll(/termLink\([^,]+,\s*'([a-z-]+)'\)/g)) assert.ok(G.get(m[1]), `${f}: ${m[1]}`);
    for (const block of read(f).matchAll(/const TERM = \{([\s\S]*?)\};/g)) {
      for (const m of block[1].matchAll(/': '([a-z-]+)'/g)) assert.ok(G.get(m[1]), `${f}: ${m[1]}`);
    }
  }
});
