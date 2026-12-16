// ===== main.js (проект 2, одноэтажный дом): сцена, камеры, виды, слои, аннотации, интерфейс в стиле BIM-программы =====
// габариты здания (внешний контур)
const BB = (() => {
  if (typeof LAYOUT === 'undefined') return { x0: 0, x1: 12, z0: 0, z1: 10 };
  if (LAYOUT.bbox) return LAYOUT.bbox;
  const e = LAYOUT.ext || [[0, 0], [12, 0], [12, 10], [0, 10]];
  return { x0: Math.min(...e.map((p) => p[0])), x1: Math.max(...e.map((p) => p[0])), z0: Math.min(...e.map((p) => p[1])), z1: Math.max(...e.map((p) => p[1])) };
})();
const QUALITY = (() => {
  // по умолчанию — высокое качество на всех устройствах (современные телефоны тянут); при реальных тормозах включится эконом-режим
  try { return 'high'; }
  catch (e) { return 'high'; }
})();
let quality = QUALITY;

// безопасный доступ к элементам: если элемента ещё нет (лента строится позже) — заглушка, а не падение
const __noEl = { textContent: '', innerHTML: '', value: '', title: '', dataset: {}, style: {}, disabled: false,
  classList: { add() {}, remove() {}, toggle() { return false; }, contains() { return false; } },
  addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {}, getAttribute() { return null; },
  appendChild() {}, querySelector() { return null; }, querySelectorAll() { return []; }, focus() {}, blur() {}, scrollIntoView() {},
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
  offsetWidth: 0, offsetHeight: 0, clientWidth: 0, clientHeight: 0, __missing: true };
const $ = (id) => document.getElementById(id) || (console.warn('нет элемента #' + id), __noEl);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function showError(where, e) {
  console.error(where, e);
  const box = $('err');
  if (!box) return;
  box.style.display = 'block';
  const line = document.createElement('div');
  line.textContent = '⚠ ' + where + ': ' + (e && e.message ? e.message : String(e));
  box.appendChild(line);
}
window.addEventListener('unhandledrejection', (ev) => showError('Ошибка', ev.reason));
(window.__errs || []).forEach((m) => showError('Ошибка', m));

function toast(text, ms = 2600) {
  const t = $('toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
async function progress(p, text) {
  $('loaderBar').style.width = p + '%';
  $('loaderText').textContent = text;
  await nextFrame(); await nextFrame();
}

// ---------- рендерер: точные цвета систем, без тонмаппинга и постобработки ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance', stencil: false });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const IS_TOUCH_Q = (() => { try { return ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0; } catch (e) { return false; } })();
// мягкая «контактная» тень вокруг основания дома (дешёвая имитация затенения у земли)
function makeContactShadow() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const u = Math.abs(x / 255 - 0.5) * 2, v = Math.abs(y / 255 - 0.5) * 2;
    const du = Math.max(0, u - 0.62) / 0.38, dv = Math.max(0, v - 0.62) / 0.38;
    const d = Math.min(1, Math.hypot(du, dv));
    const a = Math.pow(1 - d, 2.2) * 0.55;
    const i = (y * 256 + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 0; img.data[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  const F = BB;
  const w = (F.x1 - F.x0) + 3.2, d = (F.z1 - F.z0) + 3.2;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.set((F.x0 + F.x1) / 2, ((typeof LAYOUT !== 'undefined' && LAYOUT.groundY != null) ? LAYOUT.groundY : -0.45) + 0.012, (F.z0 + F.z1) / 2);
  m.renderOrder = 1;
  return m;
}
const pixelRatioFor = (q) => Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : 1.5);
renderer.setPixelRatio(pixelRatioFor(quality));

// ---------- визуальные стили (кромки, фон) — модуль revitrender.js; при сбое — обычная отрисовка ----------
function stubRevit() {
  let st = 'shaded';
  return { isStub: true, render: (sc, c) => renderer.render(sc, c), setSize() {}, setStyle(v) { st = v; }, getStyle: () => st,
    setEnabled() {}, invalidate() {}, dispose() {} };
}
let revit = null;
try { if (typeof createRevitRenderer === 'function') revit = createRevitRenderer(renderer, { background: 'auto' }); }
catch (e) { showError('Визуальный стиль', e); revit = null; }
if (!revit || typeof revit.render !== 'function') revit = stubRevit();
const invalidate = () => { try { if (revit && revit.invalidate) revit.invalidate(); } catch (e) { /* ignore */ } };

// ---------- видовое окно: между лентой, диспетчером проекта и строкой состояния ----------
const VP = { x: 0, y: 0, w: Math.max(1, window.innerWidth), h: Math.max(1, window.innerHeight) };
const isDesk = () => window.innerWidth >= 900;
function measureView() {
  const W = window.innerWidth, H = window.innerHeight;
  const root = document.documentElement.style;
  const rib = $('ribbon') ? $('ribbon').getBoundingClientRect() : { bottom: 120 };
  const stt = $('status') ? $('status').getBoundingClientRect() : { top: H - 22 };
  const desk = isDesk();
  const statusH = Math.max(0, H - stt.top);
  root.setProperty('--vt-side', Math.round(rib.bottom) + 'px');
  root.setProperty('--vb-side', Math.round(statusH) + 'px');
  const top = Math.round(rib.bottom + (desk ? 24 : 0));
  const left = desk && $('side') ? Math.round($('side').getBoundingClientRect().width) : 0;
  const bottom = Math.round(statusH + (desk ? 26 : 32));
  VP.x = left; VP.y = top; VP.w = Math.max(1, W - left); VP.h = Math.max(1, H - top - bottom);
  root.setProperty('--vl', left + 'px');
  root.setProperty('--vt', top + 'px');
  root.setProperty('--vb', bottom + 'px');
  const c = renderer.domElement;
  c.style.width = VP.w + 'px'; c.style.height = VP.h + 'px';
}
measureView();
renderer.setSize(VP.w, VP.h, false);

const scene = new THREE.Scene();
scene.background = revit.isStub ? new THREE.Color(0xeef0f2) : null;

// ---------- камеры ----------
const camera = new THREE.PerspectiveCamera(40, VP.w / VP.h, 0.1, 800);
camera.position.set((BB.x0 + BB.x1) / 2 + 16, 11.5, (BB.z0 + BB.z1) / 2 + 20);
const ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 500);
let orthoViewH = 20;
let cam = camera; // активная камера
let navTool = 'orbit'; // инструмент панели навигации: 'orbit' | 'pan'

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set((BB.x0 + BB.x1) / 2, 1.0, (BB.z0 + BB.z1) / 2);
controls.enableDamping = true;
controls.dampingFactor = 0.1;
controls.minDistance = 3;
controls.maxDistance = 70;
controls.minZoom = 0.35;
controls.maxZoom = 14;
controls.maxPolarAngle = Math.PI * 0.495;
controls.screenSpacePanning = true;
controls.rotateSpeed = 0.7;
controls.autoRotateSpeed = 0.55;

const CENTER = new THREE.Vector3((BB.x0 + BB.x1) / 2, 0, (BB.z0 + BB.z1) / 2);
const GROUND_Y = (typeof LAYOUT !== 'undefined' && LAYOUT.groundY != null) ? LAYOUT.groundY : -0.45;

function setOrthoFrustum(viewH) {
  orthoViewH = viewH;
  const a = VP.w / VP.h;
  ortho.left = -viewH * a / 2; ortho.right = viewH * a / 2;
  ortho.top = viewH / 2; ortho.bottom = -viewH / 2;
  ortho.updateProjectionMatrix();
}
function useCamera(c) {
  cam = c;
  controls.object = c;
}
function setControlsRotate(on) {
  controls.enableRotate = on;
  const rot = on && navTool !== 'pan';
  controls.touches = { ONE: rot ? THREE.TOUCH.ROTATE : THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
  controls.mouseButtons = { LEFT: rot ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: rot ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE };
}
setControlsRotate(true);

// ---------- свет: нейтральный, как в «Реалистичном» стиле Revit ----------
const hemi = new THREE.HemisphereLight(0xeaf1ff, 0x7a7268, 0.55);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2e0, 3.6);
{
  const dir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 48), THREE.MathUtils.degToRad(35));
  sun.position.copy(CENTER).addScaledVector(dir, 60);
  const sc = sun.shadow.camera;
  sc.left = -16; sc.right = 16; sc.top = 16; sc.bottom = -16; sc.near = 1; sc.far = 160;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.025;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 3;
}
sun.target.position.copy(CENTER);
scene.add(sun, sun.target);
const fill = new THREE.DirectionalLight(0xdfe8ff, 0.22);
fill.position.set(-30, 18, -25);
scene.add(fill);
const LIGHT_BASE = { hemi: 0.55, sun: 3.6, fill: 0.22 };

const state = {
  mode: '3d', auto: false, tagsAll: true, shadows: true, ghostAll: false, vstyle: 'shaded', detail: 2, scaleIdx: 1,
  layers: {
    walls: true, windows: true, slabs: true, shafts: true, site: true, roof: true, grid: true,
    ufh: true, insul: true, controls: true, tagCtrl: true, pipes: true, radiators: true, fancoils: true, pipesFC: true, condensate: true, dhw: true, boiler: true, outdoor: true,
    tagRooms: true, tagUfh: true, tagRad: true, tagFC: true, tagPipes: true, tagEquip: true, dims: true,
  },
};

let mats = null;

// ---------- сетка и оси здания ----------
const gridItems = [];
function markTexture(txt) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#343a40'; g.lineWidth = 6; g.stroke();
  g.fillStyle = '#212529'; g.font = 'bold 62px system-ui, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(txt, 64, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
// Оси здания — автоматически: наружный контур (вершины) + основные перегородки (длиной ≥ 35 % габарита)
function autoAxes() {
  const L = (typeof LAYOUT !== 'undefined') ? LAYOUT : {};
  const xs = [], zs = [];
  const ext = L.ext || [[BB.x0, BB.z0], [BB.x1, BB.z0], [BB.x1, BB.z1], [BB.x0, BB.z1]];
  for (const p of ext) { xs.push(p[0]); zs.push(p[1]); }
  const W0 = BB.x1 - BB.x0, D0 = BB.z1 - BB.z0;
  for (const w of (L.walls || [])) {
    const [ax, az] = w.a, [bx, bz] = w.b;
    if (Math.abs(ax - bx) < 1e-6 && Math.abs(az - bz) >= D0 * 0.35) xs.push(ax);
    if (Math.abs(az - bz) < 1e-6 && Math.abs(ax - bx) >= W0 * 0.35) zs.push(az);
  }
  const merge = (arr, tol) => { const o = []; arr.slice().sort((a, b) => a - b).forEach((v) => { if (!o.length || v - o[o.length - 1] > tol) o.push(v); }); return o; };
  const LET = 'АБВГДЕЖИКЛМНПРСТУФШЭЮЯ';
  const AXv = merge(xs, 0.6).slice(0, 12), AZv = merge(zs, 0.6).slice(0, LET.length);
  return { AX: AXv.map((x, i) => [String(i + 1), x]), AZ: AZv.map((z, i) => [LET[i], z]) };
}
function buildGrid() {
  const y = GROUND_Y + 0.012;
  const grid = new THREE.GridHelper(60, 60, 0xb6bcc2, 0xd3d7db);
  grid.position.set(CENTER.x, y, CENTER.z);
  grid.material.transparent = true; grid.material.opacity = 0.75; grid.material.depthWrite = false;
  scene.add(grid); gridItems.push(grid);

  // Оси: цифровые по X, буквенные по Z (по наружным стенам и основным перегородкам)
  const { AX, AZ } = autoAxes();
  const pts = [];
  const zA = BB.z0 - 3.2, zB = BB.z1 + 3.2, xA = BB.x0 - 3.2, xB = BB.x1 + 3.2;
  for (const [, x] of AX) pts.push(x, y, zA + 0.45, x, y, zB - 0.45);
  for (const [, z] of AZ) pts.push(xA + 0.45, y, z, xB - 0.45, y, z);
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const lines = new THREE.LineSegments(lg, new THREE.LineDashedMaterial({ color: 0x6c757d, dashSize: 0.55, gapSize: 0.18, transparent: true, opacity: 0.85 }));
  lines.computeLineDistances();
  lines.raycast = () => {};
  scene.add(lines); gridItems.push(lines);

  const plane = new THREE.PlaneGeometry(0.9, 0.9);
  const mk = (txt, x, z) => {
    const m = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: markTexture(txt), transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, y + 0.004, z); m.renderOrder = 4; m.raycast = () => {};
    scene.add(m); gridItems.push(m);
  };
  for (const [t, x] of AX) { mk(t, x, zA); mk(t, x, zB); }
  for (const [t, z] of AZ) { mk(t, xA, z); mk(t, xB, z); }
}

// ---------- контурные линии рёбер (как «Затенение с кромками») ----------
const edgeMat = new THREE.LineBasicMaterial({ color: 0x3b3f44, transparent: true, opacity: 0.55 });
const edgeMatLight = new THREE.LineBasicMaterial({ color: 0x495057, transparent: true, opacity: 0.4 });
let edgeBudget = 300000; // сегментов
function addEdges(mesh, deg, mat) {
  if (!revit.isStub) return 0; // кромки рисует модуль визуальных стилей (экранные, без швов сегментов)
  if (!mesh || !mesh.isMesh || mesh.isInstancedMesh || !mesh.geometry || edgeBudget <= 0) return 0;
  const pos = mesh.geometry.attributes.position;
  if (!pos || pos.count > 120000) return 0;
  let eg;
  try { eg = new THREE.EdgesGeometry(mesh.geometry, deg); } catch (e) { return 0; }
  const n = eg.attributes.position.count / 2;
  if (n > edgeBudget) { eg.dispose(); return 0; }
  edgeBudget -= n;
  const ls = new THREE.LineSegments(eg, mat || edgeMat);
  ls.raycast = () => {};
  ls.renderOrder = 1;
  mesh.add(ls);
  return n;
}

// ---------- отопление в цветах систем ----------
const ENG_HEAT = {
  insul: 0x495057, brass: 0xd4a72c, chrome: 0xced4da, steel: 0xadb5bd, graphite: 0x495057, enamel: 0xfbfbfa,
  radWhite: 0xf8f9fa, casing: 0xdee2e6, shroud: 0x343a40, whitePl: 0xf1f3f5, redTank: 0xe03131, blueTank: 0x1c7ed6,
  pumpGreen: 0x2f9e44, pumpRed: 0xe03131, castIron: 0x495057, foil: 0xd0ebff, damper: 0xa5d8ff, concrete: 0xc4c7ca,
  fan: 0x343a40, grille: 0x495057, handleRed: 0xe03131, handleBlue: 0x1c7ed6,
};
const FLOW_COL = { supply: 0xe03131, ret: 0x1c7ed6, dhw: 0xf08c00, cold: 0x22b8cf, feedSup: 0xe03131, feedRet: 0x1c7ed6,
  x1: 0x0ca678, x2: 0x087f5b, kn: 0xae3ec9, t3: 0xf08c00, t4: 0xd9480f, b1: 0x22b8cf, t1: 0xe03131, t2: 0x1c7ed6 };
const PIPE_MATS = new Set(['supply', 'ret', 'dhw', 'cold', 'feedSup', 'feedRet', 'ufh', 'insul', 'brass', 'chrome', 'foil', 'damper', 'glassFl', 'screen', 'gauge', 'lamp', 'ledG',
  'x1', 'x2', 'kn', 't1', 't2', 't3', 't4', 'b1', 'eps', 'clip']);
const PICK_TINT = { dhwTank: 0x74c0fc, bufferTank: 0xced4da, backupBoiler: 0xf8f9fa, heatPump: 0xdee2e6 };
function engineeringHeating(h) {
  if (!h || !h.root) return;
  const cache = new Map();
  const flat = (color, side) => {
    const k = color + '|' + side;
    if (!cache.has(k)) cache.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, side, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    return cache.get(k);
  };
  const tuned = new Set();
  h.root.traverse((m) => {
    if (!m.isMesh || m.isInstancedMesh || !m.material || Array.isArray(m.material)) return;
    const parts = (m.name || '').split(':');
    if (parts[0] !== 'heat') return;
    const layer = parts[1], mk = parts[2];
    let pick = '';
    for (let o = m.parent; o; o = o.parent) { if (o.userData && o.userData.pick) { pick = o.userData.pick; break; } }
    if (FLOW_COL[mk] != null || mk === 'ufh') {
      const mat = m.material;
      if (!tuned.has(mat)) {
        tuned.add(mat);
        if (FLOW_COL[mk] != null) mat.color.set(FLOW_COL[mk]);
        mat.metalness = 0; mat.roughness = 0.7;
        if (mat.emissiveIntensity != null) mat.emissiveIntensity = Math.min(mat.emissiveIntensity, 0.3);
        if ('clearcoat' in mat) mat.clearcoat = 0;
        mat.needsUpdate = true;
      }
    } else if (ENG_HEAT[mk] != null) {
      let col = ENG_HEAT[mk];
      if (PICK_TINT[pick] != null && (mk === 'casing' || mk === 'enamel' || mk === 'whitePl')) col = PICK_TINT[pick];
      m.material = flat(col, m.material.side);
    }
    // кромки — только у оборудования и радиаторов, не у труб
    if ((layer === 'boiler' || layer === 'outdoor' || layer === 'fancoils' || layer === 'radiators') && !PIPE_MATS.has(mk)) addEdges(m, 30, edgeMatLight);
  });
}

function onResize() {
  measureView();
  camera.aspect = VP.w / VP.h;
  camera.updateProjectionMatrix();
  setOrthoFrustum(orthoViewH);
  renderer.setSize(VP.w, VP.h, false);
  try { revit.setSize(VP.w, VP.h, renderer.getPixelRatio()); } catch (e) { showError('Визуальный стиль', e); }
  labelsDirty = true;
}
window.addEventListener('resize', onResize);

