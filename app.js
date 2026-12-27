'use strict';
const $ = s => document.querySelector(s);
const { papers: PAPERS, contact: CONTACT, repository: REPO, atlases, previews, editions, version } = window.GALLERY_MAP;
const CARD = 300, GAP = 16, CLUSTER = 3 * CARD + 2 * GAP;
const YEAR_HEAD = 130, SESSION_HEAD = 64, SESSION_GAP = 90, PAD = 70, YEAR_GAP = 160;
const FAR = .24;
const F = [], byId = new Map(), bySuffix = new Map(), groups = [];
const map = $('#map'), world = $('#world'), labels = $('#labels'), listPanel = $('#list'), query = $('#q');
const params = new URLSearchParams(location.search);
const venueButtons = [...document.querySelectorAll('[data-venue]')];
const initialVenue = (params.get('venue') || '').toUpperCase();
let venue = venueButtons.some(b => b.dataset.venue === initialVenue) ? initialVenue : '';
let view = { x: 0, y: 0, z: 1 }, areas = [], bounds, order = F;
let hits = null, matches = null, current = -1, active = null, frame = 0, moved = false;
let highlightPattern, queryVersion = 0;
const small = () => innerWidth <= 900;
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const terms = () => query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
const make = (tag, cls, html = '') => Object.assign(document.createElement(tag), { className: cls, innerHTML: html });

function highlight(text) {
  if (!highlightPattern) return esc(text);
  return text.split(highlightPattern).map((part, i) => i % 2 ? `<mark>${esc(part)}</mark>` : esc(part)).join('');
}

// Map geometry and visible labels fit in a small index. Article text is loaded
// on intent with a classic script, so a locally opened file works offline too.
for (const [slug, [names, rows]] of Object.entries(editions)) {
  const venue = slug.slice(0, -4).toUpperCase(), year = Number(slug.slice(-4)), where = `${venue} ${year}`;
  const sessions = names.map(name => ({ name, figures: [] }));
  for (const [key, i, v, imgH, x, y, h, title, author] of rows) {
    const id = slug + '-' + key;
    const f = { id, key, v, imgH, H: imgH + 77, tile: [x, y, 96, h], title, author, where,
                session: names[i], venue, year, slug, index: F.length };
    sessions[i].figures.push(f);
    F.push(f);
    byId.set(id, f);
    bySuffix.set(key, f);
  }
  groups.push({ name: where, slug, venue, year, sessions, figures: sessions.flatMap(s => s.figures) });
}

let ready = false, loading = false, pending = null;
function loadData(action) {
  if (ready) { action?.(); return; }
  if (action) pending = action;
  if (loading) return;
  loading = true;
  const script = document.createElement('script');
  const retry = $('#retry');
  retry.hidden = true;
  document.body.setAttribute('aria-busy', 'true');
  function finish() {
    loading = false;
    document.body.removeAttribute('aria-busy');
    script.remove();
  }
  script.onerror = () => {
    finish();
    retry.hidden = false;
    if (terms().length) $('#count').textContent = 'Unavailable';
  };
  script.onload = () => {
    const data = window.GALLERY_DETAILS;
    delete window.GALLERY_DETAILS;
    if (data?.version !== version || data.rows?.length !== F.length) {
      script.onerror();
      return;
    }
    for (let i = 0; i < F.length; i++) {
      const f = F[i], row = data.rows[i];
      const [authors, caption, doi, width, height, licenseId, versionUrl, similar, image] = row;
      Object.assign(f, { authors, caption, doi, width, height, image, version_url: versionUrl });
      [f.license, f.license_url, f.license_source] = data.rights[licenseId];
      f.similar = similar.map(j => F[j].id);
      f.text = [f.title, f.authors.join(' '), f.caption, f.where, f.session, f.doi, f.id].join(' ').toLowerCase();
    }
    ready = true;
    finish();
    const next = pending;
    pending = null;
    if (terms().length) search();
    next?.();
  };
  script.src = 'details.js?v=' + version;
  document.head.append(script);
}
$('#retry').onclick = () => loadData();
query.addEventListener('pointerdown', () => loadData());
query.addEventListener('focus', () => loadData());
$('#view').addEventListener('pointerdown', () => loadData());

