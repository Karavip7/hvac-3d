// Смоук-тест: запускает src-файл на заглушке THREE (Proxy), ловит ReferenceError/TypeError.
// usage: node tools/smoke.mjs src/house.js   (layout.js, equipment.js, materials.js подгружаются автоматически)
import fs from 'fs'; import vm from 'vm'; import path from 'path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
let created = 0;
function any(name='any') {
  const store = new Map();
  const fn = function(){};
  const p = new Proxy(fn, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return (hint) => hint === 'string' ? name : 1;
      if (k === Symbol.iterator) return function*(){};
      if (k === 'then') return undefined;
      if (k === 'toJSON') return () => name;
      if (k === 'length') return store.has(k) ? store.get(k) : 0;
      if (k === 'prototype') return fn.prototype;
      if (store.has(k)) return store.get(k);
      const v = any(name + '.' + String(k)); store.set(k, v); return v;
    },
    set(t, k, v) { store.set(k, v); return true; },
    apply() { return any(name + '()'); },
    construct() { created++; return any('new ' + name); },
    has() { return true; },
  });
  return p;
}
const THREE = any('THREE');
const g = {
  THREE, console, Math, JSON, Date, Array, Float32Array, Uint8Array, Uint16Array, Uint32Array, Uint8ClampedArray, Int32Array, Int16Array, Float64Array,
  Object, Number, String, Map, Set, WeakMap, Symbol, Error, Infinity, NaN, isNaN, parseFloat, parseInt, Promise, Boolean, RegExp,
  mergeGeometries: () => any('merged'), RoundedBoxGeometry: any('RoundedBoxGeometry'),
  OrbitControls: any('OrbitControls'), RoomEnvironment: any('RoomEnvironment'), Sky: any('Sky'),
  EffectComposer: any('EffectComposer'), RenderPass: any('RenderPass'), GTAOPass: any('GTAOPass'),
  UnrealBloomPass: any('UnrealBloomPass'), OutputPass: any('OutputPass'), SMAAPass: any('SMAAPass'),
  document: any('document'), window: any('window'), navigator: any('navigator'), performance: { now: () => Date.now() },
  requestAnimationFrame: () => 0, setTimeout: (f) => 0, addEventListener: () => {}, devicePixelRatio: 2, innerWidth: 400, innerHeight: 800,
};
g.globalThis = g; g.self = g;
const ctx = vm.createContext(g);
const files = ['src/layout.js', 'src/equipment.js'];
const target = process.argv[2];
if (target !== 'src/materials.js' && fs.existsSync(path.join(root, 'src/materials.js'))) files.push('src/materials.js');
if (target.includes('annotations')) { for (const f of ['src/house.js', 'src/heating.js']) if (fs.existsSync(path.join(root, f))) files.push(f); }
if (target.includes('heating') || target.includes('annotations')) files.push('src/details.js');
files.push(target);
let code = files.filter(f => fs.existsSync(path.join(root, f))).map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n;\n');
code += `
;(function(){
  const renderer = THREE.WebGLRenderer ? new THREE.WebGLRenderer() : null;
  const mats = (typeof createMaterials === 'function') ? createMaterials(renderer) : new Proxy({}, {get:(t,k)=>new THREE.MeshStandardMaterial()});
  const c = { mats, L: LAYOUT, eq: EQUIPMENT, quality: 'high', renderer };
  if ('${target}'.includes('house')) { const r = buildHouse(c); __out.house = r; }
  if ('${target}'.includes('heating')) { const r = buildHeating(c); __out.heating = r; if (r && typeof r.update==='function') r.update(1, 0.016); }
  if ('${target}'.includes('materials')) { __out.mats = mats; }
  if ('${target}'.includes('annotations')) { const h = buildHouse(c), ht = buildHeating(c); __out.anno = buildAnnotations(c, h, ht); }
})();`;
g.__out = {};
try {
  vm.runInContext(code, ctx, { filename: 'bundle.js' });
  const o = g.__out;
  if (o.anno) { const a = o.anno; if (!Array.isArray(a.items) || !Array.isArray(a.labels)) throw new Error('anno shape');
    const byL = {}; a.labels.forEach(l => { byL[l.layer] = (byL[l.layer]||0)+1; }); console.log('OK anno items:', a.items.length, 'labels:', a.labels.length, JSON.stringify(byL)); process.exit(0); }
  const r = o.house || o.heating;
  if (r) {
    if (!Array.isArray(r.items)) throw new Error('items is not an array');
    console.log('OK items:', r.items.length, 'pickables:', (r.pickables||[]).length, 'objects constructed:', created);
    const kinds = {}; r.items.forEach(i => { const k = (i.kind||i.layer)+'@'+i.floor; kinds[k]=(kinds[k]||0)+1; }); console.log(kinds);
  } else if (o.mats) { console.log('OK materials keys:', Object.keys(o.mats).length, Object.keys(o.mats).join(',')); }
  else console.log('OK (no return captured), objects constructed:', created);
} catch (e) { console.error('SMOKE FAIL:', e && e.stack || e); process.exit(1); }
