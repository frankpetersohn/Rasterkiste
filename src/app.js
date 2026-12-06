// Rasterkiste – Oberfläche: Rasterplan, 3D-Vorschau, Stückliste, Export
// SPDX-License-Identifier: MIT
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { DEFAULTS, buildBox, meshArrays, toSTL, to3MF, zipFiles, unzipText } from './geom.js';

const $ = (id) => document.getElementById(id);
const STORE = 'rasterkiste-v2';
try { if (!localStorage.getItem(STORE) && localStorage.getItem('stapelbox-v2')) localStorage.setItem(STORE, localStorage.getItem('stapelbox-v2')); } catch (e) {}
const esc = (v) => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, d = 1) => Number(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

// ---------- Datenmodell ----------
const GKEYS = ['system', 'grid', 'wall', 'floor', 'divT', 'lip', 'footH', 'clearance', 'radius', 'floorR', 'floorMode'];
const BKEYS = ['nx', 'ny', 'heightU', 'heightMm', 'divX', 'divY'];
const pick = (o, ks) => Object.fromEntries(ks.map(k => [k, o[k]]));
let nextId = 1;
const newBox = (x, y, t = {}) => ({ id: nextId++, x, y, ...pick(DEFAULTS, BKEYS), nx: 1, ny: 1, ...pick(t, BKEYS.filter(k => t[k] != null)) });
function freshState() {
  nextId = 1;
  return { g: pick(DEFAULTS, GKEYS), boxes: [newBox(0, 0, { nx: 2, ny: 1, divX: 1 }), newBox(2, 0, { nx: 1, ny: 1, divX: 0 })], sel: 1,
    drawer: { on: false, w: 400, d: 300, h: 0 } };
}
let S = freshState();
function loadState(o) {
  if (!o || !Array.isArray(o.boxes)) throw new Error('Kein gültiges Layout');
  const g = { ...pick(DEFAULTS, GKEYS) };
  for (const k of GKEYS) if (o.g && o.g[k] != null) g[k] = typeof DEFAULTS[k] === 'number' ? +o.g[k] : (typeof DEFAULTS[k] === 'boolean' ? !!o.g[k] : String(o.g[k]));
  if (!['gridfinity', 'custom'].includes(g.system)) g.system = 'gridfinity';
  if (!['slope', 'flat'].includes(g.floorMode)) g.floorMode = 'slope';
  nextId = 1;
  const boxes = o.boxes.slice(0, 200).map(b => { const n = newBox(Math.max(0, b.x | 0), Math.max(0, b.y | 0));
    for (const k of BKEYS) if (Number.isFinite(+b[k])) n[k] = +b[k]; return n; });
  const d = o.drawer || {};
  S = { g, boxes, sel: boxes[0]?.id ?? null, drawer: { on: !!d.on, w: +d.w || 400, d: +d.d || 300, h: +d.h || 0 } };
}
try { const raw = localStorage.getItem(STORE); if (raw) loadState(JSON.parse(raw)); } catch (e) { S = freshState(); }

const gf = () => S.g.system === 'gridfinity';
const G = () => gf() ? 42 : S.g.grid;
const selBox = () => S.boxes.find(b => b.id === S.sel) || null;
const fitN = (mm) => Math.max(1, Math.floor((mm + 0.5) / G()));
function area() {
  if (S.drawer.on) return { cols: fitN(S.drawer.w), rows: fitN(S.drawer.d), fixed: true };
  let mx = 0, my = 0;
  for (const b of S.boxes) { mx = Math.max(mx, b.x + b.nx); my = Math.max(my, b.y + b.ny); }
  return { cols: Math.max(8, mx + 2), rows: Math.max(6, my + 2), fixed: false };
}
function fits(x, y, nx, ny, exclId) {
  if (x < 0 || y < 0) return false;
  const a = area();
  if (a.fixed && (x + nx > a.cols || y + ny > a.rows)) return false;
  return !S.boxes.some(b => b.id !== exclId && x < b.x + b.nx && b.x < x + nx && y < b.y + b.ny && b.y < y + ny);
}

// ---------- Felder ----------
const BOXF = [
  { k: 'nx', l: 'Breite', u: 'Raster', min: 1, max: 12, st: 1 },
  { k: 'ny', l: 'Tiefe', u: 'Raster', min: 1, max: 12, st: 1 },
  { k: 'heightU', l: 'Höhe', u: '× 7 mm', min: 2, max: 20, st: 1, only: 'gridfinity' },
  { k: 'heightMm', l: 'Höhe', u: 'mm', min: 15, max: 200, st: 1, only: 'custom' },
  { k: 'divX', l: 'Zwischenwände X', u: 'Stück', min: 0, max: 12, st: 1 },
  { k: 'divY', l: 'Zwischenwände Y', u: 'Stück', min: 0, max: 12, st: 1 },
];
const GLOBF = [
  { k: 'grid', l: 'Rastermaß', u: 'mm', min: 20, max: 100, st: 1, only: 'custom' },
  { k: 'wall', l: 'Wandstärke', u: 'mm', min: 0.8, max: 3, st: 0.1 },
  { k: 'floor', l: 'Bodenstärke', u: 'mm', min: 0.6, max: 3, st: 0.1 },
  { k: 'divT', l: 'Trennwandstärke', u: 'mm', min: 0.6, max: 3, st: 0.1 },
  { k: 'floorR', l: 'Bodenradius', u: 'mm', min: 0, max: 6, st: 0.5 },
  { k: 'footH', l: 'Fußhöhe', u: 'mm', min: 3, max: 10, st: 0.5, only: 'custom' },
  { k: 'clearance', l: 'Stapelspiel', u: 'mm', min: 0.1, max: 0.8, st: 0.05, only: 'custom' },
  { k: 'radius', l: 'Eckradius', u: 'mm', min: 0.5, max: 10, st: 0.25, only: 'custom' },
];
const DRF = [
  { k: 'w', l: 'Breite innen', u: 'mm', min: 40, max: 2000, st: 1 },
  { k: 'd', l: 'Tiefe innen', u: 'mm', min: 40, max: 2000, st: 1 },
  { k: 'h', l: 'Höhe innen', u: 'mm, 0 = egal', min: 0, max: 1000, st: 1 },
];
const PRESETS = [
  { n: 'Kleinteile 1×1', p: { nx: 1, ny: 1, heightU: 3, heightMm: 25, divX: 1, divY: 0 } },
  { n: 'Schrauben 2×1', p: { nx: 2, ny: 1, heightU: 6, heightMm: 45, divX: 2, divY: 0 } },
  { n: 'Sortiment 3×2', p: { nx: 3, ny: 2, heightU: 4, heightMm: 30, divX: 3, divY: 2 } },
  { n: 'Werkzeug 2×3', p: { nx: 2, ny: 3, heightU: 10, heightMm: 80, divX: 0, divY: 0 } },
];
const fieldHTML = (f, grp) => `<div class="f" data-grp="${grp}" data-k="${f.k}" data-only="${f.only || ''}">
  <label for="in-${grp}-${f.k}">${f.l}</label>
  <div class="step"><button type="button" data-d="-1" aria-label="${f.l} verringern">−</button>
  <input id="in-${grp}-${f.k}" type="number" inputmode="decimal" min="${f.min}" max="${f.max}" step="${f.st}">
  <button type="button" data-d="1" aria-label="${f.l} erhöhen">+</button></div><small>${f.u}</small></div>`;
$('boxGrid').innerHTML = BOXF.map(f => fieldHTML(f, 'b')).join('');
$('globGrid').innerHTML = GLOBF.map(f => fieldHTML(f, 'g')).join('');
$('drGrid').innerHTML = DRF.map(f => fieldHTML(f, 'd')).join('');
$('presets').innerHTML = PRESETS.map((x, i) => `<button type="button" data-i="${i}">${x.n}</button>`).join('');
const FG = { b: BOXF, g: GLOBF, d: DRF };
const target = (grp) => grp === 'b' ? selBox() : grp === 'g' ? S.g : S.drawer;

function syncUI() {
  const isGF = gf(), b = selBox();
  $('sysGF').setAttribute('aria-pressed', isGF); $('sysCU').setAttribute('aria-pressed', !isGF);
  $('sysnote').textContent = isGF
    ? 'Raster 42 mm, Höhe in 7-mm-Einheiten, passt auf Gridfinity-Grundplatten. Hohle Füße, alle Schrägen 45°: ohne Stützen druckbar.'
    : 'Freies Rastermaß. Jede Box steckt mit ihrem Fuß in einer gleich großen Box darunter. Hohler Fuß, 45°-Fasen: ohne Stützen druckbar.';
  document.querySelectorAll('.f[data-grp]').forEach(el => {
    const grp = el.dataset.grp, k = el.dataset.k, f = FG[grp].find(x => x.k === k);
    el.hidden = !!(f.only && f.only !== S.g.system);
    const t = target(grp); if (t) el.querySelector('input').value = +(+t[k]).toFixed(2);
  });
  $('boxBody').hidden = !b; $('noSel').hidden = !!b;
  $('boxTitle').textContent = b ? `Ausgewählte Box · Position ${b.x + 1}/${b.y + 1}` : 'Ausgewählte Box';
  $('lipRow').hidden = !isGF; $('lip').checked = !!S.g.lip;
  $('fmRow').hidden = !isGF; $('floorMode').value = S.g.floorMode;
  $('drOn').checked = S.drawer.on;
  document.querySelectorAll('[data-att],#del').forEach(x => x.disabled = !b);
}

function msg(t, el = 'planMsg') { $(el).textContent = t; }
function setVal(grp, k, v) {
  const f = FG[grp].find(x => x.k === k), t = target(grp); if (!t) return;
  v = Math.min(f.max, Math.max(f.min, Math.round(v / f.st) * f.st)); v = +v.toFixed(3);
  if (grp === 'b' && (k === 'nx' || k === 'ny')) {
    const nx = k === 'nx' ? v : t.nx, ny = k === 'ny' ? v : t.ny;
    if (!fits(t.x, t.y, nx, ny, t.id)) { msg('Größer geht hier nicht: Nachbarbox oder Schubladenrand im Weg.'); syncUI(); return; }
  }
  t[k] = v; msg('');
  if (grp === 'g' && k === 'grid' || grp === 'd') clampToDrawer();
  changed();
}
document.querySelector('.side').addEventListener('click', (e) => {
  const sb = e.target.closest('.step button'); if (!sb) return;
  const el = sb.closest('.f'), f = FG[el.dataset.grp].find(x => x.k === el.dataset.k), t = target(el.dataset.grp);
  if (t) setVal(el.dataset.grp, f.k, t[f.k] + f.st * +sb.dataset.d);
});
document.querySelector('.side').addEventListener('change', (e) => {
  const inp = e.target.closest('.step input'); if (!inp) return;
  const el = inp.closest('.f'), v = parseFloat(String(inp.value).replace(',', '.'));
  if (Number.isFinite(v)) setVal(el.dataset.grp, el.dataset.k, v); else syncUI();
});
$('lip').addEventListener('change', () => { S.g.lip = $('lip').checked; changed(); });
$('floorMode').addEventListener('change', () => { S.g.floorMode = $('floorMode').value; changed(); });
$('sysGF').addEventListener('click', () => { S.g.system = 'gridfinity'; clampToDrawer(); changed(); });
$('sysCU').addEventListener('click', () => { S.g.system = 'custom'; clampToDrawer(); changed(); });
$('drOn').addEventListener('change', () => { S.drawer.on = $('drOn').checked; clampToDrawer(); changed(); fitSoon = true; });
$('presets').addEventListener('click', (e) => {
  const bt = e.target.closest('button'), b = selBox(); if (!bt || !b) return;
  const p = PRESETS[+bt.dataset.i].p;
  if (!fits(b.x, b.y, p.nx, p.ny, b.id)) { msg('Vorlage passt hier nicht: zu wenig Platz um die Box.'); return; }
  Object.assign(b, p); msg(''); changed();
});

function clampToDrawer() {
  if (!S.drawer.on) return;
  const out = S.boxes.filter(b => !fits(b.x, b.y, b.nx, b.ny, b.id)).length;
  if (out) msg(`${out} Box${out > 1 ? 'en liegen' : ' liegt'} außerhalb der Schublade oder überlappt. Rot markiert.`);
}

// ---------- Box-Aktionen ----------
function select(id) { S.sel = id; changed(false); }
function attach(dir) {
  const b = selBox(); if (!b) return;
  let x = b.x, y = b.y;
  if (dir === 'right') x += b.nx; if (dir === 'left') x -= b.nx; if (dir === 'back') y += b.ny; if (dir === 'front') y -= b.ny;
  if ((x < 0 || y < 0) && !S.drawer.on) {               // Layout verschieben, um vorne/links Platz zu schaffen
    const dx = Math.max(0, -x), dy = Math.max(0, -y);
    S.boxes.forEach(o => { o.x += dx; o.y += dy; }); x += dx; y += dy;
  }
  if (!fits(x, y, b.nx, b.ny)) { msg('Dort ist kein Platz für eine gleich große Box.'); return; }
  const n = newBox(x, y, b); S.boxes.push(n); S.sel = n.id; msg(''); changed(); fitSoon = true;
}
document.querySelectorAll('[data-att]').forEach(bt => bt.addEventListener('click', () => attach(bt.dataset.att)));
$('addFree').addEventListener('click', () => {
  const t = selBox() || { nx: 1, ny: 1 }, a = area();
  for (let y = 0; y < a.rows + 2; y++) for (let x = 0; x < a.cols + 2; x++)
    if (fits(x, y, t.nx, t.ny)) { const n = newBox(x, y, t); S.boxes.push(n); S.sel = n.id; msg(''); changed(); fitSoon = true; return; }
  msg('Kein freier Platz mehr in der Schublade.');
});
function delSel() {
  if (!selBox()) return;
  S.boxes = S.boxes.filter(b => b.id !== S.sel); S.sel = S.boxes[S.boxes.length - 1]?.id ?? null; changed(); fitSoon = true;
}
$('del').addEventListener('click', delSel);
function moveSel(dx, dy) {
  const b = selBox(); if (!b) return;
  if (fits(b.x + dx, b.y + dy, b.nx, b.ny, b.id)) { b.x += dx; b.y += dy; msg(''); changed(false); }
  else msg('Dort ist belegt oder außerhalb.');
}
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input,select,textarea')) return;
  const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  if (k && selBox()) { e.preventDefault(); moveSel(...k); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && selBox()) { e.preventDefault(); delSel(); }
  else if (e.key === 'Escape') select(null);
});