const shortest = heights => heights.indexOf(Math.min(...heights));
function label(cls, text, onclick) {
  const el = make('button', cls, text);
  el.onclick = () => { if (!moved) onclick(); };
  labels.append(el);
  return el;
}

const mounted = new Set(), visibleLabels = new Set();
function removeCard(f) {
  f.el.remove();
  f.el = null;
  mounted.delete(f);
}

// A layout is recomputed only on a venue change or a mobile breakpoint.
function place() {
  const selected = groups.filter(g => !venue || g.venue === venue);
  const columns = new Map(), compact = small();
  if (compact) for (const a of groups) {
    // Mobile uses a single long column. Never allocate a full-height bitmap.
    if (a.board) { a.zone.replaceChildren(); a.board = null; }
  }
  for (const g of selected) {
    const key = compact ? 0 : g.year;
    const inner = compact ? 1 : Math.max(4, Math.round(Math.sqrt(g.sessions.length / 3.5)));
    columns.set(key, { inner: Math.max(inner, columns.get(key)?.inner || 0), y: 0 });
  }
  let left = 0;
  for (const col of columns.values()) {
    col.x = left;
    col.width = PAD * 2 + col.inner * CLUSTER + (col.inner - 1) * SESSION_GAP;
    left += col.width + YEAR_GAP;
  }
  for (const f of mounted) removeCard(f);
  for (const s of visibleLabels) s.label = null;
  visibleLabels.clear();
  labels.replaceChildren();
  world.replaceChildren();
  areas = [];
  for (const a of selected) {
    const col = columns.get(compact ? 0 : a.year);
    const { x, y, width, inner } = col;
    if (a.inner !== inner || a.x !== x || a.y !== y) {
      Object.assign(a, { x, y, w: width, inner });
      const colY = Array(inner).fill(y + PAD + YEAR_HEAD);
      for (const s of a.sessions) {
        const c = shortest(colY);
        s.x = x + PAD + c * (CLUSTER + SESSION_GAP);
        s.y = colY[c];
        s.w = CLUSTER;
        const cardY = Array(3).fill(s.y + SESSION_HEAD);
        for (const f of s.figures) {
          const k = shortest(cardY);
          f.x = s.x + k * (CARD + GAP);
          f.y = cardY[k];
          cardY[k] += f.H + GAP;
        }
        const bottom = Math.max(...cardY) - GAP;
        s.h = bottom - s.y;
        colY[c] = bottom + SESSION_GAP;
      }
      a.h = Math.max(...colY) - SESSION_GAP + PAD - y;
    }
    col.y = y + a.h + (compact ? YEAR_GAP : 680);
    const text = esc(a.name) + '<span></span>';
    a.pill = label('pill', text, () => fly(fitArea(a), 650));
    a.title = label('year', text, () => fly(fitArea(a), 650));
    if (!a.zone) {
      a.zone = make('div', 'zone');
      a.zone.onclick = e => {
        if (moved) return;
        const x = (e.clientX - view.x) / view.z, y = (e.clientY - view.y) / view.z;
        const f = a.figures.find(f => f.x <= x && x < f.x + CARD && f.y <= y && y < f.y + f.H);
        if (f) show(f);
      };
    }
    a.zone.style.cssText = `left:${x}px;top:${y}px;width:${width}px;height:${a.h}px`;
    world.append(a.zone);
    areas.push(a);
  }
  order = areas.flatMap(a => a.figures);
  const right = Math.max(...areas.map(a => a.x + a.w)), bottom = Math.max(...areas.map(a => a.y + a.h));
  bounds = { x: 0, y: -60, w: right, h: bottom + 60 };
}

function counts() {
  for (const a of areas) {
    let n = 0;
    for (const s of a.sessions) {
      s.count = matches ? s.figures.reduce((k, f) => k + matches.has(f), 0) : s.figures.length;
      n += s.count;
      if (s.label) s.label.classList.toggle('none', !s.count);
    }
    a.count = n;
    for (const el of [a.pill, a.title]) {
      el.lastElementChild.textContent = n;
      el.classList.toggle('none', !n);
    }
  }
}