function applyQuality(q) {
  quality = q;
  const pr = pixelRatioFor(q);
  renderer.setPixelRatio(state.mode === 'walk' && IS_TOUCH ? Math.min(pr, 1.5) : pr);
  // тени включены всегда; качество меняет только разрешение карты теней и плотность пикселей
  sun.castShadow = state.shadows;
  const ms = q === 'high' ? (IS_TOUCH_Q ? 2048 : 4096) : 2048;
  if (sun.shadow.mapSize.x !== ms) { sun.shadow.mapSize.set(ms, ms); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  onResize();
  $('qTxt').textContent = q === 'high' ? 'Качество: высокое' : 'Качество: эконом';
  $('btnQuality').classList.toggle('on', q === 'high');
  invalidate();
}

// ---------- модели ----------
let house = null, heating = null, annot = null;
let houseItems = [], heatItems = [], annotItems = [], pickables = [], rooms = [];
const pickMap = new Map();

// ---------- виды и видимость ----------
const FY0 = (typeof LAYOUT !== 'undefined' && LAYOUT.floorY) ? LAYOUT.floorY[0] : 0;
const CEIL_H = (typeof LAYOUT !== 'undefined' && LAYOUT.ceilH) ? LAYOUT.ceilH : 3.0;
const ISO_DIR = new THREE.Vector3(Math.sin(Math.PI / 4) * Math.cos(0.6155), Math.sin(0.6155), Math.cos(Math.PI / 4) * Math.cos(0.6155));
const CX = CENTER.x, CZ = CENTER.z;
const BW = BB.x1 - BB.x0, BD = BB.z1 - BB.z0;
// разрез: LAYOUT.view.section.z, иначе — через центр холла/коридора (самое «проходное» помещение), иначе через центр дома; взгляд с юга
const SEC_Z = (() => {
  const L = (typeof LAYOUT !== 'undefined') ? LAYOUT : {};
  if (L.view && L.view.section && typeof L.view.section.z === 'number') return L.view.section.z;
  const rs = (L.rooms || []).filter((r) => /hall|corr|холл|коридор/i.test(r.id + ' ' + r.name));
  if (rs.length) { const r = rs.sort((a, b) => ((b.rect[2] - b.rect[0]) * (b.rect[3] - b.rect[1])) - ((a.rect[2] - a.rect[0]) * (a.rect[3] - a.rect[1])))[0]; return (r.rect[1] + r.rect[3]) / 2; }
  return (BB.z0 + BB.z1) / 2;
})();
const BR = (() => {
  const L = (typeof LAYOUT !== 'undefined') ? LAYOUT : {};
  const t = L.tech && L.tech.boilerRoom; if (Array.isArray(t)) return t;
  const r = (L.rooms || []).find((x) => x.tech || /boiler|котел|котёл/i.test(x.id + ' ' + x.name));
  return r ? r.rect : [BB.x0, BB.z0, BB.x0 + 2, BB.z0 + 2];
})();
const BRC = [(BR[0] + BR[2]) / 2, (BR[1] + BR[3]) / 2];
const MODES = {
  '3d':    { hide: [], ghost: [], persp: [[CX + BW * 1.05, Math.max(BW, BD) * 0.7, CZ + BD * 1.25], [CX, 1.0, CZ]], annot: ['dims', 'tagEquip', 'tagCtrl'], fitAll: true },
  iso:     { hide: ['roof'], ghost: [], ortho: { dir: ISO_DIR, target: [CX, 1.0, CZ], fit: [Math.max(BW, BD) * 1.35, Math.max(BW, BD) * 1.85], rotate: true }, annot: 'all' },
  plan:    { hide: ['roof'], ghost: [], ortho: { dir: 'top', target: [CX, FY0, CZ], fit: [BD + 3.5, BW + 3.5] }, clipY: FY0 + 1.2, annot: 'all',
             hideAnnot: ['tagFC'] },
  ceiling: { hide: ['roof'], ghost: [], ortho: { dir: 'top', target: [CX, FY0, CZ], fit: [BD + 3.5, BW + 3.5] }, clipY: FY0 + 2.95, annot: 'all',
             hideLayers: ['ufh'], hideAnnot: ['tagUfh'] },
  section: { hide: [], ghost: [], ortho: { dir: 'front', target: [CX, 1.6, SEC_Z], fit: [5.4, BW + 1.8] }, clipZ: SEC_Z, annot: 'all' },
  xray:    { hide: ['roof'], ghost: [0], persp: [[CX - BW * 0.9, Math.max(BW, BD) * 0.8, CZ + BD * 1.15], [CX, 0.8, CZ]], annot: 'all', fitAll: true },
  boiler:  { hide: ['roof'], ghost: [0], persp: [[BRC[0] + 4.2, 5.0, BRC[1] + 4.6], [BRC[0] - 0.3, 0.9, BRC[1] - 0.1]], annot: ['tagEquip', 'tagPipes'] },
  walk:    { hide: [], ghost: [], annot: ['tagEquip', 'tagFC', 'tagCtrl'], walk: true },
  node:    { hide: ['roof'], ghost: [0], annot: [], node: true },     // узел обвязки крупным планом
};
const GHOST_KINDS = ['wall', 'extWall', 'facade', 'ceiling', 'lintel', 'shaft', 'door'];
const ARCH_LAYER = { wall: 'walls', extWall: 'walls', lintel: 'walls', facade: 'walls', window: 'windows', door: 'windows',
  floorSlab: 'slabs', shaft: 'shafts', site: 'site', porch: 'site', roof: 'roof' };
const ghostMat = new THREE.MeshStandardMaterial({ color: 0xa9b8c7, transparent: true, opacity: 0.12, roughness: 0.9, metalness: 0, depthWrite: false, side: THREE.DoubleSide });
const clipPlaneY = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.2);
const clipPlaneZ = new THREE.Plane(new THREE.Vector3(0, 0, -1), SEC_Z);

function isFloorHidden(floor) {
  if (MODES[state.mode].hide.includes(floor)) return true;
  if (floor === 'roof' && !state.layers.roof) return true;
  return false;
}

function setGhost(obj, on) {
  obj.traverse((m) => {
    if (!m.isMesh) return;
    if (on) {
      if (!m.userData.__orig) { m.userData.__orig = m.material; m.userData.__cs = m.castShadow; }
      m.material = ghostMat; m.castShadow = false; m.renderOrder = 2;
    } else if (m.userData.__orig) {
      m.material = m.userData.__orig; m.castShadow = m.userData.__cs;
      m.userData.__orig = null; m.renderOrder = 0;
    }
  });
}

function applyClipping() {
  const M = MODES[state.mode];
  if (M.clipY != null) { clipPlaneY.constant = M.clipY; renderer.clippingPlanes = [clipPlaneY]; }
  else if (M.clipZ != null) { clipPlaneZ.constant = M.clipZ; renderer.clippingPlanes = [clipPlaneZ]; }
  else renderer.clippingPlanes = [];
}
function layerOn(layer) {
  const M = MODES[state.mode];
  if (M.hideLayers && M.hideLayers.includes(layer)) return false;
  return state.layers[layer] !== false;
}

let INSUL_MESHES = null;
const INSUL_RX = /foil|eps|утепл|insboard/i;
function insulMeshes() {
  if (INSUL_MESHES) return INSUL_MESHES;
  INSUL_MESHES = [];
  for (const it of heatItems) { if (it && it.object) it.object.traverse((m) => { if (m.isMesh && INSUL_RX.test(m.name || '')) INSUL_MESHES.push(m); }); }
  return INSUL_MESHES;
}
function applyVisibility() {
  const M = MODES[state.mode];
  for (const it of houseItems) {
    if (!it || !it.object) continue;
    const arch = ARCH_LAYER[it.kind];
    const v = !isFloorHidden(it.floor) && (!arch || state.layers[arch] !== false);
    it.object.visible = v;
    setGhost(it.object, v && GHOST_KINDS.includes(it.kind) && (M.ghost.includes(it.floor) || (state.ghostAll && !M.walk)));
  }
  for (const it of heatItems) {
    if (!it || !it.object) continue;
    it.object.visible = layerOn(it.layer) && !isFloorHidden(it.floor);
  }
  for (const m of insulMeshes()) m.visible = state.layers.insul !== false;
  for (const it of annotItems) {
    if (!it || !it.object) continue;
    it.object.visible = state.tagsAll && state.layers[it.layer] !== false && !isFloorHidden(it.floor) && annotAllowed(it.layer);
  }
  gridItems.forEach((g) => { g.visible = state.layers.grid && !M.walk; });
  applyClipping();
  invalidate();
}

// ---------- камера: перелёты (перспектива) и ортогональные виды ----------
let flight = null;
function flyTo(pos, tgt, dur = 1.1) {
  const p1 = new THREE.Vector3().fromArray(pos), t1 = new THREE.Vector3().fromArray(tgt);
  const aspect = VP.w / VP.h;
  if (aspect < 1) p1.sub(t1).multiplyScalar(1 + (1 - aspect) * 0.95).add(t1); // портрет — отъехать дальше
  flight = { cam: camera, p0: camera.position.clone(), t0: controls.target.clone(), p1, t1, start: performance.now(), dur: dur * 1000 };
}
function stepFlight(now) {
  if (!flight) return;
  const k = Math.min(1, (now - flight.start) / flight.dur);
  const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  const fc = flight.cam || camera;
  fc.position.lerpVectors(flight.p0, flight.p1, e);
  controls.target.lerpVectors(flight.t0, flight.t1, e);
  if (fc !== camera) fc.lookAt(controls.target);
  if (k >= 1) flight = null;
}
function clampTarget() {
  const t = controls.target;
  t.x = THREE.MathUtils.clamp(t.x, BB.x0 - 15, BB.x1 + 15);
  t.z = THREE.MathUtils.clamp(t.z, BB.z0 - 15, BB.z1 + 15);
  t.y = THREE.MathUtils.clamp(t.y, GROUND_Y, 9);
  if (cam === camera && camera.position.y < GROUND_Y + 0.4) camera.position.y = GROUND_Y + 0.4;
}
// дистанция камеры, чтобы весь дом (габарит BW × BD × 4 м) влез в кадр при любом соотношении сторон экрана
function fitPersp(pos, target) {
  const t = new THREE.Vector3().fromArray(target), d = new THREE.Vector3().fromArray(pos).sub(t).normalize();
  const R = 0.5 * Math.hypot(BW, BD, 4.5);
  const fv = THREE.MathUtils.degToRad(camera.fov) / 2, a = VP.w / Math.max(1, VP.h);
  const half = Math.min(fv, Math.atan(Math.tan(fv) * a));
  return t.addScaledVector(d, (R / Math.sin(half)) * 1.02).toArray();
}
function setupOrtho(o) {
  const a = VP.w / VP.h;
  const viewH = Math.max(o.fit[0], o.fit[1] / a);
  useCamera(ortho);
  ortho.zoom = 1;
  setOrthoFrustum(viewH);
  const t = new THREE.Vector3().fromArray(o.target);
  let d;
  if (o.dir === 'top') d = new THREE.Vector3(0, 1, 0.0002);
  else if (o.dir === 'front') d = new THREE.Vector3(0, 0, 1);
  else d = o.dir.clone();
  ortho.position.copy(t).addScaledVector(d.normalize(), 90);
  ortho.up.set(0, 1, 0);
  controls.target.copy(t);
  ortho.lookAt(t);
  setControlsRotate(!!o.rotate);
  controls.maxPolarAngle = o.rotate ? Math.PI * 0.495 : Math.PI;
  controls.update();
}

function setMode(mode) {
  if (!MODES[mode]) return;
  if (mode === 'node') return;                 // узел открывается только через enterNode(id)
  if (state.mode === 'node') cleanupNode();
  lodDirty = true;
  const wasWalk = state.mode === 'walk';
  state.mode = mode;
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  document.body.dataset.mode = mode;
  updateViewChrome(mode);
  flight = null;
  const M = MODES[mode];
  if (M.walk) {
    useCamera(camera);
    applyVisibility();
    if (!wasWalk) enterWalk();
    return;
  }
  if (wasWalk) exitWalk();
  applyVisibility();
  // в разрезе и на плане тени от перекрытия/стен затемняют сечение — как в Revit, без теней
  sun.castShadow = state.shadows && M.clipZ == null && M.clipY == null;
  if (M.ortho) {
    state.auto = state.auto && !!M.ortho.rotate;
    controls.autoRotate = state.auto;
    $('btnAuto').classList.toggle('on', state.auto);
    setupOrtho(M.ortho);
    invalidate();
  } else {
    if (cam !== camera) {
      // из ортогонального вида — начинаем облёт с той же точки обзора
      camera.position.copy(controls.target).add(new THREE.Vector3(14, 10, 16));
    }
    useCamera(camera);
    setControlsRotate(true);
    controls.maxPolarAngle = Math.PI * 0.495;
    flyTo(M.fitAll ? fitPersp(M.persp[0], M.persp[1]) : M.persp[0], M.persp[1]);
  }
  annotRefresh();
}

// ---------- метки: помещения + инженерные аннотации ----------
const labelEls = [];
function annotAllowed(layer) {
  const M0 = MODES[state.mode];
  if (M0.hideAnnot && M0.hideAnnot.includes(layer)) return false;
  const A = M0.annot;
  if (A === 'all') return true;
  if (!A) return false;
  // линии-размеры и выноски показываем в любом виде, где включены (кроме прогулки)
  return A.includes(layer);
}
function roomArea(id) {
  const r = (LAYOUT.rooms || []).find((x) => x.id === id);
  if (!r) return null;
  return roomAreaOf(r);
}
function buildLabels() {
  const box = $('labels');
  box.innerHTML = '';
  labelEls.length = 0;
  const list = [];
  const aLabels = (annot && Array.isArray(annot.labels)) ? annot.labels : [];
  const hasRoomTags = aLabels.some((l) => l && l.layer === 'tagRooms');
  if (!hasRoomTags) {
    for (const r of rooms) {
      const a = roomArea(r.id);
      list.push({ id: 'room-' + r.id, layer: 'tagRooms', floor: r.floor, priority: 6,
        pos: r.center && r.center.clone ? r.center.clone() : new THREE.Vector3(r.center.x, r.center.y, r.center.z),
        html: '<b>' + esc(r.name) + '</b>' + (a ? '<span>' + a.toFixed(1).replace('.', ',') + ' м²</span>' : '') });
    }
  }
  for (const l of aLabels) {
    if (!l || !l.pos) continue;
    const pos = l.pos.isVector3 ? l.pos.clone() : new THREE.Vector3(l.pos.x, l.pos.y, l.pos.z);
    list.push({ id: l.id, layer: l.layer || 'tagEquip', floor: l.floor != null ? l.floor : 0, priority: l.priority || 1, pos,
      html: l.html != null ? String(l.html) : esc(l.text) });
  }
  list.sort((a, b) => b.priority - a.priority);
  for (const L of list) {
    const el = document.createElement('div');
    el.className = 'rl rl-' + L.layer;
    el.innerHTML = L.html;
    el.style.display = 'none';
    box.appendChild(el);
    labelEls.push({ el, pos: L.pos, layer: L.layer, floor: L.floor, priority: L.priority, w: 0, h: 0, shown: false });
  }
}
let labelsDirty = true;
function annotRefresh() { labelsDirty = true; }
const _v = new THREE.Vector3();
const _rects = [];
// ---- скрытие подписей за стенами/перекрытиями: луч от подписи к камере ----
const OCC_KINDS = ['wall', 'extWall', 'lintel', 'floorSlab', 'roof', 'shaft', 'door'];
const occRay = new THREE.Raycaster();
const _od = new THREE.Vector3(), _oo = new THREE.Vector3();
let occT = 0, occIdx = 0, occluders = [];
// подписи прячутся и за оборудованием (баки, котельная, фанкойлы, радиаторы, наружный блок, шкафы коллекторов)
const OCC_LAYERS = ['boiler', 'outdoor', 'fancoils', 'radiators'];
function collectOccluders() {
  occluders = [];
  for (const it of houseItems) {
    if (!it || !it.object || !OCC_KINDS.includes(it.kind)) continue;
    it.object.traverse((m) => { if (m.isMesh) occluders.push(m); });
  }
  for (const it of heatItems) {
    if (!it || !it.object || !OCC_LAYERS.includes(it.layer)) continue;
    it.object.traverse((m) => { if (m.isMesh && !m.isInstancedMesh && !(m.material && m.material.transparent)) occluders.push(m); });
  }
}
function isOccluded(pos) {
  // в «Рентгене» полупрозрачные стены тоже закрывают подписи — текст не просвечивает сквозь объекты
  const list = occluders.filter((m) => visibleChain(m));
  if (!list.length) return false;
  let far;
  if (cam === camera) { _od.copy(camera.position).sub(pos); far = _od.length() - 0.1; _od.normalize(); }
  else { cam.getWorldDirection(_od); _od.negate(); far = 400; }
  _oo.copy(pos).addScaledVector(_od, 0.12);
  occRay.set(_oo, _od); occRay.near = 0; occRay.far = Math.max(0, far);
  const hits = occRay.intersectObjects(list, false);
  for (const h of hits) {
    let clipped = false;
    for (const pl of renderer.clippingPlanes) if (pl.distanceToPoint(h.point) < 0) { clipped = true; break; }
    if (!clipped) return true;
  }
  return false;
}
function updateOcclusion(dt) {
  if (!occluders.length && houseItems.length) collectOccluders();
  // проверяем порциями, чтобы не нагружать кадр: ~25 подписей за кадр
  const n = labelEls.length; if (!n) return;
  const per = Math.min(n, 40);
  for (let k = 0; k < per; k++) {
    const L = labelEls[occIdx % n]; occIdx++;
    L.occ = L.cand ? isOccluded(L.pos) : false;
  }
}
function updateLabels() {
  updateOcclusion();
  const M = MODES[state.mode];
  const w = VP.w, h = VP.h;
  const persp = cam === camera;
  // дальность показа подписей по слоям: издалека видны только крупные (помещения), мелкие — при приближении
  const LAYER_D = { tagRooms: 18, tagEquip: 10, tagFC: 8, tagRad: 7, tagUfh: 7, tagPipes: 6, tagCtrl: 3, dims: 40, tagNode: 99 };
  const span = persp ? 0 : ((cam.top - cam.bottom) / (cam.zoom || 1)) * 0.6; // для орто-видов — «эквивалентная дальность» по масштабу
  _rects.length = 0;
  for (const L of labelEls) {
    let show = state.tagsAll && state.layers[L.layer] !== false && annotAllowed(L.layer) && !isFloorHidden(L.floor)
      && (!M.labelFloors || M.labelFloors.includes(L.floor));
    if (show && M.clipZ != null && L.pos.z > M.clipZ + 0.25) show = false;
    let fade = 1;
    if (show) {
      const lim = M.walk ? Math.min(6, LAYER_D[L.layer] || 8) : (LAYER_D[L.layer] || 8);
      const d = persp ? cam.position.distanceTo(L.pos) : span;
      if (d > lim) show = false; else fade = Math.max(0.15, Math.min(1, (lim - d) / (lim * 0.3)));
    }
    L.cand = show;
    if (show && !L.prevCand) L.occ = isOccluded(L.pos);   // новая подпись в кадре — проверяем сразу, без мигания
    L.prevCand = show;
    if (show && L.occ) show = false;
    let x = 0, y = 0;
    if (show) {
      _v.copy(L.pos).project(cam);
      if (_v.z > 1 || _v.z < -1 || Math.abs(_v.x) > 1.05 || Math.abs(_v.y) > 1.05) show = false;
      else { x = (_v.x * 0.5 + 0.5) * w; y = (-_v.y * 0.5 + 0.5) * h; }
    }
    if (show) {
      if (!L.w) { L.el.style.display = 'block'; L.el.style.transform = 'translate(-9999px,-9999px)'; L.w = L.el.offsetWidth || 60; L.h = L.el.offsetHeight || 18; L.shown = true; }
      const lead = (L.layer === 'dims');
      const r = lead ? [x - L.w / 2 - 2, y - L.h / 2 - 1, x + L.w / 2 + 2, y + L.h / 2 + 1] : [x - L.w / 2 - 2, y - L.h - 1, x + L.w / 2 + 2, y - 14];
      for (const q of _rects) { if (r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]) { show = false; break; } }
      if (show) {
        _rects.push(r);
        L.el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,' + (lead ? '-50%' : '-100%') + ')';
        const o = fade.toFixed(2); if (L.op !== o) { L.el.style.opacity = o; L.op = o; }
      }
    }
    if (show !== L.shown) { L.el.style.display = show ? 'block' : 'none'; L.shown = show; }
  }
  labelsDirty = false;
}

