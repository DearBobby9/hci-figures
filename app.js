'use strict';
const $ = s => document.querySelector(s);
const catalogue = window.GALLERY_MAP;
const { papers: PAPERS = 0, contact: CONTACT = '', editions = {}, version, prefixes,
        partSize, rights, labelCount, articles, programs = {}, boards: boardFiles, packs } = catalogue || {};
const CARD = 300, GAP = 16, CLUSTER = 3 * CARD + 2 * GAP;
const YEAR_HEAD = 150, SESSION_HEAD = 64, SESSION_GAP = 80, PAD = 70;
const YEAR_GAP = 1600, LANE_GAP = 2500, MOBILE_GAP = 160;
const FAR = .24;
const SVG_NS = 'http://www.w3.org/2000/svg';

const F = [], byId = new Map(), bySuffix = new Map(), groups = [];
const map = $('#map'), world = $('#world'), labels = $('#labels'), listPanel = $('#list'), query = $('#q');
// A small native scroll range lets the compositor pan the already painted
// viewport. Recenter on a margin crossing or scale change, never exposing
// the hundreds of thousands of world pixels to the browser's scroll bars.
const PAN = 256;
map.style.setProperty('--pan', PAN + 'px');
let scrollX0, scrollY0;
function panBuffer(dx, dy) {
  const x = PAN - dx, y = PAN - dy;
  if (scrollX0 === x && scrollY0 === y) return;
  scrollX0 = x;
  scrollY0 = y;
  map.scrollTo(x, y);
}
const params = new URLSearchParams(location.search);
let venueButtons = [];
let venue = '';
let view = { x: 0, y: 0, z: 1 }, areas = [], yearAxes = [], venueAxes = [], laneBoxes = new Map(), bounds, order = F;
let hits = null, matches = null, current = -1, active = null, frame = 0, moved = false;
let highlightPattern, queryVersion = 0;
const small = () => innerWidth <= 900;
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const terms = () => query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
const make = (tag, cls, html = '') => Object.assign(document.createElement(tag), { className: cls, innerHTML: html });
const svgEl = (tag, attrs) => {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

function highlight(text) {
  if (!highlightPattern) return esc(text);
  return text.split(highlightPattern).map((part, i) => i % 2 ? `<mark>${esc(part)}</mark>` : esc(part)).join('');
}

// Only reviewed captions opt in to x_init and P_{t,retained} notation.
// Leave underscores in identifiers, filenames and links alone.
function captionHTML(f) {
  if (!f.notes?.caption_subscripts) return highlight(f.caption);
  return f.caption.split(/_(\{[^{}]+\}|[\p{L}\p{N}]+)/u).map((part, i) => {
    if (!(i % 2)) return highlight(part);
    const sub = part.startsWith('{') ? part.slice(1, -1) : part;
    return '<sub>' + highlight(sub) + '</sub>';
  }).join('');
}

// Initial geometry needs no paper titles, bylines or captions.
for (const [slug, [names, rows]] of Object.entries(editions)) {
  const vName = slug.slice(0, -4).toUpperCase(), year = Number(slug.slice(-4)), where = `${vName} ${year}`;
  const sessions = names.map(name => {
    if (vName !== 'IMWUT') return { name, figures: [] };
    const issue = Number(name.split(' ').at(-1));
    const month = ['March', 'June', 'September', 'December'][issue - 1];
    const volume = Number(name.match(/\d+/)[0]);
    return { name: month + ' ' + year + ' · Issue ' + issue, month, issue, volume, figures: [] };
  });
  let position = 0;
  for (const [key, i, imgH] of rows) {
    const id = slug + '-' + key;
    const f = { id, key, imgH, H: imgH + 77, v: version, title: '', author: '', where,
                session: names[i], group: sessions[i], venue: vName, year, slug, index: F.length,
                doi: prefixes[slug] + key };
    if (vName === 'IMWUT') {
      const number = articles?.[slug]?.[position++];
      [f.article, f.printedArticle] = Array.isArray(number) ? number : [number, number];
    }
    sessions[i].figures.push(f);
    F.push(f);
    byId.set(id, f);
    bySuffix.set(key, f);
  }
  const figures = sessions.flatMap(s => s.figures);
  figures.forEach((f, i) => { f.offset = i; });
  groups.push({ name: where, slug, venue: vName, year, sessions, figures });
}

// Reports are optional metadata. Session filters can span two publication years.
const reportGroups = new Map();
for (const [name, ids] of Object.entries(programs)) {
  const papers = ids.map(i => F[i]);
  for (const f of papers) { f.session = name; f.report = name; }
  reportGroups.set(name.toLowerCase().replace(/\s+/g,' '), papers);
}
// Preserve the edition order across the canvas, menu and list as collections grow.
const venueOrder = [...new Set(groups.map(g => g.venue))];
const venueSet = new Set(venueOrder.map(v => v.toLowerCase()));
{
  const bar = $('#venues');
  const existing = new Set([...bar.querySelectorAll('[data-venue]')].map(b => b.dataset.venue));
  for (const name of venueOrder) {
    if (existing.has(name)) continue;
    const button = make('button', '', esc(name));
    button.dataset.venue = name;
    bar.append(button);
  }
  venueButtons = [...bar.querySelectorAll('[data-venue]')];
  const initialVenue = (params.get('venue') || '').toUpperCase();
  venue = venueButtons.some(b => b.dataset.venue === initialVenue) ? initialVenue : '';
}

// Card order also defines the boundaries of the small, independently loadable
// detail files. A separate text index handles search. The complete detail
// index can recover either path if an individual script fails to load.
const reading = groups.flatMap(g => g.figures);
const byVenue = new Map(venueOrder.map(v => [v, reading.filter(f => f.venue === v)]));
const orderedFigures = () => byVenue.get(venue) || reading;
reading.forEach((f, i) => { f.part = Math.floor(i / partSize); });
const inFlight = new Map();
window.GALLERY_PARTS = Object.create(null);
let ready = false, loading = false, indexing = false, indexed = false, pending = null, wanted = null;
const retry = $('#retry'), notice = $('#notice'), progress = $('#progress');
let waitTimer;
function waitForFigure(f = null) {
  clearTimeout(waitTimer);
  wanted = f;
  progress.hidden = true;
  if (!f) return;
  retry.hidden = true;
  waitTimer = setTimeout(() => {
    if (wanted === f && retry.hidden) progress.hidden = false;
  }, 150);
}
function busy() {
  if (loading || indexing || inFlight.size || labelLoads.size) document.body.setAttribute('aria-busy', 'true');
  else document.body.removeAttribute('aria-busy');
}

function hydrate(f, row) {
  if (f.authors) return;
  const [authors, caption, , width, height, licenseId, versionUrl, similar, image, info, notes] = row;
  f.authors = authors;
  assignLabel(f, f.title, authors[0] + (authors.length > 1 ? ' et al.' : ''), f.v);
  f.caption = caption;
  f.width = width;
  f.height = height;
  f.image = image;
  f.version_url = versionUrl;
  f.notes = notes;
  f.illustration = 'Figure 1';
  if (info.length === 2) {
    [f.page, f.illustration] = info;
    f.publication = f.illustration + ' · p. ' + f.page;
  } else {
    const [volume, issue, article, presentationYear, page] = info;
    f.page = page;
    f.volume = volume;
    f.publication = (presentationYear ? `Vol. ${volume}, Issue ${issue} · ` : '') + `Article ${article} · p. ${page}`;
  }
  [f.license, f.license_url, f.license_source] = rights[licenseId];
  f.similar = similar.map(j => F[j].id);
}

function loadData(action) {
  if (ready) { action?.(); return; }
  if (action) pending = action;
  if (loading) return;
  loading = true;
  busy();
  retry.hidden = true;
  const script = document.createElement('script');
  function finish() {
    loading = false;
    busy();
    script.remove();
  }
  script.onerror = () => {
    finish();
    clearTimeout(waitTimer);
    progress.hidden = true;
    retry.hidden = false;
    if (searchPending) {
      $('#count').textContent = 'Unavailable';
      if (!listPanel.hidden) list();
    }
  };
  script.onload = () => {
    const data = window.GALLERY_DETAILS;
    delete window.GALLERY_DETAILS;
    if (data?.version !== version || data.rows?.length !== F.length || data.labels?.length !== F.length ||
        !data.rows.every((r, i) => r[2] === F[i].doi)) {
      script.onerror();
      return;
    }
    for (let i = 0; i < F.length; i++) {
      const f = F[i];
      [f.title, f.v] = data.labels[i];
      hydrate(f, data.rows[i]);
      f.text = [f.title, ...f.authors, f.caption, f.where, f.session, f.publication, f.doi, f.id,
                f.notes?.source_title, f.notes?.catalog_title, ...(f.notes?.source_authors || []),
                ...(f.notes?.catalog_authors || [])].filter(Boolean).join(' ').toLowerCase();
    }
    ready = indexed = true;
    finish();
    const next = pending;
    pending = null;
    retry.hidden = true;
    if (terms().length) search();
    else if (!listPanel.hidden) list();
    if (wanted) show(wanted);
    next?.();
  };
  script.src = 'details.js?v=' + version;
  document.head.append(script);
}
retry.onclick = () => loadData();

// Author names, captions and original labels are already normalized at build
// time. A search does not need the full details or related images for each hit.
function loadSearch() {
  if (indexing || loading || indexed) return;
  indexing = true;
  busy();
  const script = document.createElement('script');
  script.onload = script.onerror = () => {
    const data = window.GALLERY_SEARCH;
    delete window.GALLERY_SEARCH;
    indexing = false;
    script.remove();
    busy();
    if (indexed || loading) return;
    if (data?.version !== version || data.rows?.length !== F.length) {
      // A speculative request on focus must not fetch the entire catalogue
      // or put up an error if the visitor hasn't asked for a search.
      if (searchPending) loadData();
      return;
    }
    for (let i = 0; i < F.length; i++) {
      const f = F[i];
      f.text = (f.where + ' ' + f.session + ' ' + f.doi + ' ' + f.id).toLowerCase()
        + ' ' + data.rows[i];
    }
    indexed = true;
    const next = pending;
    pending = null;
    if (searchPending) search(true);
    next?.();
  };
  script.src = 'search.js?v=' + version;
  document.head.append(script);
}

function loadPart(f, action) {
  if (f.authors) { action(); return; }
  if (loading) return; // Full index completion renders the current view.
  const n = f.part;
  if (inFlight.has(n)) { inFlight.get(n).push(action); return; }
  const callbacks = [action], script = document.createElement('script');
  inFlight.set(n, callbacks);
  busy();
  function finish() {
    delete window.GALLERY_PARTS[n];
    inFlight.delete(n);
    script.remove();
    busy();
  }
  script.onerror = () => {
    finish();
    if (!ready) loadData(); // A stale or missing part cannot leave an empty dialog.
  };
  script.onload = () => {
    const data = window.GALLERY_PARTS[n], start = n * partSize;
    if (data?.version !== version || data.start !== start || !Array.isArray(data.labels) ||
        data.rows?.length !== Math.min(partSize, F.length - start) ||
        !data.rows.every((row, j) => row[2] === reading[start + j].doi)) {
      script.onerror();
      return;
    }
    for (const [i, title, v] of data.labels) {
      F[i].title = title;
      F[i].v = v;
    }
    data.rows.forEach((row, j) => hydrate(reading[start + j], row));
    if (!searchPending && (!wanted || wanted.part === n)) retry.hidden = true;
    finish();
    for (const done of callbacks) done();
  };
  script.src = 'papers/' + n + '.js?v=' + version;
  document.head.append(script);
}

// Metadata follows the visible cards. Each run is independent of the search
// index, and partial or stale responses fall back to the complete catalogue.
const labelLoads = new Set();
window.GALLERY_LABELS = Object.create(null);
function assignLabel(f, title, author, crop) {
  f.title = title;
  f.author = author;
  f.v = crop;
  if (f === previewFigure) fillPreview(f);
  if (f.el) {
    f.cardVersion = -1;
    updateCard(f);
  }
}
function loadLabels(a, f) {
  if (f.author || loading || ready) return;
  const n = Math.floor(f.offset / labelCount), id = a.slug + '-' + n;
  if (labelLoads.has(id)) return;
  labelLoads.add(id);
  busy();
  const script = document.createElement('script');
  script.onload = script.onerror = () => {
    const payload = window.GALLERY_LABELS[id];
    delete window.GALLERY_LABELS[id];
    labelLoads.delete(id);
    script.remove();
    busy();
    if (ready || loading) return;
    const start = n * labelCount;
    if (payload?.version !== version || payload.start !== start ||
        payload.rows?.length !== Math.min(a.figures.length - start, labelCount) ||
        !payload.rows.every((r, i) => r[0] === a.figures[start + i].key)) return loadData();
    payload.rows.forEach((r, i) => assignLabel(a.figures[start + i], r[1], r[2], r[3]));
  };
  script.src = 'papers/labels-' + id + '.js?v=' + version;
  document.head.append(script);
}

const shortest = heights => heights.indexOf(Math.min(...heights));
function label(cls, text, onclick) {
  const el = make('button', cls, text);
  el.tabIndex = -1; // The menu exposes the same destinations in a stable order.
  el.onclick = () => { if (!moved) onclick(); };
  labels.append(el);
  return el;
}

const mounted = new Set(), visibleLabels = new Set();
function removeCard(f) {
  if (document.activeElement === f.el) map.focus({ preventScroll: true });
  f.el.remove();
  f.el = null;
  mounted.delete(f);
}

function layoutSessions(a, x, y, width, inner) {
  if (a.inner === inner && a.x === x && a.y === y && a.w === width) return;
  Object.assign(a, { x, y, w: width, inner });
  const band = a.venue === 'IMWUT';
  const colY = Array(band ? 1 : inner).fill(y + PAD + YEAR_HEAD);
  for (const s of a.sessions) {
    const c = shortest(colY);
    s.x = x + PAD + c * (CLUSTER + SESSION_GAP);
    s.y = colY[c];
    s.w = band ? width - 2 * PAD : CLUSTER;
    const cardY = Array(band ? inner * 3 : 3).fill(s.y + SESSION_HEAD);
    for (const f of s.figures) {
      const k = shortest(cardY);
      f.x = s.x + k * (CARD + GAP) + Math.floor(k / 3) * (SESSION_GAP - GAP);
      f.y = cardY[k];
      cardY[k] += f.H + GAP;
    }
    const bottom = Math.max(...cardY) - GAP;
    s.h = bottom - s.y;
    colY[c] = bottom + SESSION_GAP;
  }
  a.h = Math.max(...colY) - SESSION_GAP + PAD - y;
}

function activeAreas() {
  return venue ? areas.filter(a => a.venue === venue) : areas;
}

function syncFocusStyles() {
  for (const a of areas) {
    const dim = !small() && !!venue && a.venue !== venue;
    a.zone?.classList.toggle('dim', dim);
    a.badge?.classList.toggle('dim', dim);
    a.title?.classList.toggle('dim', dim);
  }
  for (const va of venueAxes) {
    const dim = !!venue && va.venue !== venue;
    va.el.classList.toggle('dim', dim);
    va.river?.classList.toggle('dim', dim);
  }
  for (const f of mounted) updateCard(f);
}

// Desktop keeps every conference in a stable Centered Timeline River coordinate system so
// switching conferences moves only the camera. Mobile falls back to a filtered single column.
function place() {
  lastPan = null;
  const compact = small();
  const selected = compact ? groups.filter(g => !venue || g.venue === venue) : groups;
  if (compact) for (const a of groups) {
    a.nextBoard = a.cover = null;
    if (a.board) { a.zone.replaceChildren(); a.zone.classList.remove('no-hits'); a.board = null; }
  }
  for (const f of mounted) removeCard(f);
  for (const s of visibleLabels) s.label = null;
  visibleLabels.clear();
  labels.replaceChildren();
  world.replaceChildren();
  areas = [];
  yearAxes = [];
  venueAxes = [];
  laneBoxes = new Map();

  if (compact) {
    const width = PAD * 2 + CLUSTER;
    let y = 0;
    for (const a of selected) {
      layoutSessions(a, 0, y, width, 1);
      y += a.h + MOBILE_GAP;
      mountArea(a, true);
    }
    bounds = { x: 0, y: -40, w: width, h: Math.max(1, y - MOBILE_GAP + 80) };
  } else {
    const years = [...new Set(selected.map(g => g.year))].sort((a, b) => a - b);
    const maxSessions = Math.max(...selected.map(g => g.sessions.length));
    const colInner = Math.max(4, Math.min(9, Math.round(Math.sqrt(maxSessions / 2.4))));
    const colW = PAD * 2 + colInner * CLUSTER + (colInner - 1) * SESSION_GAP;
    const colX = new Map(years.map((yr, i) => [yr, i * (colW + YEAR_GAP)]));
    const totalW = years.length * colW + (years.length - 1) * YEAR_GAP;

    // First compute each board's natural height at the shared column width.
    const byKey = new Map();
    for (const a of selected) {
      layoutSessions(a, colX.get(a.year), 0, colW, colInner);
      byKey.set(`${a.venue}-${a.year}`, a);
    }

    const svg = svgEl('svg', { id: 'river-svg', width: totalW, height: 1000 });
    world.append(svg);

    let laneTop = 0;
    const laneMeta = [];
    for (const vName of venueOrder) {
      const rowBoards = years.map(yr => byKey.get(`${vName}-${yr}`)).filter(Boolean);
      if (!rowBoards.length) continue;
      const laneH = Math.max(...rowBoards.map(a => a.h));
      const midY = laneTop + laneH / 2;
      const riverGroup = svgEl('g', { class: 'river-lane' });
      const firstX = rowBoards[0].x, lastRight = rowBoards.at(-1).x + rowBoards.at(-1).w;

      // Position each year's board vertically centered on the venue's axis.
      for (const a of rowBoards) {
        layoutSessions(a, a.x, Math.round(midY - a.h / 2), colW, colInner);
      }

      // Join only the gaps. No stroke or tinted background under the figures.
      for (let i = 1; i < rowBoards.length; i++) {
        const prev = rowBoards[i - 1], next = rowBoards[i];
        const x1 = prev.x + prev.w, x2 = next.x, mid = (x1 + x2) / 2;
        const y1 = prev.y + prev.h, y2 = next.y + next.h;
        riverGroup.append(svgEl('path', {
          d: `M ${x1} ${prev.y} C ${mid} ${prev.y}, ${mid} ${next.y}, ${x2} ${next.y}` +
             ` V ${y2} C ${mid} ${y2}, ${mid} ${y1}, ${x1} ${y1} Z`
        }));
      }

      svg.append(riverGroup);
      const box = { x: firstX, y: laneTop, w: lastRight - firstX, h: laneH };
      laneBoxes.set(vName, box);
      laneMeta.push({ venue: vName, midY, firstX, riverGroup, boards: rowBoards });
      laneTop += laneH + LANE_GAP;
    }

    const totalH = Math.max(1, laneTop - LANE_GAP);
    svg.setAttribute('height', totalH);

    // Subtle vertical year alignment guides behind all rivers.
    const guideGroup = svgEl('g', { class: 'year-guides' });
    for (const yr of years) {
      const cx = colX.get(yr) + colW / 2;
      guideGroup.append(svgEl('line', { x1: cx, y1: 0, x2: cx, y2: totalH }));
      const colBox = { x: colX.get(yr), y: 0, w: colW, h: totalH };
      const el = label('year-axis', esc(String(yr)), () => {
        if (venue) setVenue('', false);
        fly(fitBox(colBox, .4, { axis: true }), 650);
      });
      el.title = `Focus ${yr} across conferences`;
      yearAxes.push({ cx, el });
      for (const a of selected) if (a.year === yr) a.yearLabel = el;
    }
    svg.prepend(guideGroup);

    // Left-edge venue headers (clicking focuses that venue's river without relayout).
    for (const lane of laneMeta) {
      const el = label(
        'venue-axis',
        `<strong>${esc(lane.venue)}</strong><span></span>`,
        () => setVenue(venue === lane.venue ? '' : lane.venue)
      );
      el.title = `Focus ${lane.venue} river`;
      for (const a of lane.boards) a.venueLabel = el;
      venueAxes.push({ venue: lane.venue, x: lane.firstX, midY: lane.midY, el, river: lane.riverGroup, boards: lane.boards });
    }

    for (const lane of laneMeta) {
      for (const a of lane.boards) mountArea(a, false);
    }

    bounds = { x: 0, y: 0, w: totalW, h: totalH };
  }

  order = orderedFigures();
  syncFocusStyles();
}

function mountArea(a, compact) {
  const name = esc(a.name);
  a.badge = label('board-badge', `<strong>${name}</strong><span></span>`, () => focusEdition(a));
  a.title = label('year', `${name}<span></span>`, () => focusEdition(a));
  if (a.venue === 'IMWUT') {
    for (const s of a.sessions) {
      s.tick = compact ? null : label('month', s.month.slice(0,3), () => go(a,s));
      if (s.tick) {
        s.tick.setAttribute('aria-label', s.name);
        s.tick.title = s.name + ' · ' + s.figures.length;
        s.tick.hidden = true;
      }
    }
  }
  if (!a.zone) {
    a.zone = make('div', 'zone');
    a.zone.onpointerenter = () => a.badge.classList.add('over');
    a.zone.onpointerleave = () => a.badge.classList.remove('over');
    a.zone.onclick = e => {
      if (moved) return;
      if (view.z < FAR && !small()) {
        focusEdition(a);
        return;
      }
      const x = (e.clientX - view.x) / view.z, y = (e.clientY - view.y) / view.z;
      const f = a.figures.find(f => f.x <= x && x < f.x + CARD && f.y <= y && y < f.y + f.H);
      if (f) show(f);
    };
  }
  a.zone.style.cssText = `left:${a.x}px;top:${a.y}px;width:${a.w}px;height:${a.h}px`;
  world.append(a.zone);
  areas.push(a);
  if (compact) a.badge.hidden = true;
}

function focusEdition(a) {
  if (venue && venue !== a.venue && !small()) setVenue('', false);
  fly(fitArea(a), 650);
}

function readingArea() {
  if (!listPanel.hidden) {
    const item = entries[indexAt(listPanel.scrollTop + listPanel.clientHeight * .32)]?.item;
    return areas.find(a => a === item || a.slug === item?.slug || a.sessions.includes(item));
  }
  const cx = (innerWidth / 2 - view.x) / view.z;
  const cy = (innerHeight / 2 - view.y) / view.z;
  return areas.find(a => (!venue || a.venue === venue) && cx >= a.x && cx <= a.x + a.w &&
    cy >= a.y && cy <= a.y + a.h);
}
const browseCaption = $('#sessions span');
function browseLabel() {
  const a = small() && listPanel.hidden && readingArea();
  const showYear = a && a.venue !== 'IMWUT' && view.y + (a.y + PAD + YEAR_HEAD) * view.z < 118;
  const title = showYear ? a.name : venue === 'IMWUT' ? 'Issues' : venue ? 'Sessions' : 'Browse';
  if (browseCaption.textContent !== title) browseCaption.textContent = title;
}
function counts() {
  browseLabel();
  for (const a of areas) {
    let n = 0;
    for (const s of a.sessions) {
      s.count = !matches ? s.figures.length : hits.length <= 1 ? +(hits[0]?.group === s)
        : s.figures.reduce((k, f) => k + matches.has(f), 0);
      n += s.count;
      if (s.label) s.label.classList.toggle('none', !s.count);
    }
    a.count = n;
    for (const el of [a.badge, a.title]) {
      el.lastElementChild.textContent = matches ? `${n} / ${a.figures.length}` : n.toLocaleString('en-US');
      el.classList.toggle('none', !n);
    }
  }
  for (const va of venueAxes) {
    const n = va.boards.reduce((sum, a) => sum + a.count, 0);
    va.el.lastElementChild.textContent = n.toLocaleString('en-US');
    va.el.classList.toggle('none', !n);
  }
}

/* ---------- Map rendering ---------- */

// Desktop positions are fixed at build time. Composite a single decoded WebP
// per edition, with an independent, bounded search overlay.
const brokenBoards = new Set();
let boardPalette;
function palette() {
  const css = getComputedStyle(map);
  const color = name => css.getPropertyValue('--' + name).trim();
  return { dark: document.documentElement.dataset.theme === 'dark',
    card: color('card'), veil: color('veil'), accent: color('accent') };
}
document.addEventListener('gallerythemechange', () => {
  boardPalette = palette();
  for (const a of areas) if (a.board) {
    a.board.version = -1;
    shade(a);
  }
});
const boardLevels = boardFiles ? Object.keys(Object.values(boardFiles)[0][1]).map(Number) : [];
function boardLevel(z, focused = false) {
  const target = 286 * z * devicePixelRatio;
  const fit = Math.min((innerWidth-154)/bounds.w, (innerHeight-228)/bounds.h, 1);
  const budget = 286 * (innerHeight - 228) / (bounds.h * 1.15) * devicePixelRatio;
  const threshold = !focused && z <= fit + 1e-8 ? Math.min(target, budget) : target;
  return boardLevels.find(n => n >= threshold) || boardLevels.at(-1);
}

function showBoard(a, picture, pixels) {
  a.zone.replaceChildren(picture);
  a.zone.classList.remove('no-hits');
  a.board = { picture, pixels, version: -1 };
  if (pixels <= 24 && (!a.cover || pixels < a.cover.pixels)) a.cover = { picture, pixels };
  shade(a);
}

function overview(a, z) {
  const [bounds, versions] = boardFiles[a.slug];
  if (a.w !== bounds[0] || a.h !== bounds[1]) throw Error('Gallery layout changed: ' + a.slug);
  if (a.board) shade(a);
  // Avoid fetching intermediate resolutions while the camera is moving.
  if (inMotion && (a.board || a.nextBoard)) return;
  const level = inMotion ? boardLevels[1] : boardLevel(z, venue === a.venue);
  const ok = n => !brokenBoards.has(a.slug + '-' + n);
  const pixels = ok(level) ? level : boardLevels.find(n => n > level && ok(n)) || boardLevels.findLast(ok);
  if (!pixels) return;
  if (a.board?.pixels === pixels) {
    a.nextBoard = null;
    return;
  }
  if (a.nextBoard?.pixels === pixels) return;
  if (a.cover?.pixels === pixels) {
    a.nextBoard = null;
    return showBoard(a, a.cover.picture, pixels);
  }
  const picture = new Image();
  const pending = a.nextBoard = { pixels, picture };
  picture.alt = '';
  picture.decoding = 'async';
  picture.src = 'thumbs/boards/' + a.slug + '-' + pixels + '.webp?v=' + versions[pixels];
  picture.decode().then(() => {
    if (a.nextBoard !== pending || a.inner === 1) return;
    a.nextBoard = null;
    showBoard(a, picture, pixels);
  }, () => {
    if (a.nextBoard !== pending) return;
    a.nextBoard = null;
    brokenBoards.add(a.slug + '-' + pixels);
    if (a.inner !== 1) overview(a, view.z);
  });
}

// The overlay can change with a query while the thumbnail layer stays intact.
function shade(a) {
  const b = a.board, key = matches ? queryVersion : 0;
  if (b.version === key) return;
  b.version = key;
  const empty = !!matches && a.count === 0;
  a.zone.classList.toggle('no-hits', empty);
  const colors = boardPalette ??= palette();
  if ((!matches && !colors.dark) || empty) {
    b.mask?.remove();
    b.mask = null;
    return;
  }
  if (!b.mask) {
    const mask = document.createElement('canvas');
    const scale = Math.min(1, 1536 / Math.max(b.picture.naturalWidth, b.picture.naturalHeight));
    mask.width = Math.round(b.picture.naturalWidth * scale);
    mask.height = Math.round(b.picture.naturalHeight * scale);
    a.zone.append(mask);
    b.mask = mask;
  }
  const ctx = b.mask.getContext('2d'), sx = b.mask.width / a.w, sy = b.mask.height / a.h;
  ctx.clearRect(0, 0, b.mask.width, b.mask.height);
  ctx.fillStyle = matches ? colors.veil : colors.card;
  ctx.fillRect(0, 0, b.mask.width, b.mask.height);
  ctx.strokeStyle = colors.accent;
  ctx.lineWidth = 2;
  for (const f of hits?.length === 1 ? hits : a.figures) {
    if (matches && !matches.has(f)) continue;
    const x = (f.x - a.x) * sx, y = (f.y - a.y) * sy;
    // At a distance the WebP contains white gutters around each illustration.
    // Uncover only its art, plus the printed title in the two closest tiers.
    if (colors.dark) {
      const height = f.imgH + (b.pixels >= 48 ? 43 : 0);
      ctx.clearRect(x + 7 * sx, y + 7 * sy, (CARD - 14) * sx, height * sy);
    } else ctx.clearRect(x, y, CARD * sx, f.H * sy);
    if (matches) ctx.strokeRect(x, y, CARD * sx, f.H * sy);
  }
}


const thumb = (f, size) => `thumbs/${size}/${f.id}.webp?v=${f.v}`;
function updateCard(f) {
  const hit = matches?.has(f);
  const isCurrent = hits?.[current] === f;
  const dim = !small() && !!venue && f.venue !== venue;
  const cls = 'card' + (dim ? ' dim' : '') + (matches ? hit ? ' hit' : ' off' : '') + (isCurrent ? ' current' : '');
  if (cls !== f.el.className) f.el.className = cls;
  if (f.cardVersion !== queryVersion) {
    const title = f.el.children[1];
    f.el.lastChild.textContent = f.author ? f.author + ' · ' + f.where : f.where;
    if (hit) title.innerHTML = highlight(f.title);
    else title.textContent = f.title;
    f.cardVersion = queryVersion;
  }
}

// A small sheet groups consecutive cards in reading order. At reading
// scale we only request individual high-resolution images in the viewport.
function preparePacks(a) {
  if (a.packed) return;
  a.packed = true;
  const size = packs.perVenue?.[a.venue] || packs.count;
  for (let start = 0; start < a.figures.length; start += size) {
    const cols = Array(packs.columns).fill(4);
    const pack = { slug: a.slug, id: start / size, width: 4 + packs.columns * 204 };
    for (const f of a.figures.slice(start, start + size)) {
      const c = shortest(cols), h = Math.max(1, Math.round(f.imgH * 200 / 286));
      f.block = { area: a, pack, x: 4 + 204 * c, y: cols[c], h };
      cols[c] += h + 4;
    }
    pack.height = Math.max(...cols);
  }
}

function blockURL(pack, level) {
  return 'thumbs/' + packs.formats[level - 1][0] + '/' + pack.slug + '-' + pack.id +
    '.webp?v=' + packs.versions[pack.slug][pack.id][level - 1];
}
// Bound retained image references while keeping inflight decodes shared.
// Each card keeps its current pixels until a replacement is ready.
const sheetCache = new Map();
const SHEET_PIXELS = 12 * 1024 * 1024;
let cachedPixels = 0;
function sheet(pack, level) {
  const url = blockURL(pack, level);
  let state = sheetCache.get(url);
  if (state) {
    sheetCache.delete(url);
    sheetCache.set(url, state);
    return state;
  }
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  const factor = packs.formats[level - 1][1] / 200;
  const pixels = Math.ceil(pack.width * factor) * Math.ceil(pack.height * factor);
  state = { img, url, pixels };
  cachedPixels += pixels;
  sheetCache.set(url, state);
  state.decoded = img.decode().then(() => state.ok = true, () => state.ok = false);
  while (cachedPixels > SHEET_PIXELS && sheetCache.size > 1) {
    const [key, old] = sheetCache.entries().next().value;
    cachedPixels -= old.pixels;
    sheetCache.delete(key);
  }
  return state;
}

function individual(f, level) {
  const img = new Image(), card = f.el;
  img.alt = '';
  img.decoding = 'async';
  img.src = thumb(f, level > 2 ? 't' : 's');
  img.decode().then(() => {
    if (f.el !== card || f.level !== level) return;
    card.firstChild.replaceChildren(img);
    card.firstChild.style.backgroundImage = 'none';
  }, () => {
    if (f.el !== card || f.level !== level) return;
    if (level > 2 && !f.preview) individual(f, f.level = 2);
    else f.level = f.preview;
  });
}

function background(el, url, x, y, w, h) {
  el.style.backgroundPosition = -x + 'px ' + -y + 'px';
  el.style.backgroundSize = w + 'px ' + h + 'px';
  el.style.backgroundImage = 'url("' + url + '")';
}
function setPreview(f, level) {
  const { area, pack, x, y, h } = f.block;
  const card = f.el, el = card.firstChild;
  // A wheel or pinch can pass through hundreds of thumbnails in a second.
  // Sample the existing board while in transit, then sharpen the final view.
  if (zooming && area.board && !sheetCache.has(blockURL(pack, level))) {
    background(el, area.board.picture.src, f.x - area.x + 7, f.y - area.y + 7, area.w, area.h);
    f.level = 0;
    return;
  }
  const state = sheet(pack, level);
  f.level = level;
  const width = packs.formats[level - 1][1];
  const pixel = n => Math.round(n * width / 200);
  const top = pixel(y), sx = 286 / width, sy = f.imgH / Math.max(1, pixel(y + h) - top);
  const paint = ok => {
    if (f.el !== card || (f.level !== level && el.childElementCount)) return;
    if (!ok) {
      if (f.level === level) individual(f, level);
      return;
    }
    if (f.preview >= level) return;
    background(el, state.url, pixel(x) * sx, top * sy, state.img.naturalWidth * sx, state.img.naturalHeight * sy);
    f.preview = level;
  };
  if (state.ok !== undefined) return paint(state.ok);
  if (!f.preview && area.board) {
    background(el, area.board.picture.src, f.x - area.x + 7, f.y - area.y + 7, area.w, area.h);
  }
  state.decoded.then(paint);
}

// For zoom beyond the sheets, show a small preview until the individual
// thumbnail has decoded. Sheet levels are one-based, zero means pending.
const sheetLevel = z => 1 + packs.formats.findIndex(([, width]) => 286 * z * devicePixelRatio <= width);
const previewAt = z => sheetLevel(z) || 1;

// A click has a known destination. Fetch the destination thumbnails now,
// leaving transient zoom levels and the rest of the edition untouched.
function warmDestination({x, y, z}) {
  if (!listPanel.hidden || (!small() && z < FAR)) return;
  const l = -x / z, r = (innerWidth - x) / z, t = -y / z, b = (innerHeight - y) / z;
  const level = previewAt(z), seen = new Set();
  const upcoming = world.classList.contains('overview') && !mounted.size && z < .44 ? [] : null;
  for (const a of areas) {
    if (a.x + a.w < l || a.x > r || a.y + a.h < t || a.y > b) continue;
    preparePacks(a);
    for (const f of a.figures) {
      if (f.x + CARD < l || f.x > r || f.y + f.H < t || f.y > b || f.el) continue;
      upcoming?.push(f);
      const { pack } = f.block;
      if (seen.has(pack)) continue;
      seen.add(pack);
      sheet(pack, level);
      loadLabels(a, f);
    }
  }
  // Prepare one sheet of cards per animation frame behind the overview.
  // The caller owns this queue, so interrupting a flight cancels the work.
  if (!upcoming) return;
  let next = 0;
  return () => {
    const stop = Math.min(upcoming.length, next + packs.count);
    while (next < stop) mountCard(upcoming[next++], level);
  };
}

const prototypeCard = make('button', 'card', '<span class="preview"></span><b></b><i></i>');
prototypeCard.tabIndex = -1; // The canvas is one Tab stop. Arrow keys move between papers.
function mountCard(f, level) {
  if (f.el) return;
  const b = f.el = prototypeCard.cloneNode(true);
  b.dataset.key = f.key;
  f.preview = 0;
  b.firstChild.style.height = f.imgH + 'px';
  setPreview(f, level);
  b.style.cssText = `width:${CARD}px;left:${f.x}px;top:${f.y}px`;
  b.onclick = () => { if (!moved) show(f); };
  f.cardVersion = -1;
  updateCard(f);
  world.append(b);
  mounted.add(f);
}

function sharpen() {
  if (inMotion || !listPanel.hidden) return;
  const { x, y, z } = view;
  const level = sheetLevel(z) || packs.formats.length + 1;
  for (const f of mounted) {
    if (f.level >= level || x + (f.x + CARD) * z < 0 || x + f.x * z > innerWidth ||
        y + (f.y + f.H) * z < 0 || y + f.y * z > innerHeight) continue;
    if (level <= packs.formats.length) setPreview(f, level);
    else individual(f, f.level = level);
  }
}

let scheduled = 0, generation = 0, inMotion = false, flying = false, zooming = false, settleTimer = 0, lastPan;
function stopMotion() {
  clearTimeout(settleTimer);
  inMotion = flying = zooming = false;
  map.classList.remove('moving', 'zooming', 'from-overview');
}
function moving() {
  if (inMotion) return;
  inMotion = true;
  map.classList.add('moving');
}
function requestDraw() {
  if (!scheduled) scheduled = requestAnimationFrame(draw);
}
function gesture(zoom = false) {
  if (zoom !== zooming) {
    map.classList.toggle('from-overview', zoom && world.classList.contains('overview'));
    map.classList.toggle('zooming', zoom);
    zooming = zoom;
  }
  flying = false;
  moving();
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    stopMotion();
    requestDraw();
  }, 80);
  requestDraw();
}