// ---------- Rasterplan (SVG) ----------
const svg = $('planSvg');
let planS = 30, drag = null;
const invalidIds = () => new Set(S.boxes.filter(b => !fits(b.x, b.y, b.nx, b.ny, b.id)).map(b => b.id));
function renderPlan() {
  const a = area(), wrap = $('plan');
  const avail = wrap.clientWidth - 20 || 300;
  planS = Math.max(14, Math.min(44, Math.floor(avail / a.cols)));
  const s = planS, W = a.cols * s, H = a.rows * s, Y = (y, ny) => (a.rows - y - ny) * s;
  svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  let h = `<rect width="${W}" height="${H}" fill="var(--bg)"/>`;
  for (let i = 0; i <= a.cols; i++) h += `<line x1="${i * s}" y1="0" x2="${i * s}" y2="${H}" stroke="var(--line)"/>`;
  for (let j = 0; j <= a.rows; j++) h += `<line x1="0" y1="${j * s}" x2="${W}" y2="${j * s}" stroke="var(--line)"/>`;
  const bad = invalidIds();
  for (const b of S.boxes) {
    const moving = drag && drag.mode === 'move' && drag.id === b.id && drag.moved;
    const sel = b.id === S.sel, x = b.x * s, y = Y(b.y, b.ny), w = b.nx * s, hh = b.ny * s;
    h += `<g data-id="${b.id}" style="cursor:grab;opacity:${moving ? .35 : 1}"><rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${hh - 4}" rx="4"
      fill="${sel ? 'var(--acc)' : 'var(--acc2)'}" stroke="${bad.has(b.id) ? 'var(--bad)' : sel ? 'var(--ink)' : 'none'}" stroke-width="${bad.has(b.id) ? 2.5 : 1.5}"/>`;
    if (s * Math.min(b.nx, b.ny) >= 26) {
      const lab = `${b.nx}×${b.ny}`, sub = gf() ? `${b.heightU}u` : `${b.heightMm}`;
      h += `<text x="${x + w / 2}" y="${y + hh / 2 - 2}" text-anchor="middle" font-size="13" font-weight="600" fill="${sel ? '#fff' : 'var(--ink)'}">${lab}</text>
        <text x="${x + w / 2}" y="${y + hh / 2 + 12}" text-anchor="middle" font-size="11" fill="${sel ? '#fff' : 'var(--mute)'}">${sub}</text>`;
    }
    h += '</g>';
  }
  if (drag && drag.prev) {
    const p = drag.prev;
    h += `<rect x="${p.x * s + 2}" y="${Y(p.y, p.ny) + 2}" width="${p.nx * s - 4}" height="${p.ny * s - 4}" rx="4" fill="${p.ok ? 'var(--acc)' : 'var(--bad)'}" fill-opacity=".35" stroke="${p.ok ? 'var(--acc)' : 'var(--bad)'}" stroke-dasharray="5 3" stroke-width="2" pointer-events="none"/>`;
  }
  svg.innerHTML = h;
}
function cellAt(e) {
  const r = svg.getBoundingClientRect(), a = area(), k = r.width / (a.cols * planS);
  return { x: Math.floor((e.clientX - r.left) / k / planS), y: a.rows - 1 - Math.floor((e.clientY - r.top) / k / planS), px: e.clientX, py: e.clientY };
}
svg.addEventListener('pointerdown', (e) => {
  const c = cellAt(e), g = e.target.closest('[data-id]');
  svg.setPointerCapture(e.pointerId); $('plan').focus({ preventScroll: true });
  if (g) { const b = S.boxes.find(o => o.id === +g.dataset.id); S.sel = b.id; drag = { mode: 'move', id: b.id, ox: c.x - b.x, oy: c.y - b.y, c0: c }; changed(false); }
  else drag = { mode: 'draw', c0: c };
});
svg.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const c = cellAt(e); drag.moved = drag.moved || Math.hypot(c.px - drag.c0.px, c.py - drag.c0.py) > 4;
  if (!drag.moved) return;
  if (drag.mode === 'move') {
    const b = S.boxes.find(o => o.id === drag.id), x = c.x - drag.ox, y = c.y - drag.oy;
    drag.prev = { x, y, nx: b.nx, ny: b.ny, ok: fits(x, y, b.nx, b.ny, b.id) };
  } else {
    const x = Math.min(c.x, drag.c0.x), y = Math.min(c.y, drag.c0.y), nx = Math.abs(c.x - drag.c0.x) + 1, ny = Math.abs(c.y - drag.c0.y) + 1;
    drag.prev = { x, y, nx: Math.min(nx, 12), ny: Math.min(ny, 12), ok: fits(x, y, Math.min(nx, 12), Math.min(ny, 12)) };
  }
  renderPlan();
});
svg.addEventListener('pointerup', () => {
  if (!drag) return;
  const d = drag; drag = null;
  if (d.mode === 'move' && d.moved && d.prev) {
    if (d.prev.ok) { const b = S.boxes.find(o => o.id === d.id); b.x = d.prev.x; b.y = d.prev.y; msg(''); }
    else msg('Dort ist belegt oder außerhalb: Box bleibt an ihrem Platz.');
  } else if (d.mode === 'draw') {
    if (d.moved && d.prev && d.prev.ok) {
      const t = selBox() || {}, n = newBox(d.prev.x, d.prev.y, { heightU: t.heightU, heightMm: t.heightMm, nx: d.prev.nx, ny: d.prev.ny, divX: 0, divY: 0 }); S.boxes.push(n); S.sel = n.id; msg(''); fitSoon = true;
    } else if (d.moved) msg('Fläche ist belegt oder liegt außerhalb.');
    else S.sel = null;
  }
  changed(false);
});
svg.addEventListener('pointercancel', () => { drag = null; renderPlan(); });
const roPlan = new ResizeObserver(() => renderPlan()); roPlan.observe($('plan'));

