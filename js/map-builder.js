'use strict';

// Full Japan viewBox coordinates
const FULL_VB = [0, 0, 960, 1040];

let _svg = null;
let _prefBounds = {};     // prefCode -> {x, y, w, h} in SVG space
let _prefCentroids = {};  // prefCode -> [cx, cy]
let _animId = null;
let _currentVB = [...FULL_VB];

// ---- Map Building ----

async function buildMap() {
  _svg = document.getElementById('japan-map');
  _svg.setAttribute('viewBox', FULL_VB.join(' '));

  const W = 960, H = 1040;

  // D3 Mercator projection for main Japan
  const mainProj = d3.geoMercator()
    .center([136.5, 38.2])
    .scale(1750)
    .translate([W * 0.56, H * 0.43]);
  const mainPathFn = d3.geoPath().projection(mainProj);

  // Separate projection for Okinawa inset (bottom-left box)
  const okuProj = d3.geoMercator()
    .center([127.5, 26.5])
    .scale(1800)
    .translate([152, 962]);
  const okuPathFn = d3.geoPath().projection(okuProj);

  _addOkinawaInset();
  showLoadingMsg('地図データを読み込み中...');

  let geo;
  try {
    geo = await d3.json(
      'https://raw.githubusercontent.com/dataofjapan/land/master/japan.geojson'
    );
  } catch (e) {
    hideLoadingMsg();
    console.warn('GeoJSON fetch failed, using simplified fallback');
    _buildFallback();
    return;
  }

  hideLoadingMsg();

  geo.features.forEach(feat => {
    const code = _codeFromFeature(feat);
    if (!code) return;
    const pref = getPrefectureById(code);
    if (!pref) return;

    const isOku = code === '47';
    const fn = isOku ? okuPathFn : mainPathFn;
    const pathD = fn(feat);
    if (!pathD) return;

    // Visible path
    const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    pathEl.setAttribute('id', 'pref-' + code);
    pathEl.setAttribute('d', pathD);
    pathEl.setAttribute('class', 'prefecture');
    pathEl.addEventListener('click', () => onPrefClick(code));
    _svg.appendChild(pathEl);

    // Store bounding box for zoom
    const [[x0, y0], [x1, y1]] = fn.bounds(feat);
    _prefBounds[code] = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };

    // Store centroid for zoom center (label not shown — blank map)
    const [cx, cy] = fn.centroid(feat);
    if (!isNaN(cx) && !isNaN(cy)) {
      _prefCentroids[code] = [cx, cy];
    }
  });
}

// Handle multiple possible GeoJSON schema formats
function _codeFromFeature(feat) {
  // id field (1-47 as number)
  if (typeof feat.id === 'number' && feat.id >= 1 && feat.id <= 47) {
    return String(feat.id).padStart(2, '0');
  }
  // properties: code / ken_code / id as string/number
  const p = feat.properties || {};
  for (const key of ['id', 'code', 'ken_code', 'pref_code', 'N03_007']) {
    const n = parseInt(p[key]);
    if (n >= 1 && n <= 47) return String(n).padStart(2, '0');
  }
  // Name matching as last resort
  const nameJa = p.nam_ja || p.name_ja || p.nam || p.name || '';
  if (nameJa) {
    const short = nameJa.replace(/[都道府県]$/, '');
    const match = PREFECTURES.find(q => q.name.includes(short));
    return match?.id ?? null;
  }
  return null;
}