function setHidden(el, hide) {
  if (el.hidden !== hide) el.hidden = hide;
}

function drawMonths(a, Y, right) {
      const mids = a.sessions.map(s => Y(s.y + s.h / 2));
      // Separate close targets symmetrically without changing the bands.
      const down = mids.slice(), up = mids.slice();
      for (let i=1; i<mids.length; i++) down[i] = Math.max(mids[i], down[i-1]+24);
      for (let i=mids.length-2; i>=0; --i) up[i] = Math.min(mids[i], up[i+1]-24);
      for (const [i,s] of a.sessions.entries()) {
        const mid = (down[i] + up[i]) / 2;
        setHidden(s.tick, mid < 76 || mid > innerHeight-12);
        if (!s.tick.hidden) s.tick.style.transform = 'translate(' + right + 'px,' + (mid-12) + 'px)';
      }
}
function positionIssue(s, x, y, z, dx = 0, dy = 0) {
  const top = y + (s.y + SESSION_HEAD) * z - 25, edge = small() ? 114 : 73;
  const px = Math.max(x + s.x * z + 3, 14), py = Math.max(top, edge);
  const room = Math.min(x + (s.x + s.w) * z, innerWidth - 8) - px - 3;
  const el = s.label;
  setHidden(el, room < 125 || y + (s.y + s.h) * z < py + 28);
  if (el.hidden) return;
  el.classList.toggle('pinned', top < edge);
  el.style.transform = 'translate(' + (px - dx) + 'px,' + (py - dy) + 'px)';
  el.style.maxWidth = Math.min(252, Math.floor(room)) + 'px';
}
function draw() {
  if (scheduled) cancelAnimationFrame(scheduled);
  scheduled = 0;
  if (!listPanel.hidden) return;
  const { x, y, z } = view, X = n => x + n * z, Y = n => y + n * z;
  const compact = small(), far = z < FAR;
  if (compact) browseLabel();
  const preferBoards = inMotion && !flying && world.classList.contains('overview');
  const boards = !compact && (far || (preferBoards && z < .44));
  // A flight into a board already preloads its target. Mount the visible
  // cards first and fill the full overscan margin as the flight settles.
  // Load only the first screen on a phone at rest. The first input fills
  // the normal overscan, then the native buffer can handle small moves.
  const openingIssue = compact && venue === 'IMWUT' && view === homeView && !inMotion;
  const margin = openingIssue ? 12 : boards ? 105 : compact ? 152 : flying ? 48 : 164;
  // Retain the overscan margin. Between boundaries the compositor only
  // needs the common translation of the scene and its fixed-size labels.
  if (inMotion && lastPan && lastPan.z === z && lastPan.boards === boards &&
      Math.abs(x - lastPan.x) < margin - 30 && Math.abs(y - lastPan.y) < margin - 30) {
    const dx = x - lastPan.x, dy = y - lastPan.y;
    panBuffer(dx, dy);
    if (!boards) for (const s of visibleLabels) if (s.issue) positionIssue(s, x, y, z, dx, dy);
    return;
  }
  const translating = inMotion && lastPan?.z === z;
  lastPan = openingIssue ? null : {x, y, z, boards};
  panBuffer(0, 0);
  world.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')';
  const previewLevel = previewAt(z);
  // On a venue overview, reuse the fit-all thumbnails for faint neighboring
  // rows. Zooming closer or selecting another row restores its full detail.
  const backdrop = boards && venue && z <= homeView?.z
    ? Math.min(z, fitBox(bounds, 1, {axis:true}).z) : z;
  const left = (-margin - x) / z, right = (innerWidth + margin - x) / z;
  const top = (-margin - y) / z, bottom = (innerHeight + margin - y) / z;
  const zoomText = Math.round(z * 100) + '%';
  if ($('#zoom-reset').textContent !== zoomText) $('#zoom-reset').textContent = zoomText;

  world.classList.toggle('overview', boards);
  world.classList.toggle('compact-cards', compact && z < .6);
  world.classList.toggle('title-only', compact && z >= .6 && z < .95);
  if (compact && !translating) {
    // Reserve 55 world pixels for one or two lines before adding the author.
    world.style.setProperty('--title-size', Math.min(44, Math.max(13, 13 / z)) + 'px');
  }
  // Keep the fine outlines in screen pixels. While zooming, reuse the
  // painted layer until the scale doubles or halves, then settle exactly.
  if (boards && draw.lastScale !== z &&
      (!inMotion || !draw.lastScale || z >= draw.lastScale * 2 || z <= draw.lastScale / 2)) {
    world.style.setProperty('--unit', 1 / z + 'px');
    draw.lastScale = z;
  }

  // Show each name once while the corresponding row and column labels are visible.
  const showAxes = boards && z < 0.14;
  const activeLaneTop = laneBoxes.get(venue)?.y || 0;
  // Keep the year buttons in the gap above a focused UIST or IMWUT row.
  const tight = activeLaneTop > 0 && LANE_GAP * z < 78;
  const sy = Y(activeLaneTop) - (tight ? 22 : 40);
  const showYears = showAxes && sy >= 94 && sy < innerHeight && (!tight || LANE_GAP * z >= 44);
  labels.classList.toggle('tight', tight);
  for (const ya of yearAxes) {
    const sx = X(ya.cx);
    const on = showYears && sx >= 34 && sx <= innerWidth - 34;
    setHidden(ya.el, !on);
    if (on) ya.el.style.transform = `translate(${sx}px,${sy}px) translate(-50%,-100%)`;
  }
  for (const va of venueAxes) {
    const sx = X(va.x) - 22, sy = Y(va.midY);
    const on = showAxes && sx >= 84 && sx <= innerWidth && sy > 90 && sy < innerHeight - 28;
    setHidden(va.el, !on);
    if (on) va.el.style.transform = `translate(${sx}px,${sy}px) translate(-100%,-50%)`;
  }

  generation++;
  for (const a of areas) {
    const on = a.x + a.w > left && a.x < right && a.y + a.h > top && a.y < bottom;
    if (a.venue === 'IMWUT' && !compact) {
      const right = X(a.x + a.w);
      const ticks = on && boards && venue === 'IMWUT' && z >= .028 && right > 0 && right + 30 <= innerWidth;
      if (!ticks && a.monthsShown) {
        for (const s of a.sessions) setHidden(s.tick, true);
      }
      a.monthsShown = ticks;
      if (ticks) drawMonths(a, Y, right);
    }
    if (!on || !boards) setHidden(a.badge, true);
    setHidden(a.title, !on || boards);
    if (!on) {
      // A large board may decode to tens of MB. Keep the small fit image
      // for a quick return, without retaining every zoomed year.
      if (!inMotion && a.cover && a.board?.pixels > a.cover.pixels) {
        a.nextBoard = null;
        showBoard(a, a.cover.picture, a.cover.pixels);
      }
      continue;
    }
    if (boards) {
      const start = Math.max(10, X(a.x)), end = Math.min(innerWidth - 10, X(a.x + a.w));
      const top = Y(a.y), width = end - start;
      setHidden(a.badge, width < 72 || top < 86 || top > innerHeight);
      if (!a.badge.hidden) {
        a.badge.classList.toggle('indexed', !a.yearLabel.hidden && !a.venueLabel.hidden);
        a.badge.classList.toggle('narrow', width < 158);
        a.badge.style.width = width + 'px';
        a.badge.style.transform = `translate(${start}px,${top}px) translateY(-100%)`;
      }
      // A compact issue row exposes more of the dimmed conference
      // neighbors. Reuse decoded covers and limit only new background loads.
      if (venue === 'IMWUT' && a.venue !== venue && z <= homeView?.z) {
        if (a.board) shade(a);
        else overview(a, Math.min(backdrop, 11 / (286 * devicePixelRatio)));
      } else overview(a, a.venue === venue ? z : backdrop);
      continue;
    }
    preparePacks(a);
    a.title.style.transform = `translate(${X(a.x + PAD) + 3}px,${Y(a.y + PAD + YEAR_HEAD / 2) - 22}px)`;
    for (const s of a.sessions) {
      if (s.x + s.w < left || s.x > right || s.y + s.h < top || s.y > bottom) continue;
      if (!far && (s.y + SESSION_HEAD >= top || s.issue)) {
        if (!s.label) {
          const count = s.issue || s.figures.length > 18 ? '<span>' + s.figures.length + '</span>' : '';
          s.label = label('session', '<b>' + esc(s.name) + '</b>' + count, () => go(a, s));
          s.label.title = s.name;
          s.label.classList.toggle('none', !s.count);
          visibleLabels.add(s);
        }
        s.generation = generation;
        if (s.issue) positionIssue(s, x, y, z);
        else {
          s.label.style.transform = 'translate(' + (X(s.x)+3) + 'px,' + (Y(s.y+SESSION_HEAD)-25) + 'px)';
          s.label.style.maxWidth = (s.w * z - 6) + 'px';
        }
      }
      for (const f of s.figures) {
        if (f.x + CARD < left || f.x > right || f.y + f.H < top || f.y > bottom) continue;
        f.generation = generation;
        loadLabels(a, f);
        mountCard(f, previewLevel);
      }
    }
  }
  // A quick reversal can reuse the same nodes, as can a flight into a
  // known destination. A settled overview always drops its hidden cards.
  const keepCards = boards && (flying || (zooming && z >= FAR / 2));
  for (const f of mounted) if (f.generation !== generation) {
    if (keepCards) continue;
    if ((translating || zooming) && !boards && X(f.x + CARD) > -2 * margin && X(f.x) < innerWidth + 2 * margin &&
        Y(f.y + f.H) > -2 * margin && Y(f.y) < innerHeight + 2 * margin) continue;
    removeCard(f);
  }
  for (const s of visibleLabels) if (s.generation !== generation) {
    s.label.remove();
    s.label = null;
    visibleLabels.delete(s);
  }
  clearTimeout(draw.timer);
  if (!inMotion && mounted.size) draw.timer = setTimeout(sharpen, 24);
}