// ---------- выбор оборудования ----------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let selected = null; // { object, key, restore: [] }
function visibleChain(o) { while (o) { if (!o.visible) return false; o = o.parent; } return true; }

function equipCardHTML(key) {
  const e = (typeof EQUIPMENT !== 'undefined' && EQUIPMENT[key]) || { title: key };
  let html = '<div class="eq-kind">' + esc(e.inCatalog ? 'Каталог greenlight.tj' : 'Оборудование · типовая позиция') + '</div>';
  html += '<div class="eq-title">' + esc(e.title || key) + '</div>';
  const mm = [e.brand, e.model].filter((x) => x && x !== 'TBD').join(' · ');
  if (mm) html += '<div class="eq-model">' + esc(mm) + '</div>';
  if (Array.isArray(e.specs) && e.specs.length) {
    html += '<table class="specs">' + e.specs.map((s) => '<tr><td>' + esc(s[0]) + '</td><td>' + esc(s[1]) + '</td></tr>').join('') + '</table>';
  }
  if (e.qty) html += '<div class="eq-note">Количество в проекте: ' + esc(e.qty) + '</div>';
  if (e.price) html += '<div class="eq-price">' + esc(e.price) + '</div>';
  if (e.note) html += '<div class="eq-note">' + esc(e.note) + '</div>';
  const url = e.url || 'https://greenlight.tj';
  html += '<a class="eq-link" href="' + esc(url) + '" target="_blank" rel="noopener">Открыть на greenlight.tj</a>';
  return html;
}
function openSheet(key) {
  renderProps(key);
  const e = (typeof EQUIPMENT !== 'undefined' && EQUIPMENT[key]) || { title: key };
  setStatus('Выбран: ' + (e.title || key) + (e.model && e.model !== 'TBD' ? ' · ' + e.model : ''));
  if (!isDesk()) {
    $('sheetBody').innerHTML = propsHTML(key);
    $('sheet').classList.add('open');
  }
}
function closeSheet() { $('sheet').classList.remove('open'); deselect(); }

function deselect() {
  if (!selected) return;
  for (const r of selected.restore) r.mesh.material = r.mat;
  selected = null;
  invalidate();
  renderProps(null);
  setStatus();
}
function select(obj, key) {
  deselect();
  const restore = [];
  obj.traverse((m) => {
    if (!m.isMesh || !m.material || Array.isArray(m.material)) return;
    const orig = m.material;
    if (!('emissive' in orig)) return;
    const c = orig.clone();
    c.emissive = new THREE.Color(0x0696d7);
    c.emissiveIntensity = 0.55;
    m.material = c;
    restore.push({ mesh: m, mat: orig, clone: c });
  });
  selected = { object: obj, key, restore };
  invalidate();
  openSheet(key);
}
function pick(x, y) {
  if (!pickables.length) return;
  ndc.set(((x - VP.x) / VP.w) * 2 - 1, -((y - VP.y) / VP.h) * 2 + 1);
  raycaster.setFromCamera(ndc, cam);
  const roots = pickables.map((p) => p.object).filter(visibleChain);
  const hits = raycaster.intersectObjects(roots, true).filter((h) => h.object.isMesh && visibleChain(h.object) && clipOK(h.point));
  let found = null;
  for (const h of hits) {
    let o = h.object;
    while (o && !pickMap.has(o)) o = o.parent;
    if (o) { found = { o, key: pickMap.get(o), d: h.distance, p: h.point.clone() }; break; }
  }
  if (!found) { if (selected || $('sheet').classList.contains('open')) closeSheet(); return; }
  // не выбирать сквозь непрозрачные стены
  if (house && house.root) {
    const occ = raycaster.intersectObject(house.root, true).find((h) => h.object.isMesh && visibleChain(h.object) && clipOK(h.point)
      && h.object.material && !h.object.material.transparent && h.object.material !== ghostMat);
    if (occ && occ.distance < found.d - 0.05) return;
  }
  select(found.o, found.key);
  // тап по оборудованию → узел обвязки крупным планом
  if (NODE_KEYS.includes(found.key)) {
    const n = nodeFor(found.key, found.p);
    if (n && !(state.mode === 'node' && state.node && state.node.id === n.id)) enterNode(n.id);
  }
}
function clipOK(p) {
  for (const pl of renderer.clippingPlanes) if (pl.distanceToPoint(p) < 0) return false;
  return true;
}
{
  let dx = 0, dy = 0, down = false;
  const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => { down = true; dx = e.clientX; dy = e.clientY; flight = null; hideHint(); });
  el.addEventListener('pointerup', (e) => {
    if (!down) return; down = false;
    if (Math.hypot(e.clientX - dx, e.clientY - dy) > 6) return;
    try { pick(e.clientX, e.clientY); } catch (err) { showError('Выбор', err); }
  });
}

// ---------- ведомость и сводка ----------
function roomAreaOf(r) {
  if (!r) return 0;
  if (r.area) return r.area;
  const rs = r.rects || [r.rect];
  return rs.reduce((s, q) => s + (q[2] - q[0]) * (q[3] - q[1]), 0);
}
function buildSpec() {
  const R = LAYOUT.rooms || [];
  const fmt = (n, d = 0) => {
    const v = Number(n); if (!isFinite(v)) return '—';
    const s = v.toFixed(d).split('.');
    s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return s.join(',');
  };
  const st = (heating && heating.stats) || {};
  const loops = st.ufhLoops || [], fcs = st.fancoils || [];
  const rads = Array.isArray(st.radiators) ? st.radiators : [];
  const towels = Array.isArray(st.towelRails) ? st.towelRails : [];
  const towelW = (r) => { const t = towels.find((x) => x && x.room === r.id); return r.towel ? Math.min(r.load || 0, (t && t.watts) || 300) : 0; };
  const radW = (r) => (r.rad ? Math.round((r.load || 0) * (r.rad.share != null ? r.rad.share : 0.4)) : 0);
  const tpW = (r) => (r.ufh ? Math.max(0, (r.load || 0) - radW(r) - towelW(r)) : 0);
  const load = R.reduce((s, r) => s + (r.load || 0), 0);
  const cool = R.reduce((s, r) => s + (r.cool || 0), 0);
  const net = R.reduce((s, r) => s + roomAreaOf(r), 0);
  const loopLen = loops.reduce((s, l) => s + (l.lengthM || 0), 0);
  const bedrooms = R.filter((r) => /спальн/i.test(r.name)).length;
  const baths = R.filter((r) => /с\/у|санузел/i.test(r.name)).length;
  const E = (typeof EQUIPMENT !== 'undefined') ? EQUIPMENT : {};
  const FCM = (E.fcWall && E.fcWall.models) || {};
  const fcModel = (r) => {
    const f = fcs.find((x) => x.room === r.id);
    if (f && f.model) return f.model + ' (настенный)';
    if (!r.fc) return '—';
    return (r.fc.model || 'FP-2PGD') + ' (настенный)';
  };

  let h = '<h2>Ведомость проекта · ОВ и ВК</h2>';
  h += '<table class="kv">' +
    '<tr><td>Площадь общая / полезная</td><td>' + fmt(LAYOUT.totalArea || 0, 1) + ' / ' + fmt(net, 1) + ' м²</td></tr>' +
    '<tr><td>Помещений / спален / санузлов</td><td>' + R.length + ' / ' + bedrooms + ' / ' + baths + '</td></tr>' +
    '<tr><td>Теплопотери (−9 / +21 °C)</td><td>' + fmt(load) + ' Вт</td></tr>' +
    '<tr><td>Теплопритоки (+40 / +24 °C)</td><td>' + fmt(cool) + ' Вт · с коэф. одновременности 0,7 ≈ ' + fmt(cool * 0.7 / 1000, 1) + ' кВт</td></tr>' +
    '<tr><td>Тёплый пол</td><td>' + loops.length + ' конт. · ' + fmt(loopLen) + ' м</td></tr>' +
    '<tr><td>Радиаторы / полотенцесушители</td><td>' + (rads.length || R.reduce((s2, r) => s2 + (r.rad ? (r.rad.count || 1) : 0), 0)) + ' / ' + (towels.length || R.filter((r) => r.towel).length) + ' шт · 50/40 °C</td></tr>' +
    '<tr><td>Фанкойлы</td><td>' + (fcs.length || R.filter((r) => r.fc).length) + ' шт</td></tr>' +
    '<tr><td>Тепловой насос</td><td>' + esc(hpName(E)) + (E.heatPump && E.heatPump.verdict ? ' — ' + esc(E.heatPump.verdict) : '') + '</td></tr>' +
    '</table>';

  h += '<h3>1. Спецификация оборудования</h3><div class="tw"><table class="grid eq"><thead><tr><th>Поз.</th><th>Наименование</th><th>Марка</th><th>Кол.</th><th>Примечание</th></tr></thead><tbody>';
  let pos = 0;
  for (const k of Object.keys(E)) {
    const e = E[k];
    if (!e || typeof e !== 'object' || Array.isArray(e) || !e.title) continue;
    pos++;
    const mm = [e.brand, e.model].filter((x) => x && x !== 'TBD').join(' ');
    h += '<tr class="eq-row" data-key="' + esc(k) + '"><td class="n">' + pos + '</td><td>' + esc(e.title) + '</td><td>' + esc(mm || '—') + '</td><td class="n">' + esc(e.qty != null ? e.qty : '') + '</td><td>' +
      (e.inCatalog ? '<span class="ok">' + esc(srcLabel(e)) + '</span>' : '<span class="mut">' + esc(e.sourceNote || 'типовая, нет в каталоге') + '</span>') + '</td></tr>';
  }
  h += '</tbody></table></div>';
  if (E.heatPump && E.heatPump.note) h += '<p class="disclaimer"><b>Выбор ТН:</b> ' + esc(E.heatPump.note) + '</p>';

  h += '<h3>2. Теплопотери и теплопритоки по помещениям</h3><div class="tw"><table class="grid"><thead><tr><th>Помещение</th><th>S, м²</th><th>Q отопл., Вт</th><th>Qх охл., Вт</th><th>ТП, Вт</th><th>Радиаторы, Вт</th><th>ТП (контуры / шаг)</th><th>Фанкойл</th></tr></thead><tbody>';
  for (const r of R) {
    const a = roomAreaOf(r);
    const tp = r.ufh ? (r.ufh.loops + ' × ' + Math.round((r.ufh.step || 0.15) * 1000) + ' мм') : '—';
    const rw = radW(r), tw = towelW(r), fw = tpW(r);
    const radTxt = rw ? fmt(rw) + (r.rad.count > 1 ? ' (' + r.rad.count + ' шт)' : '') : (tw ? 'ПС ' + fmt(tw) : '—');
    h += '<tr><td>' + esc(r.name) + '</td><td class="n">' + fmt(a, 2) + '</td><td class="n">' + (r.load ? fmt(r.load) : '—') + '</td><td class="n">' + (r.cool ? fmt(r.cool) : '—') +
      '</td><td class="n">' + (fw ? fmt(fw) : '—') + '</td><td class="n">' + radTxt + '</td><td>' + tp + '</td><td>' + esc(fcModel(r)) + '</td></tr>';
  }
  const sumTp = R.reduce((s2, r) => s2 + tpW(r), 0), sumRad = R.reduce((s2, r) => s2 + radW(r) + towelW(r), 0);
  h += '<tr class="tot"><td>Итого</td><td class="n">' + fmt(net, 2) + '</td><td class="n">' + fmt(load) + '</td><td class="n">' + fmt(cool) + '</td><td class="n">' + fmt(sumTp) + '</td><td class="n">' + fmt(sumRad) + '</td><td></td><td></td></tr>';
  h += '</tbody></table></div>';
  h += '<p class="disclaimer">Суммарные теплопритоки ' + fmt(cool) + ' Вт; с коэффициентом одновременности 0,7 расчётная холодопроизводительность ≈ ' + fmt(cool * 0.7 / 1000, 1) + ' кВт. Суммарные теплопотери ' + fmt(load) + ' Вт: тёплый пол ≈ ' + fmt(sumTp) + ' Вт, радиаторы и полотенцесушители ≈ ' + fmt(sumRad) + ' Вт (50/40 °C). Тепловой насос ' + esc(hpName(E)) + (E.heatPump && E.heatPump.verdict ? ' — ' + esc(E.heatPump.verdict) : '') + '.</p>';

  if (loops.length) {
    h += '<h3>3. Контуры тёплого пола (PE-RT 16×2)</h3><div class="tw"><table class="grid"><thead><tr><th>Контур</th><th>Помещение</th><th>L, м</th><th>Шаг, мм</th><th>Q, Вт</th><th>G, л/мин</th></tr></thead><tbody>';
    loops.forEach((l, i) => {
      const id = l.id || ((l.manifold || 'К') + '.' + (l.port != null ? l.port : i + 1));
      h += '<tr><td>' + esc(id) + '</td><td>' + esc(l.roomName || l.room || '') + '</td><td class="n">' + fmt(l.lengthM || 0, 1) + '</td><td class="n">' + (l.stepM ? fmt(l.stepM * 1000) : '—') +
        '</td><td class="n">' + (l.qW ? fmt(l.qW) : '—') + '</td><td class="n">' + (l.flowLpm != null ? fmt(l.flowLpm, 1) : '—') + '</td></tr>';
    });
    h += '<tr class="tot"><td>Итого</td><td>' + loops.length + ' конт.</td><td class="n">' + fmt(loopLen, 1) + '</td><td></td><td></td><td></td></tr></tbody></table></div>';
  } else {
    h += '<h3>3. Контуры тёплого пола (PE-RT 16×2)</h3><div class="tw"><table class="grid"><thead><tr><th>Помещение</th><th>Контуров</th><th>Шаг, мм</th></tr></thead><tbody>' +
      R.filter((r) => r.ufh).map((r) => '<tr><td>' + esc(r.name) + '</td><td class="n">' + r.ufh.loops + '</td><td class="n">' + Math.round(r.ufh.step * 1000) + '</td></tr>').join('') + '</tbody></table></div>';
  }

  h += '<h3>4. Фанкойлы настенные (охлаждение 7/12 °C, отопление в межсезонье)</h3><div class="tw"><table class="grid"><thead><tr><th>Марка</th><th>Помещение</th><th>Модель</th><th>Qх треб., кВт</th><th>Qх ном., кВт</th><th>Qт ном., кВт</th><th>L возд., м³/ч</th></tr></thead><tbody>';
  {
    const list = fcs.length ? fcs.map((f, i) => ({ id: f.id || ('ФК-' + (i + 1)), room: f.room, roomName: f.roomName, model: f.model, coolW: f.coolW, heatW: f.heatW, air: f.airflow }))
      : R.filter((r) => r.fc).map((r, i) => ({ id: 'ФК-' + (i + 1), room: r.id, roomName: r.name, model: r.fc.model || 'FP-2PGD' }));
    let sq = 0, sn = 0, sh = 0;
    for (const f of list) {
      const r = R.find((x) => x.id === f.room);
      const m = FCM[f.model] || {};
      const cw = f.coolW || m.coolW, hw = f.heatW || m.heatW, air = f.air || m.air;
      sq += (r && r.cool) || 0; sn += cw || 0; sh += hw || 0;
      h += '<tr><td>' + esc(f.id) + '</td><td>' + esc(f.roomName || (r && r.name) || f.room || '') + '</td><td>' + esc(f.model || '') +
        '</td><td class="n">' + (r && r.cool ? fmt(r.cool / 1000, 2) : '—') + '</td><td class="n">' + (cw ? fmt(cw / 1000, 2) : '—') +
        '</td><td class="n">' + (hw ? fmt(hw / 1000, 2) : '—') + '</td><td class="n">' + (air ? fmt(air) : '—') + '</td></tr>';
    }
    h += '<tr class="tot"><td>Итого</td><td>' + list.length + ' шт</td><td></td><td class="n">' + fmt(sq / 1000, 2) + '</td><td class="n">' + fmt(sn / 1000, 2) + '</td><td class="n">' + fmt(sh / 1000, 2) + '</td><td></td></tr>';
  }
  h += '</tbody></table></div>';
  h += '<p class="disclaimer">Каждый фанкойл комплектуется узлом обвязки (' + esc((E.fcKit && E.fcKit.qty) || '7 компл.') + ') и отводом конденсата с сифоном (' + esc((E.condensateKit && E.condensateKit.qty) || '7 компл.') + '). Тап по фанкойлу в модели открывает узел крупным планом.</p>';

  h += '<h3>5. Радиаторы и полотенцесушители (50/40 °C, коллектор КР)</h3><div class="tw"><table class="grid"><thead><tr><th>Марка</th><th>Помещение</th><th>Тип</th><th>H × L, мм</th><th>Q треб. 50/40, Вт</th><th>Q ном. 75/65, Вт</th></tr></thead><tbody>';
  {
    const RS = (E.radiator && Array.isArray(E.radiator.sizes)) ? E.radiator.sizes : [];
    let list = rads.map((x, i) => ({ id: x.id || ('Р-' + (i + 1)), room: x.room, roomName: x.roomName, type: x.type, h: x.h, l: x.l, watts: x.watts, nominal: x.nominal }));
    if (!list.length) { let n = 0; RS.forEach((z) => { for (let k = 0; k < (z.n || 1); k++) { n++; list.push({ id: 'Р-' + n, room: z.room, type: z.type, h: z.h, l: z.l, watts: z.watts, nominal: z.nominal }); } }); }
    let sw = 0, sn = 0;
    for (const x of list) {
      const r = R.find((y) => y.id === x.room);
      const z = RS.find((y) => y.room === x.room) || {};
      const hh = x.h || z.h, ll = x.l || z.l, w = x.watts || z.watts, nm = x.nominal || z.nominal;
      const hmm = hh ? (hh < 10 ? Math.round(hh * 1000) : hh) : null, lmm = ll ? (ll < 10 ? Math.round(ll * 1000) : ll) : null;
      sw += w || 0; sn += nm || 0;
      h += '<tr><td>' + esc(x.id) + '</td><td>' + esc(x.roomName || (r && r.name) || x.room || '') + '</td><td>' + esc(x.type || z.type || '22') + '</td><td class="n">' + (hmm && lmm ? hmm + ' × ' + lmm : '—') +
        '</td><td class="n">' + (w ? fmt(w) : '—') + '</td><td class="n">' + (nm ? fmt(nm) : '—') + '</td></tr>';
    }
    const tl = towels.length ? towels : R.filter((r) => r.towel).map((r, i) => ({ id: 'ПС-' + (i + 1), room: r.id, watts: 300 }));
    tl.forEach((t, i) => {
      const r = R.find((y) => y.id === t.room);
      sw += t.watts || 300;
      h += '<tr><td>' + esc(t.id || ('ПС-' + (i + 1))) + '</td><td>' + esc(t.roomName || (r && r.name) || t.room || '') + '</td><td>полотенцесушитель</td><td class="n">' + esc(t.size || '500 × 800') + '</td><td class="n">' + fmt(t.watts || 300) + '</td><td class="n">—</td></tr>';
    });
    h += '<tr class="tot"><td>Итого</td><td>' + (list.length + tl.length) + ' шт</td><td></td><td></td><td class="n">' + fmt(sw) + '</td><td class="n">' + fmt(sn) + '</td></tr>';
  }
  h += '</tbody></table></div>';
  h += '<p class="disclaimer">Радиаторы закрывают ≈ 40 % теплопотерь под окнами (отсекают холодный поток от стекла), остальное — тёплый пол. Разводка лучевая от коллектора КР (PE-Xa 16 в полу), подключение нижнее через Н-узел, термоголовки.</p>';

  h += '<h3>Условные обозначения</h3><div class="legend2">' +
    '<span><i style="background:#e03131"></i>Т1 — подача отопления</span>' +
    '<span><i style="background:#1c7ed6"></i>Т2 — обратка отопления</span>' +
    '<span><i style="background:linear-gradient(90deg,#e03131,#1c7ed6)"></i>Контуры ТП (подача→обратка)</span>' +
    '<span><i style="background:#0ca678"></i>Х1 — подача фанкойлов</span>' +
    '<span><i style="background:#087f5b"></i>Х2 — обратка фанкойлов</span>' +
    '<span><i style="background:#ae3ec9"></i>Кн — дренаж конденсата</span>' +
    '<span><i style="background:#f08c00"></i>Т3 — горячее водоснабжение</span>' +
    '<span><i style="background:#d9480f"></i>Т4 — рециркуляция ГВС</span>' +
    '<span><i style="background:#22b8cf"></i>В1 — холодная вода</span>' +
    '</div>';
  h += '<p class="disclaimer">Расчёт ориентировочный: Душанбе, зима −9 °C / +21 °C, лето +40 °C / +24 °C. Модель — 3D-визуализация проектного решения, не заменяет рабочую документацию и расчёт инженера.</p>';
  $('specBody').innerHTML = h;
  $('specBody').querySelectorAll('.eq-row').forEach((row) => row.addEventListener('click', () => {
    $('spec').classList.remove('open');
    const key = row.dataset.key;
    const p = pickables.find((x) => x.key === key);
    if (p) select(p.object, key); else openSheet(key);
  }));
}