// Fallback: use simplified polygon paths from paths.js
function _buildFallback() {
  PREFECTURES.forEach(pref => {
    const d = PREFECTURE_PATHS[pref.id];
    if (!d) return;

    const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    pathEl.setAttribute('id', 'pref-' + pref.id);
    pathEl.setAttribute('d', d);
    pathEl.setAttribute('class', 'prefecture');
    pathEl.addEventListener('click', () => onPrefClick(pref.id));
    _svg.appendChild(pathEl);

    const lp = PREFECTURE_LABELS[pref.id];
    if (lp) {
      // Expanded hit area for tiny prefectures
      const hit = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      hit.setAttribute('cx', lp[0]); hit.setAttribute('cy', lp[1]);
      hit.setAttribute('r', '18');
      hit.setAttribute('fill', 'transparent'); hit.setAttribute('stroke', 'none');
      hit.setAttribute('pointer-events', 'all');
      hit.addEventListener('click', () => onPrefClick(pref.id));
      _svg.appendChild(hit);

      // No label — blank map
    }
  });

  // Get bounds from DOM after render
  requestAnimationFrame(() => {
    PREFECTURES.forEach(pref => {
      const el = document.getElementById('pref-' + pref.id);
      if (el) {
        const bb = el.getBBox();
        _prefBounds[pref.id] = { x: bb.x, y: bb.y, w: bb.width, h: bb.height };
      }
    });
  });
}

function _addOkinawaInset() {
  const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  r.setAttribute('x', '30'); r.setAttribute('y', '862');
  r.setAttribute('width', '252'); r.setAttribute('height', '158');
  r.setAttribute('fill', '#1a3050'); r.setAttribute('stroke', '#4a7a9a');
  r.setAttribute('stroke-width', '1.5'); r.setAttribute('rx', '6');
  _svg.appendChild(r);

  const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  t.setAttribute('x', '42'); t.setAttribute('y', '879');
  t.setAttribute('fill', '#7ecfff'); t.setAttribute('font-size', '12');
  t.textContent = '沖縄（縮小）';
  _svg.appendChild(t);
}

// ---- Loading UI ----

function showLoadingMsg(msg) {
  if (document.getElementById('loading-overlay')) return;
  const div = document.createElement('div');
  div.id = 'loading-overlay';
  div.innerHTML = `<div class="loading-spinner"></div><p>${msg}</p>`;
  document.getElementById('map-wrapper').appendChild(div);
}

function hideLoadingMsg() {
  document.getElementById('loading-overlay')?.remove();
}

// ---- Zoom Animation ----

// Prefectures with distant islands where bounds are misleading — use centroid + fixed half
const _ZOOM_HALF_OVERRIDE = {
  '13': 90,   // 東京 (Ogasawara Islands distort bounds south)
  '42': 130,  // 長崎 (many scattered islands)
  '43': 130,  // 熊本 (includes Amakusa islands)
  '46': 160,  // 鹿児島 (Amami group extends far)
  '47': 110,  // 沖縄 (inset box area)
};

function zoomToPref(code) {
  const c = _prefCentroids[code];
  const b = _prefBounds[code];
  if (!c && !b) return;

  const cx = c ? c[0] : b.x + b.w / 2;
  const cy = c ? c[1] : b.y + b.h / 2;

  let half;
  if (_ZOOM_HALF_OVERRIDE[code]) {
    half = _ZOOM_HALF_OVERRIDE[code];
  } else if (b) {
    // Use the smaller of width/height to avoid island distortion, capped at 240
    half = Math.min(Math.max(b.w, b.h) * 0.45 + 55, 240);
    half = Math.max(half, 75);
  } else {
    half = 120;
  }

  _animVB([cx - half, cy - half, half * 2, half * 2]);
}

function zoomOut() {
  _animVB([...FULL_VB]);
}

function _animVB(target, onDone) {
  if (_animId) clearTimeout(_animId);
  const start = [..._currentVB];
  const dur = 380;
  const t0 = performance.now();

  function tick() {
    const now = performance.now();
    const t = Math.min((now - t0) / dur, 1);
    const e = 1 - Math.pow(1 - t, 3); // ease-out cubic
    _currentVB = start.map((s, i) => s + (target[i] - s) * e);
    _svg.setAttribute('viewBox', _currentVB.join(' '));
    if (t < 1) {
      _animId = setTimeout(tick, 16);
    } else {
      _animId = null;
      if (onDone) onDone();
    }
  }
  _animId = setTimeout(tick, 0);
}