const free = (axis = false) => small()
  ? { t: 122, b: innerHeight - 64, l: 10, r: innerWidth - 10 }
  : axis
    ? { t: 148, b: innerHeight - 80, l: 122, r: innerWidth - 32 }
    : { t: 92, b: innerHeight - 76, l: 28, r: innerWidth - 28 };

/** Camera that centres a box in the area not covered by controls. */
function fitBox(box, max, opts) {
  const a = free(opts?.axis);
  const z = Math.min(Math.max(1, a.r - a.l) / box.w, Math.max(1, a.b - a.t) / box.h, max);
  return { z, x: (a.l + a.r - (2 * box.x + box.w) * z) / 2, y: (a.t + a.b - (2 * box.y + box.h) * z) / 2 };
}
function fitArea(area) {
  const whole = fitBox(area, .8);
  if (whole.z >= .26) return whole;
  const a = free(), z = Math.max(.26, Math.min(.8, (a.r - a.l) / area.w)); // too tall: fill the width, start at the top
  return { z, x: a.l + Math.max(0, (a.r - a.l - area.w * z) / 2) - area.x * z, y: a.t - area.y * z };
}
const cardBox = f => ({ x: f.x, y: f.y, w: CARD, h: f.H });
let homeView;
function goHome(ms) {
  homeView = small() ? fitArea(activeAreas()[0] || areas[0])
                     : fitBox(laneBoxes.get(venue) || bounds, 1, { axis: true });
  fly(homeView, ms);
}

