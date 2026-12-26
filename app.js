const $ = s => document.querySelector(s);
const { figures: F, papers: PAPERS, contact: CONTACT, repository: REPO } = window.GALLERY;

// Canvas units. A session cluster is three cards wide.
const CARD = 300, GAP = 16, CLUSTER = 3 * CARD + 2 * GAP;
const YEAR_HEAD = 130, SESSION_HEAD = 64, SESSION_GAP = 90, PAD = 70, YEAR_GAP = 160;
const FAR = .24; // below this zoom only year pills are shown

let view = { x: 0, y: 0, z: 1 }, areas = [], bounds, order = F;
let hits = null, current = -1, open = -1, frame = 0, moved = false;

const small = () => innerWidth <= 900;
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const terms = () => $('#q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
const make = (tag, cls, html = '') => Object.assign(document.createElement(tag), { className: cls, innerHTML: html });

function highlight(text) {
  const t = terms();
  if (!t.length) return esc(text);
  const re = new RegExp('(' + t.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
  return text.split(re).map((part, i) => i % 2 ? `<mark>${esc(part)}</mark>` : esc(part)).join('');
}

/* ---------- Cards and layout ---------- */

F.forEach((f, i) => {
  f.small = `thumbs/s/${f.id}.webp?v=${f.v}`;
  f.medium = `thumbs/t/${f.id}.webp?v=${f.v}`;
  f.key = f.doi.split('.').pop();
  f.where = `${f.venue} ${f.year}`;
  f.text = [f.title, f.authors.join(' '), f.caption, f.where, f.session].join(' ').toLowerCase();
  const imgH = Math.round((CARD - 14) * f.height / f.width);
  f.H = imgH + 77;
  f.el = make('button', 'card', `<img decoding="async" style="height:${imgH}px" src="${f.small}" alt=""><b></b><i>${esc(f.authors[0])}${f.authors.length > 1 ? ' et al.' : ''} · ${f.where}</i>`);
  f.el.style.width = CARD + 'px';
  f.el.style.setProperty('--tilt', ((i * 37 % 17) / 8 - 1) * .7 + 'deg');
  f.el.onclick = () => { if (!moved) show(f); };
});

/** Areas (conference years), each holding the official sessions. */
function grouped() {
  const out = new Map();
  for (const f of F) {
    if (!out.has(f.where)) out.set(f.where, new Map());
    const sessions = out.get(f.where);
    if (!sessions.has(f.session)) sessions.set(f.session, []);
    sessions.get(f.session).push(f);
  }
  return [...out];
}

const shortest = heights => heights.indexOf(Math.min(...heights));

function label(cls, html, onclick) {
  const el = make('button', cls, html);
  el.onclick = () => { if (!moved) onclick(); };
  $('#labels').append(el);
  return el;
}

/** Areas fill the shortest page column, sessions the shortest area column, cards the shortest cluster column. */
function place() {
  const groups = grouped(), inner = small() ? 1 : 4;
  const width = PAD * 2 + inner * CLUSTER + (inner - 1) * SESSION_GAP;
  const pageY = Array(small() ? 1 : groups.length).fill(0), zones = [];
  areas = [];
  $('#labels').replaceChildren();
  for (const [name, sessions] of groups) {
    const col = shortest(pageY), x = col * (width + YEAR_GAP), y = pageY[col];
    const area = { name, x, y, w: width, figures: [], sessions: [] };
    const colY = Array(inner).fill(y + PAD + YEAR_HEAD);
    for (const figures of sessions.values()) {
      const c = shortest(colY), sx = x + PAD + c * (CLUSTER + SESSION_GAP), sy = colY[c];
      const cardY = [0, 0, 0].fill(sy + SESSION_HEAD);
      for (const f of figures) {
        const k = shortest(cardY);
        f.x = sx + k * (CARD + GAP);
        f.y = cardY[k];
        f.el.style.left = f.x + 'px';
        f.el.style.top = f.y + 'px';
        cardY[k] += f.H + GAP;
      }
      const bottom = Math.max(...cardY) - GAP, s = { name: figures[0].session, figures, x: sx, y: sy, w: CLUSTER, h: bottom - sy };
      colY[c] = bottom + SESSION_GAP;
      s.label = label('session', `<b>${esc(s.name)}</b>`, () => fly(fitBox(s, 1), 650));
      s.label.title = s.name;
      area.sessions.push(s);
      area.figures.push(...figures);
    }
    area.h = Math.max(...colY) - SESSION_GAP + PAD - y;
    pageY[col] = y + area.h + YEAR_GAP;
    area.pill = label('pill', `${esc(name)}<span></span>`, () => fly(fitArea(area), 650));
    area.title = label('year', `${esc(name)}<span></span>`, () => fly(fitArea(area), 650));
    const zone = make('div', 'zone');
    zone.style.cssText = `left:${x}px;top:${y}px;width:${width}px;height:${area.h}px`;
    zones.push(zone);
    areas.push(area);
  }
  order = areas.flatMap(a => a.figures);
  $('#world').replaceChildren(...zones, ...order.map(f => f.el));
  const right = Math.max(...areas.map(a => a.x + a.w)), bottom = Math.max(...areas.map(a => a.y + a.h));
  bounds = { x: 0, y: -60, w: right, h: bottom + 60 };
  counts();
}

/** While searching, labels count matches instead of figures. */
function counts() {
  const set = hits && new Set(hits);
  const n = figures => set ? figures.filter(f => set.has(f)).length : figures.length;
  for (const a of areas) {
    const c = n(a.figures);
    for (const el of [a.pill, a.title]) { el.lastElementChild.textContent = c; el.classList.toggle('none', !c); }
    for (const s of a.sessions) s.label.classList.toggle('none', !n(s.figures));
  }
}

/* ---------- Camera ---------- */

function draw() {
  const { x, y, z } = view, X = n => x + n * z, Y = n => y + n * z, far = z < FAR;
  $('#world').style.transform = `translate(${x}px,${y}px) scale(${z})`;
  $('#zoom-reset').textContent = Math.round(z * 100) + '%';
  for (const a of areas) {
    const on = X(a.x + a.w) > 0 && X(a.x) < innerWidth && Y(a.y + a.h) > 0 && Y(a.y) - 20 < innerHeight;
    a.pill.hidden = !on || !far;
    a.title.hidden = !on || far;
    if (on && far) a.pill.style.transform = `translate(${X(a.x + a.w / 2)}px,${Y(a.y) + 4}px) translate(-50%,-50%)`;
    if (on && !far) a.title.style.transform = `translate(${X(a.x + PAD) + 3}px,${Y(a.y + PAD + YEAR_HEAD / 2) - 22}px)`;
    for (const s of a.sessions) {
      const top = Y(s.y + SESSION_HEAD) - 25;
      s.label.hidden = !on || far || X(s.x + s.w) < 0 || X(s.x) > innerWidth || top < -30 || top > innerHeight;
      if (s.label.hidden) continue;
      s.label.style.transform = `translate(${X(s.x) + 3}px,${top}px)`;
      s.label.style.maxWidth = s.w * z - 6 + 'px';
    }
  }
  clearTimeout(draw.timer);
  draw.timer = setTimeout(sharpen, 90);
}

/** Swap overview thumbnails for card-size ones once cards on screen are large enough to need them. */
function sharpen() {
  const { x, y, z } = view;
  if ((CARD - 14) * z * devicePixelRatio <= 200) return;
  for (const f of F) {
    if (f.sharp || x + (f.x + CARD) * z < 0 || x + f.x * z > innerWidth || y + (f.y + f.H) * z < 0 || y + f.y * z > innerHeight) continue;
    f.sharp = true;
    f.el.firstChild.src = f.medium;
  }
}

const free = () => small() ? { t: 122, b: innerHeight - 64, l: 10, r: innerWidth - 10 } : { t: 84, b: innerHeight - 76, l: 24, r: innerWidth - 24 };

/** Camera that centres a box in the area not covered by controls. */
function fitBox(box, max) {
  const a = free(), z = Math.min((a.r - a.l) / box.w, (a.b - a.t) / box.h, max);
  return { z, x: (a.l + a.r - (2 * box.x + box.w) * z) / 2, y: (a.t + a.b - (2 * box.y + box.h) * z) / 2 };
}
function fitArea(area) {
  const whole = fitBox(area, .8);
  if (whole.z >= .26) return whole;
  const a = free(), z = Math.max(.26, Math.min(.8, (a.r - a.l) / area.w)); // too tall: fill the width, start at the top
  return { z, x: (a.l + a.r) / 2 - (area.x + area.w / 2) * z, y: a.t - area.y * z };
}
const cardBox = f => ({ x: f.x, y: f.y, w: CARD, h: f.H });
const home = () => small() ? fitArea(areas[0]) : fitBox(bounds, 1);

function zoomAt(factor, x = innerWidth / 2, y = innerHeight / 2) {
  const z = Math.max(small() ? .12 : .05, Math.min(3, view.z * factor)), k = z / view.z;
  return { z, x: x - (x - view.x) * k, y: y - (y - view.y) * k };
}

/** Animate zoom geometrically around a moving centre, so the target never swings off screen. */
function fly(to, ms = 520) {
  cancelAnimationFrame(frame);
  if (!ms || matchMedia('(prefers-reduced-motion: reduce)').matches) { view = to; return draw(); }
  const from = view, start = performance.now(), cx = innerWidth / 2, cy = innerHeight / 2, ratio = Math.log(to.z / from.z);
  const centre = v => [(cx - v.x) / v.z, (cy - v.y) / v.z], [ax, ay] = centre(from), [bx, by] = centre(to);
  const step = now => {
    const t = Math.min(1, Math.max(0, now - start) / ms), e = 1 - (1 - t) ** 4, z = from.z * Math.exp(ratio * e);
    const q = Math.abs(ratio) < .001 ? e : (1 / z - 1 / from.z) / (1 / to.z - 1 / from.z);
    view = t < 1 ? { z, x: cx - (ax + (bx - ax) * q) * z, y: cy - (ay + (by - ay) * q) * z } : to;
    draw();
    if (t < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}

function reveal(f) {
  const a = free(), x = view.x + f.x * view.z, y = view.y + f.y * view.z;
  if (view.z < FAR) fly(fitBox(cardBox(f), .8));
  else if (x < a.l || x + CARD * view.z > a.r || y < a.t || y + f.H * view.z > a.b) fly(fitBox(cardBox(f), view.z));
}

/* ---------- Search and list ---------- */

function search() {
  const t = terms();
  hits = t.length ? order.filter(f => t.every(w => f.text.includes(w))) : null;
  current = -1;
  const set = new Set(hits);
  $('.search').classList.toggle('active', !!hits);
  $('#count').textContent = hits ? `${hits.length} of ${F.length}` : '';
  for (const f of F) {
    f.el.className = 'card' + (hits ? set.has(f) ? ' hit' : ' off' : '');
    f.el.children[1].innerHTML = highlight(f.title);
  }
  counts();
  if (!$('#list').hidden) list();
  if (!$('#menu').hidden) menu();
}

function nextHit(step) {
  if (!hits?.length) return;
  hits[current]?.el.classList.remove('current');
  current = current < 0 ? (step > 0 ? 0 : hits.length - 1) : (current + step + hits.length) % hits.length;
  const f = hits[current];
  f.el.classList.add('current');
  $('#count').textContent = `${current + 1} of ${hits.length}`;
  fly(fitBox(cardBox(f), small() ? .95 : 1.25), 700);
}

const row = f => `<button class="row" data-key="${f.key}"><img loading="lazy" width="${f.width}" height="${f.height}" src="${f.medium}" alt=""><span><b>${highlight(f.title)}</b><i>${highlight(f.authors.join(', '))}</i><p>${highlight(f.caption)}</p></span></button>`;

function list() {
  const set = hits && new Set(hits);
  let html = '';
  for (const a of areas) {
    const sessions = a.sessions.map(s => [s, s.figures.filter(f => !set || set.has(f))]).filter(([, figures]) => figures.length);
    if (!sessions.length) continue;
    html += `<h2>${esc(a.name)}</h2>` + sessions.map(([s, figures]) => `<h3>${highlight(s.name)}</h3>${figures.map(row).join('')}`).join('');
  }
  $('#list').innerHTML = html || '<p class="empty">No figures match this search.</p>';
}

function setList(on) {
  $('#list').hidden = !on;
  $('#map').hidden = $('#zoom').hidden = on;
  closeMenu();
  $('#view').textContent = on ? 'Canvas' : 'List';
  $('#view').setAttribute('aria-pressed', on);
  if (on) list();
}

/* ---------- Session menu ---------- */

/** Every official session by year. While searching, only sessions with matches, counting the matches. */
function menu() {
  const set = hits && new Set(hits), columns = [];
  for (const a of areas) {
    const column = make('section', '', `<h2>${esc(a.name)}</h2>`);
    for (const s of a.sessions) {
      const n = set ? s.figures.filter(f => set.has(f)).length : s.figures.length;
      if (!n) continue;
      const b = make('button', '', `<b>${highlight(s.name)}</b><span>${n}</span>`);
      b.onclick = () => { closeMenu(); go(a, s); };
      column.append(b);
    }
    if (column.children.length > 1) columns.push(column);
  }
  $('#menu').replaceChildren(...columns);
  if (!columns.length) $('#menu').innerHTML = '<p>No figures match this search.</p>';
}

function closeMenu() {
  $('#menu').hidden = true;
  $('#sessions').setAttribute('aria-expanded', false);
}

function go(a, s) {
  if ($('#list').hidden) return fly(fitBox(s, 1), 650);
  const year = [...document.querySelectorAll('#list h2')].find(h => h.textContent === a.name);
  let h = year;
  while (h && !(h.tagName === 'H3' && h.textContent === s.name)) h = h.nextElementSibling;
  h?.scrollIntoView();
}

/* ---------- Figure dialog ---------- */

const byKey = key => F.find(f => f.key === key);

function show(f) {
  open = order.indexOf(f);
  const img = $('#f-img');
  img.style.background = `center / contain no-repeat url("${f.medium}")`; // visible until the large image arrives
  img.width = f.width;
  img.height = f.height;
  img.src = `${f.image}?v=${f.v}`;
  img.alt = f.caption;
  $('#f-title').innerHTML = highlight(f.title);
  $('#f-authors').innerHTML = highlight(f.authors.join(', '));
  $('#f-caption').innerHTML = highlight(f.caption);
  $('#f-where').innerHTML = `<b>${f.where}</b><span>${highlight(f.session)}</span>`;
  $('#f-link').href = 'https://doi.org/' + f.doi;
  $('#f-rights').innerHTML = f.license
    ? `Licensed under <a href="${f.license_url}" target="_blank" rel="noreferrer">${f.license}</a> by the authors.`
    : 'No open license. Ask the rights holder before you reuse this figure.';
  const alike = f.similar.map(id => F.find(o => o.id === id));
  $('#similar').hidden = !alike.length;
  $('#similar > div').replaceChildren(...alike.map(o => {
    const b = make('button', '', `<img src="${o.medium}" alt=""><span>${esc(o.title)}</span>`);
    b.onclick = () => show(o);
    return b;
  }));
  if (!$('#figure').open) $('#figure').showModal();
  $('#figure').focus();
  $('#figure').scrollTop = 0;
  history.replaceState(null, '', '#' + f.key);
}

/** Steps through search results when there are any, otherwise through the canvas order. */
function step(d) {
  const f = order[open], pool = hits?.includes(f) ? hits : order;
  show(pool[(pool.indexOf(f) + d + pool.length) % pool.length]);
}

$('#figure').onclose = () => {
  history.replaceState(null, '', location.pathname + location.search);
  if ($('#list').hidden) reveal(order[open]);
};
for (const d of document.querySelectorAll('dialog')) d.onclick = e => { if (e.target === d) d.close(); };
$('#prev').onclick = () => step(-1);
$('#next').onclick = () => step(1);
$('#close').onclick = () => $('#figure').close();
$('#about-open').onclick = () => $('#about').showModal();
$('#about-close').onclick = () => $('#about').close();
const years = F.map(f => f.year);
$('#about-count').textContent = `Teaser figures from UIST ${Math.min(...years)}–${Math.max(...years)}. A teaser is a full-width Figure 1 on the first page; ${F.length} of the ${PAPERS} papers have one.`;
$('#about-contact').innerHTML = `To have a figure removed, write to <a href="mailto:${esc(CONTACT)}">${esc(CONTACT)}</a>. We take it down within 72 hours.`;
$('#about-repo').href = REPO;

/* ---------- Controls ---------- */

$('#sessions').onclick = () => {
  if (!$('#menu').hidden) return closeMenu();
  menu();
  $('#menu').hidden = false;
  $('#menu').scrollTop = 0;
  $('#sessions').setAttribute('aria-expanded', true);
};
$('#list').onclick = e => { closeMenu(); const b = e.target.closest('.row'); if (b) show(byKey(b.dataset.key)); };
$('#view').onclick = () => setList($('#list').hidden);
$('#zoom-in').onclick = () => fly(zoomAt(1.35), 220);
$('#zoom-out').onclick = () => fly(zoomAt(1 / 1.35), 220);
$('#zoom-reset').onclick = () => fly(zoomAt(1 / view.z), 260);
$('#fit').onclick = () => fly(fitBox(bounds, 1));
$('#q').oninput = search;
$('#q').onkeydown = e => {
  if (e.key === 'Escape') { e.target.value = ''; search(); e.target.blur(); }
  if (e.key === 'Enter' && !e.isComposing && $('#list').hidden) nextHit(e.shiftKey ? -1 : 1);
};
addEventListener('keydown', e => {
  if ($('#figure').open) {
    if (e.key === 'ArrowRight') step(1);
    if (e.key === 'ArrowLeft') step(-1);
  } else if (e.key === 'Escape' && !$('#menu').hidden) {
    closeMenu();
    $('#sessions').focus();
  } else if (e.key === '/' && document.activeElement !== $('#q') && !$('#about').open) {
    e.preventDefault();
    $('#q').focus();
  }
});

const map = $('#map'), pointers = new Map();
let pinch = null;
map.addEventListener('wheel', e => {
  e.preventDefault();
  cancelAnimationFrame(frame);
  const line = e.deltaMode === 1 ? 16 : 1, dx = e.deltaX * line, dy = e.deltaY * line;
  if (e.ctrlKey || e.metaKey) view = zoomAt(Math.exp(-dy * .01), e.clientX, e.clientY);
  else if (e.shiftKey && !dx) view = { ...view, x: view.x - dy };
  else view = { ...view, x: view.x - dx, y: view.y - dy };
  draw();
}, { passive: false });
map.addEventListener('pointerdown', e => {
  if (e.button) return;
  cancelAnimationFrame(frame);
  closeMenu();
  pointers.set(e.pointerId, e);
  if (pointers.size === 1) moved = false;
  pinch = null;
});
addEventListener('pointermove', e => {
  const last = pointers.get(e.pointerId);
  if (!last) return;
  if (pointers.size === 1) {
    const dx = e.clientX - last.clientX, dy = e.clientY - last.clientY;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    moved = true;
    map.classList.add('dragging');
    view = { ...view, x: view.x + dx, y: view.y + dy };
    pointers.set(e.pointerId, e);
  } else {
    moved = true;
    pointers.set(e.pointerId, e);
    const [a, b] = [...pointers.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const x = (a.clientX + b.clientX) / 2, y = (a.clientY + b.clientY) / 2;
    if (pinch) {
      view = { ...view, x: view.x + x - pinch.x, y: view.y + y - pinch.y };
      view = zoomAt(d / pinch.d, x, y);
    }
    pinch = { d, x, y };
  }
  draw();
});
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, e => {
  if (!pointers.delete(e.pointerId)) return;
  pinch = null;
  if (pointers.size) return;
  map.classList.remove('dragging');
  setTimeout(() => { moved = false; }); // after the click that follows a drag
});
map.addEventListener('dragstart', e => e.preventDefault());
map.addEventListener('scroll', () => map.scrollTo(0, 0)); // focus can scroll even an overflow:hidden box
map.addEventListener('focusin', e => {
  const f = e.target.matches('.card:focus-visible') && F.find(f => f.el === e.target);
  if (f) reveal(f);
});

let wasSmall = small();
addEventListener('resize', () => {
  if (small() === wasSmall) return draw();
  wasSmall = small();
  closeMenu();
  place();
  view = home();
  draw();
});

place();
fly(home(), 0);
search();
const linked = byKey(location.hash.slice(1));
if (linked) { fly(fitBox(cardBox(linked), .8), 0); show(linked); }
addEventListener('hashchange', () => { const f = byKey(location.hash.slice(1)); if (f) show(f); });
