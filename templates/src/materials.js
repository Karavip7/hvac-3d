// ===== materials.js: процедурные PBR-материалы (canvas → CanvasTexture) =====
// UV-конвенция: 1 единица UV = 1 метр. Текстура покрывает tile = [w, h] метров → repeat = 1/tile.
function createMaterials(renderer) {
  const Q = (typeof QUALITY !== 'undefined' && QUALITY === 'low') ? 'low' : 'high';
  const S = Q === 'low' ? 256 : 512;
  let maxAniso = 8;
  try { maxAniso = renderer.capabilities.getMaxAnisotropy(); } catch (e) { /* ignore */ }

  // ---------- шум ----------
  function hash(x, y, s) {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul((s | 0) + 1013, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  // Тайлящийся value-noise: u,v ∈ [0,1), целые периоды px, py
  function vnoise(u, v, px, py, s) {
    const x = u * px, y = v * py;
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px;
    const y0 = ((yi % py) + py) % py, y1 = (y0 + 1) % py;
    const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
    const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  function fbm(u, v, px, py, oct, s) {
    let sum = 0, amp = 0.5, norm = 0;
    for (let o = 0; o < oct; o++) {
      sum += amp * vnoise(u, v, px << o, py << o, s + o * 17);
      norm += amp; amp *= 0.5;
    }
    return sum / norm;
  }
  // Тайлящийся клеточный шум (Ворони). Результат в C1, C2, CID.
  let C1 = 0, C2 = 0, CID = 0;
  function cell(u, v, n, m, s) {
    const x = u * n, y = v * m;
    const xi = Math.floor(x), yi = Math.floor(y);
    let d1 = 9, d2 = 9, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = xi + i, cy = yi + j;
      const wx = ((cx % n) + n) % n, wy = ((cy % m) + m) % m;
      const ppx = cx + 0.15 + 0.7 * hash(wx, wy, s), ppy = cy + 0.15 + 0.7 * hash(wx, wy, s + 7);
      const dx = ppx - x, dy = ppy - y;
      const d = dx * dx + dy * dy;
      if (d < d1) { d2 = d1; d1 = d; id = wy * n + wx; } else if (d < d2) d2 = d;
    }
    C1 = Math.sqrt(d1); C2 = Math.sqrt(d2); CID = id;
  }
  const clamp = (x, a = 0, b = 1) => x < a ? a : (x > b ? b : x);
  const mix = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  function mixc(o, c1, c2, t) { o.r = mix(c1[0], c2[0], t); o.g = mix(c1[1], c2[1], t); o.b = mix(c1[2], c2[2], t); }
  function mulc(o, k) { o.r *= k; o.g *= k; o.b *= k; }

  // ---------- canvas / текстуры ----------
  function toCanvas(data, size) {
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const g = c.getContext('2d');
    const img = g.createImageData(size, size);
    img.data.set(data);
    g.putImageData(img, 0, 0);
    return c;
  }
  function normalFrom(H, size, str) {
    const out = new Uint8ClampedArray(size * size * 4);
    const k = str * (512 / size);
    const at = (x, y) => H[(((y + size) % size) * size) + ((x + size) % size)];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -dx * k, ny = dy * k, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * size + x) * 4;
      out[i] = (nx * 0.5 + 0.5) * 255; out[i + 1] = (ny * 0.5 + 0.5) * 255; out[i + 2] = (nz * 0.5 + 0.5) * 255; out[i + 3] = 255;
    }
    return out;
  }
  function canvasTex(canvas, srgb, tile) {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tile[0], 1 / tile[1]);
    t.anisotropy = maxAniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  }
  // fn(u, v, o): задаёт o.r,o.g,o.b (sRGB 0..1), o.h (высота 0..1), o.rough (0..1)
  function gen(fn, opts) {
    const size = opts.size || S;
    const n = size * size;
    const col = new Uint8ClampedArray(n * 4), H = new Float32Array(n), R = new Uint8ClampedArray(n * 4);
    const o = { r: 0.5, g: 0.5, b: 0.5, h: 0.5, rough: 0.8 };
    for (let y = 0; y < size; y++) {
      const v = (y + 0.5) / size;
      for (let x = 0; x < size; x++) {
        const u = (x + 0.5) / size;
        o.h = 0.5; o.rough = opts.rough != null ? opts.rough : 0.8;
        fn(u, v, o);
        const p = y * size + x, i = p * 4;
        col[i] = clamp(o.r) * 255; col[i + 1] = clamp(o.g) * 255; col[i + 2] = clamp(o.b) * 255; col[i + 3] = 255;
        H[p] = o.h;
        const rr = clamp(o.rough) * 255;
        R[i] = rr; R[i + 1] = rr; R[i + 2] = rr; R[i + 3] = 255;
      }
    }
    const tile = opts.tile || [1, 1];
    return {
      map: canvasTex(toCanvas(col, size), true, tile),
      normalMap: canvasTex(toCanvas(normalFrom(H, size, opts.normal != null ? opts.normal : 2), size), false, tile),
      roughnessMap: canvasTex(toCanvas(R, size), false, tile),
    };
  }

  // ---------- генераторы ----------
  // Доски: rows рядов поперёк, segs досок вдоль; vertical — доски идут вдоль V
  function woodGen(p) {
    const s = p.seed || 1, rows = p.rows, segs = p.segs || 1, gap = p.gap || 0;
    return gen((u, v, o) => {
      const across = p.vertical ? u : v, along = p.vertical ? v : u;
      const rf = across * rows, row = Math.floor(rf), fr = rf - row;
      const off = p.joints === false ? 0 : hash(row, 3, s);
      const sf = along * segs + off, seg = Math.floor(sf), fs = sf - seg;
      const bid = hash(row, ((seg % segs) + segs) % segs, s + 1);
      const grain = p.vertical ? fbm(u, v, rows * 10, 3, 4, s + 2) : fbm(u, v, 3, rows * 10, 4, s + 2);
      const fine = p.vertical ? vnoise(u, v, rows * 60, 8, s + 3) : vnoise(u, v, 8, rows * 60, s + 3);
      const ring = 0.5 + 0.5 * Math.sin((fr * (3 + bid * 5) + bid * 10 + grain * 4) * Math.PI * 2);
      const knot = p.knots ? sstep(0.86, 0.95, fbm(u, v, 6, 6, 2, s + 9)) : 0;
      const t = clamp(0.5 + (bid - 0.5) * p.var * 2 + (grain - 0.5) * 0.6 + (ring - 0.5) * 0.25);
      mixc(o, p.light, p.dark, 1 - t);
      mulc(o, 0.92 + fine * 0.14 - knot * 0.35);
      o.h = 0.55 + grain * 0.2 + ring * 0.06 + fine * 0.05;
      o.rough = (p.rough || 0.6) + (grain - 0.5) * 0.15;
      if (gap > 0) {
        const eA = Math.min(fr, 1 - fr);
        const eL = (p.joints === false) ? 1 : Math.min(fs, 1 - fs) * (rows / segs);
        if (eA < gap || eL < gap * 0.6) {
          mulc(o, p.gapDark != null ? p.gapDark : 0.35);
          o.h = 0.05; o.rough = 0.95;
        } else if (eA < gap * 2.2) {
          o.h *= 0.85 + 0.15 * (eA - gap) / (gap * 1.2);
        }
      }
    }, p);
  }
  // Плитка/камни: nx×ny, grout — ширина шва в долях плитки, stagger — перевязка
  function tileGen(p) {
    const s = p.seed || 1;
    return gen((u, v, o) => {
      const y = v * p.ny, row = Math.floor(y);
      let x = u * p.nx;
      if (p.stagger) x += (row % 2) * 0.5 + (p.stagger === 'rand' ? hash(row, 1, s) : 0);
      const col = Math.floor(x);
      const fx = x - col, fy = y - row;
      const tid = hash(((col % p.nx) + p.nx) % p.nx, ((row % p.ny) + p.ny) % p.ny, s);
      const gx = p.grout * (p.nx / p.ny) * (p.aspect || 1), gy = p.grout;
      const ex = Math.min(fx, 1 - fx), ey = Math.min(fy, 1 - fy);
      const mottle = fbm(u, v, p.mp || 4, p.mp || 4, 5, s + 4);
      const fine = vnoise(u, v, 96, 96, s + 5);
      const t = clamp(0.5 + (tid - 0.5) * p.var * 2 + (mottle - 0.5) * (p.mottle || 0.6));
      mixc(o, p.c1, p.c2, t);
      mulc(o, 0.96 + fine * 0.08);
      if (p.speck) { const sp = hash(Math.floor(u * 900), Math.floor(v * 900), s + 8); if (sp > 0.985) mulc(o, 0.75); }
      const bev = p.bevel || 0.03;
      o.h = 0.7 + Math.min(1, Math.min(ex / (gx + bev), ey / (gy + bev))) * 0.2 + mottle * (p.relief || 0.05);
      o.rough = p.rough + (mottle - 0.5) * 0.1;
      if (ex < gx * 0.5 || ey < gy * 0.5) {
        o.r = p.gc[0] * (0.9 + fine * 0.2); o.g = p.gc[1] * (0.9 + fine * 0.2); o.b = p.gc[2] * (0.9 + fine * 0.2);
        o.h = 0.2 + fine * 0.05; o.rough = p.groutRough || 0.9;
      }
    }, p);
  }
  function plasterGen(p) {
    const s = p.seed || 1;
    return gen((u, v, o) => {
      const big = fbm(u, v, 3, 3, 4, s), mid = fbm(u, v, 12, 12, 4, s + 3), fine = vnoise(u, v, 160, 160, s + 5);
      const t = clamp(0.5 + (big - 0.5) * (p.cloud || 0.5) + (mid - 0.5) * 0.3);
      mixc(o, p.c1, p.c2, t);
      mulc(o, 0.97 + fine * 0.06);
      o.h = mid * 0.5 + fine * 0.5;
      o.rough = (p.rough || 0.9) + (fine - 0.5) * 0.08;
    }, p);
  }
  function concreteGen(p) {
    const s = p.seed || 1;
    return gen((u, v, o) => {
      const big = fbm(u, v, 4, 4, 5, s), fine = vnoise(u, v, 128, 128, s + 2);
      mixc(o, p.c1, p.c2, clamp(0.5 + (big - 0.5) * 1.3));
      mulc(o, 0.95 + fine * 0.1);
      o.h = 0.6 + big * 0.2 + fine * 0.1;
      o.rough = 0.85 + (big - 0.5) * 0.1;
      cell(u, v, 70, 70, s + 9);
      if (C1 < 0.11 && hash(CID, 2, s) < 0.35) { mulc(o, 0.6); o.h = 0.25; o.rough = 0.95; }
    }, p);
  }
  function grassGen(p) {
    const s = p.seed || 1;
    const dark = [0.14, 0.26, 0.07], mid = [0.29, 0.45, 0.13], light = [0.47, 0.58, 0.22], dry = [0.58, 0.55, 0.3];
    return gen((u, v, o) => {
      const b1 = fbm(u, v, 220, 28, 3, s), b2 = fbm(u, v, 28, 220, 3, s + 5);
      const blades = Math.max(b1, b2 * 0.95);
      const patch = fbm(u, v, 3, 3, 4, s + 9);
      mixc(o, dark, mid, sstep(0.3, 0.7, blades));
      if (blades > 0.62) mixc(o, mid, light, sstep(0.62, 0.8, blades));
      const d = sstep(0.62, 0.85, patch) * 0.45;
      o.r = mix(o.r, dry[0], d); o.g = mix(o.g, dry[1], d); o.b = mix(o.b, dry[2], d);
      mulc(o, 0.85 + patch * 0.3);
      o.h = blades; o.rough = 0.95;
    }, p);
  }
  function gravelGen(p) {
    const s = p.seed || 1;
    return gen((u, v, o) => {
      cell(u, v, p.n, p.n, s);
      const edge = C2 - C1;
      const id = CID;
      const shade = hash(id, 1, s), hue = hash(id, 2, s);
      const base = p.palette[Math.floor(hue * p.palette.length) % p.palette.length];
      o.r = base[0]; o.g = base[1]; o.b = base[2];
      mulc(o, 0.75 + shade * 0.4);
      const dome = clamp(edge * 3.2);
      o.h = Math.sqrt(dome);
      mulc(o, 0.55 + 0.45 * Math.sqrt(dome));
      o.rough = 0.8 - dome * 0.15;
      const fine = vnoise(u, v, 200, 200, s + 4);
      mulc(o, 0.92 + fine * 0.16);
    }, p);
  }
  function fabricGen(p) {
    const s = p.seed || 1, T = p.threads || 96;
    return gen((u, v, o) => {
      const wu = Math.sin(u * Math.PI * 2 * T), wv = Math.sin(v * Math.PI * 2 * T);
      const over = (Math.floor(u * T * 2) + Math.floor(v * T * 2)) % 2 === 0;
      const w = over ? Math.abs(wu) : Math.abs(wv);
      const n = fbm(u, v, 6, 6, 4, s), fine = vnoise(u, v, T * 2, T * 2, s + 3);
      const t = clamp(0.45 + (n - 0.5) * 0.4 + (fine - 0.5) * 0.35);
      mixc(o, p.c1, p.c2, t);
      mulc(o, 0.82 + w * 0.2);
      o.h = 0.4 + w * 0.4 + fine * 0.2;
      o.rough = p.rough || 0.95;
    }, p);
  }
  function marbleGen(p) {
    const s = p.seed || 1;
    return gen((u, v, o) => {
      const t = fbm(u, v, 4, 4, 6, s);
      const vein = Math.abs(Math.sin((u * 2 + v + t * 3.2) * Math.PI * 2));
      const vein2 = Math.abs(Math.sin((u - v * 2 + t * 4.5) * Math.PI * 3));
      const vv = (1 - sstep(0.0, 0.08, vein)) * 0.75 + (1 - sstep(0.0, 0.04, vein2)) * 0.35;
      mixc(o, p.c1, p.c2, clamp(vv + (t - 0.5) * 0.15));
      o.h = 0.5 + t * 0.05;
      o.rough = p.rough || 0.18;
    }, p);
  }
  function barkGen(p) {
    const s = p.seed || 1;
    return gen((u, v, o) => {
      const st = fbm(u, v, 24, 3, 5, s);
      const crack = sstep(0.38, 0.5, st);
      mixc(o, [0.13, 0.1, 0.08], [0.38, 0.32, 0.26], crack);
      mulc(o, 0.9 + vnoise(u, v, 128, 32, s + 2) * 0.2);
      o.h = crack; o.rough = 0.95;
    }, p);
  }
  function soilGen(p) {
    const s = p.seed || 1;
    return gen((u, v, o) => {
      const n = fbm(u, v, 6, 6, 5, s), fine = vnoise(u, v, 180, 180, s + 3);
      mixc(o, [0.16, 0.11, 0.07], [0.34, 0.25, 0.16], clamp(n * 1.2 - 0.1));
      cell(u, v, 40, 40, s + 5);
      const peb = (C2 - C1) > 0.25 && hash(CID, 3, s) > 0.7;
      if (peb) { mixc(o, [o.r, o.g, o.b], [0.45, 0.42, 0.38], 0.7); }
      mulc(o, 0.9 + fine * 0.2);
      o.h = n * 0.6 + (peb ? 0.4 : 0) + fine * 0.1; o.rough = 0.97;
    }, p);
  }
  function rugGen(p) {
    const s = p.seed || 1;
    return gen((u, v, o) => {
      const n = fbm(u, v, 8, 8, 4, s), fine = vnoise(u, v, 220, 220, s + 2), fine2 = vnoise(u, v, 300, 300, s + 6);
      const band = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 6 + n * 2);
      mixc(o, p.c1, p.c2, clamp(band * 0.35 + (n - 0.5) * 0.5 + 0.3));
      mulc(o, 0.85 + fine * 0.15 + fine2 * 0.1);
      o.h = fine * 0.6 + fine2 * 0.4; o.rough = 1;
    }, p);
  }

  // ---------- сборка материалов ----------
  const M = {};
  function __lazy(k, f) { let v; Object.defineProperty(M, k, { enumerable: true, configurable: true, get() { if (v === undefined) v = f(); return v; }, set(nv) { v = nv; } }); }
  const std = (params) => new THREE.MeshStandardMaterial(params);
  function texMat(t, params, ns) {
    const m = std(Object.assign({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1, metalness: 0 }, params || {}));
    const k = ns != null ? ns : 1;
    m.normalScale.set(k, k);
    return m;
  }

  // Фасад
  __lazy("facadePlaster", () => (texMat(plasterGen({ tile: [2.5, 2.5], c1: [0.93, 0.91, 0.87], c2: [0.86, 0.84, 0.8], cloud: 0.5, rough: 0.92, normal: 1.6, seed: 11 }), null, 0.8)));
  __lazy("facadeDark", () => (texMat(plasterGen({ tile: [2.5, 2.5], c1: [0.2, 0.2, 0.21], c2: [0.15, 0.15, 0.16], cloud: 0.6, rough: 0.85, normal: 1.4, seed: 12 }), null, 0.7)));
  __lazy("woodCladding", () => (texMat(woodGen({ tile: [1.2, 2.4], rows: 10, segs: 1, vertical: true, gap: 0.07, gapDark: 0.18,
    light: [0.62, 0.42, 0.26], dark: [0.36, 0.22, 0.13], var: 0.35, rough: 0.7, normal: 3, seed: 21 }), null, 1.2)));
  __lazy("stonePlinth", () => (texMat(tileGen({ tile: [1.6, 1.2], nx: 4, ny: 6, aspect: 1.6 / 1.2, grout: 0.06, stagger: 'rand', c1: [0.32, 0.31, 0.3], c2: [0.18, 0.18, 0.18],
    var: 0.5, mottle: 0.9, gc: [0.25, 0.24, 0.23], rough: 0.85, relief: 0.4, bevel: 0.08, normal: 3, seed: 31 }), null, 1.3)));
  __lazy("concrete", () => (texMat(concreteGen({ tile: [2, 2], c1: [0.66, 0.65, 0.63], c2: [0.52, 0.51, 0.5], normal: 1.4, seed: 41 }), null, 0.8)));
  __lazy("roofMembrane", () => (texMat(gravelGen({ tile: [1.2, 1.2], n: 36, palette: [[0.55, 0.54, 0.52], [0.45, 0.44, 0.43], [0.62, 0.6, 0.57], [0.38, 0.37, 0.36]], normal: 3, seed: 51 }), null, 1.2)));
  __lazy("coping", () => (std({ color: 0x2c2e31, metalness: 0.7, roughness: 0.38 })));
  __lazy("glass", () => (new THREE.MeshPhysicalMaterial({
    color: 0xd4e6ef, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.26, ior: 1.5,
    envMapIntensity: 2.4, depthWrite: false, side: THREE.DoubleSide, specularIntensity: 1, clearcoat: 1, clearcoatRoughness: 0.02,
  })));
  __lazy("frame", () => (std({ color: 0x33363a, metalness: 0.55, roughness: 0.42 })));

  // Интерьер
  __lazy("interiorWall", () => (texMat(plasterGen({ tile: [2, 2], c1: [0.92, 0.9, 0.86], c2: [0.89, 0.87, 0.83], cloud: 0.25, rough: 0.9, normal: 0.8, seed: 61, size: Math.min(S, 256) }), null, 0.35)));
  __lazy("ceiling", () => (std({ color: 0xf3f1ec, roughness: 0.95, metalness: 0 })));
  __lazy("woodFloor", () => (texMat(woodGen({ tile: [2.4, 2.0], rows: 10, segs: 2, gap: 0.025, gapDark: 0.55, knots: true,
    light: [0.74, 0.58, 0.41], dark: [0.52, 0.37, 0.24], var: 0.3, rough: 0.48, normal: 2, seed: 71 }), null, 0.6)));
  __lazy("tileFloor", () => (texMat(tileGen({ tile: [2.4, 2.4], nx: 2, ny: 4, grout: 0.008, stagger: false, c1: [0.78, 0.76, 0.72], c2: [0.66, 0.64, 0.6],
    var: 0.2, mottle: 0.8, mp: 6, speck: true, gc: [0.6, 0.59, 0.57], rough: 0.32, relief: 0.03, bevel: 0.01, normal: 2, seed: 81 }), null, 0.5)));
  __lazy("tileWall", () => (texMat(tileGen({ tile: [1.2, 1.2], nx: 2, ny: 4, grout: 0.012, stagger: false, c1: [0.95, 0.95, 0.94], c2: [0.9, 0.9, 0.89],
    var: 0.15, mottle: 0.2, gc: [0.82, 0.82, 0.8], rough: 0.12, relief: 0.02, bevel: 0.02, normal: 2, seed: 91 }), null, 0.5)));
  __lazy("deck", () => (texMat(woodGen({ tile: [2.4, 2.0], rows: 14, segs: 2, gap: 0.05, gapDark: 0.15,
    light: [0.56, 0.41, 0.29], dark: [0.34, 0.24, 0.17], var: 0.4, rough: 0.75, normal: 3, seed: 101 }), null, 1.1)));
  __lazy("grass", () => (texMat(grassGen({ tile: [3, 3], normal: 2.5, seed: 111 }), null, 1.0)));
  __lazy("paving", () => (texMat(tileGen({ tile: [1.2, 1.2], nx: 6, ny: 12, aspect: 1, grout: 0.06, stagger: true, c1: [0.62, 0.6, 0.56], c2: [0.46, 0.45, 0.43],
    var: 0.45, mottle: 0.5, gc: [0.33, 0.32, 0.3], rough: 0.85, relief: 0.1, bevel: 0.06, normal: 2.5, seed: 121 }), null, 1.0)));
  __lazy("gravel", () => (texMat(gravelGen({ tile: [0.8, 0.8], n: 26, palette: [[0.74, 0.7, 0.64], [0.62, 0.6, 0.56], [0.8, 0.77, 0.72], [0.52, 0.5, 0.47]], normal: 3.5, seed: 131 }), null, 1.4)));
  __lazy("soil", () => (texMat(soilGen({ tile: [2, 2], normal: 2.5, seed: 141 }), null, 1.0)));
  __lazy("metalDark", () => (std({ color: 0x232427, metalness: 0.75, roughness: 0.42 })));
  __lazy("chrome", () => (std({ color: 0xf2f3f5, metalness: 1, roughness: 0.07 })));
  __lazy("steelBrushed", () => (std({ color: 0xc6c9cd, metalness: 1, roughness: 0.33 })));
  __lazy("fabricSofa", () => (texMat(fabricGen({ tile: [0.25, 0.25], threads: 64, c1: [0.62, 0.59, 0.54], c2: [0.5, 0.47, 0.43], rough: 0.95, normal: 2, seed: 151, size: Math.min(S, 256) }), null, 0.8)));
  __lazy("fabricBed", () => (texMat(fabricGen({ tile: [0.3, 0.3], threads: 80, c1: [0.94, 0.93, 0.9], c2: [0.86, 0.85, 0.82], rough: 0.92, normal: 1.2, seed: 161, size: Math.min(S, 256) }), null, 0.6)));
  __lazy("fabricAccent", () => (texMat(fabricGen({ tile: [0.25, 0.25], threads: 64, c1: [0.66, 0.36, 0.25], c2: [0.52, 0.27, 0.19], rough: 0.95, normal: 2, seed: 171, size: Math.min(S, 256) }), null, 0.8)));
  __lazy("woodFurniture", () => (texMat(woodGen({ tile: [1, 1], rows: 4, segs: 1, joints: false, gap: 0,
    light: [0.66, 0.5, 0.34], dark: [0.47, 0.33, 0.21], var: 0.15, rough: 0.5, normal: 1.2, seed: 181 }), null, 0.4)));
  __lazy("kitchenFront", () => (std({ color: 0x3a3f3a, roughness: 0.55, metalness: 0.05 })));
  __lazy("countertop", () => (texMat(marbleGen({ tile: [1.2, 1.2], c1: [0.94, 0.93, 0.91], c2: [0.55, 0.55, 0.57], rough: 0.14, normal: 0.3, seed: 191 }), null, 0.2)));
  __lazy("ceramic", () => (new THREE.MeshPhysicalMaterial({ color: 0xf7f7f5, roughness: 0.15, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.08 })));
  __lazy("mirror", () => (std({ color: 0xffffff, metalness: 1, roughness: 0.02 })));
  __lazy("rug", () => (texMat(rugGen({ tile: [1.5, 1.5], c1: [0.78, 0.74, 0.68], c2: [0.55, 0.52, 0.48], normal: 1.5, seed: 201, size: Math.min(S, 256) }), null, 1.0)));
  __lazy("leaf", () => (std({ color: 0x4d7434, roughness: 0.75, metalness: 0, side: THREE.DoubleSide })));
  __lazy("bark", () => (texMat(barkGen({ tile: [0.6, 1.2], normal: 3, seed: 211, size: Math.min(S, 256) }), null, 1.2)));
  __lazy("plant", () => (std({ color: 0x3d6b2e, roughness: 0.65, metalness: 0, side: THREE.DoubleSide })));
  __lazy("lampGlow", () => (std({ color: 0xfff1df, emissive: 0xffb46b, emissiveIntensity: 1.2, roughness: 0.5, metalness: 0 })));
  __lazy("doorWood", () => (texMat(woodGen({ tile: [1, 2.1], rows: 6, segs: 1, joints: false, vertical: true, gap: 0,
    light: [0.52, 0.38, 0.27], dark: [0.33, 0.22, 0.15], var: 0.12, rough: 0.45, normal: 1, seed: 221, size: Math.min(S, 256) }), null, 0.4)));

  // ---------- Стройка (v2): кирпич, сырой монолит, грунт площадки, доска ----------
  // Кирпич 250×65 мм, шов 10 мм, ложковая перевязка. Тайл 1.04 × 0.6 м = 4 кирпича × 8 рядов.
  function brickGen(p) {
    const s = p.seed || 1, NX = 4, NY = 8;
    const jx = 0.01 / 0.26, jy = 0.01 / 0.075; // доля шва в ячейке кирпича
    const tones = [[0.62, 0.3, 0.2], [0.55, 0.25, 0.16], [0.47, 0.19, 0.13], [0.66, 0.36, 0.24], [0.42, 0.17, 0.12], [0.58, 0.28, 0.2]];
    return gen((u, v, o) => {
      const y = v * NY, row = Math.floor(y), fy = y - row;
      let x = u * NX + ((row & 1) ? 0.5 : 0);
      const col = Math.floor(x), fx = x - col;
      const cid = ((col % NX) + NX) % NX, rid = ((row % NY) + NY) % NY;
      const bid = hash(cid, rid, s), bid2 = hash(cid, rid, s + 3);
      // расстояние до края кирпича (в долях), с учётом шва
      const ex = Math.min(fx, 1 - fx) - jx * 0.5, ey = Math.min(fy, 1 - fy) - jy * 0.5;
      const big = fbm(u, v, 4, 4, 4, s + 11);
      const fine = vnoise(u, v, 160, 160, s + 5), fine2 = vnoise(u, v, 320, 320, s + 6);
      // сколы на рёбрах
      const chip = fbm(u, v, 48, 48, 3, s + 21);
      const edgeN = Math.min(ex / 0.06, ey / 0.2);
      const chipped = edgeN < 1 && chip > 0.62 + edgeN * 0.25;
      if (ex <= 0 || ey <= 0 || chipped) {
        // раствор (утоплен), светло-серый с песком
        const m = 0.62 + fine * 0.1 + fine2 * 0.06 + (big - 0.5) * 0.08;
        o.r = m * 1.02; o.g = m * 0.99; o.b = m * 0.93;
        if (chipped && ex > 0 && ey > 0) { mixc(o, tones[Math.floor(bid * tones.length)], [o.r, o.g, o.b], 0.55); mulc(o, 0.75); }
        o.h = chipped && ex > 0 && ey > 0 ? 0.35 : 0.12 + fine * 0.05;
        o.rough = 0.95;
        return;
      }
      const base = tones[Math.floor(bid * tones.length) % tones.length];
      o.r = base[0]; o.g = base[1]; o.b = base[2];
      // пятна обжига и неоднородность
      const mott = fbm(u * 4 + bid, v * 4 + bid2, 8, 8, 4, s + 31);
      mulc(o, 0.84 + mott * 0.3 + (bid2 - 0.5) * 0.12);
      if (bid2 > 0.86) { o.r *= 0.78; o.g *= 0.7; o.b *= 0.7; } // пережжённый
      // поры
      cell(u, v, 120, 120, s + 41);
      const pore = C1 < 0.12 && hash(CID, 5, s) < 0.45;
      if (pore) mulc(o, 0.7);
      mulc(o, 0.93 + fine2 * 0.14);
      // скругление кромки
      const bev = sstep(0, 1, Math.min(ex / 0.03, ey / 0.1));
      o.h = 0.55 + bev * 0.3 + mott * 0.08 + fine * 0.04 - (pore ? 0.12 : 0);
      o.rough = 0.86 + (mott - 0.5) * 0.1;
    }, p);
  }
  // Свежий монолит: швы щитов опалубки (горизонтально каждые 1.2 м, вертикально 2.4 м), раковины, отверстия стяжек
  function concreteRawGen(p) {
    const s = p.seed || 1;
    return gen((u, v, o) => {
      const big = fbm(u, v, 3, 3, 5, s), mid = fbm(u, v, 12, 6, 4, s + 2), fine = vnoise(u, v, 200, 100, s + 3);
      mixc(o, [0.66, 0.66, 0.64], [0.5, 0.5, 0.49], clamp(0.5 + (big - 0.5) * 1.4 + (mid - 0.5) * 0.4));
      // разводы цементного молочка
      const streak = vnoise(u, v, 40, 3, s + 7);
      mulc(o, 0.94 + fine * 0.1 + (streak - 0.5) * 0.06);
      o.h = 0.6 + mid * 0.15 + fine * 0.08;
      o.rough = 0.88 + (big - 0.5) * 0.08;
      // швы щитов: тайл 2.4×1.2 → по краям тайла
      const du = Math.min(u, 1 - u) * 2.4, dv = Math.min(v, 1 - v) * 1.2; // в метрах
      if (dv < 0.004 || du < 0.004) { mulc(o, 0.72); o.h = 0.3; }
      else if (dv < 0.012 || du < 0.012) { mulc(o, 1.06); o.h = 0.75; } // наплыв на шве
      // отверстия от стяжек опалубки (сетка 0.6 × 0.6 м)
      const tx = (u * 2.4) % 0.6 - 0.3, ty = (v * 1.2) % 0.6 - 0.3;
      const tr = Math.hypot(tx, ty);
      if (tr < 0.011) { mulc(o, 0.45); o.h = 0.1; o.rough = 0.95; }
      else if (tr < 0.016) { mulc(o, 0.85); o.h = 0.45; }
      // раковины
      cell(u, v, 90, 45, s + 9);
      if (C1 < 0.1 && hash(CID, 2, s) < 0.3) { mulc(o, 0.62); o.h = 0.25; o.rough = 0.96; }
    }, p);
  }
  // Утоптанный грунт стройплощадки со щебнем
  function soilSiteGen(p) {
    const s = p.seed || 1;
    return gen((u, v, o) => {
      const n = fbm(u, v, 5, 5, 5, s), fine = vnoise(u, v, 220, 220, s + 3), track = fbm(u, v, 2, 14, 3, s + 13);
      mixc(o, [0.27, 0.22, 0.17], [0.46, 0.4, 0.32], clamp(n * 1.3 - 0.15));
      // следы техники — более тёмные уплотнённые полосы
      if (track > 0.62) mulc(o, 0.88);
      cell(u, v, 55, 55, s + 5);
      const stone = (C2 - C1) > 0.22 && hash(CID, 3, s) > 0.62;
      if (stone) { const g = 0.48 + hash(CID, 4, s) * 0.2; mixc(o, [o.r, o.g, o.b], [g, g * 0.98, g * 0.94], 0.85); }
      mulc(o, 0.88 + fine * 0.22);
      o.h = n * 0.5 + (stone ? 0.35 + (C2 - C1) * 0.4 : 0) + fine * 0.1; o.rough = stone ? 0.8 : 0.97;
    }, p);
  }
  __lazy("brick", () => (texMat(brickGen({ tile: [1.04, 0.6], normal: 3.2, seed: 301 }), { roughness: 1 }, 1.25)));
  __lazy("concreteRaw", () => (texMat(concreteRawGen({ tile: [2.4, 1.2], normal: 2, seed: 311 }), null, 0.9)));
  __lazy("soilSite", () => (texMat(soilSiteGen({ tile: [3, 3], normal: 3, seed: 321 }), null, 1.1)));
  __lazy("timber", () => (texMat(woodGen({ tile: [1.5, 0.6], rows: 4, segs: 1, joints: false, gap: 0, knots: true,
    light: [0.83, 0.69, 0.5], dark: [0.66, 0.52, 0.34], var: 0.25, rough: 0.8, normal: 2, seed: 331, size: Math.min(S, 256) }), null, 0.8)));

  // ---------- v3: инженерный стиль — плоские цвета категорий, без текстур ----------
  // Срез (обратные грани при секущей плоскости) окрашивается тёмным «пошé», как на чертеже.
  function engMat(color, cut) {
    const m = std({ color, roughness: 0.92, metalness: 0, side: cut ? THREE.DoubleSide : THREE.FrontSide,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    if (cut) {
      m.shadowSide = THREE.FrontSide;
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>',
          '#include <dithering_fragment>\n  if (!gl_FrontFacing) gl_FragColor.rgb = vec3(0.27, 0.29, 0.32);');
      };
      m.customProgramCacheKey = () => 'eng-cut';
    }
    m.userData.eng = true;
    return m;
  }
  __lazy('brick', () => engMat(0xd3d0ca, true));   // (v4) единый однотонный цвет стен
  __lazy('concreteRaw', () => engMat(0xc4c7ca, true));
  __lazy('concrete', () => engMat(0xc4c7ca, true));
  __lazy('timber', () => engMat(0xb5915d, false));
  __lazy('soilSite', () => engMat(0xeceae4, false));
  __lazy('soil', () => engMat(0xeceae4, false));
  __lazy('metalDark', () => engMat(0x495057, false));
  __lazy('chrome', () => engMat(0xced4da, false));
  __lazy('steelBrushed', () => engMat(0xadb5bd, false));

  return M;
}