// ---------- 3D-Szene ----------
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.localClippingEnabled = true;
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(35, 1, 1, 20000);
cam.up.set(0, 0, 1);
const controls = new OrbitControls(cam, renderer.domElement);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(-120, -200, 300); scene.add(sun);
const fillL = new THREE.DirectionalLight(0xffffff, 0.6); fillL.position.set(200, 150, 100); scene.add(fillL);
const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const mk = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0, flatShading: true, side: THREE.DoubleSide, ...o });
const matSel = mk(0xf26a1b), matOther = mk(0xe9a27a), matBad = mk(0xd32f2f), matDrag = mk(0xf26a1b, { transparent: true, opacity: 0.6 });
const matGhost = mk(0x9aa1ab, { transparent: true, opacity: 0.45, depthWrite: false });
const meshes = new Map(); let ghost = null, bed = null, frame = null, M = null;
const cache = new Map();                    // Schlüssel -> {geo, info, arrays}

const keyOf = (b) => JSON.stringify([S.g, pick(b, BKEYS)]);
const params = (b) => ({ ...S.g, ...pick(b, BKEYS) });
function toGeometry(a) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(a.pos.length / a.np * 3);
  for (let i = 0, j = 0; i < a.pos.length; i += a.np, j += 3) { pos[j] = a.pos[i]; pos[j + 1] = a.pos[i + 1]; pos[j + 2] = a.pos[i + 2]; }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(a.tri), 1));
  g.computeVertexNormals();
  return g;
}
function build(b) {
  const k = keyOf(b); if (cache.has(k)) return cache.get(k);
  const { manifold, info } = buildBox(M, params(b));
  const a = meshArrays(manifold); manifold.delete();
  const arrays = { pos: a.pos.slice(), np: a.np, tri: a.tri.slice() };
  const e = { geo: toGeometry(arrays), info, arrays }; cache.set(k, e); return e;
}
const center = (b) => [(b.x + b.nx / 2) * G(), (b.y + b.ny / 2) * G()];