// ---------- ИНТЕРФЕЙС В СТИЛЕ BIM-ПРОГРАММЫ: лента, диспетчер проекта, свойства, управление видом ----------
let hintHidden = false;
function hideHint() { if (hintHidden) return; hintHidden = true; $('hint').classList.add('hide'); }

// Иконки ленты (viewBox 0 0 32 32, линии currentColor)
const IC = {
  wall: '<rect x="4" y="8" width="24" height="16" fill="#d9d4cc"/><path d="M4 8h24v16H4zM4 13.3h24M4 18.6h24M10 8v5.3M18 8v5.3M26 8v5.3M14 13.3v5.3M22 13.3v5.3M6 13.3v5.3M10 18.6V24M18 18.6V24M26 18.6V24"/>',
  window: '<rect x="5" y="5" width="22" height="22" fill="#dbeaf6"/><path d="M5 5h22v22H5zM16 5v22M5 16h22"/><path d="M9 9l4 4" opacity=".5"/>',
  shaft: '<rect x="7" y="4" width="18" height="24" fill="#eef1f4"/><path d="M7 4h18v24H7zM7 4l18 24M25 4 7 28"/>',
  site: '<path d="M3 24h26" stroke-width="2"/><path d="M6 24v-8l6-5 6 5v8" fill="#eef1f4"/><circle cx="24" cy="15" r="4" fill="#d3f9d8"/><path d="M24 19v5"/>',
  roof: '<path d="M3 16 16 6l13 10" /><path d="M6 14v12h20V14" fill="#e3e6e9"/><path d="M3 16 16 6l13 10" stroke-width="2.4"/>',
  ufh: '<rect x="4" y="5" width="24" height="22" fill="#f4f6f8"/><path d="M8 24V9h4v15h4V9h4v15h4V9" stroke="#e03131"/><path d="M8 24h-2" stroke="#1c7ed6"/>',
  pipes: '<path d="M4 10h14a4 4 0 0 1 4 4v14" stroke="#e03131" stroke-width="2.6" fill="none"/><path d="M4 16h9a3 3 0 0 1 3 3v9" stroke="#1c7ed6" stroke-width="2.6" fill="none"/>',
  radiator: '<rect x="4" y="9" width="24" height="14" rx="1.5" fill="#fff"/><path d="M8 11v10M12 11v10M16 11v10M20 11v10M24 11v10" opacity=".7"/><path d="M7 23v4M25 23v4" stroke="#e03131"/>',
  tagRad: '<rect x="3" y="18" width="16" height="8" rx="1" fill="#fff"/><path d="M6 20v4M9 20v4M12 20v4M15 20v4" stroke="#e03131"/><rect x="15" y="4" width="15" height="8" fill="#fff"/><path d="M17.5 8h10M15 12l-3 5"/>',
  fc: '<rect x="3" y="9" width="26" height="11" rx="2" fill="#fff"/><path d="M6 16h20M6 18h20" opacity=".6"/><path d="M8 23l-2 4M16 23v4M24 23l2 4" stroke="#0ca678"/>',
  pipesFC: '<path d="M4 10h14a4 4 0 0 1 4 4v14" stroke="#0ca678" stroke-width="2.6" fill="none"/><path d="M4 16h9a3 3 0 0 1 3 3v9" stroke="#087f5b" stroke-width="2.6" fill="none"/>',
  condensate: '<path d="M4 8h16l8 4" stroke="#ae3ec9" stroke-width="2.4" fill="none"/><path d="M14 16c0 0-4 5-4 8a4 4 0 0 0 8 0c0-3-4-8-4-8z" fill="#f3d9fa" stroke="#ae3ec9"/>',
  dhw: '<path d="M4 10h24" stroke="#f08c00" stroke-width="2.6"/><path d="M4 16h24" stroke="#d9480f" stroke-width="2"/><path d="M4 22h24" stroke="#22b8cf" stroke-width="2.6"/>',
  boiler: '<rect x="9" y="4" width="14" height="24" rx="5" fill="#cfe2f3"/><path d="M13 9h6M13 13h6"/><path d="M12 28v2M20 28v2"/>',
  outdoor: '<rect x="3" y="7" width="26" height="18" fill="#eceff1"/><circle cx="12" cy="16" r="6"/><path d="M12 10v12M6 16h12M8 12l8 8M16 12l-8 8"/><path d="M22 10h4M22 13h4M22 16h4M22 19h4M22 22h4"/>',
  tagRoom: '<rect x="5" y="9" width="22" height="14" fill="#fff"/><path d="M9 14h14M11 18h10"/>',
  tagLoop: '<path d="M4 26V8h6v18h6V8h6v18" stroke="#e03131" opacity=".8"/><rect x="17" y="3" width="13" height="8" fill="#fff"/><path d="M19.5 7h8"/>',
  tagFC: '<rect x="3" y="17" width="16" height="8" rx="1.5" fill="#fff"/><path d="M6 22h10" stroke="#0ca678"/><rect x="15" y="4" width="15" height="8" fill="#fff"/><path d="M17.5 8h10M15 12l-3 5"/>',
  tagPipe: '<path d="M3 22h26" stroke="#e03131" stroke-width="3"/><rect x="8" y="6" width="17" height="9" fill="#fff"/><circle cx="13" cy="10.5" r="2.6"/><path d="M11 13l4-5M18 10.5h5"/>',
  tagEquip: '<path d="M6 7h14l6 6v12H6z" fill="#fff"/><path d="M10 14h10M10 18h8M10 22h6"/>',
  dims: '<path d="M4 20h24M4 15v10M28 15v10M2 22l4-4M26 22l4-4"/><path d="M11 14h10" opacity=".5"/>',
  tagsAll: '<path d="M7 9V6h18v3M16 6v20M12 26h8"/>',
  back: '<path d="M14 8 6 16l8 8" stroke-width="2.4"/><path d="M6 16h14a6 6 0 0 1 6 6v2" stroke-width="2.4"/>',
  v3d: '<path d="M16 3 4 9.5v13L16 29l12-6.5v-13z" fill="#e3e9ee"/><path d="M4 9.5 16 16l12-6.5M16 16v13"/><path d="M16 16l12-6.5v13L16 29z" fill="#b9c7d3"/>',
  iso: '<path d="M16 5 5 11v10l11 6 11-6V11z" fill="none" stroke-dasharray="2.4 1.6"/><path d="M5 11l11 6 11-6M16 17v10"/><text x="16" y="14" font-size="7" text-anchor="middle" fill="currentColor" stroke="none" font-family="Arial">ISO</text>',
  plan: '<rect x="4" y="4" width="24" height="24" fill="#fff"/><path d="M4 4h24v24H4zM4 15h12M16 4v8M16 15v13M22 15h6" stroke-width="2.2"/>',
  ceiling: '<rect x="4" y="4" width="24" height="24" fill="#fff"/><path d="M4 4h24v24H4z" stroke-width="2.2"/><rect x="11" y="11" width="10" height="10" fill="#e6fcf5"/><path d="M11 11l10 10M21 11 11 21" stroke="#0ca678"/>',
  section: '<path d="M4 26h24M7 26V12l9-6 9 6v14" fill="#eef1f4"/><path d="M16 3v26" stroke-dasharray="3 2"/><path d="M13 4h6M13 28h6" stroke-width="2.4"/>',
  xray: '<path d="M16 3 4 9.5v13L16 29l12-6.5v-13z" fill="none" stroke-dasharray="2.6 1.8"/><circle cx="16" cy="16" r="4" fill="#cfe2f3"/>',
  boilerView: '<rect x="3" y="5" width="26" height="22" fill="#f4f6f8"/><rect x="7" y="9" width="7" height="14" rx="2.5" fill="#cfe2f3"/><rect x="17" y="10" width="8" height="5"/><path d="M14 13h3M21 15v8" stroke="#e03131"/>',
  walk: '<circle cx="17" cy="5.5" r="2.6"/><path d="M12 28l2.8-8.5 3.4 3.4V28M10.5 16l2-6 5.3 1.3 2.7 4.7 3.3 1.3M12.5 10 8 13.3v4M15 19.3l2.6-8"/>',
  grid: '<path d="M4 10h24M4 22h24M10 4v24M22 4v24" stroke-dasharray="3 2"/><circle cx="10" cy="4.5" r="3" fill="#fff"/><circle cx="22" cy="4.5" r="3" fill="#fff"/>',
  spec: '<rect x="5" y="4" width="22" height="24" fill="#fff"/><path d="M5 10h22M5 16h22M5 22h22M13 10v18"/>',
  quality: '<path d="M5 22a11 11 0 1 1 22 0"/><path d="M16 22l6-7"/><circle cx="16" cy="22" r="1.8" fill="currentColor"/>',
  auto: '<path d="M27 16a11 11 0 1 1-3.5-8"/><path d="M27 5v7h-7"/>',
};
const svgI = (k, sw) => '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.6) + '" stroke-linecap="round" stroke-linejoin="round">' + (IC[k] || '') + '</svg>';

const RIBBON = [
  { id: 'arch', name: 'Архитектура', groups: [
    { title: 'Видимость', btns: [
      { layer: 'walls', label: 'Стены', ic: 'wall' }, { layer: 'windows', label: 'Окна и двери', ic: 'window' },
      { layer: 'roof', label: 'Кровля', ic: 'roof' }, { layer: 'shafts', label: 'Шахты', ic: 'shaft' },
      { layer: 'site', label: 'Участок', ic: 'site' } ] } ] },
  { id: 'sys', name: 'Системы', groups: [
    { title: 'Отопление', btns: [
      { layer: 'ufh', label: 'Тёплый пол', ic: 'ufh' }, { layer: 'insul', label: 'Утеплитель', ic: 'slab' }, { layer: 'radiators', label: 'Радиаторы', ic: 'radiator' },
      { layer: 'pipes', label: 'Отопление', ic: 'pipes' } ] },
    { title: 'Охлаждение', btns: [
      { layer: 'fancoils', label: 'Фанкойлы', ic: 'fc' }, { layer: 'pipesFC', label: 'Трубы ФК', ic: 'pipesFC' },
      { layer: 'condensate', label: 'Конденсат', ic: 'condensate' } ] },
    { title: 'Водоснабжение', btns: [{ layer: 'dhw', label: 'ГВС / ХВС', ic: 'dhw' }] },
    { title: 'Оборудование', btns: [
      { layer: 'boiler', label: 'Котельная', ic: 'boiler' }, { layer: 'outdoor', label: 'Наружный блок', ic: 'outdoor' },
      { layer: 'controls', label: 'Термостаты', ic: 'tagEquip' } ] } ] },
  { id: 'ann', name: 'Аннотации', groups: [
    { title: 'Марки', btns: [
      { layer: 'tagRooms', label: 'Помещения', ic: 'tagRoom' }, { layer: 'tagUfh', label: 'Контуры ТП', ic: 'tagLoop' },
      { layer: 'tagRad', label: 'Радиаторы', ic: 'tagRad' }, { layer: 'tagFC', label: 'Фанкойлы', ic: 'tagFC' }, { layer: 'tagPipes', label: 'Диаметры', ic: 'tagPipe' },
      { layer: 'tagEquip', label: 'Обору­дование', ic: 'tagEquip' } ] },
    { title: 'Размеры', btns: [{ layer: 'dims', label: 'Размеры', ic: 'dims' }] },
    { title: 'Обозначения', btns: [{ id: 'btnTags', label: 'Все подписи', ic: 'tagsAll', on: true }] } ] },
  { id: 'view', name: 'Вид', groups: [
    { title: 'Создание', btns: [
      { mode: '3d', label: '3D-вид', ic: 'v3d' }, { mode: 'iso', label: 'Изо­метрия', ic: 'iso' },
      { mode: 'plan', label: 'План', ic: 'plan' }, { mode: 'ceiling', label: 'План потолка', ic: 'ceiling' },
      { mode: 'section', label: 'Разрез', ic: 'section' } ] },
    { title: 'Графика', btns: [
      { mode: 'xray', label: 'Рентген', ic: 'xray' }, { layer: 'grid', label: 'Сетка осей', ic: 'grid' } ] },
    { title: 'Навигация', btns: [
      { mode: 'boiler', label: 'Котельная', ic: 'boilerView' }, { id: 'btnWalk', label: 'Обход', ic: 'walk', spanId: 'walkTxt' },
      { id: 'btnNodeBack', label: 'Назад из узла', ic: 'back' } ] } ] },
  { id: 'mng', name: 'Управление', groups: [
    { title: 'Ведомости', btns: [{ id: 'btnSpec', label: 'Ведомость', ic: 'spec' }] },
    { title: 'Параметры', btns: [
      { id: 'btnQuality', label: 'Качество', ic: 'quality', spanId: 'qTxt' }, { id: 'btnAuto', label: 'Вращение', ic: 'auto' } ] } ] },
];

