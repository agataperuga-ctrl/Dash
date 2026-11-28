/* Widok siły pływowej: mapa świata, przebieg w wybranym miejscu, siła pływów w miesiącu. */
(function () {
  'use strict';
  const { PHASES, phaseEvents } = window.Moon;
  const T = window.Tides;
  const LAND = (window.LAND_RINGS || []).map((s) => s.split(',').map(Number));
  // Do rysowania: pierścienie przecinające południk 180° „rozwijamy” (ciągła długość) i rysujemy też przesunięte o ±360°.
  // Pierścień obejmujący biegun (Antarktyda) zostawiamy bez zmian.
  const LAND_DRAW = [];
  for (const r of LAND) {
    const u = r.slice();
    let min = u[0], max = u[0];
    for (let i = 2; i < u.length; i += 2) {
      while (u[i] - u[i - 2] > 1800) u[i] -= 3600;
      while (u[i] - u[i - 2] < -1800) u[i] += 3600;
      min = Math.min(min, u[i]); max = Math.max(max, u[i]);
    }
    if (max - min >= 3590) { LAND_DRAW.push(r); continue; }
    LAND_DRAW.push(u);
    if (min < -1800) LAND_DRAW.push(u.map((v, i) => (i % 2 ? v : v + 3600)));
    if (max > 1800) LAND_DRAW.push(u.map((v, i) => (i % 2 ? v : v - 3600)));
  }

  const $ = (id) => document.getElementById(id);
  const HOUR = 3600000, DAY = 86400000;
  const fmtTime = new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit' });
  const fmtDay = new Intl.DateTimeFormat('pl-PL', { weekday: 'short', day: 'numeric', month: 'short' });
  const fmtDayTime = new Intl.DateTimeFormat('pl-PL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const fmtDate = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short' });
  const int = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
  const dec1 = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const PLACES = [
    ['Warszawa', 52.23, 21.01], ['Kraków', 50.06, 19.94], ['Gdańsk', 54.35, 18.65], ['Wrocław', 51.11, 17.03],
    ['Poznań', 52.41, 16.93], ['Szczecin', 53.43, 14.55], ['Zakopane', 49.3, 19.95], ['Londyn', 51.51, -0.13],
    ['Nowy Jork', 40.71, -74.01], ['Singapur', 1.35, 103.82], ['Tokio', 35.68, 139.69], ['Sydney', -33.87, 151.21],
  ];

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* brak dostępu */ } },
  };

  const place = (() => {
    try {
      const saved = JSON.parse(store.get('ksiezyc.place') || 'null');
      if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lon)) return saved;
    } catch (e) { /* zignoruj */ }
    return { name: 'Warszawa', lat: 52.23, lon: 21.01 };
  })();

  let ctx = null; // { when, south, calMonth, onPickDay }
  const fmtLat = (v) => `${dec1.format(Math.abs(v))}°${v >= 0 ? 'N' : 'S'}`;
  const fmtLon = (v) => `${dec1.format(Math.abs(v))}°${v >= 0 ? 'E' : 'W'}`;
  const fmtPos = (lat, lon) => `${fmtLat(lat)} ${fmtLon(lon)}`;
  const surface = (lat, lon) => (T.isLand(LAND, lat, lon) ? 'nad lądem' : 'nad oceanem');
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function hexRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const mix = (a, b, t) => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));

  // ---------- mapa ----------
  const NEG_MAX = 90, POS_MAX = 180; // µGal: zakres skali barw (stały, aby mapy dla różnych dat były porównywalne)

  function colorFor(v, c) {
    return v >= 0 ? mix(c.mid, c.pos, Math.min(1, v / POS_MAX)) : mix(c.mid, c.neg, Math.min(1, -v / NEG_MAX));
  }

  function drawMap(f, best) {
    const canvas = $('tide-map');
    const box = canvas.parentElement;
    const W = box.clientWidth, H = Math.round(W / 2);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.height = `${H}px`;
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = { pos: hexRgb(css('--div-pos')), neg: hexRgb(css('--div-neg')), mid: hexRgb(css('--div-mid')) };
    const heat = document.createElement('canvas');
    heat.width = 360; heat.height = 180;
    const hg = heat.getContext('2d');
    const img = hg.createImageData(360, 180);
    for (let j = 0; j < 180; j++) {
      const lat = 89.5 - j;
      for (let i = 0; i < 360; i++) {
        const c = colorFor(T.valueAt(f, lat, -179.5 + i).total, colors);
        const k = (j * 360 + i) * 4;
        img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = 255;
      }
    }
    hg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(heat, 0, 0, W, H);

    const X = (lon) => ((lon + 180) / 360) * W;
    const Y = (lat) => ((90 - lat) / 180) * H;

    // siatka co 30°
    g.strokeStyle = css('--map-grid'); g.lineWidth = 1;
    g.beginPath();
    for (let lon = -150; lon < 180; lon += 30) { g.moveTo(X(lon) + 0.5, 0); g.lineTo(X(lon) + 0.5, H); }
    for (let lat = -60; lat <= 60; lat += 30) { g.moveTo(0, Y(lat) + 0.5); g.lineTo(W, Y(lat) + 0.5); }
    g.stroke();

    // lądy
    g.beginPath();
    for (const r of LAND_DRAW) {
      g.moveTo(X(r[0] / 10), Y(r[1] / 10));
      for (let i = 2; i < r.length; i += 2) g.lineTo(X(r[i] / 10), Y(r[i + 1] / 10));
      g.closePath();
    }
    g.fillStyle = css('--map-land'); g.fill('evenodd');
    g.strokeStyle = css('--map-coast'); g.lineWidth = 0.8; g.stroke();

    // znaczniki: najpierw kropki, potem etykiety w pierwszym wolnym miejscu (prawo, lewo, góra, dół)
    const ink = css('--ink'), page = css('--surface');
    const m = f.moon, s = f.sun;
    const pts = [
      { lat: -m.lat, lon: T.norm180(m.lon + 180), r: 5, fill: css('--moon-lit'), text: 'Księżyc pod stopami' },
      { lat: s.lat, lon: s.lon, r: 5, fill: css('--sun'), text: 'Słońce w zenicie' },
      { lat: m.lat, lon: m.lon, r: 7, fill: css('--moon-lit'), text: 'Księżyc w zenicie' },
      { lat: place.lat, lon: place.lon, r: 4, fill: css('--accent'), text: place.name },
    ].map((p) => ({ ...p, x: X(p.lon), y: Y(p.lat) }));
    const bx = X(best.lon), by = Y(best.lat);
    const boxes = pts.map((p) => ({ l: p.x - p.r - 2, r: p.x + p.r + 2, t: p.y - p.r - 2, b: p.y + p.r + 2 }));
    boxes.push({ l: bx - 14, r: bx + 14, t: by - 14, b: by + 14 });

    for (const p of pts) {
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      g.fillStyle = p.fill; g.fill();
      g.lineWidth = 2; g.strokeStyle = page; g.stroke();
      g.lineWidth = 1; g.strokeStyle = ink; g.stroke();
    }
    g.beginPath(); g.arc(bx, by, 9, 0, Math.PI * 2); g.lineWidth = 2; g.strokeStyle = ink; g.stroke();
    g.beginPath(); g.moveTo(bx - 13, by); g.lineTo(bx + 13, by); g.moveTo(bx, by - 13); g.lineTo(bx, by + 13); g.stroke();

    g.font = '600 12px system-ui, -apple-system, "Segoe UI", sans-serif';
    g.textBaseline = 'middle';
    const hits = (a) => boxes.some((b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t);
    for (const p of pts) {
      const w = g.measureText(p.text).width, h = 14, gap = p.r + 5;
      const cands = [
        { x: p.x + gap, y: p.y, align: 'left' }, { x: p.x - gap, y: p.y, align: 'right' },
        { x: p.x, y: p.y - gap - 6, align: 'center' }, { x: p.x, y: p.y + gap + 6, align: 'center' },
        { x: p.x + gap, y: p.y + 16, align: 'left' }, { x: p.x - gap, y: p.y + 16, align: 'right' },
      ].map((c) => {
        const l = c.align === 'left' ? c.x : c.align === 'right' ? c.x - w : c.x - w / 2;
        return { ...c, box: { l: l - 2, r: l + w + 2, t: c.y - h / 2, b: c.y + h / 2 } };
      }).filter((c) => c.box.l >= 2 && c.box.r <= W - 2 && c.box.t >= 2 && c.box.b <= H - 2);
      const pick = cands.find((c) => !hits(c.box)) || cands[0];
      if (!pick) continue;
      boxes.push(pick.box);
      g.textAlign = pick.align;
      g.lineWidth = 3; g.strokeStyle = page; g.strokeText(p.text, pick.x, pick.y);
      g.fillStyle = ink; g.fillText(p.text, pick.x, pick.y);
    }

    canvas.setAttribute('aria-label', `Mapa siły pływowej. Księżyc w zenicie ${fmtPos(m.lat, m.lon)}, maksimum ${fmtPos(best.lat, best.lon)}.`);
  }

  function mapHover(e) {
    const canvas = $('tide-map');
    const tip = $('map-tip');
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) { tip.hidden = true; return; }
    const lon = (x / r.width) * 360 - 180, lat = 90 - (y / r.height) * 180;
    const v = T.tideAt(lat, lon, ctx.when);
    tip.innerHTML = `<strong>${fmtPos(lat, lon)}</strong> · ${surface(lat, lon)}<br>`
      + `Razem ${dec1.format(v.total)} µGal<br><span class="muted">Księżyc ${dec1.format(v.moon)} · Słońce ${dec1.format(v.sun)}</span>`;
    tip.hidden = false;
    const left = Math.min(x + 14, r.width - tip.offsetWidth - 4);
    tip.style.left = `${Math.max(4, left)}px`;
    tip.style.top = `${y + 14 > r.height - tip.offsetHeight ? y - tip.offsetHeight - 10 : y + 14}px`;
  }

  // ---------- opis stanu ----------
  function renderSummary(f, best, monthMax) {
    const m = f.moon;
    const sep = Math.acos(Math.max(-1, Math.min(1, f.moonVec[0] * f.sunVec[0] + f.moonVec[1] * f.sunVec[1] + f.moonVec[2] * f.sunVec[2]))) * 180 / Math.PI;
    const align = Math.abs(Math.cos(2 * sep * Math.PI / 180));
    let config;
    if (sep < 45 || sep > 135) config = align > 0.7 ? 'Słońce i Księżyc prawie w jednej linii — pływy syzygijne, wzmocnione.' : 'Słońce raczej wzmacnia pływ Księżyca.';
    else config = align > 0.7 ? 'Słońce i Księżyc pod kątem prostym — pływy kwadraturowe, osłabione.' : 'Słońce raczej osłabia pływ Księżyca.';

    const next = T.perigeeApogee(ctx.when, new Date(ctx.when.getTime() + 30 * DAY));
    const np = next.find((e) => e.key === 'perigee');
    const pct = monthMax ? Math.round((best.total / monthMax) * 100) : null;

    $('tide-where').innerHTML = `Najsilniej teraz: <strong>${fmtPos(best.lat, best.lon)}</strong> (${surface(best.lat, best.lon)}). `
      + `Księżyc stoi w zenicie nad ${fmtPos(m.lat, m.lon)} (${surface(m.lat, m.lon)}); `
      + `drugie, równie silne maksimum księżycowe jest po przeciwnej stronie Ziemi.`;
    $('tide-max').innerHTML = `${int.format(best.total)} µGal${pct !== null ? ` <span class="muted">${pct}% najsilniejszego w tym miesiącu</span>` : ''}`;
    $('tide-dist').innerHTML = `${int.format(m.distKm)} km`
      + (np ? ` <span class="muted">perygeum ${fmtDay.format(np.date)}, ${int.format(np.distKm)} km</span>` : '');
    $('tide-config').textContent = config;
    $('tide-decl').innerHTML = `${fmtLat(m.lat)} <span class="muted">${Math.abs(m.lat) > 18 ? 'pas maksimów daleko od równika' : Math.abs(m.lat) < 8 ? 'maksima blisko równika' : 'maksima w strefie zwrotnikowej'}</span>`;
  }

  // ---------- wykresy (SVG) ----------
  function niceTicks(min, max, count) {
    const span = max - min;
    const step0 = span / count;
    const mag = 10 ** Math.floor(Math.log10(step0));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= step0);
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(6));
    return { lo, hi, ticks };
  }

  function lineChart({ el, data, yLabel, xTicks, events = [], cursor = null, tooltip }) {
    const W = Math.max(280, el.clientWidth);
    const H = W < 520 ? 220 : 250;
    const pad = { l: 44, r: 12, t: 42, b: 28 };
    const x0 = data[0].t, x1 = data[data.length - 1].t;
    const ys = data.map((d) => d.v);
    const { lo, hi, ticks } = niceTicks(Math.min(0, ...ys), Math.max(...ys), 4);
    const X = (t) => pad.l + ((t - x0) / (x1 - x0)) * (W - pad.l - pad.r);
    const Y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    const path = data.map((d, i) => `${i ? 'L' : 'M'}${X(d.t).toFixed(1)} ${Y(d.v).toFixed(1)}`).join('');
    const area = `${path}L${X(x1).toFixed(1)} ${Y(Math.max(lo, 0)).toFixed(1)}L${X(x0).toFixed(1)} ${Y(Math.max(lo, 0)).toFixed(1)}Z`;
    let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(yLabel)}">`;
    for (const v of ticks) {
      svg += `<line class="grid${v === 0 ? ' zero' : ''}" x1="${pad.l}" x2="${W - pad.r}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/>`
        + `<text class="tick" x="${pad.l - 6}" y="${Y(v).toFixed(1)}" text-anchor="end" dominant-baseline="middle">${int.format(v)}</text>`;
    }
    for (const xt of xTicks) {
      if (xt.t < x0 || xt.t > x1) continue;
      const anchor = X(xt.t) < pad.l + 30 ? 'start' : X(xt.t) > W - pad.r - 30 ? 'end' : 'middle';
      svg += `<text class="tick" x="${X(xt.t).toFixed(1)}" y="${H - 8}" text-anchor="${anchor}">${esc(xt.label)}</text>`;
      if (xt.line) svg += `<line class="grid" x1="${X(xt.t).toFixed(1)}" x2="${X(xt.t).toFixed(1)}" y1="${pad.t}" y2="${H - pad.b}"/>`;
    }
    svg += `<text class="tick" x="${pad.l - 6}" y="12" text-anchor="end">µGal</text>`;
    for (const ev of events) {
      const x = X(ev.t);
      if (x < pad.l || x > W - pad.r) continue;
      svg += `<line class="ev-line" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${pad.t - 4}" y2="${H - pad.b}"/>`;
      if (ev.label) svg += `<text class="ev-label" x="${x.toFixed(1)}" y="${pad.t - 9}" text-anchor="middle">${esc(ev.label)}</text>`;
    }
    svg += `<path class="area" d="${area}"/><path class="line" d="${path}"/>`;
    for (const d of data) if (d.mark) svg += `<circle class="peak" cx="${X(d.t).toFixed(1)}" cy="${Y(d.v).toFixed(1)}" r="4"/>`;
    if (cursor !== null && cursor >= x0 && cursor <= x1) {
      svg += `<line class="cursor-line" x1="${X(cursor).toFixed(1)}" x2="${X(cursor).toFixed(1)}" y1="${pad.t}" y2="${H - pad.b}"/>`;
    }
    svg += `<line class="hover-line" x1="0" x2="0" y1="${pad.t}" y2="${H - pad.b}" visibility="hidden"/>`
      + `<circle class="hover-dot" r="5" visibility="hidden"/>`
      + `<rect class="hit" x="${pad.l}" y="0" width="${W - pad.l - pad.r}" height="${H}"/></svg>`
      + `<div class="chart-tip" hidden></div>`;
    el.innerHTML = svg;

    const hit = el.querySelector('.hit'), hl = el.querySelector('.hover-line'), hd = el.querySelector('.hover-dot');
    const tip = el.querySelector('.chart-tip');
    const show = (clientX) => {
      const r = el.querySelector('svg').getBoundingClientRect();
      const t = x0 + ((clientX - r.left - pad.l) / (W - pad.l - pad.r)) * (x1 - x0);
      let best = data[0];
      for (const d of data) if (Math.abs(d.t - t) < Math.abs(best.t - t)) best = d;
      const x = X(best.t), y = Y(best.v);
      hl.setAttribute('x1', x); hl.setAttribute('x2', x); hl.setAttribute('visibility', 'visible');
      hd.setAttribute('cx', x); hd.setAttribute('cy', y); hd.setAttribute('visibility', 'visible');
      tip.innerHTML = tooltip(best);
      tip.hidden = false;
      tip.style.left = `${Math.max(0, Math.min(W - tip.offsetWidth, x - tip.offsetWidth / 2))}px`;
      tip.style.top = `${Math.max(0, y - tip.offsetHeight - 14)}px`;
    };
    const hide = () => { hl.setAttribute('visibility', 'hidden'); hd.setAttribute('visibility', 'hidden'); tip.hidden = true; };
    hit.addEventListener('pointermove', (e) => show(e.clientX));
    hit.addEventListener('pointerleave', hide);
  }

  // ---------- przebieg lokalny ----------
  function renderLocal() {
    const w = ctx.when;
    const start = new Date(w.getFullYear(), w.getMonth(), w.getDate());
    const end = new Date(w.getFullYear(), w.getMonth(), w.getDate() + 2);
    const data = [];
    for (let t = start.getTime(); t <= end.getTime(); t += 10 * 60000) {
      const v = T.tideAt(place.lat, place.lon, new Date(t));
      data.push({ t, v: v.total, moon: v.moon, sun: v.sun });
    }
    // maksimum każdej doby
    const peaks = [];
    for (let d = 0; d < 2; d++) {
      const a = new Date(start.getFullYear(), start.getMonth(), start.getDate() + d).getTime();
      const b = new Date(start.getFullYear(), start.getMonth(), start.getDate() + d + 1).getTime();
      let best = null;
      for (const p of data) if (p.t >= a && p.t < b && (!best || p.v > best.v)) best = p;
      if (best) { best.mark = true; peaks.push(best); }
    }
    const transits = T.moonTransits(place.lon, start, end);
    const xTicks = [];
    const narrow = $('local-chart').clientWidth < 560;
    for (let h = 0; h <= 48; h += narrow ? 12 : 6) {
      const t = new Date(start.getFullYear(), start.getMonth(), start.getDate(), h);
      const dayLabel = narrow ? fmtDate.format(t) : fmtDay.format(t);
      xTicks.push({ t: t.getTime(), label: h % 24 === 0 ? dayLabel : fmtTime.format(t), line: h % 24 === 0 && h > 0 });
    }
    lineChart({
      el: $('local-chart'), data, yLabel: `Pływowe przyspieszenie pionowe w ${place.name}`, xTicks,
      events: transits.map((tr) => ({ t: tr.date.getTime(), label: tr.key === 'upper' ? 'górowanie' : 'dołowanie' })),
      cursor: w.getTime(),
      tooltip: (d) => `<strong>${fmtDayTime.format(new Date(d.t))}</strong><br>Razem ${dec1.format(d.v)} µGal<br>`
        + `<span class="muted">Księżyc ${dec1.format(d.moon)} · Słońce ${dec1.format(d.sun)}</span>`,
    });
    const now = T.tideAt(place.lat, place.lon, w);
    const nextTr = T.moonTransits(place.lon, w, new Date(w.getTime() + 2 * DAY))[0];
    $('local-now').innerHTML = `${dec1.format(now.total)} µGal <span class="muted">Księżyc ${dec1.format(now.moon)}, Słońce ${dec1.format(now.sun)}</span>`;
    $('local-peak').innerHTML = peaks.map((p) => `${fmtDayTime.format(new Date(p.t))} — ${int.format(p.v)} µGal`).join('<br>');
    $('local-transit').innerHTML = nextTr
      ? `${fmtDayTime.format(nextTr.date)} <span class="muted">${nextTr.key === 'upper' ? 'górowanie — Księżyc najwyżej na niebie' : 'dołowanie — Księżyc dokładnie pod stopami'}</span>`
      : '—';
    $('local-coords').textContent = fmtPos(place.lat, place.lon);
  }

  // ---------- miesiąc ----------
  let monthCache = { key: '', data: null, max: 0 };
  function monthSeries(m) {
    const key = `${m.getFullYear()}-${m.getMonth()}`;
    if (monthCache.key === key) return monthCache;
    const start = new Date(m.getFullYear(), m.getMonth(), 1);
    const end = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    const data = [];
    for (let t = start.getTime(); t <= end.getTime(); t += 3 * HOUR) {
      const f = T.field(new Date(t));
      const b = T.globalMax(new Date(t), f);
      data.push({ t, v: b.total, dist: f.moon.distKm });
    }
    let max = 0;
    for (const d of data) max = Math.max(max, d.v);
    monthCache = { key, data, max, start, end };
    return monthCache;
  }

  function renderMonth() {
    const ms = monthSeries(ctx.calMonth);
    const { data, start, end } = ms;
    const top = data.reduce((a, b) => (b.v > a.v ? b : a));
    top.mark = true;
    const events = [
      ...phaseEvents(start, end).filter((e) => e.key === 'new' || e.key === 'full')
        .map((e) => ({ t: e.date.getTime(), label: PHASES[e.key].short })),
      ...T.perigeeApogee(start, end).filter((e) => e.key === 'perigee')
        .map((e) => ({ t: e.date.getTime(), label: 'perygeum' })),
    ].sort((a, b) => a.t - b.t);
    // etykiety leżące zbyt blisko siebie łączymy, żeby się nie nakładały
    const merged = [];
    for (const ev of events) {
      const last = merged[merged.length - 1];
      if (last && ev.t - last.t < 2.5 * DAY) last.label += ' + ' + ev.label;
      else merged.push({ ...ev });
    }
    const xTicks = [];
    const days = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
    for (let d = 1; d <= days; d += d === 1 ? 4 : 5) {
      const t = new Date(start.getFullYear(), start.getMonth(), d);
      xTicks.push({ t: t.getTime(), label: String(d) });
    }
    lineChart({
      el: $('month-chart'), data, yLabel: 'Najsilniejszy pływ na Ziemi w miesiącu', xTicks, events: merged,
      cursor: ctx.when.getTime(),
      tooltip: (d) => `<strong>${fmtDayTime.format(new Date(d.t))}</strong><br>Maks. na Ziemi ${dec1.format(d.v)} µGal<br>`
        + `<span class="muted">Księżyc ${int.format(d.dist)} km od Ziemi</span>`,
    });
    $('month-note').textContent = `Najsilniej w tym miesiącu: ${fmtDayTime.format(new Date(top.t))}, ${int.format(top.v)} µGal. `
      + 'Pływy rosną, gdy Księżyc jest blisko Ziemi (perygeum) i gdy ustawia się w linii ze Słońcem (nów, pełnia).';
  }

  // ---------- miejsce ----------
  function setupPlace() {
    const sel = $('place');
    sel.innerHTML = PLACES.map(([n], i) => `<option value="${i}">${n}</option>`).join('') + '<option value="custom">Własne współrzędne</option>';
    const idx = PLACES.findIndex(([n, la, lo]) => n === place.name && la === place.lat && lo === place.lon);
    sel.value = idx >= 0 ? String(idx) : 'custom';
    $('lat').value = place.lat; $('lon').value = place.lon;
    $('custom-coords').hidden = sel.value !== 'custom';
    const save = () => store.set('ksiezyc.place', JSON.stringify(place));
    sel.addEventListener('change', () => {
      if (sel.value === 'custom') { $('custom-coords').hidden = false; return; }
      $('custom-coords').hidden = true;
      const [n, la, lo] = PLACES[Number(sel.value)];
      Object.assign(place, { name: n, lat: la, lon: lo });
      $('lat').value = la; $('lon').value = lo;
      save(); api.render(ctx);
    });
    const onCoords = () => {
      const la = Number(String($('lat').value).replace(',', '.'));
      const lo = Number(String($('lon').value).replace(',', '.'));
      const ok = Number.isFinite(la) && Math.abs(la) <= 90 && Number.isFinite(lo) && Math.abs(lo) <= 180;
      $('coords-error').hidden = ok;
      if (!ok) return;
      Object.assign(place, { name: 'Wybrane miejsce', lat: la, lon: lo });
      save(); api.render(ctx);
    };
    $('lat').addEventListener('change', onCoords);
    $('lon').addEventListener('change', onCoords);
  }

  const api = {
    init() {
      setupPlace();
      const canvas = $('tide-map');
      canvas.addEventListener('pointermove', mapHover);
      canvas.addEventListener('pointerleave', () => { $('map-tip').hidden = true; });
      canvas.addEventListener('click', (e) => {
        const r = canvas.getBoundingClientRect();
        const lon = ((e.clientX - r.left) / r.width) * 360 - 180, lat = 90 - ((e.clientY - r.top) / r.height) * 180;
        Object.assign(place, { name: 'Wybrane miejsce', lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 });
        $('place').value = 'custom'; $('custom-coords').hidden = false;
        $('lat').value = place.lat; $('lon').value = place.lon;
        store.set('ksiezyc.place', JSON.stringify(place));
        api.render(ctx);
      });
      let timer = null;
      window.addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(() => ctx && api.render(ctx), 150); });
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq.addEventListener) mq.addEventListener('change', () => ctx && api.render(ctx));
    },
    render(c) {
      ctx = c;
      const f = T.field(c.when);
      const best = T.globalMax(c.when, f);
      const cm = new Date(c.when.getFullYear(), c.when.getMonth(), 1);
      const monthMax = monthSeries(cm).max;
      drawMap(f, best);
      renderSummary(f, best, monthMax);
      renderLocal();
      renderMonth();
    },
    renderMonth(c) { ctx = c; renderMonth(); },
  };
  window.TidesView = api;
})();
