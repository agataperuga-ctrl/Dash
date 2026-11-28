(function () {
  'use strict';
  const { PHASES, moonInfo, nextMainPhases, phaseEvents, dayPhase, illumination } = window.Moon;

  const $ = (id) => document.getElementById(id);
  const DAY_MS = 86400000;
  const fmtDateTime = new Intl.DateTimeFormat('pl-PL', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const fmtTime = new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit' });
  const fmtMonth = new Intl.DateTimeFormat('pl-PL', { month: 'long', year: 'numeric' });
  const fmtShort = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short' });
  const num1 = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* brak dostępu — trudno */ } },
  };

  const state = {
    live: true,          // śledzi bieżący czas
    when: new Date(),
    south: store.get('ksiezyc.hemisphere') === 's',
    calMonth: null,      // Date: 1. dzień wyświetlanego miesiąca
  };

  // ---------- rysowanie tarczy ----------
  // Część oświetlona: łuk brzegu tarczy + półelipsa terminatora o półosi poziomej r·|1 − 2f|.
  function moonSvg(fraction, waxing, size, south) {
    const r = 50;
    const rx = Math.abs(1 - 2 * fraction) * r;
    const sweep = fraction < 0.5 ? 0 : 1;
    const litRight = waxing !== south;
    let lit = '';
    if (fraction > 0.995) lit = `<circle r="${r}" class="lit"/>`;
    else if (fraction > 0.005) {
      lit = `<path class="lit" d="M0 ${-r} A${r} ${r} 0 0 1 0 ${r} A${rx.toFixed(2)} ${r} 0 0 ${sweep} 0 ${-r}Z"${litRight ? '' : ' transform="scale(-1 1)"'}/>`;
    }
    return `<svg viewBox="-52 -52 104 104" width="${size}" height="${size}" aria-hidden="true" focusable="false">`
      + `<circle r="${r}" class="dark"/>${lit}<circle r="${r}" class="rim"/></svg>`;
  }

  // ---------- pomocnicze ----------
  const pad = (n) => String(n).padStart(2, '0');
  const toInputValue = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  function relative(from, to) {
    const ms = to - from;
    const sign = ms < 0 ? -1 : 1;
    const abs = Math.abs(ms);
    let txt;
    if (abs < 3600000) txt = `${Math.max(1, Math.round(abs / 60000))} min`;
    else if (abs < DAY_MS) txt = `${Math.round(abs / 3600000)} godz.`;
    else {
      const days = Math.round(abs / DAY_MS);
      txt = `${days} ${days === 1 ? 'dzień' : 'dni'}`;
    }
    return sign > 0 ? `za ${txt}` : `${txt} temu`;
  }

  // ---------- widok ----------
  function renderHero(info) {
    $('moon-big').innerHTML = moonSvg(info.fraction, info.waxing, 220, state.south);
    $('live').textContent = state.live ? `Teraz · ${fmtDateTime.format(info.date)}` : fmtDateTime.format(info.date);
    $('phase-name').textContent = info.name;
    const ev = info.eventToday;
    if (ev) {
      $('phase-event').textContent = `${PHASES[ev.key].name} tego dnia o ${fmtTime.format(ev.date)} (${relative(info.date, ev.date)})`;
    } else {
      $('phase-event').textContent = info.waxing ? 'Księżyc przybywa — oświetlona część rośnie.' : 'Księżyc ubywa — oświetlona część maleje.';
    }
    $('stat-illum').textContent = `${num1.format(info.fraction * 100)}%`;
    $('stat-age').textContent = `${num1.format(info.age)} dnia z ${num1.format(info.lunationLength)}`;
    const next = nextMainPhases(info.date, 4);
    const nf = next.find((e) => e.key === 'full');
    const nn = next.find((e) => e.key === 'new');
    $('stat-full').innerHTML = `${fmtShort.format(nf.date)}, ${fmtTime.format(nf.date)} <span class="muted">${relative(info.date, nf.date)}</span>`;
    $('stat-new').innerHTML = `${fmtShort.format(nn.date)}, ${fmtTime.format(nn.date)} <span class="muted">${relative(info.date, nn.date)}</span>`;
  }

  function renderCycle(info) {
    const span = info.nextNew - info.prevNew;
    const marks = [...info.quarters, { key: 'new', date: info.nextNew }].map((q) => {
      const x = ((q.date - info.prevNew) / span) * 100;
      return `<div class="mark" style="left:${x.toFixed(2)}%">`
        + `<span class="mark-icon">${moonSvg(q.key === 'new' ? 0 : q.key === 'full' ? 1 : 0.5, q.key === 'firstQuarter', 22, state.south)}</span>`
        + `<span class="mark-label">${PHASES[q.key].short}<br><span class="muted">${fmtShort.format(q.date)}</span></span></div>`;
    }).join('');
    const p = Math.min(100, Math.max(0, info.progress * 100));
    $('cycle').innerHTML = `<div class="track"><div class="fill" style="width:${p.toFixed(2)}%"></div>`
      + `<div class="cursor" style="left:${p.toFixed(2)}%" title="Wybrana chwila"></div></div><div class="marks">${marks}</div>`;
    $('cycle-note').textContent = `Lunacja od nowiu ${fmtDateTime.format(info.prevNew)} do nowiu ${fmtDateTime.format(info.nextNew)} — `
      + `${num1.format(info.lunationLength)} dnia (średnio 29,5). Upłynęło ${Math.round(p)}%.`;
  }

  function renderUpcoming(info) {
    const list = nextMainPhases(info.date, 8);
    $('upcoming').innerHTML = list.map((e) => `<li>`
      + `<span class="up-icon">${moonSvg(e.key === 'new' ? 0 : e.key === 'full' ? 1 : 0.5, e.key === 'firstQuarter', 28, state.south)}</span>`
      + `<span class="up-name">${PHASES[e.key].name}</span>`
      + `<span class="up-date">${fmtDateTime.format(e.date)}</span>`
      + `<span class="up-rel muted">${relative(info.date, e.date)}</span></li>`).join('');
  }

  function renderCalendar() {
    const m = state.calMonth;
    const year = m.getFullYear(), month = m.getMonth();
    $('cal-title').textContent = fmtMonth.format(m).replace(/^./, (c) => c.toUpperCase());
    const first = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7; // poniedziałek = 0
    const events = phaseEvents(first, new Date(year, month + 1, 1));
    const today = new Date();
    const heads = ['pn', 'wt', 'śr', 'cz', 'pt', 'sb', 'nd'].map((d) => `<div class="cal-head" role="columnheader">${d}</div>`).join('');
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<div class="cal-empty"></div>';
    for (let d = 1; d <= daysInMonth; d++) {
      const noon = new Date(year, month, d, 12);
      const ill = illumination(noon);
      const waxing = moonInfo(noon).waxing;
      const ev = events.find((e) => sameDay(e.date, noon));
      const name = ev ? PHASES[ev.key].name : dayPhase(noon).name;
      const cls = ['cal-day'];
      if (ev) cls.push('is-main');
      if (sameDay(noon, today)) cls.push('is-today');
      if (sameDay(noon, state.when)) cls.push('is-selected');
      const label = `${d} ${fmtMonth.format(noon)}: ${name}${ev ? ' o ' + fmtTime.format(ev.date) : ''}, oświetlenie ${Math.round(ill.fraction * 100)}%`;
      cells += `<button type="button" class="${cls.join(' ')}" data-day="${d}" aria-label="${label}" title="${label}">`
        + `<span class="cal-num">${d}</span>${moonSvg(ill.fraction, waxing, 30, state.south)}`
        + `<span class="cal-ev">${ev ? `${PHASES[ev.key].short} ${fmtTime.format(ev.date)}` : ''}</span></button>`;
    }
    $('calendar').innerHTML = heads + cells;
  }

  function render() {
    const info = moonInfo(state.when);
    const input = $('when');
    if (document.activeElement !== input) input.value = toInputValue(state.when);
    $('now').classList.toggle('is-active', state.live);
    renderHero(info);
    renderCycle(info);
    renderUpcoming(info);
    renderCalendar();
    window.TidesView.render(state);
  }

  function select(date, { live = false, followMonth = true } = {}) {
    if (Number.isNaN(date.getTime())) return;
    const y = date.getFullYear();
    if (y < 1800 || y > 2200) return;
    state.when = date;
    state.live = live;
    if (followMonth) state.calMonth = new Date(date.getFullYear(), date.getMonth(), 1);
    render();
  }

  // ---------- zdarzenia ----------
  $('tz').textContent = Intl.DateTimeFormat().resolvedOptions().timeZone || 'przeglądarki';
  $('hemisphere').value = state.south ? 's' : 'n';

  $('when').addEventListener('change', (e) => {
    if (!e.target.value) return;
    select(new Date(e.target.value)); // „YYYY-MM-DDTHH:MM” bez strefy = czas lokalny
  });
  $('now').addEventListener('click', () => select(new Date(), { live: true }));
  document.querySelectorAll('[data-shift]').forEach((b) => b.addEventListener('click', () => {
    const d = new Date(state.when);
    d.setDate(d.getDate() + Number(b.dataset.shift));
    select(d);
  }));
  $('hemisphere').addEventListener('change', (e) => {
    state.south = e.target.value === 's';
    store.set('ksiezyc.hemisphere', e.target.value);
    render();
  });
  $('cal-prev').addEventListener('click', () => { state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() - 1, 1); renderCalendar(); window.TidesView.renderMonth(state); });
  $('cal-next').addEventListener('click', () => { state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() + 1, 1); renderCalendar(); window.TidesView.renderMonth(state); });
  $('cal-today').addEventListener('click', () => { const t = new Date(); state.calMonth = new Date(t.getFullYear(), t.getMonth(), 1); renderCalendar(); window.TidesView.renderMonth(state); });
  $('calendar').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-day]');
    if (!btn) return;
    const h = state.when;
    const m = state.calMonth;
    select(new Date(m.getFullYear(), m.getMonth(), Number(btn.dataset.day), h.getHours(), h.getMinutes()), { followMonth: false });
  });

  setInterval(() => { if (state.live) select(new Date(), { live: true, followMonth: false }); }, 60000);

  state.calMonth = new Date(state.when.getFullYear(), state.when.getMonth(), 1);
  window.TidesView.init();
  render();
})();