function buildRibbon() {
  const tabs = $('rtabs'), panels = $('rpanels');
  let th = '<button class="rtab file" data-file="1">Файл</button>';
  let ph = '';
  for (const t of RIBBON) {
    th += '<button class="rtab" role="tab" data-tab="' + t.id + '">' + esc(t.name) + '</button>';
    ph += '<div class="rpanel" data-tab="' + t.id + '">';
    for (const g of t.groups) {
      ph += '<div class="rgroup"><div class="rg-btns">';
      for (const b of g.btns) {
        const attrs = b.layer ? ' data-layer="' + b.layer + '"' : b.mode ? ' data-mode="' + b.mode + '"' : '';
        const cls = 'rb' + (b.layer ? ' tog' : '') + (b.on ? ' on' : '');
        ph += '<button class="' + cls + '"' + (b.id ? ' id="' + b.id + '"' : '') + attrs + ' title="' + esc(b.label.replace(/­/g, '')) + '">' +
          svgI(b.ic) + '<span' + (b.spanId ? ' id="' + b.spanId + '"' : '') + '>' + esc(b.label) + '</span></button>';
      }
      ph += '</div><div class="rg-title">' + esc(g.title) + '</div></div>';
    }
    ph += '</div>';
  }
  th += '<button id="btnRibbon" title="Свернуть / развернуть ленту" aria-label="Свернуть ленту"><svg viewBox="0 0 14 14"><path d="M3 9l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button>';
  tabs.innerHTML = th; panels.innerHTML = ph;
  selectTab('view');
}
function selectTab(id) {
  document.querySelectorAll('.rtab[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === id));
  document.querySelectorAll('.rpanel').forEach((p) => p.classList.toggle('on', p.dataset.tab === id));
}
function setRibbonMin(on) {
  document.body.classList.toggle('ribbon-min', on);
  onResize();
}

// ---------- диспетчер проекта ----------
const VIEW_INFO = {
  '3d': { type: '3D-вид', name: '{3D}' }, iso: { type: '3D-вид', name: 'Изометрия' },
  plan: { type: 'План этажа', name: 'Этаж 1' }, ceiling: { type: 'План потолка', name: 'Этаж 1 — потолок' },
  section: { type: 'Разрез', name: 'Разрез 1' }, xray: { type: '3D-вид', name: 'Рентген' },
  boiler: { type: '3D-вид', name: 'Котельная' }, walk: { type: '3D-вид', name: 'Обход' },
  node: { type: 'Узел', name: 'Узел' },
};
const TI = {
  folder: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M1.5 3.5h5l1.5 1.5h6.5v8h-13z" fill="#f3e2a9"/></svg>',
  v3d: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"><path d="M8 1.5 2 4.8v6.4L8 14.5l6-3.3V4.8z" fill="#dfe7ee"/><path d="M2 4.8 8 8l6-3.2M8 8v6.5"/></svg>',
  plan: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="2" y="2" width="12" height="12" fill="#fff"/><path d="M2 8h6M8 2v4M8 8v6"/></svg>',
  ceiling: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="2" y="2" width="12" height="12" fill="#fff"/><rect x="5.5" y="5.5" width="5" height="5" fill="#e6fcf5"/><path d="M5.5 5.5l5 5M10.5 5.5l-5 5"/></svg>',
  section: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M2 13h12M3.5 13V7L8 4l4.5 3v6" fill="#eef1f4"/><path d="M8 1.5v13" stroke-dasharray="1.6 1.2"/></svg>',
  sched: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1"><rect x="2" y="2" width="12" height="12" fill="#fff"/><path d="M2 5.5h12M2 9h12M6 5.5V14"/></svg>',
  fam: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1"><rect x="2.5" y="2.5" width="11" height="11" fill="#e8eef3"/><circle cx="8" cy="8" r="2.6"/></svg>',
  walk: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"><circle cx="8.5" cy="2.8" r="1.4"/><path d="M6 14l1.4-4.3 1.7 1.7V14M5.2 8l1-3 2.7.6 1.3 2.4 1.7.6"/></svg>',
  node: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><circle cx="6.5" cy="6.5" r="4.2" fill="#e7f5ff"/><path d="M9.6 9.6 14 14"/><path d="M4.5 6.5h4M6.5 4.5v4"/></svg>',
};
const TW = '<span class="tw"><svg viewBox="0 0 10 10"><path d="M1 3l4 4 4-4" fill="currentColor"/></svg></span>';
const TWN = '<span class="tw"></span>';
function buildTree() {
  const E = (typeof EQUIPMENT !== 'undefined') ? EQUIPMENT : {};
  const fams = Object.keys(E).filter((k) => E[k] && typeof E[k] === 'object' && !Array.isArray(E[k]) && E[k].title);
  const leaf = (attrs, ic, txt) => '<li><button class="tn"' + attrs + '>' + TWN + '<span class="ti">' + ic + '</span>' + esc(txt) + '</button></li>';
  const node = (txt, inner, closed) => '<li' + (closed ? ' class="closed"' : '') + '><button class="tn tg">' + TW + '<span class="ti">' + TI.folder + '</span>' + esc(txt) + '</button><ul>' + inner + '</ul></li>';
  const v = (m, ic) => leaf(' data-view="' + m + '"', ic, VIEW_INFO[m].name);
  const views =
    node('3D-виды', v('3d', TI.v3d) + v('iso', TI.v3d) + v('xray', TI.v3d) + v('boiler', TI.v3d) + v('walk', TI.walk)) +
    node('Планы этажей', v('plan', TI.plan)) +
    node('Планы потолков', v('ceiling', TI.ceiling)) +
    node('Разрезы (Разрез здания)', v('section', TI.section));
  const sched = ['Ведомость оборудования', 'Теплопотери и теплопритоки', 'Контуры тёплого пола', 'Фанкойлы', 'Радиаторы']
    .map((t, i) => leaf(' data-sched="' + i + '"', TI.sched, t)).join('');
  const famHtml = fams.map((k) => leaf(' data-fam="' + esc(k) + '"', TI.fam, E[k].title)).join('');
  const hn = (heating && Array.isArray(heating.nodes)) ? heating.nodes : [];
  const nodesHtml = hn.map((n) => leaf(' data-node="' + esc(n.id) + '"', TI.node, n.title || n.id)).join('');
  $('tree').innerHTML =
    node('Виды (все)', views) +
    (nodesHtml ? node('Узлы обвязки', nodesHtml) : '') +
    node('Ведомости/Спецификации (все)', sched) +
    node('Семейства · Оборудование ОВ и ВК', famHtml, !isDesk());
}
function markTree() {
  document.querySelectorAll('#tree [data-view]').forEach((b) => b.classList.toggle('cur', b.dataset.view === state.mode));
  document.querySelectorAll('#tree [data-node]').forEach((b) => b.classList.toggle('cur', state.mode === 'node' && !!state.node && b.dataset.node === state.node.id));
  document.querySelectorAll('#tree [data-fam]').forEach((b) => b.classList.toggle('sel', !!selected && b.dataset.fam === selected.key));
}
function openSpec(section) {
  buildSpec();
  $('spec').classList.add('open');
  if (section != null) {
    const hs = $('specBody').querySelectorAll('h3');
    const h = hs[section];
    if (h) requestAnimationFrame(() => { try { h.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } });
  } else $('specBody').scrollTop = 0;
}
function setSide(open) { document.body.classList.toggle('side-open', open); }


// ---------- свойства ----------
const STYLE_NAMES = { wire: 'Каркас', hidden: 'Скрытые линии', shaded: 'Тонирование', consistent: 'Согласованные цвета', realistic: 'Реалистичный' };
// названия проекта — из LAYOUT.project { name, file, subtitle, title }; по умолчанию — из оборудования
function projectInfo() {
  const P = (typeof LAYOUT !== 'undefined' && LAYOUT.project) || {};
  const E = (typeof EQUIPMENT !== 'undefined') ? EQUIPMENT : {};
  const hp = E.heatPump ? [E.heatPump.brand, E.heatPump.model].filter((x) => x && !/выбор|нет в каталоге/i.test(x)).join(' ') : '';
  const sys = [];
  const R = (typeof LAYOUT !== 'undefined' && LAYOUT.rooms) || [];
  if (R.some((r) => r.ufh)) sys.push('тёплый пол');
  if (R.some((r) => r.rad)) sys.push('радиаторы');
  if (E.dhwTank) sys.push('ГВС');
  if (R.some((r) => r.fc)) sys.push('охлаждение фанкойлами');
  const LA = (typeof LAYOUT !== 'undefined' && LAYOUT) || {};
  const name = P.name || LA.name || (LA.totalArea ? 'Дом ' + String(Math.round(LA.totalArea * 10) / 10).replace('.', ',') + ' м²' : 'Проект');
  return { name, file: P.file || name.replace(/м²/g, 'm2').replace(/[^\wА-Яа-яЁё]+/g, '_').replace(/^_+|_+$/g, ''), subtitle: P.subtitle || [hp ? 'ТН ' + hp : '', ...sys].filter(Boolean).join(' · ') };
}
function applyProjectTexts() {
  const I = projectInfo();
  $('prjFileL').textContent = I.file + '.rvt — '; $('prjFileS').textContent = I.name + ' · ';
  $('prjDock').textContent = 'Диспетчер проекта — ' + I.file;
  $('stRight').textContent = 'Рабочий набор: ОВ и ВК' + (I.subtitle ? ' · ' + I.subtitle : '');
  $('prjSpecH').textContent = I.file; $('prjSpecP').textContent = I.subtitle;
  if (I.name !== 'Проект' && /^Проект инженерных систем/.test(document.title)) document.title = I.name + ' · инженерные системы (3D-модель)';
}
function hpName(E) { const h = E && E.heatPump; return h ? [h.brand, h.model].filter((x) => x && !/на выбор|нет в каталоге|TBD/i.test(x)).join(' ') || 'по подбору' : '—'; }
function srcLabel(e) { if (e.source) return e.source; try { return new URL(e.url).hostname.replace(/^www\./, ''); } catch (_) { return 'каталог'; } }
const DETAIL_NAMES = ['Низкий', 'Средний', 'Высокий'];
// уровень детализации управляет дальностью показа арматуры (краны, фитинги)
const DETAIL_LOD = [3.5, 8, Infinity];
function applyDetailLevel() {
  try {
    const paths = ['M3 12h18', 'M3 12h18M12 3v18', 'M3 9h18M3 15h18M9 3v18M15 3v18'];
    $('vbDetailPath').setAttribute('d', paths[state.detail]); $('vbDetail').title = 'Уровень детализации: ' + DETAIL_NAMES[state.detail];
  } catch (e) { /* ignore */ }
  try { if (heating && typeof heating.setLodDistance === 'function') heating.setLodDistance(DETAIL_LOD[state.detail]); } catch (e) { /* ignore */ }
  // «Высокий»: показываем всю арматуру всегда, независимо от модуля LOD
  lodAll = state.detail === 2;
  if (lodAll && heating && heating.root) heating.root.traverse((o) => { if (o.name === 'lod' || (o.name && o.name.indexOf('det-node:') === 0)) o.visible = true; });
  lodDirty = true;
}
const SCALES = ['1 : 50', '1 : 100', '1 : 200'];
function curStyle() { try { return (revit.getStyle && revit.getStyle()) || state.vstyle; } catch (e) { return state.vstyle; } }
const ptRows = (title, rows) => rows.length
  ? '<tr><th colspan="2">' + esc(title) + '</th></tr>' + rows.map((r) => '<tr><td>' + esc(r[0]) + '</td><td>' + (r[2] ? r[1] : esc(r[1])) + '</td></tr>').join('')
  : '';
function propsHTML(key) {
  if (!key) {
    const M = MODES[state.mode], V = VIEW_INFO[state.mode] || VIEW_INFO['3d'];
    const clip = M.clipY != null ? 'отм. ' + (M.clipY >= 0 ? '+' : '') + M.clipY.toFixed(3).replace('.', ',') : M.clipZ != null ? 'Z = ' + (M.clipZ * 1000).toFixed(0) + ' мм' : 'Нет';
    return '<div class="p-type"><span class="pi">' + svgI(V.type === 'План этажа' ? 'plan' : V.type === 'План потолка' ? 'ceiling' : V.type === 'Разрез' ? 'section' : 'v3d', 1.4) + '</span><div><b>' + esc(V.type) + '</b><small>' + esc(V.name) + '</small></div></div>' +
      '<div class="p-sel"><span>' + esc(V.type + ': ' + V.name) + '</span><span>▾</span></div>' +
      '<table class="pt">' +
      ptRows('Графика', [['Масштаб вида', SCALES[state.scaleIdx]], ['Уровень детализации', DETAIL_NAMES[state.detail]], ['Визуальный стиль', STYLE_NAMES[curStyle()] || curStyle()],
        ['Тени', state.shadows ? 'Да' : 'Нет'], ['Подписи', state.tagsAll ? 'Показаны' : 'Скрыты']]) +
      ptRows('Границы', [['Секущая плоскость', clip], ['Подрезка вида', 'Нет'], ['Граница 3D-вида', M.ortho || M.persp ? 'Модель целиком' : '—']]) +
      ptRows('Идентификация', [['Имя вида', V.name], ['Тип вида', V.type], ['Фаза', 'Новая конструкция'], ['Рабочий набор', 'ОВ и ВК']]) +
      '</table><div class="p-apply"><span class="mut">Справка по свойствам</span><button disabled>Применить</button></div>';
  }
  const e = (typeof EQUIPMENT !== 'undefined' && EQUIPMENT[key]) || { title: key };
  const model = e.model && e.model !== 'TBD' ? e.model : '';
  const ident = [['Наименование', e.title || key]];
  if (model) ident.push(['Марка / модель', model]);
  if (e.brand && e.brand !== 'TBD') ident.push(['Изготовитель', e.brand]);
  ident.push(['Источник', e.inCatalog ? 'Каталог greenlight.tj' : 'Типовая позиция (нет в каталоге)']);
  const dims = [];
  const d = e.dims || {};
  const mm = (v) => Math.round(v * 1000) + ' мм';
  if (d.w) dims.push(['Ширина', mm(d.w)]);
  if (d.h) dims.push(['Высота', mm(d.h)]);
  if (d.d) dims.push(['Глубина', mm(d.d)]);
  if (d.diameter) dims.push(['Диаметр', mm(d.diameter)]);
  const mech = Array.isArray(e.specs) ? e.specs.map((sp) => [String(sp[0]), String(sp[1])]) : [];
  const data = [];
  if (e.qty != null && e.qty !== '') data.push(['Количество', String(e.qty)]);
  data.push(['Стоимость', e.price ? String(e.price) : 'по запросу']);
  if (e.note) data.push(['Примечание', String(e.note)]);
  const url = e.url || 'https://greenlight.tj';
  data.push(['URL', '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(url.replace(/^https?:\/\//, '')) + '</a>', true]);
  return '<div class="p-type"><span class="pi">' + svgI(key === 'heatPump' ? 'outdoor' : (key === 'fcWall' || key === 'fcKit') ? 'fc' : key === 'condensateKit' ? 'condensate' : key === 'ufhPipe' ? 'ufh' : key === 'fcPipe' ? 'pipesFC' : key === 'ufhManifold' ? 'pipes' : (key === 'radiator' || key === 'towelRail' || key === 'radManifold') ? 'radiator' : 'boiler', 1.4) + '</span><div><b>' + esc(e.title || key) + '</b><small>' + esc(model || 'Семейство: оборудование ОВ') + '</small></div></div>' +
    '<div class="p-sel"><span>Оборудование ОВ и ВК (1)</span><span>▾</span></div>' +
    '<table class="pt">' + ptRows('Идентификация', ident) + ptRows('Размеры', dims) + ptRows('Механизмы', mech) + ptRows('Данные изделия', data) + '</table>' +
    '<div class="p-apply"><span class="mut">Справка по свойствам</span><button disabled>Применить</button></div>';
}
function renderProps(key) {
  if (!$('propsBody')) return;
  $('propsBody').innerHTML = propsHTML(key);
  markTree();
}

// ---------- строка состояния и заголовок вида ----------
function setStatus(txt) {
  if (!$('stLeft')) return;
  if (!txt) {
    if (state.mode === 'walk') txt = IS_TOUCH ? 'Обход: джойстик — движение, свайп — обзор' : 'Обход: W/A/S/D — движение, Shift — быстрее, мышь — обзор';
    else if (selected) return;
    else txt = 'Готово';
  }
  $('stLeft').textContent = txt;
}
function updateViewChrome(mode) {
  const V = VIEW_INFO[mode] || VIEW_INFO['3d'];
  if ($('viewTitle')) $('viewTitle').textContent = V.type + ': ' + V.name;
  if ($('vtabName')) $('vtabName').textContent = V.name;
  if (viewCube && viewCube.setVisible) { try { viewCube.setVisible(!(mode === 'plan' || mode === 'ceiling' || mode === 'section' || mode === 'walk' || mode === 'node')); } catch (e) { /* ignore */ } }
  if (!selected) renderProps(null); else markTree();
  setStatus();
}

// ---------- видовой куб ----------
let viewCube = null;
function initViewCube() {
  try {
    if (typeof createViewCube !== 'function') return;
    viewCube = createViewCube($('vcHost'), {
      getCamera: () => cam,
      getTarget: () => controls.target,
      onOrient: (dir) => orientTo(dir),
      onHome: () => goHome(),
      onDrag: (dx, dy) => orbitBy(dx, dy),
    });
    updateViewChrome(state.mode);
  } catch (e) { showError('Видовой куб', e); viewCube = null; }
}
function orientTo(dir) {
  if (!dir || state.mode === 'walk' || !controls.enableRotate) return;
  const d = new THREE.Vector3(dir.x, dir.y, dir.z);
  if (d.lengthSq() < 1e-8) return;
  d.normalize();
  // камера не опускается ниже горизонта; «сверху» — с малым наклоном, чтобы север (−Z) был вверху экрана
  if (d.y > 0.999) d.set(0, 1, 0.0015);
  if (d.y < 0.02) { d.y = 0.02; }
  d.normalize();
  const t = controls.target.clone();
  const dist = cam === camera ? camera.position.distanceTo(t) : 90;
  state.auto = false; controls.autoRotate = false; if ($('btnAuto')) $('btnAuto').classList.remove('on');
  flight = { cam, p0: cam.position.clone(), t0: t.clone(), p1: t.clone().addScaledVector(d, dist), t1: t, start: performance.now(), dur: 650 };
}
function goHome() {
  if (state.mode === 'walk') return;
  setMode('3d');
}
const _sph = new THREE.Spherical(), _off = new THREE.Vector3();
function orbitBy(dx, dy) {
  if (state.mode === 'walk' || !controls.enableRotate) return;
  flight = null;
  _off.copy(cam.position).sub(controls.target);
  _sph.setFromVector3(_off);
  _sph.theta -= dx * 0.012;
  _sph.phi = THREE.MathUtils.clamp(_sph.phi - dy * 0.012, 0.01, controls.maxPolarAngle);
  _sph.makeSafe();
  cam.position.copy(controls.target).add(_off.setFromSpherical(_sph));
  cam.lookAt(controls.target);
}

// ---------- меню визуальных стилей ----------
const STYLE_ICONS = {
  wire: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9zM4 7.5 12 12l8-4.5M12 12v9"/>',
  hidden: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z" fill="#fff"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  shaded: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z" fill="#cfd8df"/><path d="M12 12l8-4.5v9L12 21z" fill="#9fb1bf"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  consistent: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z" fill="#cfd8df"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  realistic: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z" fill="#d8c3a5"/><path d="M12 12l8-4.5v9L12 21z" fill="#a98f6d"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
};
function buildStyleMenu() {
  const cur = curStyle();
  $('vsMenu').innerHTML = '<div class="mh">Визуальный стиль</div>' + Object.keys(STYLE_NAMES).map((k) =>
    '<button role="menuitemradio" data-style="' + k + '"><span class="ck">' + (k === cur ? '✓' : '') + '</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round">' + STYLE_ICONS[k] + '</svg>' + STYLE_NAMES[k] + '</button>').join('');
  $('vsMenu').querySelectorAll('[data-style]').forEach((b) => b.addEventListener('click', () => {
    setVisualStyle(b.dataset.style);
    $('vsMenu').classList.remove('open');
  }));
}
function setVisualStyle(k) {
  state.vstyle = k;
  try { revit.setStyle(k); } catch (e) { showError('Визуальный стиль', e); }
  invalidate();
  if (!selected) renderProps(null);
  toast('Визуальный стиль: ' + (STYLE_NAMES[k] || k));
}
function toggleStyleMenu() {
  const m = $('vsMenu');
  if (m.classList.contains('open')) { m.classList.remove('open'); return; }
  buildStyleMenu();
  const r = $('vbStyle').getBoundingClientRect();
  m.style.left = Math.max(4, Math.min(window.innerWidth - 220, r.left)) + 'px';
  m.style.bottom = (window.innerHeight - r.top + 4) + 'px';
  m.classList.add('open');
}

function setTagsAll(on) {
  state.tagsAll = on;
  $('btnTags').classList.toggle('on', on);
  $('vbTags').classList.toggle('on', on);
  applyVisibility(); labelsDirty = true;
  if (!selected) renderProps(null);
  toast(on ? 'Подписи включены' : 'Подписи скрыты');
}

function bindUI() {
  buildRibbon();
  applyProjectTexts();
  // синхронизировать подписи кнопок ленты с текущим состоянием
  $('qTxt').textContent = quality === 'high' ? 'Качество: высокое' : 'Качество: эконом';
  $('btnQuality').classList.toggle('on', quality === 'high');
  buildTree();
  // вкладки ленты
  $('rtabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'btnRibbon') { setRibbonMin(!document.body.classList.contains('ribbon-min')); return; }
    if (b.dataset.file) { openSpec(null); return; }
    if (b.dataset.tab) {
      const wasMin = document.body.classList.contains('ribbon-min');
      const same = b.classList.contains('on');
      selectTab(b.dataset.tab);
      if (wasMin) setRibbonMin(false); else if (same && !isDesk()) setRibbonMin(true);
    }
  });
  // виды
  document.querySelectorAll('.rb[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  // слои (видимость категорий)
  document.querySelectorAll('.rb[data-layer]').forEach((b) => {
    b.classList.toggle('on', state.layers[b.dataset.layer] !== false);
    b.addEventListener('click', () => {
      const k = b.dataset.layer;
      state.layers[k] = !state.layers[k];
      b.classList.toggle('on', state.layers[k]);
      applyVisibility();
      annotRefresh();
      toast((b.title || k) + ': ' + (state.layers[k] ? 'показать' : 'скрыть'));
    });
  });
  $('btnWalk').addEventListener('click', () => setMode(state.mode === 'walk' ? '3d' : 'walk'));
  $('btnNodeBack').addEventListener('click', () => { if (state.mode === 'node') exitNode(); else toast('Откройте узел: тап по фанкойлу, коллектору или оборудованию'); });
  $('btnBack').addEventListener('click', () => exitNode());
  $('btnTags').addEventListener('click', () => setTagsAll(!state.tagsAll));
  $('vbTags').classList.toggle('on', state.tagsAll);
  $('vbTags').addEventListener('click', () => setTagsAll(!state.tagsAll));
  $('btnAuto').addEventListener('click', () => {
    if (state.mode === 'walk' || !controls.enableRotate) { toast('Вращение доступно в видах «3D-вид» и «Изометрия»'); return; }
    state.auto = !state.auto;
    controls.autoRotate = state.auto;
    $('btnAuto').classList.toggle('on', state.auto);
  });
  $('btnQuality').addEventListener('click', () => {
    applyQuality(quality === 'high' ? 'low' : 'high');
    toast(quality === 'high' ? 'Высокое качество теней' : 'Эконом-режим: тени проще, работает быстрее');
  });
  $('btnSpec').addEventListener('click', () => openSpec(null));
  $('btnSpecTop').addEventListener('click', () => openSpec(null));
  $('specClose').addEventListener('click', () => $('spec').classList.remove('open'));
  $('sheetClose').addEventListener('click', closeSheet);

  // диспетчер проекта
  $('btnBrowser').addEventListener('click', () => setSide(!document.body.classList.contains('side-open')));
  $('sideClose').addEventListener('click', () => setSide(false));
  $('scrim').addEventListener('click', () => setSide(false));
  $('tree').addEventListener('click', (e) => {
    const b = e.target.closest('.tn'); if (!b) return;
    if (b.classList.contains('tg')) { b.parentElement.classList.toggle('closed'); return; }
    if (b.dataset.view) { setMode(b.dataset.view); if (!isDesk()) setSide(false); return; }
    if (b.dataset.node) { if (!isDesk()) setSide(false); enterNode(b.dataset.node); return; }
    if (b.dataset.sched != null) { if (!isDesk()) setSide(false); openSpec(+b.dataset.sched); return; }
    if (b.dataset.fam) {
      const key = b.dataset.fam;
      const p = pickables.find((x) => x.key === key);
      if (!isDesk()) setSide(false);
      if (p) select(p.object, key); else { deselect(); renderProps(key); openSheet(key); }
      markTree();
    }
  });

  // панель навигации
  $('navFit').addEventListener('click', () => { if (state.mode === 'walk') return; setMode(state.mode); });
  const setNav = (tool) => {
    navTool = tool;
    $('navPan').classList.toggle('on', tool === 'pan');
    $('navOrbit').classList.toggle('on', tool === 'orbit');
    setControlsRotate(controls.enableRotate);
    toast(tool === 'pan' ? 'Панорамирование: тяните, чтобы сдвинуть вид' : 'Орбита: тяните, чтобы вращать');
  };
  $('navPan').addEventListener('click', () => setNav(navTool === 'pan' ? 'orbit' : 'pan'));
  $('navOrbit').addEventListener('click', () => setNav('orbit'));

  // панель управления видом
  $('vbStyle').addEventListener('click', (e) => { e.stopPropagation(); toggleStyleMenu(); });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#vsMenu') && !e.target.closest('#vbStyle')) $('vsMenu').classList.remove('open'); });
  $('vbShadow').addEventListener('click', () => {
    state.shadows = !state.shadows;
    sun.castShadow = state.shadows && !(MODES[state.mode] && (MODES[state.mode].clipZ != null || MODES[state.mode].clipY != null));
    $('vbShadow').classList.toggle('on', state.shadows);
    invalidate();
    if (!selected) renderProps(null);
    toast(state.shadows ? 'Тени включены' : 'Тени выключены');
  });
  $('vbDetail').addEventListener('click', () => {
    state.detail = (state.detail + 1) % 3;
    const paths = ['M3 12h18', 'M3 12h18M12 3v18', 'M3 9h18M3 15h18M9 3v18M15 3v18'];
    $('vbDetailPath').setAttribute('d', paths[state.detail]);
    $('vbDetail').title = 'Уровень детализации: ' + DETAIL_NAMES[state.detail];
    if (!selected) renderProps(null);
    applyDetailLevel();
    toast('Уровень детализации: ' + DETAIL_NAMES[state.detail] + (state.detail === 2 ? ' — арматура видна всегда' : state.detail === 1 ? ' — арматура видна ближе 8 м' : ' — арматура видна ближе 3,5 м'));
  });
  $('vbScale').addEventListener('click', () => {
    state.scaleIdx = (state.scaleIdx + 1) % SCALES.length;
    $('vbScale').textContent = SCALES[state.scaleIdx];
    if (!selected) renderProps(null);
    toast('Масштаб вида ' + SCALES[state.scaleIdx]);
  });
  $('vbCrop').addEventListener('click', () => { $('vbCrop').classList.toggle('on'); toast($('vbCrop').classList.contains('on') ? 'Подрезка вида включена' : 'Подрезка вида выключена'); });
  $('vbCropShow').addEventListener('click', () => { $('vbCropShow').classList.toggle('on'); toast($('vbCropShow').classList.contains('on') ? 'Область подрезки показана' : 'Область подрезки скрыта'); });
  $('vbIsolate').addEventListener('click', () => {
    if (state.mode === 'walk') return;
    state.ghostAll = !state.ghostAll;
    $('vbIsolate').classList.toggle('on', state.ghostAll);
    applyVisibility();
    toast(state.ghostAll ? 'Временно: стены прозрачные — видны системы' : 'Временное скрытие сброшено');
  });

  // легенда
  if (!isDesk()) $('legend').classList.add('min');
  $('legendToggle').addEventListener('click', () => $('legend').classList.toggle('min'));

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.mode === 'node' && !$('spec').classList.contains('open')) { exitNode(); return; }
      closeSheet(); $('spec').classList.remove('open'); $('vsMenu').classList.remove('open'); setSide(false);
    }
  });
  bindWalkUI();
  setTimeout(hideHint, 7000);
}