function drawBed() {
  for (const o of [bed, frame]) if (o) { scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
  const a = area(), g = G(), pts = [];
  const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  for (let i = 0; i <= a.cols; i++) pts.push(i * g, 0, 0, i * g, a.rows * g, 0);
  for (let j = 0; j <= a.rows; j++) pts.push(0, j * g, 0, a.cols * g, j * g, 0);
  let geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  bed = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: dark ? 0x353b44 : 0xc5cad1 })); bed.position.z = -0.05; scene.add(bed);
  frame = null;
  if (S.drawer.on) {
    const { w, d } = S.drawer, h = 0.1;
    geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, h, w, 0, h, w, d, h, 0, d, h], 3));
    frame = new THREE.LineLoop(geo, new THREE.LineBasicMaterial({ color: dark ? 0xeceef1 : 0x16181c })); scene.add(frame);
  }
}

let building = false, pending = false;
async function syncScene() {
  if (!M) return;
  if (building) { pending = true; return; }
  building = true;
  const st = $('status'); const t0 = performance.now();
  try {
    const todo = S.boxes.filter(b => !cache.has(keyOf(b)));
    let n = 0;
    for (const b of todo) {
      if (cache.has(keyOf(b))) continue;
      st.className = 'status'; st.textContent = `rechnet ${++n} / ${todo.length} …`;
      await new Promise(r => setTimeout(r, 0));
      build(b);
    }
    // Cache aufräumen
    const used = new Set(S.boxes.map(keyOf));
    for (const [k, e] of cache) if (!used.has(k)) { e.geo.dispose(); cache.delete(k); }
    placeMeshes();
    drawBed(); renderInfo();
    st.textContent = `${S.boxes.length} Box${S.boxes.length === 1 ? '' : 'en'}` + (todo.length ? ` · ${fmt(performance.now() - t0, 0)} ms` : '');
    $('expSTL').disabled = $('ex3MF').disabled = !S.boxes.length;
    if (fitSoon) { fitView(!firstFit); fitSoon = false; firstFit = false; }
  } catch (e) {
    st.className = 'status err'; st.textContent = 'Geometrie nicht möglich: Werte prüfen'; console.error(e);
  }
  building = false;
  if (pending) { pending = false; syncScene(); }
}
function placeMeshes() {
  const bad = invalidIds(), alive = new Set();
  for (const b of S.boxes) {
    const e = cache.get(keyOf(b)); if (!e) continue;
    let m = meshes.get(b.id);
    if (!m) { m = new THREE.Mesh(e.geo, matOther); m.userData.id = b.id; scene.add(m); meshes.set(b.id, m); }
    m.geometry = e.geo;
    const [cx, cy] = center(b); if (!(drag3 && drag3.id === b.id)) m.position.set(cx, cy, 0);
    m.material = bad.has(b.id) ? matBad : b.id === S.sel ? matSel : matOther;
    alive.add(b.id);
  }
  for (const [id, m] of meshes) if (!alive.has(id)) { scene.remove(m); meshes.delete(id); }
  if (ghost) { scene.remove(ghost); ghost = null; }
  const b = selBox();
  if (b && cache.has(keyOf(b))) {
    const e = cache.get(keyOf(b)), [cx, cy] = center(b);
    ghost = new THREE.Mesh(e.geo, matGhost); ghost.position.set(cx, cy, e.info.stackZ); ghost.visible = $('ghost').checked; scene.add(ghost);
    clip.constant = -cy;
  }
  const cut = $('cut').checked;
  for (const m of [matSel, matGhost]) { m.clippingPlanes = cut ? [clip] : []; m.needsUpdate = true; }
}