/* ---------- Map rendering ---------- */

// A distant view is a handful of cached canvas layers, not thousands of
// transformed buttons. Panning moves the layers without redrawing the photos.
const sprites = new Map();
function sprite(info) {
  if (!sprites.has(info.path)) {
    const image = new Image();
    image.onload = image.onerror = requestDraw;
    image.src = info.path + '?v=' + info.v;
    sprites.set(info.path, image);
  }
  const img = sprites.get(info.path);
  return img.complete ? img : null;
}

function paintBoard(a, img, pixels) {
  // Keep layers bounded even if a future conference is much taller.
  const scale = Math.min(pixels / (CARD - 14), FAR, 4096 / Math.max(a.w, a.h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(a.w * scale);
  canvas.height = Math.ceil(a.h * scale);
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#f6f8fa';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const { width, height } = atlases[a.slug];
  const sx = img.naturalWidth / width, sy = img.naturalHeight / height;
  ctx.scale(canvas.width / a.w, canvas.height / a.h);
  ctx.translate(-a.x, -a.y);
  ctx.fillStyle = '#fff';
  for (const f of a.figures) ctx.fillRect(f.x, f.y, CARD, f.H);
  for (const f of a.figures) {
    const [x, y, w, h] = f.tile;
    ctx.drawImage(img, x * sx, y * sy, w * sx, h * sy, f.x + 7, f.y + 7, CARD - 14, f.imgH);
  }
  // Show the real title in the intermediate zoom range.
  if (pixels === 96) {
    ctx.fillStyle = '#40454d';
    ctx.font = '600 13px system-ui';
    for (const f of a.figures) {
      const words = f.title.match(/.{1,37}(?:\s|$)|\S+/g) || [];
      for (let i = 0; i < Math.min(2, words.length); i++)
        ctx.fillText(words[i], f.x + 10, f.y + f.imgH + 29 + 17 * i, 278);
    }
  }
  a.zone.replaceChildren(canvas);
  a.board = { canvas, pixels, inner: a.inner, version: 0 };
}

// The overlay can change with a query while the thumbnail layer stays intact.
function shade(a) {
  const b = a.board, key = matches ? queryVersion : 0;
  if (b.version === key) return;
  b.version = key;
  if (!matches) {
    b.mask?.remove();
    b.mask = null;
    return;
  }
  if (!b.mask) {
    const mask = document.createElement('canvas');
    mask.width = b.canvas.width;
    mask.height = b.canvas.height;
    a.zone.append(mask);
    b.mask = mask;
  }
  const ctx = b.mask.getContext('2d'), sx = b.mask.width / a.w, sy = b.mask.height / a.h;
  ctx.clearRect(0, 0, b.mask.width, b.mask.height);
  ctx.fillStyle = 'rgba(246,248,251,.91)';
  ctx.fillRect(0, 0, b.mask.width, b.mask.height);
  ctx.strokeStyle = '#2559d6';
  for (const f of a.figures) {
    if (!matches.has(f)) continue;
    const x = (f.x - a.x) * sx, y = (f.y - a.y) * sy;
    ctx.clearRect(x, y, CARD * sx, f.H * sy);
    ctx.strokeRect(x, y, CARD * sx, f.H * sy);
  }
}

function overview(a, z) {
  const target = (CARD - 14) * z * devicePixelRatio;
  let pixels = target <= 28 ? 24 : target <= 37 ? 32 : 96;
  let img = sprite((previews[pixels] || atlases)[a.slug]);
  if (img && !img.naturalWidth) {
    pixels = pixels === 96 ? 24 : 96;
    img = sprite((previews[pixels] || atlases)[a.slug]);
  }
  if (img?.naturalWidth && (a.board?.pixels !== pixels || a.board.inner !== a.inner)) {
    paintBoard(a, img, pixels);
  }
  if (a.board) shade(a);
}

const thumb = (f, size) => `thumbs/${size}/${f.id}.webp?v=${f.v}`;
function updateCard(f) {
  const hit = matches?.has(f);
  const isCurrent = hits?.[current] === f;
  const cls = 'card' + (matches ? hit ? ' hit' : ' off' : '') + (isCurrent ? ' current' : '');
  if (cls !== f.el.className) f.el.className = cls;
  if (f.cardVersion !== queryVersion) {
    const title = f.el.children[1];
    if (hit) title.innerHTML = highlight(f.title);
    else title.textContent = f.title;
    f.cardVersion = queryVersion;
  }
}

function mountCard(f) {
  if (f.el) return;
  const atlas = atlases[f.slug], [x, y, w, h] = f.tile, sx = (CARD - 14) / w, sy = f.imgH / h;
  const b = f.el = make('button', 'card', '<span class="preview"></span><b></b><i></i>');
  b.dataset.key = f.key;
  b.lastChild.textContent = f.author + ' · ' + f.where;
  b.firstChild.style.cssText = `height:${f.imgH}px;background-image:url("${atlas.path}?v=${atlas.v}");` +
    `background-position:${-x * sx}px ${-y * sy}px;background-size:${atlas.width * sx}px ${atlas.height * sy}px`;
  b.style.cssText = `width:${CARD}px;left:${f.x}px;top:${f.y}px;--tilt:${((f.index * 37 % 17) / 8 - 1) * .7}deg`;
  b.onclick = () => { if (!moved) show(f); };
  f.level = 0;
  f.cardVersion = -1;
  updateCard(f);
  world.append(b);
  mounted.add(f);
}

function sharpen() {
  const { x, y, z } = view, pixels = (CARD - 14) * z * devicePixelRatio;
  if (pixels <= 96 || !listPanel.hidden) return;
  const level = pixels <= 200 ? 1 : 2;
  for (const f of mounted) {
    if (f.level >= level || x + (f.x + CARD) * z < 0 || x + f.x * z > innerWidth ||
        y + (f.y + f.H) * z < 0 || y + f.y * z > innerHeight) continue;
    const img = new Image(), card = f.el;
    f.level = level;
    img.alt = '';
    img.decoding = 'async';
    img.onload = () => { if (f.el === card && f.level === level) card.firstChild.replaceChildren(img); };
    img.onerror = () => { if (f.el === card && f.level === level) f.level = 0; };
    img.src = thumb(f, level === 1 ? 's' : 't');
  }
}

let scheduled = 0, generation = 0;
function requestDraw() {
  if (!scheduled) scheduled = requestAnimationFrame(draw);
}

function draw() {
  if (scheduled) cancelAnimationFrame(scheduled);
  scheduled = 0;
  if (!listPanel.hidden) return;
  const { x, y, z } = view, X = n => x + n * z, Y = n => y + n * z;
  const far = z < FAR, boards = far && !small(), margin = 105;
  const left = (-margin - x) / z, right = (innerWidth + margin - x) / z;
  const top = (-margin - y) / z, bottom = (innerHeight + margin - y) / z;
  const zoomText = Math.round(z * 100) + '%';
  if ($('#zoom-reset').textContent !== zoomText) $('#zoom-reset').textContent = zoomText;
  world.style.transform = `translate(${x}px,${y}px) scale(${z})`;
  world.classList.toggle('overview', boards);
  generation++;
  for (const a of areas) {
    const on = a.x + a.w > left && a.x < right && a.y + a.h > top && a.y < bottom;
    a.pill.hidden = !on || !far;
    a.title.hidden = !on || far;
    if (!on) continue;
    if (far) {
      const scale = Math.min(1, a.w * z / 140, z * 32);
      a.pill.style.transform = `translate(${X(a.x + a.w / 2)}px,${Y(a.y) - 6}px) translate(-50%,-50%) scale(${scale})`;
    } else {
      a.title.style.transform = `translate(${X(a.x + PAD) + 3}px,${Y(a.y + PAD + YEAR_HEAD / 2) - 22}px)`;
    }
    if (boards) {
      overview(a, z);
      continue;
    }
    for (const s of a.sessions) {
      if (s.x + s.w < left || s.x > right || s.y + s.h < top || s.y > bottom) continue;
      if (!far && s.y + SESSION_HEAD >= top) {
        if (!s.label) {
          s.label = label('session', `<b>${esc(s.name)}</b>`, () => fly(fitBox(s, 1), 650));
          s.label.title = s.name;
          s.label.classList.toggle('none', !s.count);
          visibleLabels.add(s);
        }
        s.generation = generation;
        s.label.style.transform = `translate(${X(s.x) + 3}px,${Y(s.y + SESSION_HEAD) - 25}px)`;
        s.label.style.maxWidth = s.w * z - 6 + 'px';
      }
      for (const f of s.figures) {
        if (f.x + CARD < left || f.x > right || f.y + f.H < top || f.y > bottom) continue;
        f.generation = generation;
        mountCard(f);
      }
    }
  }
  for (const f of mounted) if (f.generation !== generation) removeCard(f);
  for (const s of visibleLabels) if (s.generation !== generation) {
    s.label.remove();
    s.label = null;
    visibleLabels.delete(s);
  }
  clearTimeout(draw.timer);
  if (mounted.size) draw.timer = setTimeout(sharpen, 90);
}

const free = () => small() ? { t: 122, b: innerHeight - 64, l: 10, r: innerWidth - 10 } : { t: 92, b: innerHeight - 76, l: 24, r: innerWidth - 24 };

/** Camera that centres a box in the area not covered by controls. */
function fitBox(box, max) {
  const a = free(), z = Math.min(Math.max(1, a.r - a.l) / box.w, Math.max(1, a.b - a.t) / box.h, max);
  return { z, x: (a.l + a.r - (2 * box.x + box.w) * z) / 2, y: (a.t + a.b - (2 * box.y + box.h) * z) / 2 };
}
function fitArea(area) {
  const whole = fitBox(area, .8);
  if (whole.z >= .26) return whole;
  const a = free(), z = Math.max(.26, Math.min(.8, (a.r - a.l) / area.w)); // too tall: fill the width, start at the top
  return { z, x: a.l + Math.max(0, (a.r - a.l - area.w * z) / 2) - area.x * z, y: a.t - area.y * z };
}
const cardBox = f => ({ x: f.x, y: f.y, w: CARD, h: f.H });
const home = () => small() ? fitArea(areas[0]) : fitBox(bounds, 1);

function zoomAt(factor, x = innerWidth / 2, y = innerHeight / 2) {
  const z = Math.max(small() ? .12 : Math.min(.05, home().z), Math.min(3, view.z * factor)), k = z / view.z;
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


/* ---------- Search ---------- */

function search() {
  const t = terms();
  queryVersion++;
  current = -1;
  const placeholder = small() ? 'Search' : `Search ${order.length.toLocaleString('en-US')} figures`;
  if (query.placeholder !== placeholder) query.placeholder = placeholder;
  if (t.length && !ready) {
    $('#count').textContent = 'Loading…';
    loadData();
    counts();
    return;
  }
  highlightPattern = t.length ? new RegExp('(' + t.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi') : null;
  hits = t.length ? order.filter(f => t.every(w => w === 'chi' || w === 'uist'
    ? f.venue.toLowerCase() === w : f.text.includes(w))) : null;
  matches = hits ? new Set(hits) : null;
  $('.search').classList.toggle('active', !!hits);
  $('#count').textContent = hits ? `${hits.length} of ${order.length}` : '';
  counts();
  if (!listPanel.hidden) list();
  else {
    for (const f of mounted) updateCard(f);
    if (world.classList.contains('overview')) {
      for (const a of areas) if (a.board) shade(a);
    }
  }
  if (!$('#menu').hidden) menu();
}

function nextHit(step) {
  if (!ready && terms().length) { loadData(() => nextHit(step)); return; }
  if (!hits?.length) return;
  const previous = hits[current];
  current = current < 0 ? (step > 0 ? 0 : hits.length - 1) : (current + step + hits.length) % hits.length;
  const f = hits[current];
  if (previous?.el) updateCard(previous);
  if (f.el) updateCard(f);
  $('#count').textContent = `${current + 1} of ${hits.length}`;
  fly(fitBox(cardBox(f), small() ? .95 : 1.25), 700);
}

/* ---------- Windowed list ---------- */

// Heights are estimates until the corresponding rows are on screen. Measuring
// visible rows keeps long titles and author lists intact at any display width.
const entries = [], rendered = new Map();
const stream = $('#stream');
let listHeight = 0, firstRow = -1, lastRow = -1;
function list() {
  observer.disconnect();
  stream.replaceChildren();
  rendered.clear();
  firstRow = lastRow = -1;
  entries.length = 0;
  listHeight = 0;
  const compact = small();
  function add(kind, item, height) {
    entries.push({ kind, item, height, top: listHeight });
    listHeight += height;
  }
  for (const a of areas) {
    if (!a.count) continue;
    add('h2', a, 62);
    for (const s of a.sessions) {
      if (!s.count) continue;
      s.listIndex = entries.length;
      add('h3', s, 46);
      for (const f of s.figures) if (!matches || matches.has(f)) {
        f.listIndex = entries.length;
        add('button', f, compact ? 280 : 168);
      }
    }
  }
  listPanel.scrollTop = 0;
  stream.style.height = entries.length ? listHeight + 'px' : '';
  if (!entries.length) stream.append(make('p', 'empty', 'No figures match this search.'));
  else renderList();
}

function indexAt(y) {
  let lo = 0, hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (entries[mid].top + entries[mid].height <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function makeRow(i) {
  const { kind, item: f } = entries[i];
  let el;
  if (kind === 'button') {
    el = make('button', 'row', `<img decoding="async" width="${f.width}" height="${f.height}" src="${thumb(f, 't')}" alt=""><span><b>${highlight(f.title)}</b><i>${highlight(f.authors.join(', '))}</i><p>${highlight(f.caption)}</p></span>`);
    el.dataset.key = f.key;
  } else el = make(kind, '', kind === 'h2' ? esc(f.name) : highlight(f.name));
  el.dataset.index = i;
  return el;
}

function renderList() {
  if (listPanel.hidden || !entries.length) return;
  const offset = listPanel.scrollTop, margin = 440;
  const first = Math.max(0, indexAt(offset - margin) - 1);
  const last = Math.min(entries.length, indexAt(offset + innerHeight + margin) + 1);
  if (first === firstRow && last === lastRow) return;
  firstRow = first;
  lastRow = last;
  for (const [i, el] of rendered) if (i < first || i >= last) {
    observer.unobserve(el);
    rendered.delete(i);
    el.remove();
  }
  let next = null;
  for (let i = last - 1; i >= first; i--) {
    let el = rendered.get(i);
    if (!el) {
      el = makeRow(i);
      el.style.top = entries[i].top + 'px';
      stream.insertBefore(el, next);
      observer.observe(el);
      rendered.set(i, el);
    }
    next = el;
  }
}

const observer = new ResizeObserver(changes => {
  if (listPanel.hidden || !entries.length) return;
  const anchor = Math.min(indexAt(listPanel.scrollTop), entries.length - 1);
  const oldTop = entries[anchor].top;
  let start = entries.length;
  for (const change of changes) {
    const i = +change.target.dataset.index;
    if (change.target !== rendered.get(i)) continue;
    const height = Math.ceil(change.borderBoxSize?.[0]?.blockSize || change.target.offsetHeight) +
                   (entries[i].kind === 'button' ? 10 : 0);
    if (height !== entries[i].height) {
      entries[i].height = height;
      start = Math.min(start, i);
    }
  }
  if (start === entries.length) return;
  listHeight = entries[start].top;
  for (let i = start; i < entries.length; i++) {
    entries[i].top = listHeight;
    listHeight += entries[i].height;
  }
  for (const [i, el] of rendered) el.style.top = entries[i].top + 'px';
  stream.style.height = listHeight + 'px';
  listPanel.scrollTop += entries[anchor].top - oldTop;
  renderList();
});

listPanel.addEventListener('scroll', renderList, { passive: true });
listPanel.addEventListener('keydown', e => {
  const b = e.target.closest('.row');
  if (!b || !['ArrowDown', 'ArrowUp', 'Tab'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
  const step = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1;
  let i = +b.dataset.index + step;
  while (entries[i] && entries[i].kind !== 'button') i += step;
  if (!entries[i]) return;
  e.preventDefault();
  if (!rendered.has(i)) scrollToEntry(i);
  rendered.get(i)?.focus();
});

function scrollToEntry(i) {
  listPanel.scrollTop = entries[i].top;
  renderList();
}

function setList(on) {
  if (on && !ready) { loadData(() => setList(true)); return; }
  listPanel.hidden = !on;
  map.hidden = $('#zoom').hidden = on;
  closeMenu();
  $('#view').textContent = on ? 'Canvas' : 'List';
  $('#view').setAttribute('aria-pressed', on);
  if (on) list();
  else {
    for (const f of mounted) updateCard(f);
    draw();
  }
}

/* ---------- Session menu ---------- */

let menuYear;
function menu() {
  const editions = areas.filter(a => a.count).map(area => ({
    area, sessions: area.sessions.filter(s => s.count).map(s => ({ s, n: s.count }))
  }));
  const panel = $('#menu');
  if (!editions.length) {
    panel.innerHTML = '<p>No figures match this search.</p>';
    return;
  }
  const tabs = make('div', 'editions'), entries = make('div', 'entries');
  const select = item => {
    menuYear = item.area.name;
    for (const b of tabs.children) b.setAttribute('aria-pressed', b.textContent === menuYear);
    entries.replaceChildren(...item.sessions.map(({s, n}) => {
      const b = make('button', '', `<b>${highlight(s.name)}</b><span>${n}</span>`);
      b.onclick = () => { closeMenu(); go(item.area, s); };
      return b;
    }));
    panel.scrollTop = 0;
  };
  for (const item of editions) {
    const button = make('button', '', esc(item.area.name));
    button.onclick = () => select(item);
    tabs.append(button);
  }
  panel.replaceChildren(tabs, entries);
  select(editions.find(item => item.area.name === menuYear) || editions[0]);
}

function closeMenu() {
  const panel = $('#menu');
  if (panel.hidden) return;
  panel.hidden = true;
  panel.replaceChildren();
  $('#sessions').setAttribute('aria-expanded', false);
}

function go(a, s) {
  if (listPanel.hidden) fly(fitBox(s, 1), 650);
  else scrollToEntry(s.listIndex);
}


/* ---------- Figure dialog ---------- */

const byKey = key => bySuffix.get(key) || byId.get(key);

function show(f) {
  if (!ready) { loadData(() => show(f)); return; }
  active = f;
  const img = $('#f-img');
  img.style.background = `center / contain no-repeat url("${thumb(f, 't')}")`; // visible until the large image arrives
  img.width = f.width;
  img.height = f.height;
  img.src = `${f.image}?v=${f.v}`;
  img.alt = f.caption;
  $('#f-title').innerHTML = highlight(f.title);
  $('#f-authors').innerHTML = highlight(f.authors.join(', '));
  $('#f-caption').innerHTML = highlight(f.caption);
  $('#f-where').innerHTML = `<b>${f.where}</b><span>${highlight(f.session)}</span>`;
  $('#f-link').href = 'https://doi.org/' + f.doi;
  const version = $('#f-version');
  version.hidden = !f.version_url;
  if (f.version_url) version.href = f.version_url;
  else version.removeAttribute('href');
  const source = {paper: 'Paper', repository: 'Repository', arxiv: 'arXiv'}[f.license_source];
  $('#f-rights').innerHTML = f.license
    ? `${source} · <a href="${esc(f.license_url)}" target="_blank" rel="noreferrer">${esc(f.license)}</a>${f.license === 'CC BY' ? ' (version unspecified)' : ''}`
    : 'No verified open license. Ask the rights holder before reuse.';
  const alike = f.similar.map(id => byId.get(id));
  $('#similar').hidden = !alike.length;
  $('#similar > div').replaceChildren(...alike.map(o => {
    const b = make('button', '', `<img src="${thumb(o, 't')}" alt=""><span>${esc(o.title)}</span>`);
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
  const f = active, pool = hits?.includes(f) ? hits : order.includes(f) ? order : F;
  show(pool[(pool.indexOf(f) + d + pool.length) % pool.length]);
}

$('#figure').onclose = () => {
  history.replaceState(null, '', location.pathname + location.search);
  if ($('#list').hidden && order.includes(active)) reveal(active);
};
for (const d of document.querySelectorAll('dialog')) d.onclick = e => { if (e.target === d) d.close(); };
$('#prev').onclick = () => step(-1);
$('#next').onclick = () => step(1);
$('#close').onclick = () => $('#figure').close();
$('#about-open').onclick = () => $('#about').showModal();
$('#about-close').onclick = () => $('#about').close();
const years = F.map(f => f.year);
const venues = [...new Set(F.map(f => f.venue))].join(' and ');
$('#about-count').textContent = `${venues} ${Math.min(...years)}–${Math.max(...years)} · ${F.length.toLocaleString('en-US')} of ${PAPERS.toLocaleString('en-US')} papers have a full-width Figure 1 on the first page.`;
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
query.oninput = () => {
  pending = null;
  search();
};
function setVenue(name) {
  if (name === venue) return;
  pending = null;
  venue = name;
  if (venue) params.set('venue', venue);
  else params.delete('venue');
  const suffix = params.toString();
  history.replaceState(null, '', location.pathname + (suffix ? '?' + suffix : ''));
  closeMenu();
  menuYear = null;
  refresh();
}
for (const button of venueButtons) button.onclick = () => setVenue(button.dataset.venue);
$('#q').onkeydown = e => {
  if (e.key === 'Escape') { pending = null; e.target.value = ''; search(); e.target.blur(); }
  if (e.key === 'Enter' && !e.isComposing && listPanel.hidden) nextHit(e.shiftKey ? -1 : 1);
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

const pointers = new Map();
let pinch = null;
map.addEventListener('wheel', e => {
  e.preventDefault();
  cancelAnimationFrame(frame);
  const line = e.deltaMode === 1 ? 16 : 1, dx = e.deltaX * line, dy = e.deltaY * line;
  if (e.ctrlKey || e.metaKey) view = zoomAt(Math.exp(-dy * .01), e.clientX, e.clientY);
  else if (e.shiftKey && !dx) view = { ...view, x: view.x - dy };
  else view = { ...view, x: view.x - dx, y: view.y - dy };
  requestDraw();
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
    if (pinch?.d && d) {
      view = { ...view, x: view.x + x - pinch.x, y: view.y + y - pinch.y };
      view = zoomAt(d / pinch.d, x, y);
    }
    pinch = { d, x, y };
  }
  requestDraw();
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
  const f = e.target.matches('.card:focus-visible') && bySuffix.get(e.target.dataset.key);
  if (f) reveal(f);
});
// The keyboard can reach figures that currently exist only in a canvas layer.
map.addEventListener('keydown', e => {
  if (e.target !== map && !e.target.matches('.card')) return;
  if (e.metaKey || e.altKey || e.ctrlKey) return;
  const pool = hits || order;
  if (!pool.length) return;
  const i = pool.indexOf(bySuffix.get(e.target.dataset.key));
  let next;
  if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = pool.length - 1;
  else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = Math.min(pool.length - 1, i + 1);
  else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = i < 0 ? pool.length - 1 : Math.max(0, i - 1);
  else if (e.key === 'Enter' && e.target === map) return show(pool[0]);
  else return;
  e.preventDefault();
  const f = pool[next];
  fly(fitBox(cardBox(f), .9), 0);
  f.el?.focus({ preventScroll: true });
});

function refresh() {
  for (const b of venueButtons) b.setAttribute('aria-pressed', b.dataset.venue === venue);
  place();
  search();
  fly(home(), 0);
}
let wasSmall = small();
addEventListener('resize', () => {
  if (small() === wasSmall) return listPanel.hidden ? requestDraw() : renderList();
  wasSmall = small();
  closeMenu();
  refresh();
});

refresh();
const linked = byKey(location.hash.slice(1));
if (linked) {
  if (order.includes(linked)) fly(fitBox(cardBox(linked), .8), 0);
  show(linked);
}
addEventListener('hashchange', () => { const f = byKey(location.hash.slice(1)); if (f) show(f); });