// ---------- ОБХОД: вид от первого лица (один уровень) ----------
const WALK = {
  eye: 1.6, radius: 0.25, speed: 1.4, run: 3.0,
  bounds: [BB.x0 - 12, BB.z0 - 12, BB.x1 + 12, BB.z1 + 12],
  pos: new THREE.Vector2((BB.x0 + BB.x1) / 2, BB.z1 + 4),   // логическая позиция в плане (x, z); старт — у главного входа (entrySpot)
  y: 0,                              // высота поверхности под ногами
  level: 'f0',
  yaw: 0, pitch: 0,                  // целевые углы
  ryaw: 0, rpitch: 0,                // отображаемые (сглаженные)
  rpos: new THREE.Vector3(),         // отображаемая позиция глаз
  vel: new THREE.Vector2(),
  smooth: 12, teleT: 0, bob: 0,
  keys: new Set(), joy: new THREE.Vector2(), looking: false, lookAt: 0,
  blockers: { f0: [] },
  saved: null, roomId: null,
};
const PASSABLE = ['door', 'slide', 'extdoor', 'techdoor', 'opening'];
const FLOOR_SURF = FY0 - 0.07;   // поверх утеплителя (стяжки нет)
let walkLights = [];
const IS_TOUCH = (() => { try { return ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0; } catch (e) { return false; } })();
const EXT = (typeof LAYOUT !== 'undefined' && Array.isArray(LAYOUT.ext) && LAYOUT.ext.length > 2) ? LAYOUT.ext
  : [[BB.x0, BB.z0], [BB.x1, BB.z0], [BB.x1, BB.z1], [BB.x0, BB.z1]];

function pointInPoly(x, z, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}
function cutIntervals(a0, a1, cuts) {
  let parts = [[a0, a1]];
  for (const [c0, c1] of cuts) {
    const next = [];
    for (const [p0, p1] of parts) {
      if (c1 <= p0 || c0 >= p1) { next.push([p0, p1]); continue; }
      if (c0 > p0) next.push([p0, c0]);
      if (c1 < p1) next.push([c1, p1]);
    }
    parts = next;
  }
  return parts.filter(([p0, p1]) => p1 - p0 > 0.01);
}
function isPassable(o) { return PASSABLE.includes(o.type) && (o.sill == null || o.sill <= 0.05); }

function buildBlockers() {
  const out = [];
  const T = LAYOUT.extWall || 0.4;
  const ops = (LAYOUT.openings || []).filter(isPassable);
  // наружные стены по полигону (внешняя грань), толщина T внутрь
  for (let i = 0; i < EXT.length; i++) {
    const a = EXT[i], b = EXT[(i + 1) % EXT.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz); if (len < 1e-6) continue;
    let nx = -dz / len, nz = dx / len;
    if (!pointInPoly((a[0] + b[0]) / 2 + nx * 0.1, (a[1] + b[1]) / 2 + nz * 0.1, EXT)) { nx = -nx; nz = -nz; }  // внутрь при любом направлении обхода
    if (Math.abs(dz) < 1e-6) { // стена вдоль X на линии z = a[1]
      const z = a[1], z2 = z + nz * T;
      const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
      const cuts = ops.filter((o) => o.wall === 'ext' && o.axis === 'x' && Math.abs(o.line - z) < 0.03).map((o) => [o.from, o.to]);
      for (const [p, q] of cutIntervals(x0, x1, cuts)) out.push([p, Math.min(z, z2), q, Math.max(z, z2)]);
    } else if (Math.abs(dx) < 1e-6) { // стена вдоль Z на линии x = a[0]
      const x = a[0], x2 = x + nx * T;
      const z0 = Math.min(a[1], b[1]), z1 = Math.max(a[1], b[1]);
      const cuts = ops.filter((o) => o.wall === 'ext' && o.axis === 'z' && Math.abs(o.line - x) < 0.03).map((o) => [o.from, o.to]);
      for (const [p, q] of cutIntervals(z0, z1, cuts)) out.push([Math.min(x, x2), p, Math.max(x, x2), q]);
    }
  }
  // перегородки (толщина своя у каждой)
  for (const w of (LAYOUT.walls || [])) {
    const h = (w.t || LAYOUT.intWall || 0.12) / 2;
    const alongX = Math.abs(w.a[1] - w.b[1]) < 1e-3;
    if (alongX) {
      const z = w.a[1], a0 = Math.min(w.a[0], w.b[0]), a1 = Math.max(w.a[0], w.b[0]);
      const cuts = ops.filter((o) => o.wall === 'int' && o.axis === 'x' && Math.abs(o.line - z) < 0.03).map((o) => [o.from, o.to]);
      for (const [a, b] of cutIntervals(a0, a1, cuts)) out.push([a, z - h, b, z + h]);
    } else {
      const x = w.a[0], a0 = Math.min(w.a[1], w.b[1]), a1 = Math.max(w.a[1], w.b[1]);
      const cuts = ops.filter((o) => o.wall === 'int' && o.axis === 'z' && Math.abs(o.line - x) < 0.03).map((o) => [o.from, o.to]);
      for (const [a, b] of cutIntervals(a0, a1, cuts)) out.push([x - h, a, x + h, b]);
    }
  }
  // вентшахты
  for (const s of (LAYOUT.shafts || [])) out.push(s.slice());
  // площадка наружного блока ТН, колонны крыльца
  const S = LAYOUT.site || {};
  if (S.hpPad) out.push([S.hpPad.x0, S.hpPad.z0, S.hpPad.x1, S.hpPad.z1]);
  for (const c of (S.porchColumns || [])) out.push([c[0] - 0.17, c[1] - 0.17, c[0] + 0.17, c[1] + 0.17]);
  return out;
}

// ---- сетка занятости оборудования (обход не проходит сквозь баки, радиаторы, наружный блок, сантехнику) ----
const OCC = { cell: 0.1, x0: 0, z0: 0, nx: 0, nz: 0, grid: null };
const OCC_EQUIP_LAYERS = ['boiler', 'outdoor', 'radiators', 'fancoils', 'dhw', 'controls'];
function buildOccupancy() {
  try {
    OCC.x0 = BB.x0 - 4; OCC.z0 = BB.z0 - 4;
    OCC.nx = Math.ceil((BB.x1 - BB.x0 + 8) / OCC.cell); OCC.nz = Math.ceil((BB.z1 - BB.z0 + 8) / OCC.cell);
    const g = new Uint8Array(OCC.nx * OCC.nz); OCC.grid = g;
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const yLo = FY0 + 0.08, yHi = FY0 + 1.8;
    const mark = (ax, az, bx, bz) => {
      const i0 = Math.max(0, Math.floor((ax - OCC.x0) / OCC.cell)), i1 = Math.min(OCC.nx - 1, Math.floor((bx - OCC.x0) / OCC.cell));
      const j0 = Math.max(0, Math.floor((az - OCC.z0) / OCC.cell)), j1 = Math.min(OCC.nz - 1, Math.floor((bz - OCC.z0) / OCC.cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) g[j * OCC.nx + i] = 1;
    };
    for (const it of heatItems) {
      if (!it || !it.object || !OCC_EQUIP_LAYERS.includes(it.layer)) continue;
      it.object.updateMatrixWorld(true);
      it.object.traverse((m) => {
        if (!m.isMesh || m.isInstancedMesh || !m.geometry || !m.geometry.attributes.position) return;
        if (m.material && m.material.transparent && m.material.opacity < 0.5) return;
        const pos = m.geometry.attributes.position, idx = m.geometry.index;
        const n = idx ? idx.count : pos.count;
        for (let t = 0; t + 2 < n; t += 3) {
          for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(m.matrixWorld);
          const cy = (v[0].y + v[1].y + v[2].y) / 3;
          if (cy < yLo || cy > yHi) continue;
          const ax = Math.min(v[0].x, v[1].x, v[2].x), bx = Math.max(v[0].x, v[1].x, v[2].x);
          const az = Math.min(v[0].z, v[1].z, v[2].z), bz = Math.max(v[0].z, v[1].z, v[2].z);
          if (bx - ax > 2.5 || bz - az > 2.5) continue;   // крупные плоскости (не оборудование) пропускаем
          mark(ax, az, bx, bz);
        }
      });
    }
  } catch (e) { OCC.grid = null; }
}
function occHit(x, z) {
  if (!OCC.grid) return false;
  const r = WALK.radius * 0.8, c = OCC.cell;
  for (let dz = -r; dz <= r + 1e-6; dz += c) for (let dx = -r; dx <= r + 1e-6; dx += c) {
    if (dx * dx + dz * dz > r * r) continue;
    const i = Math.floor((x + dx - OCC.x0) / c), j = Math.floor((z + dz - OCC.z0) / c);
    if (i < 0 || j < 0 || i >= OCC.nx || j >= OCC.nz) continue;
    if (OCC.grid[j * OCC.nx + i]) return true;
  }
  return false;
}
function resolveCollisions(p, list) {
  const r = WALK.radius;
  for (let it = 0; it < 4; it++) {
    let moved = false;
    for (const b of list) {
      const qx = Math.max(b[0], Math.min(p.x, b[2])), qz = Math.max(b[1], Math.min(p.y, b[3]));
      const dx = p.x - qx, dz = p.y - qz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2), k = (r - d) / d;
        p.x += dx * k; p.y += dz * k;
      } else { // центр внутри прямоугольника — вытолкнуть по кратчайшей оси
        const opts = [[p.x - b[0] + r, -1, 0], [b[2] - p.x + r, 1, 0], [p.y - b[1] + r, 0, -1], [b[3] - p.y + r, 0, 1]];
        opts.sort((a, c) => a[0] - c[0]);
        p.x += opts[0][1] * opts[0][0]; p.y += opts[0][2] * opts[0][0];
      }
      moved = true;
    }
    if (!moved) break;
  }
  const B = WALK.bounds;
  p.x = Math.max(B[0], Math.min(B[2], p.x)); p.y = Math.max(B[1], Math.min(B[3], p.y));
  return p;
}

// --- внутри контура / расстояние до контура ---
function insideExt(x, z) {
  let c = false;
  for (let i = 0, j = EXT.length - 1; i < EXT.length; j = i++) {
    const xi = EXT[i][0], zi = EXT[i][1], xj = EXT[j][0], zj = EXT[j][1];
    if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / ((zj - zi) || 1e-12) + xi)) c = !c;
  }
  return c;
}
function distExt(x, z) {
  let d = Infinity;
  for (let i = 0; i < EXT.length; i++) {
    const a = EXT[i], b = EXT[(i + 1) % EXT.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-12;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
    d = Math.min(d, Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t)));
  }
  return d;
}
function inRectXZ(x, z, r) { return r && x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1; }
// --- поверхность: внутри — утеплитель ТП, снаружи — плавный спуск к земле (терраса/крыльцо выше земли) ---
function surfaceY(x, z) {
  if (insideExt(x, z)) return FLOOR_SURF;
  const S = LAYOUT.site || {};
  let out = GROUND_Y;
  if (inRectXZ(x, z, S.terrace)) out = S.terrace.y != null ? S.terrace.y : out;
  else if (inRectXZ(x, z, S.porch)) out = S.porch.y != null ? S.porch.y : out;
  const k = THREE.MathUtils.smoothstep(distExt(x, z), 0, 0.8);
  return FLOOR_SURF + (out - FLOOR_SURF) * k;
}

function roomRects(r) { return r.rects || [r.rect]; }
function roomAt(x, z) {
  return (LAYOUT.rooms || []).find((r) => roomRects(r).some((q) => x >= q[0] - 0.06 && x <= q[2] + 0.06 && z >= q[1] - 0.06 && z <= q[3] + 0.06));
}
function updateWhere() {
  let txt, sub = '';
  const r = roomAt(WALK.pos.x, WALK.pos.y);
  const inside = insideExt(WALK.pos.x, WALK.pos.y);
  if (r && inside) { txt = r.name; sub = (r.area ? String(r.area).replace('.', ',') + ' м²' : ''); }
  else if (!inside) { txt = 'Улица'; sub = 'участок'; }
  else { txt = 'Проход'; sub = ''; }
  const key = txt + '|' + sub;
  if (key === WALK.roomId) return;
  WALK.roomId = key;
  $('where').innerHTML = 'Вы в: ' + esc(txt) + (sub ? '<small>' + esc(sub) + '</small>' : '');
  document.querySelectorAll('#walkbar .rbtn').forEach((b) => b.classList.toggle('on', b.dataset.name === txt));
}