function bounds() {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, h = 10;
  for (const b of S.boxes) {
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.nx); y1 = Math.max(y1, b.y + b.ny);
    const e = cache.get(keyOf(b)); if (e) h = Math.max(h, e.info.H + ($('ghost').checked && b.id === S.sel ? e.info.stackZ : 0));
  }
  if (!S.boxes.length) { const a = area(); x0 = 0; y0 = 0; x1 = a.cols; y1 = a.rows; }
  const g = G(); return { cx: (x0 + x1) / 2 * g, cy: (y0 + y1) / 2 * g, w: (x1 - x0) * g, d: (y1 - y0) * g, h };
}
let fitSoon = true, firstFit = true;
function fitView(keepDir) {
  const B = bounds(), rad = Math.hypot(B.w, B.d, B.h) / 2;
  const vf = cam.fov * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * cam.aspect);
  const dist = rad / Math.sin(Math.min(vf, hf) / 2) * 1.08;
  const dir = keepDir ? cam.position.clone().sub(controls.target).normalize() : new THREE.Vector3(-0.5, -0.78, 0.6).normalize();
  controls.target.set(B.cx, B.cy, B.h / 2);
  cam.position.copy(controls.target).addScaledVector(dir, dist); controls.update();
}
function resize() { const w = stage.clientWidth, h = stage.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
new ResizeObserver(() => { resize(); if (!firstFit) fitView(true); }).observe(stage);
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, cam); });
$('ghost').addEventListener('change', () => { placeMeshes(); fitView(true); });
$('cut').addEventListener('change', placeMeshes);
$('reset').addEventListener('click', () => fitView(false));

