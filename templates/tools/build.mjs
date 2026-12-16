// Сборка: shell.html + src/*.js → dist/index.html
import fs from 'fs'; import path from 'path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const rd = (f) => fs.readFileSync(path.resolve(root, f), 'utf8');
const has = (f) => fs.existsSync(path.resolve(root, f));
const STUBS = {
  'src/house.js': `function buildHouse(ctx) {
  const root = new THREE.Group();
  const B = LAYOUT.bbox || { x0: 0, x1: 12, z0: 0, z1: 10 };
  const m = new THREE.Mesh(new THREE.BoxGeometry(B.x1 - B.x0, 3.25, B.z1 - B.z0), ctx.mats.brick);
  m.position.set((B.x0 + B.x1) / 2, 1.625, (B.z0 + B.z1) / 2); m.castShadow = true; m.receiveShadow = true; root.add(m);
  return { root, items: [{ object: m, kind: 'extWall', floor: 0 }], rooms: [] };
}`,
  'src/heating.js': `function buildHeating(ctx) {
  return { root: new THREE.Group(), items: [], pickables: [], update() {},
    stats: { ufhLoops: [], manifolds: [], fancoils: [], pipes: [], equipmentAnchors: {}, totals: {} } };
}`,
  'src/annotations.js': `function buildAnnotations() { return null; }`,
  'src/details.js': `function createDetails() { const items = [], nodes = []; return { add() {}, node() {}, build() { return { items, nodes, lod() {}, setForced() {}, pickables: [] }; } }; }`,
  'src/revitrender.js': `function createRevitRenderer(renderer, opts) {
  let style = 'shaded';
  return { isStub: true, render(scene, camera) { renderer.render(scene, camera); }, setSize() {}, setStyle(s) { style = s; }, getStyle() { return style; },
    setEnabled() {}, invalidate() {}, dispose() {} };
}`,
  'src/viewcube.js': `function createViewCube(host, opts) {
  return { isStub: true, update() {}, dispose() {}, setVisible() {} };
}`,
};
// параметры: --layout <файл> --equipment <файл> --out <файл>  (для других планов / навыка)
const argv = process.argv.slice(2); const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const LAYOUT_F = arg('--layout', 'src/layout.js'), EQUIP_F = arg('--equipment', 'src/equipment.js'), OUT_F = arg('--out', 'dist/index.html');
// --module src/heating.js=/path/stub.js — подменить модуль (тесты на других планах); --stub src/heating.js — встроенная заглушка
const MOD = {}; argv.forEach((v, i) => { if (v === '--module') { const [k, f] = argv[i + 1].split('='); MOD[k] = f; } if (v === '--stub') MOD[argv[i + 1]] = '@stub'; });
const order0 = [LAYOUT_F, EQUIP_F, 'src/materials.js', 'src/house.js', 'src/details.js', 'src/heating.js', 'src/annotations.js', 'src/revitrender.js', 'src/viewcube.js', 'src/main.js'];
const order = order0.map((f) => MOD[f] && MOD[f] !== '@stub' ? MOD[f] : f);
const stubbed = new Set(Object.keys(MOD).filter((k) => MOD[k] === '@stub'));
const parts = order.map((f) => {
  if (stubbed.has(f)) return `// ======== ${f} (stub) ========\n` + STUBS[f];
  if (has(f)) return `// ======== ${f} ========\n` + rd(f);
  if (STUBS[f]) { console.warn('stub for', f); return `// ======== ${f} (stub) ========\n` + STUBS[f]; }
  throw new Error('missing ' + f);
});
const shell = rd('shell.html');
if (!shell.includes('/*__BUNDLE__*/')) throw new Error('marker not found');
let out = shell.replace('/*__BUNDLE__*/', () => parts.join('\n\n'));
// заголовок страницы — из LAYOUT.project
try {
  const vm = await import('vm'); const ctx = {}; vm.createContext(ctx);
  vm.runInContext(rd(LAYOUT_F) + ';this.__L = LAYOUT;', ctx);
  const P = (ctx.__L && ctx.__L.project) || {};
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  if (P.title || P.name) out = out.replace(/<title>[^<]*<\/title>/, '<title>' + esc(P.title || (P.name + ' · инженерные системы (3D-модель)')) + '</title>');
} catch (e) { console.warn('title:', e.message); }
fs.mkdirSync(path.dirname(path.resolve(root, OUT_F)), { recursive: true });
fs.writeFileSync(path.resolve(root, OUT_F), out);
console.log(OUT_F, (out.length / 1024).toFixed(1), 'KB');