// --- точки телепорта ---
function lookAngles(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}
function clampToRect(x, z, rect, m) {
  return [THREE.MathUtils.clamp(x, rect[0] + m, rect[2] - m), THREE.MathUtils.clamp(z, rect[1] + m, rect[3] - m)];
}
function roomSpawn(r) {
  const rect = r.rect, [x0, z0, x1, z1] = rect, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const fy = FY0;
  const st = (heating && heating.stats) || {};
  const hr = house && house.rooms ? house.rooms.find((q) => q.id === r.id) : null;
  let pos = [cx, cz], look = new THREE.Vector3(cx, fy + 0.15, cz - 1.5);
  const fc = (st.fancoils || []).find((f) => f.room === r.id && Array.isArray(f.anchor));
  if (r.id === 'boiler' || r.tech) {
    const A = st.equipmentAnchors || {};
    const a = A.dhwTank || A.bufferTank || A.pumpGroupUFH;
    pos = clampToRect(x1 - 0.55, cz, rect, 0.3);
    look = a ? new THREE.Vector3(a[0], Math.min(a[1], fy + 1.3), a[2]) : new THREE.Vector3(x0 + 0.6, fy + 1.0, cz);
    if (hr && hr.walkSpawn) pos = [hr.walkSpawn.x, hr.walkSpawn.z];
    return { x: pos[0], z: pos[1], look };
  }
  if (hr && hr.walkSpawn) pos = [hr.walkSpawn.x, hr.walkSpawn.z];
  if (fc) {
    const a = new THREE.Vector3(fc.anchor[0], fc.anchor[1], fc.anchor[2]);
    // встать в 2.6 м от фанкойла в сторону центра помещения
    let vx = cx - a.x, vz = cz - a.z; const vl = Math.hypot(vx, vz);
    if (vl > 0.3) { vx /= vl; vz /= vl; } else { vx = 0; vz = 1; }
    const p = clampToRect(a.x + vx * 2.6, a.z + vz * 2.6, rect, 0.45);
    if (!(hr && hr.walkSpawn)) pos = p;
    look = a.clone();
    // в спальнях взгляд чуть ниже — чтобы в кадр попал и радиатор под окном
    if (r.rad && /спальн/i.test(r.name || '')) look.y -= 0.7;
  } else if (r.ufh) {
    pos = clampToRect(x1 - 0.7, z1 - 0.7, rect, 0.4);
    if (hr && hr.walkSpawn) pos = [hr.walkSpawn.x, hr.walkSpawn.z];
    look = new THREE.Vector3(cx - (x1 - x0) * 0.1, fy + 0.05, cz - (z1 - z0) * 0.1);
  }
  return { x: pos[0], z: pos[1], look };
}
// главный вход: наружная дверь (приоритет — тамбур/прихожая/холл), точка в 4 м снаружи
function entrySpot() {
  const ops = (LAYOUT.openings || []).filter((o) => o.wall === 'ext' && (o.type === 'extdoor' || o.type === 'door'));
  if (!ops.length) return null;
  const pr = (o) => /tamb|тамбур|entr|прихож|hall|холл/i.test((o.room || '') + ' ' + ((LAYOUT.rooms || []).find((r) => r.id === o.room) || {}).name) ? 0 : 1;
  const o = ops.slice().sort((a, b) => pr(a) - pr(b))[0];
  const mid = (o.from + o.to) / 2;
  if (o.axis === 'x') { const out = (Math.abs(o.line - BB.z0) < Math.abs(o.line - BB.z1)) ? -1 : 1; return { x: mid, z: o.line + out * 4.2, look: new THREE.Vector3(mid, 1.6, o.line - out * 2) }; }
  const out = (Math.abs(o.line - BB.x0) < Math.abs(o.line - BB.x1)) ? -1 : 1;
  return { x: o.line + out * 4.2, z: mid, look: new THREE.Vector3(o.line - out * 2, 1.6, mid) };
}
function extraSpots() {
  const S = LAYOUT.site || {};
  const out = [];
  const e = entrySpot();
  if (e) out.push({ name: 'Улица', sub: 'вход', spot: e });
  const p = S.hpPad;
  if (p) {
    const pc = [(p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2];
    // смотреть на блок снаружи: отходим от ближайшей наружной грани дома
    const dir = [pc[0] < BB.x0 ? -1 : pc[0] > BB.x1 ? 1 : 0, pc[1] < BB.z0 ? -1 : pc[1] > BB.z1 ? 1 : 0];
    if (!dir[0] && !dir[1]) dir[1] = 1;
    out.push({ name: 'Наружный блок', sub: 'тепловой насос', spot: { x: pc[0] + dir[0] * 2.6 + (dir[1] ? -1.2 : 0), z: pc[1] + dir[1] * 2.6 + (dir[0] ? 1.6 : 0), look: new THREE.Vector3(pc[0], GROUND_Y + 0.7, pc[1]) } });
  }
  return out;
}
function teleport(spot, instant) {
  WALK.level = 'f0';
  WALK.pos.set(spot.x, spot.z);
  resolveCollisions(WALK.pos, WALK.blockers.f0);
  WALK.y = surfaceY(WALK.pos.x, WALK.pos.y);
  const eye = new THREE.Vector3(WALK.pos.x, WALK.y + WALK.eye, WALK.pos.y);
  const a = lookAngles(eye, spot.look);
  WALK.yaw = a.yaw; WALK.pitch = THREE.MathUtils.clamp(a.pitch, -0.85, 0.7);
  WALK.vel.set(0, 0);
  if (instant) { WALK.rpos.copy(eye); WALK.ryaw = WALK.yaw; WALK.rpitch = WALK.pitch; }
  else WALK.teleT = 1.1;
  WALK.roomId = null;
}

function buildWalk() {
  try {
    WALK.blockers.f0 = buildBlockers();
    if (!OCC.grid || OCC.n !== heatItems.length) { buildOccupancy(); OCC.n = heatItems.length; }
    // мягкий внутренний свет для обхода (без теней): по центрам крупных помещений
    const big = (LAYOUT.rooms || []).filter((r) => roomAreaOf(r) > 12).slice(0, 6);
    walkLights = big.map((r) => {
      const l = new THREE.PointLight(0xfff1e0, 7, 11, 1.6);
      l.position.set((r.rect[0] + r.rect[2]) / 2, FY0 + CEIL_H - 0.35, (r.rect[1] + r.rect[3]) / 2);
      l.visible = false; scene.add(l); return l;
    });
    // кнопки помещений
    const box = $('walkbar');
    const list = (LAYOUT.rooms || []).map((r) => ({ name: r.name, sub: r.area ? String(r.area).replace('.', ',') + ' м²' : '', spot: () => roomSpawn(r) }))
      .concat(extraSpots().map((e) => ({ name: e.name, sub: e.sub, spot: () => e.spot })));
    box.innerHTML = list.map((it, i) => '<button class="rbtn" data-i="' + i + '" data-name="' + esc(it.name) + '">' + esc(it.name) + '<small>' + esc(it.sub) + '</small></button>').join('');
    box.querySelectorAll('.rbtn').forEach((b) => b.addEventListener('click', () => {
      const it = list[+b.dataset.i];
      teleport(it.spot(), false);
    }));
  } catch (e) { showError('Обход: подготовка', e); }
}

function applyWalkLight() {
  const on = state.mode === 'walk';
  hemi.intensity = LIGHT_BASE.hemi * (on ? 2.2 : 1);
  walkLights.forEach((l) => { l.visible = on; l.intensity = 5; });
}

let walkHintTimer = 0;
function showWalkHint() {
  const h = $('hint');
  h.innerHTML = IS_TOUCH
    ? 'Джойстик слева — идти · свайп по экрану — смотреть<br>Нажмите на оборудование, чтобы увидеть модель'
    : 'W A S D / стрелки — идти · Shift — быстрее<br>Тяните мышью — смотреть · клик по оборудованию — карточка';
  h.classList.remove('hide');
  clearTimeout(walkHintTimer);
  walkHintTimer = setTimeout(() => h.classList.add('hide'), 4000);
}

function layoutJoystick() { /* положение джойстика задаётся CSS-переменными видового окна */ }

function enterWalk() {
  flight = null;
  state.auto = false; controls.autoRotate = false; $('btnAuto').classList.remove('on');
  controls.enabled = false;
  WALK.saved = { fov: camera.fov, near: camera.near };
  camera.fov = 70; camera.near = 0.05; camera.updateProjectionMatrix();
  camera.rotation.order = 'YXZ';
  document.body.classList.add('walking');
  if (IS_TOUCH) document.body.classList.add('touch');
  $('btnWalk').classList.add('on'); $('walkTxt').textContent = 'Выход из обхода';
  setStatus();
  if (IS_TOUCH) renderer.setPixelRatio(Math.min(pixelRatioFor(quality), 1.5));
  onResize();
  layoutJoystick();
  // старт: на улице перед входом, смотрим на вход
  if (!OCC.grid || OCC.n !== heatItems.length) { buildOccupancy(); OCC.n = heatItems.length; }
  const es = extraSpots();
  teleport(es.length ? es[0].spot : { x: (BB.x0 + BB.x1) / 2, z: BB.z1 + 4, look: new THREE.Vector3((BB.x0 + BB.x1) / 2, 1.6, BB.z1 - 2) }, true);
  applyWalkLight();
  closeSheet();
  showWalkHint();
}

function exitWalk() {
  document.body.classList.remove('walking');
  $('btnWalk').classList.remove('on'); $('walkTxt').textContent = 'Обход';
  WALK.keys.clear(); WALK.joy.set(0, 0); WALK.looking = false;
  const knob = document.querySelector('#joy .knob'); if (knob) knob.style.transform = '';
  if (WALK.saved) { camera.fov = WALK.saved.fov; camera.near = WALK.saved.near; camera.updateProjectionMatrix(); }
  camera.rotation.order = 'XYZ';
  renderer.setPixelRatio(pixelRatioFor(quality));
  onResize();
  const fwd = new THREE.Vector3(-Math.sin(WALK.ryaw), 0, -Math.cos(WALK.ryaw));
  controls.target.copy(camera.position).addScaledVector(fwd, 4);
  controls.enabled = true;
  controls.update();
  applyWalkLight();
  $('hint').classList.add('hide');
  setStatus();
}

function bindWalkUI() {
  const el = renderer.domElement;
  // обзор: перетаскивание по холсту
  let lookId = null, lx = 0, ly = 0;
  el.addEventListener('pointerdown', (e) => {
    if (state.mode !== 'walk' || lookId !== null) return;
    lookId = e.pointerId; lx = e.clientX; ly = e.clientY; WALK.looking = true;
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  el.addEventListener('pointermove', (e) => {
    if (state.mode !== 'walk' || e.pointerId !== lookId) return;
    const k = (e.pointerType === 'touch' ? 0.0062 : 0.0042) * (70 / camera.fov);
    WALK.yaw -= (e.clientX - lx) * k;
    WALK.pitch = THREE.MathUtils.clamp(WALK.pitch - (e.clientY - ly) * k, -1.38, 1.38);
    lx = e.clientX; ly = e.clientY; WALK.lookAt = performance.now();
  });
  const endLook = (e) => { if (e.pointerId === lookId) { lookId = null; WALK.looking = false; } };
  el.addEventListener('pointerup', endLook);
  el.addEventListener('pointercancel', endLook);
  // колесо — шаг вперёд/назад на ПК
  el.addEventListener('wheel', (e) => {
    if (state.mode !== 'walk') return;
    e.preventDefault();
    const fwd = new THREE.Vector2(-Math.sin(WALK.yaw), -Math.cos(WALK.yaw));
    WALK.vel.addScaledVector(fwd, -Math.sign(e.deltaY) * 1.2);
  }, { passive: false });

  // джойстик
  const joy = $('joy'), knob = joy.querySelector('.knob');
  let jid = null, jcx = 0, jcy = 0;
  const R = 46;
  const setKnob = (dx, dy) => {
    const d = Math.hypot(dx, dy), m = d > R ? R / d : 1;
    dx *= m; dy *= m;
    knob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
    WALK.joy.set(dx / R, dy / R);
  };
  joy.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    jid = e.pointerId;
    const r = joy.getBoundingClientRect(); jcx = r.left + r.width / 2; jcy = r.top + r.height / 2;
    try { joy.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    setKnob(e.clientX - jcx, e.clientY - jcy);
    $('hint').classList.add('hide');
  });
  joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) { e.preventDefault(); setKnob(e.clientX - jcx, e.clientY - jcy); } });
  const jEnd = (e) => { if (e.pointerId !== jid) return; jid = null; WALK.joy.set(0, 0); knob.style.transform = ''; };
  joy.addEventListener('pointerup', jEnd);
  joy.addEventListener('pointercancel', jEnd);

  // клавиатура
  const KEYMAP = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'run', ShiftRight: 'run' };
  window.addEventListener('keydown', (e) => {
    if (state.mode !== 'walk') return;
    const k = KEYMAP[e.code]; if (!k) return;
    WALK.keys.add(k); e.preventDefault();
    $('hint').classList.add('hide');
  });
  window.addEventListener('keyup', (e) => { const k = KEYMAP[e.code]; if (k) WALK.keys.delete(k); });
  window.addEventListener('blur', () => WALK.keys.clear());
  window.addEventListener('resize', () => { if (state.mode === 'walk') layoutJoystick(); });
}

const _wf = new THREE.Vector2(), _wr = new THREE.Vector2(), _wm = new THREE.Vector2(), _wc = new THREE.Vector2();
function angLerp(a, b, k) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}
function updateWalk(dt) {
  // ввод → желаемая скорость в плане
  _wf.set(-Math.sin(WALK.yaw), -Math.cos(WALK.yaw));
  _wr.set(Math.cos(WALK.yaw), -Math.sin(WALK.yaw));
  let fwd = -WALK.joy.y, side = WALK.joy.x;
  if (WALK.keys.has('f')) fwd += 1;
  if (WALK.keys.has('b')) fwd -= 1;
  if (WALK.keys.has('r')) side += 1;
  if (WALK.keys.has('l')) side -= 1;
  _wm.set(0, 0).addScaledVector(_wf, fwd).addScaledVector(_wr, side);
  const mag = Math.min(1, _wm.length());
  if (_wm.lengthSq() > 1e-6) _wm.normalize().multiplyScalar(mag);
  const joyRun = Math.hypot(WALK.joy.x, WALK.joy.y) > 0.95;
  const vmax = (WALK.keys.has('run') || joyRun) ? WALK.run : WALK.speed;
  _wm.multiplyScalar(vmax);
  const acc = 1 - Math.exp(-dt * (mag > 0.01 ? 7 : 9));
  WALK.vel.lerp(_wm, acc);
  _wc.copy(WALK.pos).addScaledVector(WALK.vel, dt);
  resolveCollisions(_wc, WALK.blockers.f0);
  // оборудование и сантехника: если шаг упирается — пробуем скользить вдоль по одной оси
  if (occHit(_wc.x, _wc.y)) {
    if (!occHit(_wc.x, WALK.pos.y)) _wc.y = WALK.pos.y;
    else if (!occHit(WALK.pos.x, _wc.y)) _wc.x = WALK.pos.x;
    else _wc.copy(WALK.pos);
  }
  WALK.pos.copy(_wc);
  WALK.y = surfaceY(WALK.pos.x, WALK.pos.y);

  // покачивание при ходьбе
  const speed = WALK.vel.length();
  WALK.bob += dt * speed * 5.2;
  const bobY = Math.sin(WALK.bob) * 0.022 * Math.min(1, speed / 1.4);

  // сглаживание камеры (телепорт — медленнее)
  let rate = 16;
  if (WALK.teleT > 0) { WALK.teleT -= dt; rate = 3.2; }
  const k = 1 - Math.exp(-dt * rate);
  WALK.rpos.lerp(_tmpEye.set(WALK.pos.x, WALK.y + WALK.eye + bobY, WALK.pos.y), k);
  const ka = 1 - Math.exp(-dt * (WALK.teleT > 0 ? 3.2 : 22));
  WALK.ryaw = angLerp(WALK.ryaw, WALK.yaw, ka);
  WALK.rpitch += (WALK.pitch - WALK.rpitch) * ka;
  camera.position.copy(WALK.rpos);
  camera.rotation.set(WALK.rpitch, WALK.ryaw, 0, 'YXZ');
  updateWhere();
}
const _tmpEye = new THREE.Vector3();

// ---------- УЗЕЛ ОБВЯЗКИ КРУПНЫМ ПЛАНОМ + LOD деталей ----------
const NODE_KEYS = ['fcWall', 'fcKit', 'condensateKit', 'ufhManifold', 'bufferTank', 'dhwTank', 'pumpGroupFC', 'pumpGroupUFH',
  'heatPump', 'expansionTank', 'controller', 'filter', 'safetyGroup', 'radiator', 'towelRail', 'radManifold', 'pumpGroupRad', 'fcManifold'];