// Boxen in der 3D-Ansicht ziehen
const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
let drag3 = null;
function groundAt(e) {
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), cam);
  const p = new THREE.Vector3(); return { hit: ray.ray.intersectPlane(ground, p) ? p : null, objs: ray.intersectObjects([...meshes.values()], false) };
}
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const { hit, objs } = groundAt(e); if (!objs.length || !hit) return;
  const id = objs[0].object.userData.id, b = S.boxes.find(o => o.id === id); if (!b) return;
  e.stopImmediatePropagation(); S.sel = id; const [cx, cy] = center(b);
  drag3 = { id, dx: hit.x - cx, dy: hit.y - cy, x: b.x, y: b.y, px: e.clientX, py: e.clientY, moved: false };
  controls.enabled = false; renderer.domElement.setPointerCapture(e.pointerId); changed(false);
}, { capture: true });
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!drag3) return;
  drag3.moved = drag3.moved || Math.hypot(e.clientX - drag3.px, e.clientY - drag3.py) > 4;
  const { hit } = groundAt(e); if (!hit || !drag3.moved) return;
  const b = S.boxes.find(o => o.id === drag3.id), g = G();
  const x = Math.round((hit.x - drag3.dx) / g - b.nx / 2), y = Math.round((hit.y - drag3.dy) / g - b.ny / 2);
  drag3.x = x; drag3.y = y; drag3.ok = fits(x, y, b.nx, b.ny, b.id);
  const m = meshes.get(b.id); m.position.set((x + b.nx / 2) * g, (y + b.ny / 2) * g, 0);
  m.material = drag3.ok ? matDrag : matBad;
  if (ghost) ghost.visible = false;
});
const end3 = () => {
  if (!drag3) return;
  const d = drag3; drag3 = null; controls.enabled = true;
  const b = S.boxes.find(o => o.id === d.id);
  if (d.moved) { if (d.ok) { b.x = d.x; b.y = d.y; msg(''); } else msg('Dort ist belegt oder außerhalb: Box bleibt an ihrem Platz.'); }
  changed(false);
};
renderer.domElement.addEventListener('pointerup', end3);
renderer.domElement.addEventListener('pointercancel', end3);

