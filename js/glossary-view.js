(function () {
  'use strict';

  const G = window.Glossary;
  const $ = (s) => document.querySelector(s);
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');

  function el(tag, attrs, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else n.setAttribute(k, v);
    }
    for (const c of children) if (c != null) n.append(c);
    return n;
  }

  function render(query) {
    const q = norm(query.trim());
    const root = $('#glossary');
    root.replaceChildren();
    const toc = $('#toc');
    toc.replaceChildren();
    let shown = 0;
    for (const [gid, gname] of G.GROUPS) {
      const terms = G.TERMS.filter((t) => t.group === gid && (!q || norm(t.term + ' ' + t.def).includes(q)));
      if (!terms.length) continue;
      shown += terms.length;
      toc.append(el('a', { href: '#dzial-' + gid, text: gname }));
      const dl = el('dl', { class: 'glossary-list' });
      for (const t of terms) {
        dl.append(el('div', { class: 'glossary-item', id: t.id },
          el('dt', {}, el('a', { href: '#' + t.id, class: 'anchor', 'aria-label': 'Odnośnik do: ' + t.term, text: '#' }), t.term),
          el('dd', { text: t.def })));
      }
      root.append(el('section', { class: 'card', id: 'dzial-' + gid }, el('h2', { text: gname }), dl));
    }
    $('#count').textContent = q ? `Znaleziono: ${shown}` : `${G.TERMS.length} terminów`;
    if (!shown) root.append(el('p', { class: 'muted', text: 'Brak terminów pasujących do wyszukiwania.' }));
  }

  function highlight() {
    document.querySelectorAll('.glossary-item.is-target').forEach((n) => n.classList.remove('is-target'));
    const id = decodeURIComponent(location.hash.slice(1));
    const target = id && document.getElementById(id);
    if (target && target.classList.contains('glossary-item')) {
      target.classList.add('is-target');
      target.scrollIntoView({ block: 'center' });
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    render('');
    highlight();
    $('#q').addEventListener('input', (e) => render(e.target.value));
    window.addEventListener('hashchange', highlight);
  });
})();
