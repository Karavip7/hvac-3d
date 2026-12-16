// ===== details.js (v7b): библиотека процедурной арматуры и фитингов =====
// createDetails(ctx) → { add(type, opts), node(id, opts), forceNode(id), build() }
// build() → { root, items:[{object, layer, floor}], nodes:[{id,title,key,center,view,layer,parts}], lod(camera), setForced(id|null), pickables:[{object,key}] }
// Геометрия строится вручную (без mergeGeometries): координаты деталей «в долях d» (наружный диаметр трубы = 1),
// затем масштабируются по d. Узловые детали (opts.node) сливаются по (узел, слой, материал) — LOD по расстоянию;
// массовые детали трасс (node:null: отводы, тройники, муфты, хомуты, пресс-фитинги) — InstancedMesh по (слой, тип, материал).
function createDetails(ctx) {
  const T3 = THREE;
  let LOD_DIST = 8.0;   // м; Infinity — детали узлов видны всегда

  // ---------------- векторная математика на массивах ----------------
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const norm = (a) => { const l = len(a); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; };
  const arr3 = (v, def) => {
    if (!v) return def ? def.slice() : [0, 0, 0];
    if (Array.isArray(v)) return [+v[0] || 0, +v[1] || 0, +v[2] || 0];
    if (typeof v === 'object' && 'x' in v) return [+v.x || 0, +v.y || 0, +v.z || 0];
    return def ? def.slice() : [0, 0, 0];
  };
  // Базис: Y = ось детали (dir), Z = «верх/шток» — проекция подсказки up на плоскость ⟂ Y, X = Y × Z
  function basis(dir, upHint) {
    const Y = norm(arr3(dir, [0, 1, 0]));
    const tryHints = [upHint ? arr3(upHint) : null, [0, 1, 0], [0, 0, 1], [1, 0, 0]];
    let Z = null;
    for (const h of tryHints) {
      if (!h) continue;
      const p = sub(h, mul(Y, dot(h, Y)));
      if (len(p) > 1e-3) { Z = norm(p); break; }
    }
    const X = norm(cross(Y, Z));
    Z = norm(cross(X, Y));
    return { X, Y, Z };
  }
  // Кадр: o + X*x + Y*y + Z*z (масштаб s)
  const frame = (o, B, s) => ({ o: arr3(o), X: mul(B.X, s), Y: mul(B.Y, s), Z: mul(B.Z, s), nX: B.X, nY: B.Y, nZ: B.Z });
  const ID = { o: [0, 0, 0], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1], nX: [1, 0, 0], nY: [0, 1, 0], nZ: [0, 0, 1] };
  // локальный под-кадр (в единицах детали): ось Y канонического примитива → axis
  function sub_(o, axis, up) { const B = basis(axis, up || [0, 0, 1]); return { o: arr3(o), X: B.X, Y: B.Y, Z: B.Z, nX: B.X, nY: B.Y, nZ: B.Z }; }
  const SUBZ = (o) => ({ o: arr3(o), X: [1, 0, 0], Y: [0, 0, 1], Z: [0, -1, 0], nX: [1, 0, 0], nY: [0, 0, 1], nZ: [0, -1, 0] }); // ось примитива → +Z
  const SUBY = (o) => ({ o: arr3(o), X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1], nX: [1, 0, 0], nY: [0, 1, 0], nZ: [0, 0, 1] });
  const SUBX = (o) => ({ o: arr3(o), X: [0, -1, 0], Y: [1, 0, 0], Z: [0, 0, 1], nX: [0, -1, 0], nY: [1, 0, 0], nZ: [0, 0, 1] }); // ось → +X
  const appP = (F, p) => [F.o[0] + F.X[0] * p[0] + F.Y[0] * p[1] + F.Z[0] * p[2],
    F.o[1] + F.X[1] * p[0] + F.Y[1] * p[1] + F.Z[1] * p[2],
    F.o[2] + F.X[2] * p[0] + F.Y[2] * p[1] + F.Z[2] * p[2]];
  const appN = (F, n) => norm([F.nX[0] * n[0] + F.nY[0] * n[1] + F.nZ[0] * n[2],
    F.nX[1] * n[0] + F.nY[1] * n[1] + F.nZ[1] * n[2],
    F.nX[2] * n[0] + F.nY[2] * n[1] + F.nZ[2] * n[2]]);
  // композиция: внешний кадр A ∘ внутренний кадр B
  function compose(A, B) {
    const dirA = (v) => [A.X[0] * v[0] + A.Y[0] * v[1] + A.Z[0] * v[2], A.X[1] * v[0] + A.Y[1] * v[1] + A.Z[1] * v[2], A.X[2] * v[0] + A.Y[2] * v[1] + A.Z[2] * v[2]];
    const dirN = (v) => [A.nX[0] * v[0] + A.nY[0] * v[1] + A.nZ[0] * v[2], A.nX[1] * v[0] + A.nY[1] * v[1] + A.nZ[1] * v[2], A.nX[2] * v[0] + A.nY[2] * v[1] + A.nZ[2] * v[2]];
    return { o: appP(A, B.o), X: dirA(B.X), Y: dirA(B.Y), Z: dirA(B.Z), nX: dirN(B.nX), nY: dirN(B.nY), nZ: dirN(B.nZ) };
  }

  // ---------------- построитель сетки ----------------
  function MB(withColor) { this.p = []; this.n = []; this.u = []; this.c = withColor ? [] : null; this.col = [1, 1, 1]; this.tris = 0; }
  MB.prototype.setColor = function (hex) { this.col = hexRGB(hex); return this; };
  // треугольник с автокоррекцией обхода по средней нормали
  MB.prototype.tri = function (a, b, c, na, nb, nc, ua, ub, uc) {
    const e1 = sub(b, a), e2 = sub(c, a), g = cross(e1, e2);
    const gl = len(g); if (!(gl > 1e-14)) return;
    const avg = add(add(na, nb), nc);
    if (dot(g, avg) < 0) { const t = b; b = c; c = t; const tn = nb; nb = nc; nc = tn; const tu = ub; ub = uc; uc = tu; }
    const P = this.p, N = this.n, U = this.u;
    P.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    N.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
    U.push(ua ? ua[0] : 0, ua ? ua[1] : 0, ub ? ub[0] : 0, ub ? ub[1] : 0, uc ? uc[0] : 0, uc ? uc[1] : 0);
    if (this.c) { const k = this.col; for (let i = 0; i < 3; i++) this.c.push(k[0], k[1], k[2]); }
    this.tris++;
  };
  MB.prototype.quad = function (a, b, c, d, na, nb, nc, nd, ua, ub, uc, ud) { this.tri(a, b, c, na, nb, nc, ua, ub, uc); this.tri(a, c, d, na, nc, nd, ua, uc, ud); };
  MB.prototype.append = function (o) {
    for (let i = 0; i < o.p.length; i++) this.p.push(o.p[i]);
    for (let i = 0; i < o.n.length; i++) this.n.push(o.n[i]);
    for (let i = 0; i < o.u.length; i++) this.u.push(o.u[i]);
    if (this.c) { if (o.c) for (let i = 0; i < o.c.length; i++) this.c.push(o.c[i]); else for (let i = 0; i < o.p.length; i++) this.c.push(1); }
    this.tris += o.tris;
  };
  MB.prototype.geometry = function () {
    const g = new T3.BufferGeometry();
    g.setAttribute('position', new T3.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T3.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new T3.Float32BufferAttribute(this.u, 2));
    if (this.c) g.setAttribute('color', new T3.Float32BufferAttribute(this.c, 3));
    if (g.computeBoundingSphere) g.computeBoundingSphere();
    return g;
  };
  function hexRGB(h) {
    if (h == null) return [1, 1, 1];
    if (Array.isArray(h)) return h.slice(0, 3);
    if (typeof h === 'object' && 'r' in h) return [h.r, h.g, h.b];
    let n = typeof h === 'string' ? parseInt(h.replace('#', ''), 16) : +h;
    if (!isFinite(n)) n = 0xffffff;
    // sRGB → линейное (vertex colors и instanceColor в three — линейные)
    const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return [f((n >> 16) & 255), f((n >> 8) & 255), f(n & 255)];
  }

  // ---------------- примитивы (каноническая ось — Y) ----------------
  // тело вращения: prof [[r, y], ...] снизу вверх; нормали — по сегменту профиля (чёткие грани точёных деталей)
  function lathe(mb, F, prof, segs, opt) {
    opt = opt || {};
    const caps = opt.caps !== false;
    const P = prof.slice();
    if (caps) {
      if (P[0][0] > 1e-6) P.unshift([0, P[0][1]]);
      if (P[P.length - 1][0] > 1e-6) P.push([0, P[P.length - 1][1]]);
    }
    let vAcc = 0;
    for (let i = 0; i < P.length - 1; i++) {
      const [r0, y0] = P[i], [r1, y1] = P[i + 1];
      const dr = r1 - r0, dy = y1 - y0, sl = Math.hypot(dr, dy); if (sl < 1e-9) continue;
      const nr = dy / sl, ny = -dr / sl;
      const v0 = vAcc, v1 = vAcc + sl; vAcc = v1;
      for (let j = 0; j < segs; j++) {
        const a0 = (j / segs) * Math.PI * 2 + (opt.phase || 0), a1 = ((j + 1) / segs) * Math.PI * 2 + (opt.phase || 0);
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const flat = opt.flat;
        const am = (a0 + a1) / 2, cm = Math.cos(am), sm = Math.sin(am);
        const n0 = flat ? [nr * cm, ny, nr * sm] : [nr * c0, ny, nr * s0];
        const n1 = flat ? n0 : [nr * c1, ny, nr * s1];
        const A = appP(F, [r0 * c0, y0, r0 * s0]), B = appP(F, [r1 * c0, y1, r1 * s0]);
        const C = appP(F, [r1 * c1, y1, r1 * s1]), D = appP(F, [r0 * c1, y0, r0 * s1]);
        const N0 = appN(F, n0), N1 = appN(F, n1);
        const u0 = j / segs, u1 = (j + 1) / segs;
        mb.quad(A, B, C, D, N0, N0, N1, N1, [u0, v0], [u0, v1], [u1, v1], [u1, v0]);
      }
    }
  }
  // шестигранник: радиус по углам Rc, от y0 до y1
  function hex(mb, F, Rc, y0, y1, chamfer) {
    const ch = chamfer == null ? 0.08 : chamfer;
    const h = y1 - y0, c = Math.min(ch * Rc, h * 0.3);
    lathe(mb, F, [[Rc * 0.86, y0], [Rc, y0 + c], [Rc, y1 - c], [Rc * 0.86, y1]], 6, { flat: true, phase: Math.PI / 6 });
  }
  function box(mb, F, c, s) {
    const [cx, cy, cz] = c, [hx, hy, hz] = [s[0] / 2, s[1] / 2, s[2] / 2];
    const faces = [
      [[1, 0, 0], [[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz]]],
      [[-1, 0, 0], [[-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz]]],
      [[0, 1, 0], [[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz]]],
      [[0, -1, 0], [[-hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz]]],
      [[0, 0, 1], [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]],
      [[0, 0, -1], [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]]],
    ];
    for (const [n, q] of faces) {
      const pts = q.map((p) => appP(F, [cx + p[0], cy + p[1], cz + p[2]]));
      const N = appN(F, n);
      mb.quad(pts[0], pts[1], pts[2], pts[3], N, N, N, N, [0, 0], [0, 1], [1, 1], [1, 0]);
    }
  }
  // труба по полилинии (в координатах кадра F), радиус r, segs граней, параллельный перенос
  function sweep(mb, F, pts, r, segs, opt) {
    opt = opt || {};
    const n = pts.length; if (n < 2) return;
    const T = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      T.push(norm(sub(b, a)));
    }
    let N0 = basis(T[0], opt.up || [0, 0, 1]).X;
    const rings = [];
    let acc = 0;
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        acc += len(sub(pts[i], pts[i - 1]));
        const t0 = T[i - 1], t1 = T[i];
        const ax = cross(t0, t1), s = len(ax);
        if (s > 1e-6) { // поворот N0 вокруг ax на угол между t0 и t1 (Родриг)
          const k = mul(ax, 1 / s), c = dot(t0, t1), ang = Math.atan2(s, c);
          const cs = Math.cos(ang), sn = Math.sin(ang);
          N0 = add(add(mul(N0, cs), mul(cross(k, N0), sn)), mul(k, dot(k, N0) * (1 - cs)));
        }
      }
      const Bv = norm(cross(T[i], N0)), Nv = norm(cross(Bv, T[i]));
      const ring = [];
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const dirv = add(mul(Nv, ca), mul(Bv, sa));
        ring.push({ p: appP(F, add(pts[i], mul(dirv, r))), n: appN(F, dirv), u: [acc / (opt.uScale || 1), j / segs] });
      }
      rings.push(ring);
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < segs; j++) {
      const a = rings[i][j], b = rings[i + 1][j], c = rings[i + 1][j + 1], d = rings[i][j + 1];
      mb.quad(a.p, b.p, c.p, d.p, a.n, b.n, c.n, d.n, a.u, b.u, c.u, d.u);
    }
    if (opt.caps) {
      for (const [i, sgn] of [[0, -1], [n - 1, 1]]) {
        const ctr = appP(F, pts[i]), nn = appN(F, mul(T[i], sgn));
        for (let j = 0; j < segs; j++) mb.tri(ctr, rings[i][j].p, rings[i][j + 1].p, nn, nn, nn, [0.5, 0.5], [0, 0], [1, 0]);
      }
    }
  }
  // дуга-трубка: центр дуги c, начало a (вектор от центра), ось вращения k, угол ang
  function arcPts(c, a, k, ang, steps) {
    const out = [];
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * ang, cs = Math.cos(t), sn = Math.sin(t);
      const v = add(add(mul(a, cs), mul(cross(k, a), sn)), mul(k, dot(k, a) * (1 - cs)));
      out.push(add(c, v));
    }
    return out;
  }
  // резьба намёком: кольцевые канавки
  function threadProf(r, y0, y1, pitch) {
    const out = []; const n = Math.max(2, Math.round((y1 - y0) / pitch));
    for (let i = 0; i <= n; i++) {
      const y = y0 + (i / n) * (y1 - y0);
      out.push([i % 2 ? r * 0.93 : r, y]);
    }
    return out;
  }

  // ---------------- материалы ----------------
  const MAT = {};
  function canvasTex(w, h, draw) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    try {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); if (!g) return null;
      draw(g, w, h);
      const t = new T3.CanvasTexture(c);
      return t;
    } catch (e) { return null; }
  }
  // окружение для отражений металла (без него металл в three.js выглядит чёрным)
  let ENV = undefined;
  function getEnv() {
    if (ENV !== undefined) return ENV;
    ENV = null;
    try {
      const r = ctx && ctx.renderer; if (!r || !T3.PMREMGenerator) return ENV;
      const es = new T3.Scene();
      const sg = new T3.SphereGeometry(10, 32, 16);
      const pos = sg.attributes.position, cols = [];
      const top = new T3.Color(0xffffff), hor = new T3.Color(0xc9d2db), bot = new T3.Color(0x6f6a64), c = new T3.Color();
      for (let i = 0; i < pos.count; i++) { const y = pos.getY(i) / 10; if (y >= 0) c.copy(hor).lerp(top, Math.pow(y, 0.6)); else c.copy(hor).lerp(bot, Math.min(1, -y * 1.6)); cols.push(c.r, c.g, c.b); }
      sg.setAttribute('color', new T3.Float32BufferAttribute(cols, 3));
      es.add(new T3.Mesh(sg, new T3.MeshBasicMaterial({ vertexColors: true, side: T3.BackSide })));
      const panel = new T3.Mesh(new T3.PlaneGeometry(6, 2), new T3.MeshBasicMaterial({ color: 0xffffff }));
      panel.position.set(0, 8, -3); panel.lookAt(0, 0, 0); es.add(panel);
      const panel2 = panel.clone(); panel2.position.set(6, 5, 4); panel2.lookAt(0, 0, 0); es.add(panel2);
      const pm = new T3.PMREMGenerator(r);
      ENV = pm.fromScene(es, 0.03).texture;
      pm.dispose();
    } catch (e) { ENV = null; }
    return ENV;
  }
  function getMat(key) {
    if (MAT[key]) return MAT[key];
    const S = (o) => { const mm = new T3.MeshStandardMaterial(o); if ((o.metalness || 0) > 0.3) { const env = getEnv(); if (env) { mm.envMap = env; mm.envMapIntensity = 1.0; } else { mm.metalness = 0.35; } } return mm; };
    let m;
    switch (key) {
      case 'nickel': m = S({ color: 0xc9cdd1, metalness: 1, roughness: 0.28 }); break;            // латунь никелированная
      case 'brass': m = S({ color: 0xc7a149, metalness: 1, roughness: 0.32 }); break;             // латунь
      case 'chrome': m = S({ color: 0xf2f4f6, metalness: 1, roughness: 0.1 }); break;
      case 'steel': m = S({ color: 0xb9bec4, metalness: 1, roughness: 0.38 }); break;             // нерж./оцинковка
      case 'castIron': m = S({ color: 0x3a3f45, metalness: 0.6, roughness: 0.55 }); break;
      case 'plasticV': m = S({ color: 0xffffff, metalness: 0, roughness: 0.55, vertexColors: true }); break; // пластики, ручки, PP-R, резина
      case 'colorI': m = S({ color: 0xffffff, metalness: 0, roughness: 0.6 }); break;            // для InstancedMesh (instanceColor)
      case 'glass': m = S({ color: 0xdcebf3, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.35, depthWrite: false }); break;
      case 'braid': {
        const map = canvasTex(64, 64, (g, w, h) => {
          g.fillStyle = '#8d949b'; g.fillRect(0, 0, w, h);
          for (let k = -h; k < w + h; k += 8) {
            g.strokeStyle = '#d7dce1'; g.lineWidth = 3; g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h, h); g.stroke();
            g.strokeStyle = '#6b7279'; g.lineWidth = 1; g.beginPath(); g.moveTo(k + 3, 0); g.lineTo(k + 3 + h, h); g.stroke();
            g.strokeStyle = '#c3c9cf'; g.lineWidth = 3; g.beginPath(); g.moveTo(k, h); g.lineTo(k + h, 0); g.stroke();
          }
        });
        m = S({ color: 0xffffff, metalness: 0.9, roughness: 0.42 });
        if (map) {
          map.wrapS = map.wrapT = T3.RepeatWrapping; map.repeat.set(1, 2);
          if (T3.SRGBColorSpace) map.colorSpace = T3.SRGBColorSpace;
          m.map = map; m.bumpMap = map; m.bumpScale = 1.5;
        } else m.color.set(0xb9bec4);
        break;
      }
      case 'dial': {
        const map = canvasTex(256, 256, (g, w) => {
          const c = w / 2;
          g.fillStyle = '#fbfbf8'; g.beginPath(); g.arc(c, c, c, 0, Math.PI * 2); g.fill();
          // шкала давления 0–6 бар (внешняя), температуры 0–120 °C (внутренняя, красная)
          const arc = (r, a0, a1, n, col, lw, txt, rTxt) => {
            for (let i = 0; i <= n; i++) {
              const a = a0 + (a1 - a0) * (i / n), big = i % (n / (txt.length - 1)) === 0;
              g.strokeStyle = col; g.lineWidth = big ? lw * 1.6 : lw;
              const r0 = big ? r - 16 : r - 9;
              g.beginPath(); g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0); g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); g.stroke();
            }
            g.fillStyle = col; g.font = 'bold 15px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
            txt.forEach((t, i) => { const a = a0 + (a1 - a0) * (i / (txt.length - 1)); g.fillText(t, c + Math.cos(a) * rTxt, c + Math.sin(a) * rTxt); });
          };
          const A0 = Math.PI * 0.75, A1 = Math.PI * 2.25;
          arc(118, A0, A1, 30, '#222', 2, ['0', '1', '2', '3', '4', '5', '6'], 88);
          arc(66, A0, A1, 12, '#c92a2a', 2, ['0', '40', '80', '120'], 44);
          g.fillStyle = '#222'; g.font = '13px Arial'; g.fillText('bar', c, c + 70); g.fillStyle = '#c92a2a'; g.fillText('°C', c, c + 30);
          const needle = (a, r, col, wdt) => { g.strokeStyle = col; g.lineWidth = wdt; g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); g.stroke(); };
          needle(A0 + (A1 - A0) * (1.8 / 6), 104, '#111', 4);
          needle(A0 + (A1 - A0) * (40 / 120), 58, '#c92a2a', 3);
          g.fillStyle = '#333'; g.beginPath(); g.arc(c, c, 8, 0, Math.PI * 2); g.fill();
        });
        m = S({ color: 0xffffff, metalness: 0, roughness: 0.4 });
        if (map) { if (T3.SRGBColorSpace) map.colorSpace = T3.SRGBColorSpace; m.map = map; }
        break;
      }
      default: m = S({ color: 0xaaaaaa, metalness: 0.2, roughness: 0.6 });
    }
    m.name = 'det-' + key;
    MAT[key] = m;
    return m;
  }

  // ---------------- цвета ----------------
  const C = {
    red: 0xd0312d, blue: 0x1f5fbf, yellow: 0xe8b320, black: 0x1b1d1f, white: 0xf2f2ef, grey: 0x8f969c,
    ppr: 0xe9ecef, rubber: 0x18191b, actuator: 0xf4f4f2, kn: 0xae3ec9,
  };
  const handleHex = (h) => (h === 'blue' ? C.blue : h === 'yellow' ? C.yellow : h === 'black' ? C.black : (typeof h === 'number' || (typeof h === 'string' && h[0] === '#')) ? h : C.red);

  // ---------------- построители деталей (единицы: d = 1, ось трубы — Y, «верх/шток» — Z) ----------------
  // Каждый пишет в набор MB по ключам материалов: get(matKey) → MB
  const SEG = 18; // сегментов окружности у узловых деталей

  function hexEnds(get, L, Rc, w) { // шестигранники на концах корпуса арматуры
    hex(get('nickel'), ID, Rc, -L / 2, -L / 2 + w);
    hex(get('nickel'), ID, Rc, L / 2 - w, L / 2);
    lathe(get('nickel'), ID, threadProf(0.52, -L / 2 - 0.22, -L / 2, 0.055), SEG, { caps: false });
    lathe(get('nickel'), ID, threadProf(0.52, L / 2, L / 2 + 0.22, 0.055), SEG, { caps: false });
  }
  const B = {};
  B.ballValve = (get, o) => {
    const L = 2.6;
    hexEnds(get, L, 0.95, 0.42);
    lathe(get('nickel'), ID, [[0.62, -0.88], [0.66, -0.82], [0.8, -0.64], [0.87, -0.36], [0.89, 0], [0.87, 0.36], [0.8, 0.64], [0.66, 0.82], [0.62, 0.88]], SEG, { caps: false });
    // шток и сальниковая гайка
    lathe(get('nickel'), SUBZ([0, 0, 0]), [[0.45, 0.72], [0.45, 0.86]], SEG);
    hex(get('nickel'), SUBZ([0, 0, 0]), 0.42, 0.86, 1.02);
    lathe(get('steel'), SUBZ([0, 0, 0]), [[0.18, 1.02], [0.18, 1.24]], 10);
    const hc = handleHex(o.handleColor);
    const P = get('plasticV'); P.setColor(hc);
    if (o.handle === 'lever') {
      box(get('steel'), ID, [0, 1.6, 1.3], [0.34, 3.2, 0.1]);
      P.setColor(hc); box(P, ID, [0, 2.45, 1.3], [0.46, 1.9, 0.22]);
      lathe(get('chrome'), SUBZ([0, 0, 0]), [[0.24, 1.24], [0.24, 1.36]], 12);
    } else { // «бабочка»: две лопасти вдоль оси трубы
      for (const s of [-1, 1]) {
        box(P, ID, [0, s * 0.62, 1.33], [0.72, 0.95, 0.13]);
        box(P, ID, [0, s * 1.02, 1.33], [0.56, 0.2, 0.13]);
      }
      lathe(P, SUBZ([0, 0, 0]), [[0.32, 1.2], [0.32, 1.42]], 14);
      lathe(get('chrome'), SUBZ([0, 0, 0]), [[0.16, 1.42], [0.16, 1.46]], 10);
    }
    P.setColor(0xffffff);
  };
  // антизамерзающий клапан (антифриз-клапан ТН): латунный корпус, белая термоголовка сверху, сливной патрубок вниз
  B.antifreezeValve = (get) => {
    const L = 2.8;
    hex(get('brass'), ID, 0.95, -L / 2, -L / 2 + 0.45); hex(get('brass'), ID, 0.95, L / 2 - 0.45, L / 2);
    lathe(get('brass'), ID, [[0.62, -0.95], [0.85, -0.7], [0.97, 0], [0.85, 0.7], [0.62, 0.95]], SEG, { caps: false });
    lathe(get('brass'), SUBZ([0, 0, 0]), [[0.55, 0.7], [0.55, 1.1]], SEG);
    const P = get('plasticV'); P.setColor(0xf4f4f2);
    lathe(P, SUBZ([0, 0, 0]), [[0.62, 1.1], [0.68, 1.3], [0.68, 2.0], [0.5, 2.2], [0.001, 2.26]], SEG);
    P.setColor(0xffffff);
    const SD = { o: [0, 0, 0], X: [1, 0, 0], Y: [0, 0, -1], Z: [0, 1, 0], nX: [1, 0, 0], nY: [0, 0, -1], nZ: [0, 1, 0] };
    lathe(get('brass'), SD, [[0.4, 0.6], [0.4, 1.5], [0.5, 1.5], [0.5, 1.7]], 12);
  };
  B.strainer = (get) => {
    const L = 2.5;
    hexEnds(get, L, 0.95, 0.4);
    lathe(get('nickel'), ID, [[0.6, -0.85], [0.72, -0.7], [0.76, 0], [0.72, 0.7], [0.6, 0.85]], SEG, { caps: false });
    const bdir = norm([0, 0.55, -0.83]); // косой отвод вниз по потоку
    const pts = [[0, 0, 0], mul(bdir, 1.55)];
    sweep(get('nickel'), ID, pts, 0.5, SEG);
    const F = sub_(mul(bdir, 1.55), bdir, [1, 0, 0]);
    hex(get('nickel'), F, 0.62, 0, 0.32);
    lathe(get('nickel'), F, [[0.4, 0.32], [0.3, 0.42]], 12);
  };
  B.valve2way = (get, o) => {
    const L = 2.6;
    hexEnds(get, L, 0.95, 0.42);
    lathe(get('nickel'), ID, [[0.62, -0.88], [0.8, -0.7], [0.9, -0.35], [0.92, 0], [0.9, 0.35], [0.8, 0.7], [0.62, 0.88]], SEG, { caps: false });
    hex(get('nickel'), SUBZ([0, 0, 0]), 0.58, 0.72, 1.02);
    lathe(get('nickel'), SUBZ([0, 0, 0]), threadProf(0.4, 1.02, 1.3, 0.06), SEG, { caps: false });
    if (o.actuator !== false) {
      const P = get('plasticV'); P.setColor(C.actuator);
      lathe(P, SUBZ([0, 0, 0]), [[0.95, 1.3], [1.08, 1.4], [1.1, 1.9], [1.04, 1.95], [1.04, 2.05], [1.1, 2.1], [1.1, 3.1], [1.0, 3.42], [0.75, 3.6], [0.35, 3.68]], SEG);
      P.setColor(0x2b8a3e); box(P, ID, [0, 0.95, 3.3], [0.18, 0.12, 0.18]);        // светодиод
      P.setColor(C.black);                                                          // кабель привода
      sweep(P, ID, [[1.0, 0, 2.7], [1.5, 0, 2.75], [2.0, 0, 2.45], [2.25, 0, 1.6], [2.3, 0, 0.2]], 0.12, 8);
      P.setColor(0xffffff);
    }
  };
  B.balancingValve = (get, o) => {
    const L = 2.6;
    hexEnds(get, L, 0.95, 0.42);
    lathe(get('nickel'), ID, [[0.62, -0.88], [0.82, -0.66], [0.92, 0], [0.82, 0.66], [0.62, 0.88]], SEG, { caps: false });
    hex(get('nickel'), SUBZ([0, 0, 0]), 0.52, 0.75, 1.02);
    lathe(get('steel'), SUBZ([0, 0, 0]), [[0.18, 1.02], [0.18, 1.55]], 10);
    const P = get('plasticV'); P.setColor(handleHex(o.handleColor || 'blue'));
    // маховик с делениями
    lathe(P, SUBZ([0, 0, 0]), [[0.95, 1.5], [1.0, 1.56], [1.0, 1.74], [0.95, 1.8], [0.3, 1.86]], 24);
    P.setColor(0xffffff);
    for (let i = 0; i < 12; i++) { // риски шкалы
      const a = (i / 12) * Math.PI * 2;
      box(P, ID, [Math.cos(a) * 0.99, Math.sin(a) * 0.99, 1.65], [0.05, 0.05, 0.12]);
    }
    // измерительные ниппели
    for (const [s, col] of [[-1, C.red], [1, C.blue]]) {
      const F = SUBX([0, s * 0.45, 0]);
      const Fx = s > 0 ? F : { o: F.o, X: [0, 1, 0], Y: [-1, 0, 0], Z: [0, 0, 1], nX: [0, 1, 0], nY: [-1, 0, 0], nZ: [0, 0, 1] };
      lathe(get('nickel'), Fx, [[0.16, 0.6], [0.16, 1.0]], 10);
      P.setColor(col); lathe(P, Fx, [[0.2, 1.0], [0.2, 1.2]], 10); P.setColor(0xffffff);
    }
  };
  B.checkValve = (get) => {
    const L = 2.4;
    hexEnds(get, L, 0.92, 0.4);
    lathe(get('nickel'), ID, [[0.6, -0.8], [0.78, -0.55], [0.8, 0.55], [0.6, 0.8]], SEG, { caps: false });
    hex(get('nickel'), SUBZ([0, 0, 0]), 0.6, 0.72, 1.02);
    // стрелка направления
    box(get('nickel'), ID, [0, 0.0, 0.8], [0.12, 0.8, 0.06]);
    box(get('nickel'), ID, [0.12, 0.3, 0.8], [0.12, 0.2, 0.06]);
    box(get('nickel'), ID, [-0.12, 0.3, 0.8], [0.12, 0.2, 0.06]);
  };
  B.union = (get) => {
    lathe(get('nickel'), ID, threadProf(0.52, -1.35, -1.05, 0.055), SEG, { caps: false });
    lathe(get('nickel'), ID, [[0.6, -1.05], [0.64, -0.5]], SEG, { caps: false });
    hex(get('nickel'), ID, 1.02, -0.5, 0.32);                  // накидная гайка
    lathe(get('nickel'), ID, [[0.66, 0.32], [0.7, 0.5], [0.62, 0.62]], SEG, { caps: false });
    hex(get('nickel'), ID, 0.82, 0.62, 1.05);
    lathe(get('nickel'), ID, threadProf(0.52, 1.05, 1.35, 0.055), SEG, { caps: false });
  };
  B.airVent = (get) => { // абсолютные размеры (м), ось Y — вверх
    hex(get('nickel'), ID, 0.012, 0, 0.012);
    lathe(get('nickel'), ID, [[0.008, 0.012], [0.016, 0.016], [0.017, 0.05], [0.012, 0.056]], SEG);
    lathe(get('chrome'), ID, [[0.009, 0.056], [0.009, 0.068]], 12);
    const P = get('plasticV'); P.setColor(C.red); lathe(P, ID, [[0.006, 0.068], [0.0065, 0.075], [0.004, 0.078]], 10); P.setColor(0xffffff);
  };
  B.trap = (get, o) => { // сифон конденсата (абсолютные размеры), ось Y — вверх
    const P = get('plasticV'); P.setColor(C.white);
    lathe(P, ID, [[0.009, 0.16], [0.009, 0.1], [0.02, 0.095], [0.021, 0.025]], 16);
    lathe(P, ID, [[0.024, 0.09], [0.024, 0.1]], 16);                         // гайка крышки
    sweep(P, ID, [[0.0, 0.055, 0], [0.04, 0.055, 0], [0.075, 0.055, 0]], 0.016, 12, { caps: true }); // отвод Ø32
    P.setColor(C.kn); lathe(P, ID, [[0.0165, 0.03], [0.0165, 0.08]], 12, { caps: false }); // цветная полоса системы
    P.setColor(C.black); lathe(P, ID, [[0.006, 0.02], [0.006, 0.075]], 8);             // мембрана сухого затвора
    P.setColor(0xffffff);
    lathe(get('glass'), ID, [[0.0, -0.03], [0.012, -0.028], [0.02, -0.018], [0.022, 0.0], [0.022, 0.026]], 18); // прозрачная колба
  };
  B.drainPan = (get, o) => { // абсолютные размеры; w вдоль X, d вдоль Z
    const w = o.w || 0.6, dd = o.d || 0.12;
    const S = get('steel');
    box(S, ID, [0, 0, 0], [w, 0.004, dd]);
    for (const s of [-1, 1]) { box(S, ID, [0, 0.012, s * dd / 2], [w, 0.024, 0.003]); box(S, ID, [s * w / 2, 0.012, 0], [0.003, 0.024, dd]); }
    const P = get('plasticV'); P.setColor(C.white);
    lathe(P, { o: [w / 2 - 0.03, 0, 0], X: [1, 0, 0], Y: [0, -1, 0], Z: [0, 0, -1], nX: [1, 0, 0], nY: [0, -1, 0], nZ: [0, 0, -1] }, [[0.008, 0], [0.008, 0.035], [0.01, 0.04]], 12);
    P.setColor(0xffffff);
  };
  B.euroCone = (get) => { // d — труба PE-RT 16
    lathe(get('brass'), ID, threadProf(0.82, -0.7, 0, 0.09), SEG, { caps: false });
    hex(get('brass'), ID, 1.1, 0, 0.95);
    lathe(get('brass'), ID, [[0.68, 0.95], [0.66, 1.2], [0.56, 1.45]], SEG, { caps: false });
    lathe(get('brass'), ID, [[0.53, 1.45], [0.53, 1.5]], SEG, { caps: false });
  };
  B.thermoManometer = (get) => { // абсолютные размеры (Ø80), ось Y — нормаль циферблата
    lathe(get('brass'), ID, threadProf(0.0075, 0, 0.012, 0.0018), 12, { caps: false });
    hex(get('brass'), ID, 0.012, 0.012, 0.022);
    lathe(get('brass'), ID, [[0.006, 0.022], [0.006, 0.034]], 10);
    lathe(get('steel'), ID, [[0.012, 0.033], [0.036, 0.035], [0.04, 0.04], [0.04, 0.058]], 32, { caps: false });
    lathe(get('chrome'), ID, [[0.0405, 0.056], [0.042, 0.058], [0.042, 0.063], [0.038, 0.064]], 32, { caps: false });
    // циферблат с UV-развёрткой
    const D = get('dial'), F = ID, n = appN(F, [0, 1, 0]), y = 0.0595, r = 0.037, segs = 32;
    const ctr = appP(F, [0, y, 0]);
    for (let j = 0; j < segs; j++) {
      const a0 = (j / segs) * Math.PI * 2, a1 = ((j + 1) / segs) * Math.PI * 2;
      const p0 = appP(F, [Math.cos(a0) * r, y, Math.sin(a0) * r]), p1 = appP(F, [Math.cos(a1) * r, y, Math.sin(a1) * r]);
      D.tri(ctr, p0, p1, n, n, n, [0.5, 0.5], [0.5 + Math.cos(a0) / 2, 0.5 - Math.sin(a0) / 2], [0.5 + Math.cos(a1) / 2, 0.5 - Math.sin(a1) / 2]);
    }
    lathe(get('glass'), ID, [[0.0, 0.0625], [0.0385, 0.0625]], 32, { caps: false });
  };
  B.flange = (get) => {
    lathe(get('castIron'), ID, [[1.75, -0.2], [1.75, 0.2], [0.95, 0.22], [0.85, 0.6]], 28);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i / 4) * Math.PI * 2, x = Math.cos(a) * 1.32, z = Math.sin(a) * 1.32;
      lathe(get('steel'), SUBY([x, 0, z]), [[0.13, -0.42], [0.13, 0.42]], 8);
      hex(get('steel'), SUBY([x, 0, z]), 0.26, 0.2, 0.36);
      hex(get('steel'), SUBY([x, 0, z]), 0.26, -0.36, -0.2);
    }
  };
  B.cableGland = (get) => { // абсолютные размеры, ось Y — по dir
    const P = get('plasticV'); P.setColor(C.black);
    hex(P, ID, 0.009, 0, 0.008);
    lathe(P, ID, [[0.007, 0.008], [0.006, 0.018], [0.004, 0.022]], 12);
    sweep(P, ID, [[0, 0.02, 0], [0, 0.05, 0], [0, 0.07, -0.015], [0, 0.08, -0.06], [0, 0.08, -0.16]], 0.0035, 8, { up: [1, 0, 0] });
    P.setColor(0xffffff);
  };
  // массовые детали (единицы d=1); цвет — через instanceColor или цвет вершин
  B.socket = (get, o, hi) => { lathe(get('C'), ID, [[0.5, -0.6], [0.68, -0.47], [0.68, 0.47], [0.5, 0.6]], hi ? 16 : 10, { caps: false }); };
  B.pressFitting = (get) => {
    lathe(get('steel'), ID, [[0.5, -0.62], [0.62, -0.56], [0.67, -0.34], [0.6, -0.26], [0.6, 0.26], [0.67, 0.34], [0.62, 0.56], [0.5, 0.62]], 8, { caps: false });
  };
  B.tee = (get, o, hi) => {
    const G = get('C'), sg = hi ? 16 : 8;
    lathe(G, ID, [[0.5, -1.15], [0.72, -1.06], [0.72, -0.9], [0.68, -0.85], [0.68, 0.85], [0.72, 0.9], [0.72, 1.06], [0.5, 1.15]], sg, { caps: false });
    lathe(G, SUBZ([0, 0, 0]), [[0.68, 0.4], [0.68, 0.92], [0.72, 1.0], [0.72, 1.1], [0.5, 1.18]], sg, { caps: false });
  };
  B.clamp = (get, o, hi) => {
    const S = get('steel'), Rb = get('R'), sg = hi ? 18 : 10;
    lathe(S, ID, [[0.62, -0.13], [0.72, -0.12], [0.72, 0.12], [0.62, 0.13]], sg, { caps: false }); // стальная лента
    lathe(Rb, ID, [[0.6, -0.16], [0.6, 0.16]], sg, { caps: false });                                 // резиновый вкладыш (виден по краям)
    box(S, ID, [0, 0, 0.8], [0.3, 0.24, 0.2]);                                                       // ушки стяжки
    lathe(S, SUBZ([0, 0, 0]), [[0.08, 0.9], [0.08, 2.0]], 6, { caps: false });                       // шпилька M8
    if (hi) hex(S, SUBZ([0, 0, 0]), 0.17, 0.9, 1.02);
    box(S, ID, [0, 0, 2.05], [0.55, 0.55, 0.1]);                                                     // анкерная пластина
  };
  // отвод: вход по +Y в угол (0,0,0), выход в плоскости YZ под углом ang; rb — радиус гиба (в d)
  function elbowInto(get, ang, rb, hi) {
    const G = get('C'), sg = hi ? 14 : 8;
    const t = rb * Math.tan(ang / 2);
    const A = [0, -t, 0], ctr = [0, -t, rb];
    const outDir = [0, Math.cos(ang), Math.sin(ang)];
    const steps = hi ? Math.max(4, Math.round(ang / (Math.PI / 16))) : Math.max(2, Math.round(ang / (Math.PI / 8)));
    const arc = arcPts(ctr, sub(A, ctr), [1, 0, 0], ang, steps);
    const Bp = arc[arc.length - 1];
    const pre = add(A, [0, -0.75, 0]), post = add(Bp, mul(outDir, 0.75));
    sweep(G, ID, [pre].concat(arc).concat([post]), 0.66, sg, { up: [0, 0, 1] });
    // губки раструбов
    const lip = hi ? [[0.5, -0.02], [0.71, 0.0], [0.71, 0.14], [0.66, 0.18]] : [[0.5, -0.02], [0.71, 0.06], [0.66, 0.18]];
    lathe(G, sub_(pre, [0, 1, 0]), lip, sg, { caps: false });
    lathe(G, sub_(post, mul(outDir, -1), [1, 0, 0]), lip, sg, { caps: false });
  }

  // ---------------- реестр ----------------
  const ABS = { airVent: 1, trap: 1, drainPan: 1, thermoManometer: 1, cableGland: 1 }; // размеры в метрах
  const INST = { socket: 1, pressFitting: 1, tee: 1, clamp: 1, elbow: 1 };       // массовые типы (node:null → InstancedMesh)
  const nodes = new Map();      // id → { id, title, key, center, view, layer, parts, bbox }
  const nodeBuckets = new Map(); // `${node}|${layer}|${mat}` → MB
  const miscBuckets = new Map(); // `${layer}|${mat}` → MB (общие неинстансируемые)
  const inst = new Map();       // `${layer}|${type}|${variant}|${mat}` → { proto:MB, list:[{m, col}] }
  let forced = null;
  const protoCache = new Map();
  const warnings = [];

  function nodeRec(id) {
    if (!nodes.has(id)) nodes.set(id, { id, title: id, key: null, center: null, view: null, layer: null, parts: [], bbox: null });
    return nodes.get(id);
  }
  function growBBox(rec, p) {
    if (!rec.bbox) rec.bbox = { min: p.slice(), max: p.slice() };
    for (let i = 0; i < 3; i++) { rec.bbox.min[i] = Math.min(rec.bbox.min[i], p[i]); rec.bbox.max[i] = Math.max(rec.bbox.max[i], p[i]); }
  }

  // построить деталь в «единицах» в набор MB-ов по материалам: { mat → MB }
  function buildLocal(type, opts, colorHex, extra) {
    const sets = {};
    const get = (k) => {
      let key = k;
      if (k === 'C') key = extra && extra.instanced ? 'colorI' : 'plasticV';
      if (k === 'R') key = extra && extra.instanced ? 'colorI_R' : 'plasticV';
      if (!sets[key]) {
        const mb = new MB(key === 'plasticV');
        sets[key] = mb;
      }
      const mb = sets[key];
      if (key === 'plasticV' && (k === 'C' || k === 'R')) mb.setColor(k === 'R' ? C.rubber : colorHex);
      return mb;
    };
    const hi = !(extra && extra.instanced);   // узловые/одиночные — высокая детализация
    if (type === 'elbow') elbowInto(get, extra.ang, extra.rb, hi);
    else if (B[type]) B[type](get, opts || {}, hi);
    // сбросить цвет у plasticV после C/R
    return sets;
  }

  function placeFrame(type, o) {
    const d = +o.d || 0.025;
    const s = ABS[type] ? 1 : d;
    let pos = arr3(o.pos), Bs;
    switch (type) {
      case 'elbow': {
        const di = norm(arr3(o.dirIn, [0, 1, 0])), dout = norm(arr3(o.dirOut, [1, 0, 0]));
        const perp = sub(dout, mul(di, dot(dout, di)));
        Bs = basis(di, len(perp) > 1e-6 ? perp : [0, 0, 1]);
        break;
      }
      case 'tee': {
        const dm = norm(arr3(o.dirMain, [1, 0, 0])), db = norm(arr3(o.dirBranch, [0, 1, 0]));
        Bs = basis(dm, db); break;
      }
      case 'clamp': Bs = basis(arr3(o.dir, [1, 0, 0]), arr3(o.normal, [0, 1, 0])); break;
      case 'airVent': case 'trap': { // локальная X (выход сифона) = dir/side
        const up = norm(arr3(o.up, [0, 1, 0])), sd = arr3(o.side || o.dir, [1, 0, 0]);
        Bs = basis(up, cross(sd, up)); break;
      }
      case 'drainPan': { const sd = arr3(o.dir, [1, 0, 0]); Bs = basis([0, 1, 0], cross(sd, [0, 1, 0])); break; }
      case 'thermoManometer': case 'cableGland': Bs = basis(arr3(o.dir, [0, 0, 1]), [0, 1, 0]); break;
      default: Bs = basis(arr3(o.dir, [1, 0, 0]), arr3(o.up || o.normal, [0, 1, 0]));
    }
    return { F: frame(pos, Bs, s), Bs, s, pos };
  }

  // перенести локальный MB в мировой (через кадр) и добавить в целевой
  function bakeInto(dst, src, F) {
    const P = src.p, N = src.n;
    for (let i = 0; i < P.length; i += 3) {
      const p = appP(F, [P[i], P[i + 1], P[i + 2]]), n = appN(F, [N[i], N[i + 1], N[i + 2]]);
      dst.p.push(p[0], p[1], p[2]); dst.n.push(n[0], n[1], n[2]);
    }
    for (let i = 0; i < src.u.length; i++) dst.u.push(src.u[i]);
    if (dst.c) { if (src.c) for (let i = 0; i < src.c.length; i++) dst.c.push(src.c[i]); else for (let i = 0; i < P.length; i++) dst.c.push(1); }
    dst.tris += src.tris;
  }

  function addFlexHose(o, target) { // target(matKey) → MB (мировые координаты)
    const d = +o.d || 0.02;
    const a = arr3(o.from), b = arr3(o.to);
    const L = len(sub(b, a)); if (L < 1e-4) return;
    const t0 = o.dirFrom ? norm(arr3(o.dirFrom)) : norm(sub(b, a)), t1 = o.dirTo ? norm(arr3(o.dirTo)) : norm(sub(b, a));
    const sag = o.sag != null ? +o.sag : 0.02 + 0.06 * L;
    const k = L * 0.35;
    const P1 = add(add(a, mul(t0, k)), [0, -sag, 0]), P2 = add(sub(b, mul(t1, k)), [0, -sag, 0]);
    // концевые элементы занимают 1.6d с каждой стороны
    const e = Math.min(1.6 * d, L * 0.3);
    const A = add(a, mul(t0, e)), Bp = sub(b, mul(t1, e));
    const pts = [];
    const n = 22;
    for (let i = 0; i <= n; i++) {
      const t = i / n, it = 1 - t;
      pts.push(add(add(mul(A, it * it * it), mul(P1, 3 * it * it * t)), add(mul(P2, 3 * it * t * t), mul(Bp, t * t * t))));
    }
    sweep(target('braid'), ID, pts, 0.38 * d, 12, { uScale: d * 2.2 });
    for (const [p, t] of [[a, t0], [b, mul(t1, -1)]]) {
      const F = frame(p, basis(t, [0, 1, 0]), d);
      hex(target('nickel'), F, 0.95, 0, 0.75);                               // накидная гайка
      lathe(target('steel'), F, [[0.46, 0.75], [0.46, 1.55], [0.4, 1.62]], 14, { caps: false }); // обжимная гильза
    }
  }
  function addInsulationEnd(o, target) {
    const d = +o.d || 0.025, th = +o.thickness || 0.013;
    const F = frame(arr3(o.pos), basis(arr3(o.dir, [1, 0, 0]), [0, 1, 0]), 1);
    const P = target('plasticV'); P.setColor(o.color != null ? o.color : C.rubber);
    const r0 = d / 2, r1 = d / 2 + th;
    lathe(P, F, [[r0, 0], [r1, 0], [r1, 0.012]], 16, { caps: false });
    P.setColor(0xffffff);
  }

  function add_(type, o) {
    o = o || {};
    const layer = o.layer || 'pipesFC';
    const nodeId = o.node != null && o.node !== '' ? String(o.node) : null;
    try {
      // --- узловые детали / неинстансируемые общие ---
      const isInst = !nodeId && INST[type];
      if (nodeId) {
        const rec = nodeRec(nodeId); if (!rec.layer) rec.layer = layer;
        const lp = o.pos || o.from;
        if (o.label && lp) rec.parts.push({ label: String(o.label), pos: arr3(lp) });
      }
      const target = (mat) => {
        const k = nodeId ? `${nodeId}|${layer}|${mat}` : `${layer}|${mat}`;
        const map = nodeId ? nodeBuckets : miscBuckets;
        if (!map.has(k)) map.set(k, new MB(mat === 'plasticV'));
        return map.get(k);
      };
      const touch = (pts) => { if (!nodeId) return; const rec = nodeRec(nodeId); pts.forEach((p) => growBBox(rec, p)); };
      if (type === 'flexHose') { addFlexHose(o, target); touch([arr3(o.from), arr3(o.to)]); return; }
      if (type === 'insulationEnd') { addInsulationEnd(o, target); touch([arr3(o.pos)]); return; }
      if (type !== 'elbow' && !B[type]) { warnings.push('неизвестный тип детали: ' + type); return; }

      let extra = { instanced: !!isInst };
      if (type === 'elbow') {
        const di = norm(arr3(o.dirIn, [0, 1, 0])), dout = norm(arr3(o.dirOut, [1, 0, 0]));
        const ang = Math.acos(Math.max(-1, Math.min(1, dot(di, dout))));
        if (ang < 0.12) return;                       // почти прямая — отвод не нужен
        const d = +o.d || 0.025;
        let rb = o.r ? +o.r / d : 0.85;
        rb = Math.max(0.6, Math.min(3, Math.round(rb * 4) / 4));
        let angQ = ang;
        if (isInst) { // квантование: 45° / 90°; прочие углы — в общий слитый меш
          if (Math.abs(ang - Math.PI / 2) < 0.09) angQ = Math.PI / 2;
          else if (Math.abs(ang - Math.PI / 4) < 0.09) angQ = Math.PI / 4;
          else extra.instanced = false;
        }
        extra.ang = angQ; extra.rb = rb;
      }
      const colorHex = o.color != null ? o.color : (type === 'clamp' ? C.rubber : C.ppr);
      const { F, s, pos } = placeFrame(type, o);

      if (extra.instanced) {
        const variant = type === 'elbow' ? `${Math.round(extra.ang * 180 / Math.PI)}_${extra.rb}` : '-';
        const pk = type + '|' + variant;
        if (!protoCache.has(pk)) protoCache.set(pk, buildLocal(type, o, colorHex, extra));
        const sets = protoCache.get(pk);
        for (const mat of Object.keys(sets)) {
          const key = `${layer}|${type}|${variant}|${mat}`;
          if (!inst.has(key)) inst.set(key, { proto: sets[mat], list: [], layer, mat });
          const m = [F.X[0], F.X[1], F.X[2], 0, F.Y[0], F.Y[1], F.Y[2], 0, F.Z[0], F.Z[1], F.Z[2], 0, F.o[0], F.o[1], F.o[2], 1];
          const col = mat === 'colorI' ? colorHex : (mat === 'colorI_R' ? C.rubber : null);
          inst.get(key).list.push({ m, col });
        }
        return;
      }
      const sets = buildLocal(type, o, colorHex, extra);
      for (const mat of Object.keys(sets)) bakeInto(target(mat), sets[mat], F);
      // bbox узла: позиция + габарит ~ 3d
      const r = ABS[type] ? 0.1 : 2.5 * s;
      touch([add(pos, [r, r, r]), sub(pos, [r, r, r])]);
    } catch (e) {
      warnings.push(type + ': ' + (e && e.message));
    }
  }

  function node_(id, o) {
    o = o || {};
    const rec = nodeRec(String(id));
    if (o.title) rec.title = String(o.title);
    if (o.key) rec.key = o.key;
    if (o.center) rec.center = arr3(o.center);
    if (o.view) rec.view = { pos: arr3(o.view.pos), target: arr3(o.view.target || o.center) };
    if (o.layer) rec.layer = o.layer;
    return rec;
  }

  // ---------------- сборка ----------------
  function build() {
    const root = new T3.Group(); root.name = 'details';
    const items = [], pickables = [];
    const floorOf = (layer) => (layer === 'outdoor' ? 'site' : 0);
    const nodeLod = new Map(); // id → [lodGroup]

    // узлы: внешняя группа (видимость слоя — main) → lodGroup (видимость LOD) → меши по материалам
    const byNodeLayer = new Map();
    for (const [k, mb] of nodeBuckets) {
      if (!mb.tris) continue;
      const [nid, layer, mat] = k.split('|');
      const kk = nid + '|' + layer;
      if (!byNodeLayer.has(kk)) byNodeLayer.set(kk, { nid, layer, mats: [] });
      byNodeLayer.get(kk).mats.push([mat, mb]);
    }
    for (const { nid, layer, mats } of byNodeLayer.values()) {
      const outer = new T3.Group(); outer.name = `det-node:${nid}:${layer}`;
      const lodG = new T3.Group(); lodG.name = 'lod'; outer.add(lodG);
      for (const [mat, mb] of mats) {
        const mesh = new T3.Mesh(mb.geometry(), getMat(mat));
        mesh.name = `det:${layer}:${mat}`;
        mesh.castShadow = false; mesh.receiveShadow = true;
        if (mat === 'glass') mesh.renderOrder = 3;
        lodG.add(mesh);
      }
      const rec = nodeRec(nid);
      outer.userData.detailNode = nid;
      if (rec.key) { outer.userData.pick = rec.key; pickables.push({ object: outer, key: rec.key }); }
      if (!nodeLod.has(nid)) nodeLod.set(nid, []);
      nodeLod.get(nid).push(lodG);
      root.add(outer);
      items.push({ object: outer, layer, floor: floorOf(layer) });
    }
    // общие неинстансируемые (слитые) детали
    const miscByLayer = new Map();
    for (const [k, mb] of miscBuckets) {
      if (!mb.tris) continue;
      const [layer, mat] = k.split('|');
      if (!miscByLayer.has(layer)) { const g = new T3.Group(); g.name = `det-misc:${layer}`; miscByLayer.set(layer, g); }
      const mesh = new T3.Mesh(mb.geometry(), getMat(mat));
      mesh.name = `det:${layer}:${mat}`; mesh.castShadow = false; mesh.receiveShadow = true;
      if (mat === 'glass') mesh.renderOrder = 3;
      miscByLayer.get(layer).add(mesh);
    }
    // массовые InstancedMesh
    const _m = new T3.Matrix4(), _c = new T3.Color();
    for (const [k, rec] of inst) {
      const [layer, type] = k.split('|');
      if (!miscByLayer.has(layer)) { const g = new T3.Group(); g.name = `det-misc:${layer}`; miscByLayer.set(layer, g); }
      const matKey = rec.mat === 'colorI_R' ? 'colorI' : rec.mat;
      const im = new T3.InstancedMesh(rec.proto.geometry(), getMat(matKey), rec.list.length);
      im.name = `det:${layer}:${type}-${matKey}`;
      rec.list.forEach((it, i) => {
        _m.fromArray(it.m); im.setMatrixAt(i, _m);
        if (it.col != null && im.setColorAt) { const rgb = hexRGB(it.col); _c.setRGB(rgb[0], rgb[1], rgb[2]); im.setColorAt(i, _c); }
      });
      if (im.instanceMatrix) im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
      miscByLayer.get(layer).add(im);
    }
    for (const [layer, g] of miscByLayer) { root.add(g); items.push({ object: g, layer, floor: floorOf(layer) }); }

    // узлы: центр/вид по умолчанию
    const nodeList = [];
    for (const rec of nodes.values()) {
      if (!rec.center && rec.bbox) rec.center = rec.bbox.min.map((v, i) => (v + rec.bbox.max[i]) / 2);
      if (!rec.center) rec.center = [0, 1.5, 0];
      if (!rec.view) rec.view = { pos: add(rec.center, [0.9, 0.35, 0.9]), target: rec.center.slice() };
      if (!rec.bbox) rec.bbox = { min: rec.center.slice(), max: rec.center.slice() };
      nodeList.push({ id: rec.id, title: rec.title, key: rec.key, center: rec.center, view: rec.view, layer: rec.layer, parts: rec.parts });
    }

    // LOD: дистанция от камеры до bbox узла
    let lastCam = null, lastForced = undefined;
    function lod(camera) {
      if (!camera || !camera.position) return;
      const cp = [camera.position.x, camera.position.y, camera.position.z];
      if (lastCam && lastForced === forced && len(sub(cp, lastCam)) < 0.25) return;
      lastCam = cp; lastForced = forced;
      for (const rec of nodes.values()) {
        const groups = nodeLod.get(rec.id); if (!groups) continue;
        const bb = rec.bbox;
        let dd = 0;
        for (let i = 0; i < 3; i++) { const v = cp[i] < bb.min[i] ? bb.min[i] - cp[i] : cp[i] > bb.max[i] ? cp[i] - bb.max[i] : 0; dd += v * v; }
        const vis = forced === rec.id || Math.sqrt(dd) < LOD_DIST;
        for (const g of groups) g.visible = vis;
      }
    }
    function setForced(id) { forced = id == null ? null : String(id); lastCam = null; }
    function setLodDistance(m) { const v = +m; LOD_DIST = (v > 0 || v === Infinity) ? v : 8.0; lastCam = null; }
    return { root, items, nodes: nodeList, lod, setForced, setLodDistance, pickables, warnings, stats: statsOf() };
  }
  function statsOf() {
    let tri = 0, inst_ = 0;
    for (const mb of nodeBuckets.values()) tri += mb.tris;
    for (const mb of miscBuckets.values()) tri += mb.tris;
    for (const r of inst.values()) { inst_ += r.list.length; tri += r.proto.tris * r.list.length; }
    return { nodes: nodes.size, nodeBuckets: nodeBuckets.size, miscBuckets: miscBuckets.size, instancedMeshes: inst.size, instances: inst_, triangles: tri };
  }

  return {
    add: add_,
    node: node_,
    forceNode: (id) => { forced = id == null ? null : String(id); },
    build,
    warnings,
  };
}