// ---------- Maßblatt + Stückliste ----------
const PLA = 1.24, FIL = Math.PI * 0.875 ** 2;
function groups() {
  const m = new Map();
  for (const b of S.boxes) { const k = keyOf(b); if (!m.has(k)) m.set(k, { k, b, n: 0 }); m.get(k).n++; }
  return [...m.values()].sort((a, b) => b.b.nx * b.b.ny - a.b.nx * a.b.ny || b.n - a.n);
}
const label = (b) => `${b.nx}×${b.ny}, ${gf() ? `${b.heightU} u` : `${b.heightMm} mm`}`;
const fname = (b, n) => {
  const s = gf() ? `gridfinity_${b.nx}x${b.ny}x${b.heightU}u` : `stapelbox_${S.g.grid}mm_${b.nx}x${b.ny}x${b.heightMm}`;
  return `${s}_${b.divX + 1}x${b.divY + 1}fach_${n}stk`;
};
function renderInfo() {
  const b = selBox(), e = b && cache.get(keyOf(b));
  $('sheetSub').textContent = b ? label(b) : '';
  if (e) {
    const i = e.info, g = i.volume / 1000 * PLA, m = i.volume / FIL / 1000;
    const rows = [['Außenmaß B × T', `${fmt(i.W)} × ${fmt(i.D)} mm`], ['Gesamthöhe', `${fmt(i.H)} mm`],
      ['Fächer', `${i.compX} × ${i.compY} = ${i.compX * i.compY}`], ['Fach-Innenmaß', `${fmt(i.compW)} × ${fmt(i.compD)} mm`],
      ['Nutzbare Höhe ab Boden', `${fmt(i.usableH - i.zFloor)} mm`], ['Material (PLA, 100 % Füllung)', `≈ ${fmt(g, 0)} g · ${fmt(m, 1)} m`]];
    if (S.drawer.on && S.drawer.h > 0 && i.H > S.drawer.h) rows.push(['Schublade', `<span class="warn">${fmt(i.H - S.drawer.h)} mm zu hoch</span>`]);
    $('sheet').innerHTML = rows.map(r => `<tr><td>${r[0]}</td><td class="num">${r[1]}</td></tr>`).join('');
    $('dims').textContent = `${S.boxes.length} Box${S.boxes.length === 1 ? '' : 'en'} · ausgewählt ${fmt(i.W)} × ${fmt(i.D)} × ${fmt(i.H)} mm`;
  } else { $('sheet').innerHTML = '<tr><td>Keine Box ausgewählt.</td><td></td></tr>'; $('dims').textContent = `${S.boxes.length} Box${S.boxes.length === 1 ? '' : 'en'}`; }
  let tg = 0, tn = 0;
  $('bom').innerHTML = groups().map(({ k, b, n }) => {
    const i = cache.get(k)?.info; if (!i) return '';
    const g = i.volume / 1000 * PLA; tg += g * n; tn += n;
    const hi = S.drawer.on && S.drawer.h > 0 && i.H > S.drawer.h ? ' <span class="warn">zu hoch</span>' : '';
    return `<tr><td class="num">${n}×</td><td>${esc(label(b))}, ${b.divX + 1}×${b.divY + 1} Fächer${hi}</td><td class="num">${fmt(i.W)} × ${fmt(i.D)} × ${fmt(i.H)}</td><td class="num">${fmt(g, 0)}</td></tr>`;
  }).join('') || '<tr><td colspan="4">Noch keine Boxen.</td></tr>';
  $('bomFoot').innerHTML = tn ? `<tr><td class="num">${tn}×</td><td colspan="2">Gesamt PLA ≈ ${fmt(tg / PLA * 1000 / FIL / 1000, 1)} m Filament (1,75 mm)</td><td class="num">${fmt(tg, 0)} g</td></tr>` : '';
  // Schublade
  if (S.drawer.on) {
    const a = area(), g = G(), used = S.boxes.reduce((s, b) => s + b.nx * b.ny, 0);
    $('drInfo').textContent = `Passt ${a.cols} × ${a.rows} Rasterfelder (${a.cols * a.rows}), belegt ${used}. Rest ${fmt(S.drawer.w - (a.cols * g - 0.5))} mm in der Breite, ${fmt(S.drawer.d - (a.rows * g - 0.5))} mm in der Tiefe.`;
  } else $('drInfo').textContent = 'Aus: Die Arbeitsfläche wächst mit dem Layout.';
}