let heatNodes = [];
let lodDirty = true, lodT = 0;
const _lodP = new THREE.Vector3(Infinity, 0, 0), _lodQ = new THREE.Quaternion();
let lodAll = false;
function updateLOD(now) {
  if (lodAll) return;
  if (!heating || typeof heating.lod !== 'function') return;
  const moved = _lodP.distanceToSquared(cam.position) > 0.0025 || 1 - Math.abs(_lodQ.dot(cam.quaternion)) > 1e-5;
  if (!lodDirty && !(moved && now - lodT > 200)) return;
  lodT = now; lodDirty = false;
  _lodP.copy(cam.position); _lodQ.copy(cam.quaternion);
  try { heating.lod(cam); } catch (e) { heating.lod = null; showError('Детализация', e); }
}
const v3 = (a, d) => (a && a.isVector3) ? a.clone() : Array.isArray(a) ? new THREE.Vector3(a[0], a[1], a[2]) : (a && a.x != null) ? new THREE.Vector3(a.x, a.y, a.z) : (d ? d.clone() : new THREE.Vector3());
function nodeFor(key, point) {
  if (!heatNodes.length) return null;
  const p = point || null;
  let best = null, bd = Infinity;
  const byKey = heatNodes.filter((n) => n.key === key || (key === 'fcWall' && n.key === 'fcKit') || (key === 'fcKit' && n.key === 'fcWall'));
  const list = byKey.length ? byKey : heatNodes;
  for (const n of list) {
    const d = p ? v3(n.center).distanceTo(p) : 0;
    if (d < bd) { bd = d; best = n; }
  }
  if (!byKey.length && bd > 1.6) return null;     // далеко от любого узла — просто выбор
  return best;
}
const nodeLabelEls = [];
let nodeSvg = null;
function clearNodeLabels() {
  nodeLabelEls.forEach((L) => L.el.remove());
  nodeLabelEls.length = 0;
  if (nodeSvg) { nodeSvg.remove(); nodeSvg = null; }
}
function buildNodeLabels(n) {
  clearNodeLabels();
  const box = $('labels');
  nodeSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  nodeSvg.setAttribute('class', 'node-leaders');
  box.appendChild(nodeSvg);
  const parts = Array.isArray(n.parts) ? n.parts.filter((q) => q && q.pos && q.label) : [];
  parts.forEach((q, i) => {
    const el = document.createElement('div');
    el.className = 'rl rl-node';
    el.textContent = q.label;
    el.style.display = 'none';
    box.appendChild(el);
    const ln = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    nodeSvg.appendChild(ln);
    nodeLabelEls.push({ el, ln, pos: v3(q.pos), w: 0, h: 0 });
  });
}
function updateNodeLabels() {
  if (!nodeLabelEls.length) return;
  const W = VP.w, H = VP.h;
  const n = state.node && state.node.n;
  _v.copy(v3(n && n.center)).project(cam);
  const cx = (_v.x * 0.5 + 0.5) * W;
  const items = [];
  for (const L of nodeLabelEls) {
    _v.copy(L.pos).project(cam);
    const vis = _v.z > -1 && _v.z < 1 && Math.abs(_v.x) < 1.2 && Math.abs(_v.y) < 1.2;
    if (!vis) { L.el.style.display = 'none'; L.ln.setAttribute('d', ''); continue; }
    if (!L.w) { L.el.style.display = 'block'; L.el.style.transform = 'translate(-9999px,-9999px)'; L.w = L.el.offsetWidth || 120; L.h = L.el.offsetHeight || 16; }
    items.push({ L, x: (_v.x * 0.5 + 0.5) * W, y: (-_v.y * 0.5 + 0.5) * H });
  }
  const pad = 8, gap = 4, top = VP.w < 900 ? 52 : 30, bot = H - 8;   // на телефоне — ниже кнопки «Назад»
  const sides = { l: items.filter((it) => it.x < cx), r: items.filter((it) => it.x >= cx) };
  // если одна сторона перегружена — переложить лишние на другую
  const maxPer = Math.max(1, Math.floor((bot - top) / 22));
  while (sides.l.length > maxPer && sides.r.length < maxPer) sides.r.push(sides.l.splice(sides.l.reduce((bi, it, i, a) => it.x > a[bi].x ? i : bi, 0), 1)[0]);
  while (sides.r.length > maxPer && sides.l.length < maxPer) sides.l.push(sides.r.splice(sides.r.reduce((bi, it, i, a) => it.x < a[bi].x ? i : bi, 0), 1)[0]);
  for (const side of ['l', 'r']) {
    const arr = sides[side].sort((a, b) => a.y - b.y);
    let y = top;
    for (const it of arr) { it.ly = Math.max(y, it.y - it.L.h / 2); y = it.ly + it.L.h + gap; }
    // сдвинуть вверх, если вылезли за низ
    let over = (arr.length ? arr[arr.length - 1].ly + arr[arr.length - 1].L.h : 0) - bot;
    for (let k = arr.length - 1; k >= 0 && over > 0; k--) {
      const it = arr[k];
      const lim = k > 0 ? arr[k - 1].ly + arr[k - 1].L.h + gap : top;
      const sh = Math.min(over, it.ly - lim);
      if (sh > 0) { for (let m = k; m < arr.length; m++) arr[m].ly -= sh; over -= sh; }
    }
    for (const it of arr) {
      const L = it.L;
      const lx = side === 'l' ? pad : W - pad - L.w;
      L.el.style.display = 'block';
      L.el.style.transform = 'translate(' + lx.toFixed(1) + 'px,' + it.ly.toFixed(1) + 'px)';
      const ax = side === 'l' ? lx + L.w : lx, ay = it.ly + L.h / 2;
      const kx = side === 'l' ? ax + 10 : ax - 10;
      L.ln.setAttribute('d', 'M' + ax.toFixed(1) + ' ' + ay.toFixed(1) + 'H' + kx.toFixed(1) + 'L' + it.x.toFixed(1) + ' ' + it.y.toFixed(1));
    }
  }
  // точки-маркеры на деталях
  if (nodeSvg) {
    let dots = nodeSvg.querySelector('g.dots');
    if (!dots) { dots = document.createElementNS('http://www.w3.org/2000/svg', 'g'); dots.setAttribute('class', 'dots'); nodeSvg.appendChild(dots); }
    dots.innerHTML = items.map((it) => '<circle cx="' + it.x.toFixed(1) + '" cy="' + it.y.toFixed(1) + '" r="2.4"/>').join('');
  }
}
function enterNode(id) {
  const n = heatNodes.find((x) => x.id === id);
  if (!n) { toast('Узел не найден: ' + id); return; }
  const fromNode = state.mode === 'node' && state.node;
  const prev = fromNode ? state.node.prev : {
    mode: state.mode,
    pos: (state.mode === 'walk' ? null : camera.position.clone()), tgt: controls.target.clone(),
    persp: cam === camera,
    walk: state.mode === 'walk' ? { x: WALK.pos.x, z: WALK.pos.y, yaw: WALK.yaw, pitch: WALK.pitch } : null,
  };
  if (state.mode === 'walk') exitWalk();
  if (fromNode) { try { heating.setForced && heating.setForced(null); } catch (e) { /* ignore */ } }
  state.mode = 'node';
  state.node = { id, n, prev };
  state.auto = false; controls.autoRotate = false; $('btnAuto').classList.remove('on');
  VIEW_INFO.node = { type: 'Узел', name: n.title || id };
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.remove('on'));
  document.body.dataset.mode = 'node';
  document.body.classList.add('in-node');
  flight = null;
  useCamera(camera);
  setControlsRotate(true);
  controls.enabled = true;
  controls.maxPolarAngle = Math.PI * 0.62;
  controls.minDistance = 0.25;
  try { heating.setForced && heating.setForced(id); } catch (e) { showError('Узел', e); }
  lodDirty = true;
  applyVisibility();
  const center = v3(n.center);
  const tgt = n.view && n.view.target ? v3(n.view.target) : center;
  const pos = n.view && n.view.pos ? v3(n.view.pos) : center.clone().add(new THREE.Vector3(1.1, 0.5, 1.1));
  if (!prev.persp || state.node.prev.mode === 'walk') { camera.position.copy(pos).add(new THREE.Vector3(2, 1.5, 2)); controls.target.copy(tgt); }
  flyTo(pos.toArray(), tgt.toArray(), 1.0);
  buildNodeLabels(n);
  updateViewChrome('node');
  if (n.key) renderProps(n.key);
  setStatus('Узел: ' + (n.title || id) + ' · «Назад» или Esc — вернуться');
  markTree();
  $('nodeTitle').textContent = n.title || id;
}
function cleanupNode() {
  try { heating && heating.setForced && heating.setForced(null); } catch (e) { /* ignore */ }
  clearNodeLabels();
  document.body.classList.remove('in-node');
  controls.minDistance = 3;
  controls.maxPolarAngle = Math.PI * 0.495;
  const prev = state.node && state.node.prev;
  state.node = null;
  lodDirty = true;
  return prev;
}
function exitNode() {
  if (state.mode !== 'node') return;
  const prev = cleanupNode() || { mode: '3d' };
  const back = MODES[prev.mode] && prev.mode !== 'node' ? prev.mode : '3d';
  state.mode = '__node_exit';          // чтобы setMode корректно сменил вид
  MODES.__node_exit = MODES['3d'];
  setMode(back);
  delete MODES.__node_exit;
  if (back === 'walk' && prev.walk) {
    teleport({ x: prev.walk.x, z: prev.walk.z, look: new THREE.Vector3(prev.walk.x - Math.sin(prev.walk.yaw), WALK.eye - 0.2, prev.walk.z - Math.cos(prev.walk.yaw)) }, true);
    WALK.yaw = WALK.ryaw = prev.walk.yaw; WALK.pitch = WALK.rpitch = prev.walk.pitch;
  } else if (prev.persp && prev.pos && !MODES[back].ortho) {
    flight = null;
    flyTo(prev.pos.toArray(), prev.tgt.toArray(), 0.9);
  }
  deselect();
  markTree();
}

// ---------- цикл ----------
const clock = new THREE.Clock();
let tAcc = 0, perfT = 0, perfN = 0, perfChecked = false;
document.addEventListener('visibilitychange', () => { clock.getDelta(); });
function frame() {
  requestAnimationFrame(frame);
  if (document.hidden) return;
  const dt = Math.min(clock.getDelta(), 0.1);
  tAcc += dt;
  const now = performance.now();
  if (state.mode === 'walk') {
    try { updateWalk(dt); } catch (e) { showError('Прогулка', e); setMode('3d'); }
  } else {
    stepFlight(now);
    controls.update();
    clampTarget();
  }
  if (heating && typeof heating.update === 'function') {
    try { heating.update(tAcc, dt); } catch (e) { heating.update = null; showError('Анимация отопления', e); }
  }
  if (annot && typeof annot.update === 'function') {
    try { annot.update(cam); } catch (e) { annot.update = null; showError('Аннотации', e); }
  }
  updateLOD(now);
  updateLabels();
  if (state.mode === 'node') { try { updateNodeLabels(); } catch (e) { showError('Узел', e); } }
  try { revit.render(scene, cam); }
  catch (e) { showError('Отрисовка', e); revit = stubRevit(); scene.background = new THREE.Color(0xeef0f2); }
  if (viewCube) { try { viewCube.update(); } catch (e) { viewCube = null; showError('Видовой куб', e); } }
  // авто-отключение теней, если устройство не тянет
  if (!perfChecked && tAcc > 1.5) {
    perfT += dt; perfN++;
    if (perfT > 3) {
      perfChecked = true;
      if (quality === 'high' && perfT / perfN > 1 / 18) { applyQuality('low'); toast('Включён эконом-режим — устройство работает медленно'); }
    }
  }
}

// ---------- запуск ----------
async function init() {
  try {
    await progress(10, 'Материалы…');
    try { mats = createMaterials(renderer); } catch (e) { showError('Материалы', e); mats = {}; }
    const rawMats = mats;
    mats = new Proxy(rawMats, {
      get(t, k) {
        if (k in t) return t[k];
        if (typeof k !== 'string') return undefined;
        console.warn('mats: нет ключа', k);
        t[k] = new THREE.MeshStandardMaterial({ color: 0xc8c8c8, roughness: 0.9 });
        return t[k];
      },
    });
    const ctx = { mats, L: LAYOUT, eq: EQUIPMENT, quality: QUALITY, renderer };

    await progress(35, 'Строительная часть…');
    try {
      house = buildHouse(ctx);
      if (house && house.root) scene.add(house.root);
      houseItems = (house && house.items) || [];
      rooms = (house && house.rooms && house.rooms.length) ? house.rooms : null;
      // стены, перемычки — один однотонный материал (кромки рисует модуль визуальных стилей)
      const WALL_KINDS = ['wall', 'extWall', 'lintel'];
      for (const it of houseItems) {
        if (!it || !it.object || it.kind === 'site') continue;
        if (WALL_KINDS.includes(it.kind)) { it.object.traverse((m) => { if (m.isMesh && !(m.material && m.material.transparent)) { m.material = mats.brick; m.castShadow = true; m.receiveShadow = true; } }); continue; }
        it.object.traverse((m) => { if (m.isMesh) addEdges(m, 25, edgeMat); });
      }
      scene.add(makeContactShadow());
    } catch (e) { showError('Дом', e); house = null; }
    if (!rooms) {
      rooms = (LAYOUT.rooms || []).map((r) => ({ id: r.id, name: r.name, floor: 0,
        center: new THREE.Vector3((r.rect[0] + r.rect[2]) / 2, FY0 + 0.15, (r.rect[1] + r.rect[3]) / 2) }));
    }

    await progress(60, 'Инженерные системы…');
    try {
      heating = buildHeating(ctx);
      if (heating && heating.root) scene.add(heating.root);
      heatItems = (heating && heating.items) || [];
      pickables = (heating && heating.pickables) || [];
      pickables.forEach((p) => { if (p && p.object) pickMap.set(p.object, p.key); });
      engineeringHeating(heating);
      heatNodes = (heating && Array.isArray(heating.nodes)) ? heating.nodes.filter((n) => n && n.id) : [];
      applyDetailLevel();
    } catch (e) { showError('Инженерные системы', e); heating = null; }

    await progress(80, 'Аннотации и оси…');
    try {
      if (typeof buildAnnotations === 'function') {
        annot = buildAnnotations(ctx, house, heating);
        if (annot && annot.root) scene.add(annot.root);
        annotItems = (annot && annot.items) || [];
      }
    } catch (e) { showError('Аннотации', e); annot = null; annotItems = []; }
    buildGrid();
    buildWalk();
    applyQuality(quality);
    buildLabels();
    bindUI();
    try { revit.setStyle(state.vstyle); revit.setSize(VP.w, VP.h, renderer.getPixelRatio()); } catch (e) { showError('Визуальный стиль', e); }
    initViewCube();
    onResize();
    applyVisibility();
    applyWalkLight();
    updateViewChrome('3d');
    renderProps(null);
    setStatus();

    await progress(95, 'Первый кадр…');
    renderer.compile(scene, camera);
    frame();
    await nextFrame();
    $('loader').classList.add('hide');
    setTimeout(() => { $('loader').style.display = 'none'; }, 600);
    document.body.dataset.mode = '3d';
    const c = MODES['3d'].persp;
    camera.position.set(CX + 30, 20, CZ + 36);
    flyTo(c[0], c[1], 1.8);
  } catch (e) {
    showError('Запуск', e);
    $('loaderText').textContent = 'Ошибка запуска: ' + (e && e.message ? e.message : e);
  }
}
init();

// ---------- ПЕЧАТЬ ПЛАНА (для PDF): чистый вид сверху, срез стен тёмной заливкой ----------
// opts: { layers: {ufh:true,...}, px: ширина в пикселях (по умолчанию 2400), margin: м, cut: высота секущей (м над полом) }
// → { dataURL, width, height, map: { ax:[k,b], az:[k,b] } }  (пиксель u = k·x + b, v = k·z + b)
function planWallRects() {
  const out = { walls: [], glass: [], shafts: [] };
  const T = LAYOUT.extWall || 0.4, ops = LAYOUT.openings || [];
  for (let i = 0; i < EXT.length; i++) {
    const a = EXT[i], b = EXT[(i + 1) % EXT.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); if (len < 1e-6) continue;
    let nx = -dz / len, nz = dx / len;
    if (!pointInPoly((a[0] + b[0]) / 2 + nx * 0.1, (a[1] + b[1]) / 2 + nz * 0.1, EXT)) { nx = -nx; nz = -nz; }
    if (Math.abs(dz) < 1e-6) {
      const z = a[1], z2 = z + nz * T, x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
      const my = ops.filter((o) => o.wall === 'ext' && o.axis === 'x' && Math.abs(o.line - z) < 0.03);
      for (const [p, q] of cutIntervals(x0 - (nx < 0 ? 0 : 0), x1, my.map((o) => [o.from, o.to]))) out.walls.push([p, Math.min(z, z2), q, Math.max(z, z2)]);
      for (const o of my) if (!isPassable(o)) out.glass.push([o.from, Math.min(z, z2) + T * 0.4, o.to, Math.max(z, z2) - T * 0.4]);
    } else if (Math.abs(dx) < 1e-6) {
      const x = a[0], x2 = x + nx * T, z0 = Math.min(a[1], b[1]), z1 = Math.max(a[1], b[1]);
      const my = ops.filter((o) => o.wall === 'ext' && o.axis === 'z' && Math.abs(o.line - x) < 0.03);
      for (const [p, q] of cutIntervals(z0, z1, my.map((o) => [o.from, o.to]))) out.walls.push([Math.min(x, x2), p, Math.max(x, x2), q]);
      for (const o of my) if (!isPassable(o)) out.glass.push([Math.min(x, x2) + T * 0.4, o.from, Math.max(x, x2) - T * 0.4, o.to]);
    }
  }
  for (const w of (LAYOUT.walls || [])) {
    const h = (w.t || LAYOUT.intWall || 0.12) / 2, alongX = Math.abs(w.a[1] - w.b[1]) < 1e-3;
    if (alongX) {
      const z = w.a[1], a0 = Math.min(w.a[0], w.b[0]), a1 = Math.max(w.a[0], w.b[0]);
      const cuts = ops.filter((o) => o.wall === 'int' && o.axis === 'x' && Math.abs(o.line - z) < 0.03).map((o) => [o.from, o.to]);
      for (const [p, q] of cutIntervals(a0, a1, cuts)) out.walls.push([p, z - h, q, z + h]);
    } else {
      const x = w.a[0], a0 = Math.min(w.a[1], w.b[1]), a1 = Math.max(w.a[1], w.b[1]);
      const cuts = ops.filter((o) => o.wall === 'int' && o.axis === 'z' && Math.abs(o.line - x) < 0.03).map((o) => [o.from, o.to]);
      for (const [p, q] of cutIntervals(a0, a1, cuts)) out.walls.push([x - h, p, x + h, q]);
    }
  }
  for (const sh of (LAYOUT.shafts || [])) out.shafts.push(sh.slice());
  return out;
}
function printPlan(opts) {
  opts = opts || {};
  const margin = opts.margin != null ? opts.margin : 0.8;
  const cut = FY0 + (opts.cut != null ? opts.cut : 1.2);
  const wM = (BB.x1 - BB.x0) + margin * 2, hM = (BB.z1 - BB.z0) + margin * 2;
  const Wpx = Math.round(opts.px || 2400), Hpx = Math.round(Wpx * hM / wM);
  const cxm = (BB.x0 + BB.x1) / 2, czm = (BB.z0 + BB.z1) / 2;
  const oc = new THREE.OrthographicCamera(-wM / 2, wM / 2, hM / 2, -hM / 2, 0.1, 200);
  oc.up.set(0, 0, -1); oc.position.set(cxm, FY0 + 60, czm); oc.lookAt(cxm, FY0, czm); oc.updateMatrixWorld(true); oc.updateProjectionMatrix();
  // временная заливка среза стен (над секущей не видно — она на отметке чуть ниже секущей)
  const R = planWallRects(), grp = new THREE.Group(), yC = cut - 0.01;
  const mW = new THREE.MeshBasicMaterial({ color: 0x2b2f36 }), mG = new THREE.MeshBasicMaterial({ color: 0x9ccfff }), mS = new THREE.MeshBasicMaterial({ color: 0x868e96 });
  const quad = (r, m) => { const g = new THREE.PlaneGeometry(Math.max(0.001, r[2] - r[0]), Math.max(0.001, r[3] - r[1])); g.rotateX(-Math.PI / 2); const q = new THREE.Mesh(g, m); q.position.set((r[0] + r[2]) / 2, yC, (r[1] + r[3]) / 2); q.renderOrder = 10; grp.add(q); };
  R.walls.forEach((r) => quad(r, mW)); R.glass.forEach((r) => quad(r, mG)); R.shafts.forEach((r) => quad(r, mS));
  scene.add(grp);
  // сохранить состояние
  const saved = { layers: Object.assign({}, state.layers), tags: state.tagsAll, mode: state.mode, ghostAll: state.ghostAll,
    shadow: sun.castShadow, smEnabled: renderer.shadowMap.enabled, clip: renderer.clippingPlanes, bg: scene.background, pr: renderer.getPixelRatio() };
  try {
    if (opts.layers) Object.assign(state.layers, opts.layers);
    state.layers.roof = false; state.layers.grid = false; state.layers.site = opts.site === true;
    state.tagsAll = false; state.ghostAll = false;
    const prevMode = state.mode; state.mode = 'plan';
    applyVisibility();
    state.mode = prevMode;
    sun.castShadow = false; renderer.shadowMap.enabled = false;
    const cp = new THREE.Plane(new THREE.Vector3(0, -1, 0), cut); renderer.clippingPlanes = [cp];
    scene.background = new THREE.Color(0xffffff);
    renderer.setPixelRatio(1); renderer.setSize(Wpx, Hpx, false);
    try { revit.setSize(Wpx, Hpx, 1); } catch (e) { /* ignore */ }
    try { if (revit && !revit.isStub) revit.render(scene, oc); else renderer.render(scene, oc); } catch (e) { renderer.render(scene, oc); }
    const dataURL = renderer.domElement.toDataURL('image/png');
    const k = Wpx / wM;
    return { dataURL, width: Wpx, height: Hpx, map: { ax: [k, -(cxm - wM / 2) * k], az: [k, -(czm - hM / 2) * k] } };
  } finally {
    scene.remove(grp); grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    Object.assign(state.layers, saved.layers); state.tagsAll = saved.tags; state.ghostAll = saved.ghostAll;
    sun.castShadow = saved.shadow; renderer.shadowMap.enabled = saved.smEnabled; scene.background = saved.bg;
    renderer.setPixelRatio(saved.pr);
    applyVisibility(); onResize();
  }
}

// отладочный доступ (для проверки рендера; на работу страницы не влияет)
try { window.__dbg = { L: LAYOUT, printPlan: (o) => printPlan(o), enterNode: (id) => enterNode(id), setMode: (m) => setMode(m), camera, controls, scene, state, sun, renderer,
  get heating() { return heating; }, get house() { return house; }, get cam() { return cam; }, get revit() { return revit; },
  applyVisibility: () => applyVisibility(),
  WALK, OCC, occHit: (x, z) => occHit(x, z), walkStep: (dt) => updateWalk(dt),
  setLayers: (obj) => { Object.assign(state.layers, obj); applyVisibility(); },
  project: (x, y, z) => { const v = new THREE.Vector3(x, y, z).project(cam); const r = renderer.domElement.getBoundingClientRect(); return { x: (v.x * 0.5 + 0.5) * r.width + r.left, y: (-v.y * 0.5 + 0.5) * r.height + r.top }; } }; } catch (e) {}