function zoomAt(factor, x = innerWidth / 2, y = innerHeight / 2) {
  const minZ = small() ? .12 : Math.min(.022, fitBox(bounds, 1, { axis: true }).z * .85);
  const z = Math.max(minZ, Math.min(3, view.z * factor)), k = z / view.z;
  return { z, x: x - (x - view.x) * k, y: y - (y - view.y) * k };
}

/** Animate zoom geometrically around a moving centre, so the target never swings off screen. */
function fly(to, ms = 520) {
  cancelAnimationFrame(frame);
  stopMotion();
  if (!ms || matchMedia('(prefers-reduced-motion: reduce)').matches) { view = to; return draw(); }
  moving();
  flying = true;
  const prepareCards = warmDestination(to);
  const from = view, start = performance.now(), cx = innerWidth / 2, cy = innerHeight / 2, ratio = Math.log(to.z / from.z);
  const centre = v => [(cx - v.x) / v.z, (cy - v.y) / v.z], [ax, ay] = centre(from), [bx, by] = centre(to);
  const step = now => {
    const t = Math.min(1, Math.max(0, now - start) / ms), e = 1 - (1 - t) ** 4, z = from.z * Math.exp(ratio * e);
    const q = Math.abs(ratio) < .001 ? e : (1 / z - 1 / from.z) / (1 / to.z - 1 / from.z);
    view = t < 1 ? { z, x: cx - (ax + (bx - ax) * q) * z, y: cy - (ay + (by - ay) * q) * z } : to;
    if (z < FAR && listPanel.hidden) prepareCards?.();
    if (t === 1) stopMotion();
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

function exactPaper(term) {
  if (byId.has(term)) return byId.get(term);
  const doi = term.replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '');
  const f = bySuffix.get(doi.slice(1 + Math.max(doi.lastIndexOf('.'), doi.lastIndexOf('/'))));
  return f && (doi === f.doi || doi === f.key) ? f : null;
}

// Journal selectors are available in the layout index. They must be parsed
// before free-text search so "3" doesn't just match digits inside a DOI.
const publicationYears = new Set(groups.map(g => g.year));
const monthNames = ['march', 'june', 'september', 'december'];
const searches = new Map();
function journalFilter(words) {
  const phrase = words.join(' ');
  if (venue && venue !== 'IMWUT') return null;
  const explicit = venue === 'IMWUT' || words.includes('imwut');
  let report, year, issue, month, article, field, volume;
  let rest = phrase.replace(/\bubicomp (\d{4})\b/, (_, n) => { report = n; return ' '; })
    .replace(/\bissue\s*#?(\d+)\b/, (_, n) => { issue = +n; return ' '; })
    .replace(/\b(?:(catalog(?:ue)?|print(?:ed)?|pdf) )?article\s*#?(\d+)\b/, (_, source, n) => {
      field = source; article = +n; return ' ';
    })
    .replace(/\bvol(?:ume)?\.?\s+(\d+)\b,?/, (_, n) => { volume = +n; return ' '; });
  const date = /\b(march|june|september|december)\b/.test(rest);
  if (!explicit && !report && issue == null && article == null && volume == null && !date) return null;
  rest = rest.replace(/\bimwut\b/g, ' ')
    .replace(/\b(20\d{2})\b/g, (match, n) => {
      if (year || !publicationYears.has(+n)) return match;
      year = +n;
      return ' ';
    })
    .replace(/\b(march|mar|june|jun|september|sep|sept|december|dec)\b\.?/, name => {
      month = monthNames.findIndex(m => m.startsWith(name.slice(0, 3))) + 1;
      return ' ';
    });
  if (!report && !year && issue == null && !month && article == null && volume == null) return null;
  const more = rest.split(/[\s,]+/).filter(Boolean);
  return {
    more,
    test(f) {
      if (f.venue !== 'IMWUT' || (year && f.year !== year) ||
          (issue != null && f.group.issue !== issue) || (month && f.group.issue !== month) ||
          (volume != null && f.group.volume !== volume) ||
          (report && !f.report?.startsWith('UbiComp ' + report + ' ·'))) return false;
      if (article == null) return true;
      if (field) return (field.startsWith('catalog') ? f.article : f.printedArticle) === article;
      return f.article === article || f.printedArticle === article;
    }
  };
}

function filterPapers(words, filter = journalFilter(words)) {
  const phrase = words.join(' ');
  const exactGroup = reportGroups.get(phrase);
  if (exactGroup) return order.filter(f => exactGroup.includes(f));
  if (filter) return order.filter(f => filter.test(f) && filter.more.every(w => f.text.includes(w)));
  const key = venue + ':' + phrase;
  if (searches.has(key)) return searches.get(key);
  let base = order;
  const word = words.at(-1);
  if (word.length > 1 && !venueSet.has(word.slice(0, -1))) {
    base = searches.get(key.slice(0, -1)) || order;
  }
  const found = base.filter(f => words.every(w => venueSet.has(w)
    ? f.venue.toLowerCase() === w : f.text.includes(w)));
  if (searches.size >= 24) searches.delete(searches.keys().next().value);
  searches.set(key, found);
  return found;
}

let searchFrame = 0, searchPending = false;
const results = $('#results'), firstHit = $('#first-hit'), allHits = $('#all-hits');
let previewFigure = null, warmTimer;

// A phone keyboard can cover the bottom controls and the first hit may be
// many screens away. Preview it next to the input without moving the camera.
function fillPreview(f) {
  firstHit.querySelector('b').innerHTML = highlight(f.title);
  const img = firstHit.querySelector('img');
  const src = thumb(f, 's');
  if (img.getAttribute('src') !== src || (img.complete && !img.naturalWidth)) {
    img.hidden = true;
    img.src = src;
  } else img.hidden = !img.naturalWidth;
}
function searchPreview(open) {
  if (!open && !results.classList.contains('suggest')) return;
  results.classList.toggle('suggest', open);
  previewFigure = open ? hits?.[0] : null;
  firstHit.hidden = !previewFigure;
  allHits.hidden = !previewFigure || hits.length < 2;
  updateCount();
  const single = !!previewFigure && hits.length === 1;
  if (results.classList.contains('single') !== single) {
    results.classList.toggle('single', single);
    const next = $('#next-hit');
    next.textContent = single ? 'Show on canvas' : '↓';
    next.title = single ? 'Show on canvas' : 'Next match';
    next.setAttribute('aria-label', next.title);
  }
  if (!previewFigure) return;
  if (!allHits.hidden) allHits.textContent = `View all ${hits.length.toLocaleString('en-US')} matches`;
  const f = previewFigure;
  firstHit.querySelector('small').textContent = f.where;
  if (f.title) fillPreview(f);
  else {
    firstHit.querySelector('img').hidden = true;
    firstHit.querySelector('b').textContent = 'Show first match';
    loadLabels(groups.find(g => g.slug === f.slug), f);
  }
}
firstHit.querySelector('img').onload = e => { e.target.hidden = !previewFigure?.title; };
firstHit.onclick = () => nextHit(1);
allHits.onclick = () => {
  setList(true);
  listPanel.focus({ preventScroll: true });
};
const matchButton = make('button', 'match-count');
matchButton.setAttribute('aria-controls', 'list');
matchButton.onclick = allHits.onclick;
function updateCount() {
  const count = $('#count');
  if (!hits?.length) {
    count.textContent = searchPending ? 'Loading…' : hits ? 'No matches' : '';
    return;
  }
  const n = hits.length.toLocaleString('en-US');
  const total = hits.length === 1 ? '1 match' : n + ' matches';
  if (!listPanel.hidden || results.classList.contains('suggest')) {
    count.textContent = total;
    return;
  }
  const position = current < 0 ? total : (current + 1).toLocaleString('en-US') + ' / ' + n;
  matchButton.textContent = position;
  matchButton.title = 'View ' + total + ' in List';
  matchButton.setAttribute('aria-label', position + ', open results in List');
  if (!matchButton.isConnected) count.replaceChildren(matchButton);
}
function searchControls() {
  const on = !!query.value;
  $('.search').classList.toggle('active', on);
  $('#clear').hidden = !on;
  results.hidden = !terms().length;
  const step = listPanel.hidden && !!hits?.length;
  $('#previous-hit').hidden = $('#next-hit').hidden = !step;
  const suggest = small() && !results.hidden && listPanel.hidden && current < 0 && document.activeElement === query;
  if (suggest || results.classList.contains('suggest')) searchPreview(suggest);
  else updateCount();
}
function paintSearch() {
  if (searchFrame) cancelAnimationFrame(searchFrame);
  searchFrame = 0;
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

function search(batch = false) {
  const t = terms();
  queryVersion++;
  current = -1;
  if (!batch) query.placeholder = small() ? 'Search' : `Search ${order.length.toLocaleString('en-US')} figures`;
  const direct = t.length === 1 && exactPaper(t[0]);
  const group = reportGroups.has(t.join(' '));
  const filter = t.length && !direct && !group ? journalFilter(t) : null;
  searchPending = !!(t.length && !direct && !group && !indexed && (!filter || filter.more.length));
  if (searchPending) {
    hits = matches = null;
    highlightPattern = null;
    searchControls();
    loadSearch();
    if (!searchFrame) searchFrame = requestAnimationFrame(paintSearch);
    return;
  }
  const highlightWords = filter ? filter.more : t;
  highlightPattern = highlightWords.length && !group ? new RegExp('(' + highlightWords.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi') : null;
  hits = direct ? (!venue || direct.venue === venue ? [direct] : [])
    : t.length ? filterPapers(t, filter) : null;
  matches = hits ? new Set(hits) : null;
  searchControls();
  if (batch && listPanel.hidden && $('#menu').hidden) {
    if (!searchFrame) searchFrame = requestAnimationFrame(paintSearch);
  } else paintSearch();
}

function nextHit(step) {
  if (!indexed && !hits && terms().length) {
    pending = () => nextHit(step);
    loadSearch();
    return;
  }
  if (!hits?.length) return;
  if (small()) {
    searchPreview(false);
    query.blur();
  }
  const previous = hits[current];
  current = current < 0 ? (step > 0 ? 0 : hits.length - 1) : (current + step + hits.length) % hits.length;
  const f = hits[current];
  if (!f.authors) loadPart(f, () => {});
  if (previous?.el) updateCard(previous);
  if (f.el) updateCard(f);
  updateCount();
  fly(fitBox(cardBox(f), small() ? .95 : 1.25), 700);
}

/* ---------- Windowed list ---------- */

// Heights are estimates until the corresponding rows are on screen. Measuring
// visible rows keeps long titles and author lists intact at any display width.
const entries = [], rendered = new Map();
const stream = $('#stream');
let listHeight = 0, firstRow = -1, lastRow = -1;
function list() {
  const focused = listPanel.contains(document.activeElement) && document.activeElement.dataset.key;
  observer.disconnect();
  stream.replaceChildren();
  rendered.clear();
  firstRow = lastRow = -1;
  entries.length = 0;
  listHeight = 0;
  if (searchPending) {
    stream.style.height = '';
    stream.append(make('p', 'empty', retry.hidden ? 'Searching…' : 'Search unavailable. Please retry.'));
    return;
  }
  const compact = small();
  function add(kind, item, height) {
    entries.push({ kind, item, height, top: listHeight });
    listHeight += height;
  }
  for (const a of activeAreas()) {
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
  if (!entries.length) stream.append(make('p', 'empty',
    'No figures match this search. <a href="without-figures.html">See papers without illustrations</a>'));
  else {
    renderList();
    if (focused) focusRow(bySuffix.get(focused)) || focusRow(entries[tabRow]?.item);
  }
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
    el = make('button', 'row', `<img decoding="async" width="286" height="${f.imgH}" src="${thumb(f, 't')}" alt=""><span><b>${highlight(f.title)}</b><i></i><p></p></span>`);
    el.dataset.key = f.key;
    el.tabIndex = -1;
    const fill = () => {
      el.querySelector('b').innerHTML = highlight(f.title);
      el.querySelector('i').innerHTML = highlight(f.authors.join(', '));
      const meta = [f.group.month && articleLabel(f), captionLabel(f)].filter(Boolean);
      el.querySelector('p').innerHTML = (meta.length ? '<strong>' + esc(meta.join(' · ')) + ' · </strong>' : '') + captionHTML(f);
    };
    if (f.authors) fill();
    else {
      el.querySelector('i').textContent = f.author;
      loadPart(f, () => { if (el.isConnected) fill(); });
    }
  } else el = make(kind, '', kind === 'h2' ? esc(f.name) : highlight(f.name));
  el.dataset.index = i;
  return el;
}

// The virtual list has one Tab stop. Scrolling can recycle that row, so
// choose a visible replacement without taking focus away from the toolbar.
let tabRow = -1;
function setTabRow(i) {
  const row = rendered.get(i);
  if (!row || entries[i].kind !== 'button') return;
  if (tabRow === i && row.tabIndex === 0) return;
  if (rendered.has(tabRow)) rendered.get(tabRow).tabIndex = -1;
  tabRow = i;
  row.tabIndex = 0;
}

function focusRow(f) {
  const i = f?.listIndex;
  if (!f || entries[i]?.item !== f) return false;
  if (!rendered.has(i)) scrollToEntry(i);
  setTabRow(i);
  rendered.get(i)?.focus();
  return true;
}

function renderList() {
  if (listPanel.hidden || !entries.length) return;
  const offset = listPanel.scrollTop, margin = 440;
  const first = Math.max(0, indexAt(offset - margin) - 1);
  const last = Math.min(entries.length, indexAt(offset + innerHeight + margin) + 1);
  const focused = document.activeElement;
  const inside = focused?.matches('#stream .row');
  const anchor = inside && +focused.dataset.index;
  const keepFocus = inside && anchor >= first && anchor < last;
  if (first !== firstRow || last !== lastRow) {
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
  if (!keepFocus) {
    let i = indexAt(offset);
    while (i < last && entries[i].kind !== 'button') i++;
    if (i >= last) {
      i = last - 1;
      while (i >= first && entries[i].kind !== 'button') i--;
    }
    setTabRow(i);
    if (inside) rendered.get(tabRow)?.focus({ preventScroll: true });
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
  // Adding and observing siblings during delivery can start a WebKit
  // ResizeObserver loop. Keep the anchor now, fill the window next frame.
  requestAnimationFrame(renderList);
});

listPanel.addEventListener('scroll', renderList, { passive: true });
listPanel.addEventListener('focusin', e => {
  const b = e.target.closest('.row');
  if (b) setTabRow(+b.dataset.index);
});
listPanel.addEventListener('keydown', e => {
  const b = e.target.closest('.row');
  if (!b || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
  const step = e.key === 'ArrowUp' || e.key === 'End' ? -1 : 1;
  let i = e.key === 'Home' ? 0 : e.key === 'End' ? entries.length - 1 : +b.dataset.index + step;
  while (entries[i] && entries[i].kind !== 'button') i += step;
  e.preventDefault();
  if (entries[i]) focusRow(entries[i].item);
});

function scrollToEntry(i) {
  listPanel.scrollTop = entries[i].top;
  renderList();
}

function setList(on) {
  waitForFigure();
  pending = null;
  if (searchFrame) paintSearch();
  listPanel.hidden = !on;
  map.hidden = $('#zoom').hidden = on;
  searchControls();
  closeMenu();
  $('#view span').textContent = on ? 'Canvas' : 'List';
  $('#view').title = on ? 'Canvas' : 'List';
  $('#view').setAttribute('aria-label', $('#view').title);
  $('#view').setAttribute('aria-pressed', on);
  if (on) { list(); browseLabel(); }
  else {
    scrollX0 = scrollY0 = null;
    for (const f of mounted) updateCard(f);
    if (hits?.length && reportGroups.has(terms().join(' '))) {
      const f = hits[Math.max(0,current)];
      fly(fitBox(cardBox(f), .85), 0);
    } else draw();
  }
}

/* ---------- Session menu ---------- */

let menuYear;
function menu() {
  const editions = activeAreas().filter(a => a.count).map(area => ({
    area, sessions: area.sessions.filter(s => s.count).map(s => ({ s, n: s.count }))
  }));
  const panel = $('#menu');
  if (!editions.length) {
    panel.innerHTML = '<p>No figures match this search.</p>';
    return;
  }
  const tabs = make('div', 'editions'), entries = make('div', 'entries');
  const jump = make('div','yearjump'), programs = make('div','programs');
  const select = item => {
    menuYear = item.area.name;
    for (const b of tabs.children) b.setAttribute('aria-pressed', b.textContent === menuYear);
    const a = item.area;
    const start = make('button', '', 'Go to ' + esc(a.name));
    start.onclick = () => {
      closeMenu();
      if (!listPanel.hidden) scrollToEntry(a.sessions.find(s => s.count).listIndex-1);
      else if (matches) go(a, a.sessions.find(s => s.count));
      else focusEdition(a);
    };
    jump.replaceChildren(start);
    entries.classList.toggle('issues', a.venue === 'IMWUT');
    programs.replaceChildren();
    if (a.venue === 'IMWUT') {
      const section = make('details', '', '<summary>UbiComp sessions · all publication years</summary>');
      const container = make('div', 'entries');
      const years = make('div','program-years');
      const events = Object.keys(window.GALLERY_MAP.programs);
      const choose = year => {
        for (const b of years.children) b.setAttribute('aria-pressed', b.textContent === year);
        const keys = events.filter(n => n.split(' ')[1] === year).sort((a,b) => a.localeCompare(b, 'en', {numeric:true}));
        container.replaceChildren(...keys.map(name => {
          const b = make('button', '', '<b>' + esc(name.slice(name.indexOf('·') + 1).trim()) + '</b><span>' + window.GALLERY_MAP.programs[name].length + '</span>');
          b.title = name;
          b.setAttribute('aria-pressed', query.value === name);
          b.onclick = () => {
            closeMenu();
            query.value = name;
            search();
            if (listPanel.hidden) setList(true);
          };
          return b;
        }));
      };
      const yearsPresent = [...new Set(events.map(n=>n.split(' ')[1]))].sort();
      for (const yr of yearsPresent) {
        const b = make('button','',yr);
        b.onclick=()=>choose(yr);
        years.append(b);
      }
      const lastYear = query.value.match(/^UbiComp (\d{4})\b/i)?.[1] || String(a.year);
      section.ontoggle = () => {
        if (section.open && !container.childElementCount)
          choose(yearsPresent.includes(lastYear) ? lastYear : yearsPresent.at(-1));
      };
      section.append(years,container);
      programs.append(section);
    }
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
  panel.replaceChildren(tabs, jump, entries, programs);
  select(editions.find(item => item.area.name === menuYear) || editions[0]);
}

function closeMenu() {
  const panel = $('#menu');
  if (panel.hidden) return;
  const restore = panel.contains(document.activeElement);
  panel.hidden = true;
  panel.replaceChildren();
  $('#sessions').setAttribute('aria-expanded', false);
  if (restore) $('#sessions').focus({ preventScroll: true });
}

function go(a, s) {
  if (!listPanel.hidden) return scrollToEntry(s.listIndex);
  if (venue && venue !== a.venue && !small()) setVenue('',false);
  const full = fitBox(s, 1);
  if (full.z >= .30) return fly(full, 650);
  const matching = matches && s.figures.find(f => matches.has(f));
  if (matching) return fly(fitBox(cardBox(matching), .85), 650);
  const r = free(), width = r.r-r.l;
  const z = small() ? Math.max(.31,Math.min(.8,width/1072)) : .62;
  fly({z, x: r.l + Math.max(0, (width - s.w*z)/2) - s.x*z,
          y: r.t + Math.max(0, 27-SESSION_HEAD*z) - s.y*z}, 650);
}


/* ---------- Figure dialog ---------- */

const byKey = key => bySuffix.get(key) || byId.get(key);

function articleLabel(f) {
  const label = 'Article ' + f.article;
  if (f.printedArticle === f.article) return label;
  return label + ' (catalogue) · ' + (f.printedArticle ? 'PDF article ' + f.printedArticle : 'No number in PDF');
}

function captionLabel(f) {
  return { excerpt: 'Caption excerpt', editorial_note: 'Gallery note' }[f.notes?.caption_kind];
}

function showSource(f) {
  const box = $('#f-source'), notes = f.notes || {};
  const lines = [];
  if (notes.source_title && notes.source_title !== f.title)
    lines.push(['Title in PDF', notes.source_title]);
  if (notes.source_authors && !notes.catalog_authors) lines.push(['Authors in PDF', notes.source_authors.join(', ')]);
  box.replaceChildren(...lines.map(([label, text]) => make('p', '', '<b>' + label + '</b> ' + highlight(text))));
  if (notes.catalog_title || notes.catalog_authors) {
    const entry = make('details', '', '<summary>Catalogue entry</summary>');
    for (const text of [notes.catalog_title, notes.catalog_authors?.join(', ')]) {
      if (text) entry.append(make('p', '', highlight(text)));
    }
    box.append(entry);
  }
  box.hidden = !box.childElementCount;
  const source = $('#f-version');
  const url = f.version_url || notes.source_url;
  source.hidden = !url;
  if (url) {
    source.href = url;
    source.textContent = f.version_url ? 'arXiv ' + url.split('/').at(-1) + ' ↗'
      : notes.source_version === 'archived_author_copy' ? 'Archived author copy ↗' : 'Author copy (version unknown) ↗';
  } else source.removeAttribute('href');
}

function showImage(f, retrying = false) {
  const img = $('#f-img'), again = $('#image-retry');
  const full = f.image + '?v=' + f.v, preview = thumb(f, 't');
  $('#full-image').href = $('#image-link').href = full;
  img.hidden = false;
  again.hidden = true;
  img.width = f.width;
  img.height = f.height;
  img.alt = f.illustration + ' of ' + f.title;
  img.style.background = 'center / contain no-repeat url("' + preview + '")';
  img.onerror = () => {
    if (active !== f) return;
    again.hidden = false;
    img.onerror = () => { img.hidden = true; };
    img.src = preview;
  };
  img.src = full + (retrying ? '&retry=' + Date.now() : '');
}
$('#image-retry').onclick = () => showImage(active, true);

const dialog = $('#figure');
let openedFrom;
const copyLink = $('#copy-link'), manualLink = $('#manual-link');
let copyTimeout;
function clearCopyStatus() {
  clearTimeout(copyTimeout);
  copyLink.classList.remove('copied');
  copyLink.querySelector('span').textContent = 'Copy link';
  $('#copy-status').textContent = '';
  manualLink.hidden = true;
}
copyLink.onclick = async () => {
  const figure = active;
  const link = new URL('#' + figure.key, $('link[rel="canonical"]').href).href;
  clearCopyStatus();
  try {
    await navigator.clipboard.writeText(link);
  } catch {
    if (active !== figure || !dialog.open) return;
    manualLink.hidden = false;
    const input = manualLink.querySelector('input');
    input.value = link;
    input.focus();
    input.select();
    return;
  }
  if (active !== figure || !dialog.open) return;
  copyLink.classList.add('copied');
  copyLink.querySelector('span').textContent = 'Copied';
  $('#copy-status').textContent = 'Link copied';
  copyTimeout = setTimeout(clearCopyStatus, 2000);
};

function show(f) {
  if (!f.authors) {
    waitForFigure(f);
    loadPart(f, () => { if (wanted === f) show(f); });
    return;
  }
  waitForFigure();
  retry.hidden = true;
  const opening = !dialog.open;
  if (opening) openedFrom = f;
  active = f;
  clearCopyStatus();
  showImage(f);
  $('#f-title').innerHTML = highlight(f.title);
  $('#f-authors').innerHTML = highlight(f.authors.join(', '));
  showSource(f);
  const note = captionLabel(f);
  $('#caption-label').hidden = !note;
  $('#caption-label').textContent = note ? note + ' · ' : '';
  $('#f-caption').innerHTML = captionHTML(f);
  const fields = f.venue === 'IMWUT'
    ? [f.group.month + ' · Vol. ' + f.volume + ', Issue ' + f.group.issue, articleLabel(f),
       f.illustration + ' · p. ' + f.page, f.report]
    : [f.session, f.publication];
  $('#f-where').innerHTML = '<b>' + esc(f.where) + '</b>' + fields.filter(Boolean).map(text => '<span>' + highlight(text) + '</span>').join('');
  $('#f-link').href = 'https://doi.org/' + f.doi;
  const source = {paper: 'Paper', repository: 'Repository', arxiv: 'arXiv'}[f.license_source];
  $('#f-rights').innerHTML = f.license
    ? `${source} · <a href="${esc(f.license_url)}" target="_blank" rel="noreferrer">${esc(f.license)}</a>${f.license === 'CC BY' ? ' (version unspecified)' : ''}`
    : 'No verified open license. Ask the rights holder before reuse.';
  const alike = f.similar.map(id => byId.get(id));
  const fromSimilar = $('#similar').contains(document.activeElement);
  $('#similar').hidden = !alike.length;
  $('#similar > div').replaceChildren(...alike.map(o => {
    const b = make('button', '', `<img src="${thumb(o, 't')}" alt=""><span>${esc(o.title)}</span>`);
    b.onclick = () => show(o);
    return b;
  }));
  if (!dialog.open) {
    dialog.querySelector('.nav').after(notice);
    dialog.showModal();
    dialog.focus({ preventScroll: true });
  } else if (fromSimilar) dialog.focus({ preventScroll: true });
  dialog.scrollTop = 0;
  // Keep a single entry for the entire viewer, including next/previous and
  // similar figures. An inbound link already has its own history entry.
  if (opening && !byKey(location.hash.slice(1))) {
    history.pushState({ galleryViewer: true }, '', '#' + f.key);
  } else if (location.hash !== '#' + f.key) {
    history.replaceState(history.state, '', '#' + f.key);
  }
}

/** Steps through search results when there are any, otherwise through the canvas order. */
function step(d) {
  const f = wanted || active, pool = hits?.includes(f) ? hits : order.includes(f) ? order : F;
  show(pool[(pool.indexOf(f) + d + pool.length) % pool.length]);
}

dialog.onclose = () => {
  if (dialog.open) return;
  waitForFigure();
  clearCopyStatus();
  retry.hidden = true;
  document.body.append(notice);
  if (history.state?.galleryViewer) history.back();
  else if (byKey(location.hash.slice(1))) history.replaceState(null, '', location.pathname + location.search);
  const target = order.includes(active) && (!matches || matches.has(active)) ? active : openedFrom;
  if (listPanel.hidden) {
    if (order.includes(target)) reveal(target);
    (target.el || map).focus({ preventScroll: true });
  } else if (!focusRow(target) && !focusRow(openedFrom)) $('#view').focus();
};
for (const d of document.querySelectorAll('dialog')) d.onclick = e => { if (e.target === d) d.close(); };
$('#prev').onclick = () => step(-1);
$('#next').onclick = () => step(1);
$('#close').onclick = () => $('#figure').close();
$('#about-open').onclick = () => {
  $('#about').showModal();
  $('.about-content').scrollTop = 0;
};
$('#about-close').onclick = () => $('#about').close();
const years = F.map(f => f.year);
const venues = new Intl.ListFormat('en-US').format(venueOrder);
$('#about-count').textContent = `${venues} ${Math.min(...years)}–${Math.max(...years)} · One illustration each from ${F.length.toLocaleString('en-US')} of ${PAPERS.toLocaleString('en-US')} papers.`;
$('#about-contact').innerHTML = `To have a figure removed, write to <a href="mailto:${esc(CONTACT)}">${esc(CONTACT)}</a>. We take it down within 72 hours.`;

/* ---------- Controls ---------- */

$('#sessions').onclick = () => {
  if (searchFrame) paintSearch();
  searchPreview(false);
  if (!$('#menu').hidden) return closeMenu();
  if (!listPanel.hidden || small() || view.z >= FAR) menuYear = readingArea()?.name || menuYear;
  menu();
  $('#menu').hidden = false;
  $('#menu').scrollTop = 0;
  $('#sessions').setAttribute('aria-expanded', true);
  ($('#menu .editions [aria-pressed=true]') || $('#menu')).focus({ preventScroll: true });
};
document.addEventListener('focusin', e => {
  if (!$('#menu').hidden && !e.target.closest('#menu, #sessions')) closeMenu();
  if (results.classList.contains('suggest') && !e.target.closest('.search')) searchPreview(false);
});
$('#list').onclick = e => { closeMenu(); const b = e.target.closest('.row'); if (b) show(byKey(b.dataset.key)); };
$('#view').onclick = () => setList($('#list').hidden);
$('#zoom-in').onclick = () => fly(zoomAt(1.35), 220);
$('#zoom-out').onclick = () => fly(zoomAt(1 / 1.35), 220);
$('#zoom-reset').onclick = () => fly(zoomAt(1 / view.z), 260);
$('#fit').onclick = () => {
  if (venue && !small()) setVenue('', true);
  else if (small() && readingArea()) {
    const a = readingArea(), r = free(), y = (r.t + r.b) / 2;
    const fit = fitArea(a);
    // Restore the three-column width around the current row, even in a later year.
    fit.y = Math.min(fit.y, y - (y - view.y) * fit.z / view.z);
    fly(fit, 400);
  }
  else goHome(540);
};
query.onfocus = () => {
  if (!small()) return;
  searchControls();
  // Let immediate pastes, exact paper lookups and brief taps skip prefetch.
  if (!query.value && !navigator.connection?.saveData) warmTimer = setTimeout(loadSearch, 120);
};
query.onblur = () => clearTimeout(warmTimer);
query.oninput = () => {
  clearTimeout(warmTimer);
  waitForFigure();
  retry.hidden = true;
  pending = null;
  search(true);
};
function clearSearch() {
  query.value = '';
  query.oninput();
}
$('#clear').onclick = () => {
  clearSearch();
  if (small() && !$('#clear').matches(':focus-visible')) query.blur();
  else query.focus({ preventScroll: true });
};
$('#next-hit').onclick = () => nextHit(1);
$('#previous-hit').onclick = () => nextHit(-1);
function setVenue(name, animate = true) {
  if (name === venue && animate) {
    if (listPanel.hidden) goHome(540);
    else listPanel.scrollTop = 0;
    return;
  }
  waitForFigure();
  pending = null;
  venue = name;
  if (venue) params.set('venue', venue);
  else params.delete('venue');
  const suffix = params.toString();
  history.replaceState(null, '', location.pathname + (suffix ? '?' + suffix : ''));
  closeMenu();
  menuYear = null;
  for (const b of venueButtons) b.setAttribute('aria-pressed', b.dataset.venue === venue);
  if (small()) {
    place();
    search();
    goHome(0);
  } else {
    order = orderedFigures();
    syncFocusStyles();
    search();
    if (animate) goHome(620);
  }
}
for (const button of venueButtons) button.onclick = () => setVenue(button.dataset.venue, true);
$('#q').onkeydown = e => {
  if (e.key === 'Escape' && !e.isComposing) { clearSearch(); e.target.blur(); }
  if (e.key === 'Enter' && !e.isComposing && listPanel.hidden) nextHit(e.shiftKey ? -1 : 1);
};
addEventListener('keydown', e => {
  if (!document.documentElement.hasAttribute('data-ready')) return;
  if ($('#figure').open) {
    if (e.target.matches('input') || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === 'ArrowRight') step(1);
    if (e.key === 'ArrowLeft') step(-1);
  } else if (e.key === 'Escape' && !$('#menu').hidden) {
    closeMenu();
    $('#sessions').focus();
  } else if (e.key === 'Escape' && wanted) {
    waitForFigure();
    retry.hidden = true;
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
  gesture(e.ctrlKey || e.metaKey);
}, { passive: false });
map.addEventListener('pointerdown', e => {
  if (e.button) return;
  if (small()) {
    query.blur();
    searchPreview(false);
  }
  cancelAnimationFrame(frame);
  if (inMotion) gesture();
  closeMenu();
  pointers.set(e.pointerId, e);
  if (pointers.size === 1) moved = false;
  pinch = null;
  if (pointers.size === 2) {
    const [a, b] = pointers.values();
    pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
              x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
  }
});
addEventListener('pointermove', e => {
  const last = pointers.get(e.pointerId);
  if (!last) return;
  if (pointers.size === 1) {
    const dx = e.clientX - last.clientX, dy = e.clientY - last.clientY;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    if (!moved) map.classList.add('dragging');
    moved = true;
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
  gesture(pointers.size > 1);
});
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, e => {
  if (!pointers.delete(e.pointerId)) return;
  pinch = null;
  if (pointers.size) return;
  map.classList.remove('dragging');
  setTimeout(() => { moved = false; }); // after the click that follows a drag
});
map.addEventListener('dragstart', e => e.preventDefault());
map.addEventListener('scroll', () => {
  // Keyboard focus can scroll a button into view outside of the gesture path.
  if (!map.hidden && (Math.abs(map.scrollLeft - scrollX0) > 1 || Math.abs(map.scrollTop - scrollY0) > 1))
    map.scrollTo(scrollX0, scrollY0);
});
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
  goHome(0);
}
let wasSmall = small();
addEventListener('resize', () => {
  if (!document.documentElement.hasAttribute('data-ready')) return;
  if (small() === wasSmall) {
    // Refit the overview, while preserving a user's manual pan or zoom.
    if (view === homeView) goHome(0);
    else if (listPanel.hidden) requestDraw();
    if (!listPanel.hidden) renderList();
    return;
  }
  wasSmall = small();
  closeMenu();
  refresh();
});

if (articles && groups.length && boardLevels.length) {
  refresh();
  const linked = byKey(location.hash.slice(1));
  if (linked) show(linked);
  document.documentElement.setAttribute('data-ready', '');
}
function readFigureLocation() {
  const f = byKey(location.hash.slice(1));
  if (f) {
    if (wanted !== f && (!dialog.open || active !== f)) show(f);
  } else {
    waitForFigure();
    if (dialog.open) dialog.close();
  }
}
addEventListener('popstate', readFigureLocation);
addEventListener('hashchange', readFigureLocation);