// ---------- Speichern, Export ----------
let dl = null;
if (window.claude && window.claude.use) window.claude.use('downloads').then(d => { dl = d; }).catch(() => {});
async function save(filename, data, okText) {
  try {
    if (dl) { await dl.save({ filename, data: data instanceof Uint8Array ? new Blob([data]) : data }); }
    else {
      const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
      const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    msg(okText, 'msg');
  } catch (e) { msg(e && e.code === 'declined' ? 'Speichern abgebrochen.' : 'Speichern hier nicht möglich' + (e && e.code ? ` (${e.code})` : '') + '.', 'msg'); }
}
const layoutJSON = () => JSON.stringify({ app: 'rasterkiste', version: 2, g: S.g, drawer: S.drawer,
  boxes: S.boxes.map(b => ({ x: b.x, y: b.y, ...pick(b, BKEYS) })) }, null, 1);
function csv() {
  const L = [['Anzahl', 'Box', 'Breite Raster', 'Tiefe Raster', 'Höhe', 'Fächer', 'Außen B mm', 'Außen T mm', 'Höhe mm', 'g pro Stück', 'Datei'].join(';')];
  for (const { k, b, n } of groups()) {
    const i = cache.get(k).info;
    L.push([n, label(b), b.nx, b.ny, gf() ? `${b.heightU} u` : `${b.heightMm} mm`, `${b.divX + 1}x${b.divY + 1}`,
      fmt(i.W), fmt(i.D), fmt(i.H), fmt(i.volume / 1000 * PLA, 0), fname(b, n)].map(v => `"${String(v).replace(/"/g, '""')}"`).join(';'));
  }
  return '﻿' + L.join('\r\n');
}
async function exportZip(kind) {
  if (building || S.boxes.some(b => !cache.has(keyOf(b)))) { msg('Einen Moment, die Boxen werden noch berechnet.', 'msg'); return; }
  const files = groups().map(({ k, b, n }) => {
    const a = cache.get(k).arrays, name = fname(b, n);
    return [`${name}.${kind}`, kind === 'stl' ? toSTL(a) : to3MF(a, name)];
  });
  files.push(['stueckliste.csv', csv()], ['rasterkiste_layout.json', layoutJSON()]);
  msg('ZIP wird gepackt …', 'msg');
  const zip = await zipFiles(files);
  await save(`rasterkiste_${kind}.zip`, zip, `ZIP mit ${files.length - 2} Boxtyp${files.length - 2 === 1 ? '' : 'en'} gespeichert.`);
}
$('expSTL').addEventListener('click', () => exportZip('stl'));
$('ex3MF').addEventListener('click', () => exportZip('3mf'));
$('saveLayout').addEventListener('click', () => save('rasterkiste_layout.json', layoutJSON(), 'Layout gespeichert.'));
$('saveCSV').addEventListener('click', () => save('stueckliste.csv', csv(), 'Stückliste gespeichert.'));
$('loadFile').addEventListener('change', async () => {
  const f = $('loadFile').files[0]; if (!f) return;
  try {
    const buf = new Uint8Array(await f.arrayBuffer());
    const isZip = buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b;   // "PK"
    const text = isZip ? await unzipText(buf, 'layout.json') : new TextDecoder().decode(buf);
    if (text == null) throw new Error('Im ZIP ist keine Layoutdatei');
    loadState(JSON.parse(text)); msg(`Layout aus „${f.name}“ geladen.`, 'msg'); fitSoon = true; changed();
  }
  catch (e) { msg('Die Datei enthält kein gültiges Rasterkiste-Layout (erwartet: JSON oder Export-ZIP).', 'msg'); }
  $('loadFile').value = '';
});
$('resetAll').addEventListener('click', () => {
  if ($('resetAll').dataset.arm) { S = freshState(); delete $('resetAll').dataset.arm; $('resetAll').textContent = 'Neu beginnen'; fitSoon = true; changed(); msg('Neues Layout.', 'msg'); }
  else { $('resetAll').dataset.arm = 1; $('resetAll').textContent = 'Wirklich alles löschen?'; setTimeout(() => { delete $('resetAll').dataset.arm; $('resetAll').textContent = 'Neu beginnen'; }, 4000); }
});

// ---------- Ablauf ----------
let tm = null;
function changed(rebuild = true) {
  try { localStorage.setItem(STORE, layoutJSON()); } catch (e) {}
  syncUI(); renderPlan();
  if (!M) return;
  clearTimeout(tm);
  if (rebuild || building || S.boxes.some(b => !cache.has(keyOf(b)))) tm = setTimeout(syncScene, 120);
  else { placeMeshes(); renderInfo(); drawBed(); }
}
syncUI(); renderPlan();
(async () => {
  try {
    M = await Module({ locateFile: () => wasmUrl }); M.setup();
    resize(); syncScene();
  } catch (e) {
    $('status').className = 'status err'; $('status').textContent = 'Geometrie-Kern konnte nicht geladen werden'; console.error(e);
  }
})();
