// ===== HOUSE (проект 2): одноэтажный дом по чертежу заказчика =====
// buildHouse(ctx) → { root, items:[{object, kind, floor}], rooms:[{id,name,area,label,floor,center,walkSpawn}] }
// Инженерный стиль (как 3D-вид Revit): однотонные стены, плоские цвета категорий, окна и двери «семействами».
// Стяжки нет: плита по грунту верх −0.12 (на ней heating.js кладёт ЭППС и трубы ТП). Мебели нет.
function buildHouse(ctx) {
  const L = (ctx && ctx.L) || LAYOUT;
  const mats = (ctx && ctx.mats) || {};
  const root = new THREE.Group(); root.name = 'house';
  const items = [];
  const GY = L.groundY, T = L.extWall;
  const SLAB_TOP = -0.12;                         // верх плиты по грунту
  const CEIL = L.ceilH;                           // низ плиты покрытия 3.00
  const ROOF = L.roofTop;                         // верх плиты покрытия 3.25
  const PAR = L.parapetTop;                       // верх парапета 3.75
  const LIN_H = 0.2, LIN_OVER = 0.25;             // перемычки
  const OPEN_DEG = 75;                            // двери приоткрыты (проход для обхода)

  // ---------- материалы ----------
  const local = {};
  function flat(key, color, o) {
    if (local[key]) return local[key];
    const m = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.85, metalness: 0 }, o || {}));
    m.userData.eng = true;
    return (local[key] = m);
  }
  function M(key) {
    switch (key) {
      case 'brick': return mats.brick || flat('brick', 0xd3d0ca);
      case 'concreteRaw': return mats.concreteRaw || mats.concrete || flat('concreteRaw', 0xc4c7ca);
      case 'soilSite': return mats.soilSite || mats.soil || flat('soilSite', 0xeceae4);
      case 'frame': return flat('frame', 0x5c636a, { roughness: 0.6 });
      case 'glass': return flat('glass', 0xa5d8ff, { transparent: true, opacity: 0.28, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide });
      case 'sill': return flat('sill', 0xf1f3f5, { roughness: 0.7 });
      case 'drip': return flat('drip', 0x868e96, { roughness: 0.5 });
      case 'doorLight': return flat('doorLight', 0xd9c9a8, { roughness: 0.75 });
      case 'doorDark': return flat('doorDark', 0x3b3f44, { roughness: 0.6 });
      case 'handle': return flat('handle', 0xadb5bd, { roughness: 0.35, metalness: 0.4 });
      case 'casing': return flat('casing', 0xf8f9fa, { roughness: 0.8 });
      case 'tile': return flat('tile', 0xd6d3cc, { roughness: 0.9 });
      case 'coping': return flat('coping', 0x6c757d, { roughness: 0.5 });
      case 'membrane': return flat('membrane', 0xadb5bd, { roughness: 1 });
      default: return flat(key, 0xcccccc);
    }
  }

  // ---------- корзины геометрии (kind|floor|материал|тень) ----------
  const buckets = new Map();
  function worldUV(g) {
    const pos = g.attributes.position, nrm = g.attributes.normal;
    if (!pos || !nrm) return;
    let uv = g.attributes.uv;
    if (!uv) { uv = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2); g.setAttribute('uv', uv); }
    for (let i = 0; i < pos.count; i++) {
      const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i)), az = Math.abs(nrm.getZ(i));
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (ay >= ax && ay >= az) uv.setXY(i, x, z);
      else if (ax >= az) uv.setXY(i, z, y);
      else uv.setXY(i, x, y);
    }
    uv.needsUpdate = true;
  }
  function push(g, mk, kind, floor, cast) {
    worldUV(g);
    const key = kind + '|' + floor + '|' + mk + '|' + (cast ? 1 : 0);
    let b = buckets.get(key);
    if (!b) { b = { mk, kind, floor, cast, geos: [] }; buckets.set(key, b); }
    b.geos.push(g);
  }
  function normGeo(g) {
    const n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') n.deleteAttribute(k);
    if (!n.attributes.normal) n.computeVertexNormals();
    if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
    n.morphAttributes = {};
    n.clearGroups();
    return n;
  }

  // ---------- примитивы ----------
  function box(x0, y0, z0, x1, y1, z1, mk, kind, floor, cast = true) {
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1), az = Math.min(z0, z1), bz = Math.max(z0, z1);
    if (bx - ax < 1e-4 || by - ay < 1e-4 || bz - az < 1e-4) return;
    const g = new THREE.BoxGeometry(bx - ax, by - ay, bz - az);
    g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    push(g, mk, kind, floor, cast);
  }
  // Бокс в локальной системе (lx0..lx1 × ly0..ly1 × lz0..lz1), перенесённый матрицей m
  function boxM(m, lx0, ly0, lz0, lx1, ly1, lz1, mk, kind, floor, cast = true) {
    const w = lx1 - lx0, h = ly1 - ly0, d = lz1 - lz0;
    if (w < 1e-4 || h < 1e-4 || d < 1e-4) return;
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate((lx0 + lx1) / 2, (ly0 + ly1) / 2, (lz0 + lz1) / 2);
    g.applyMatrix4(m);
    push(g, mk, kind, floor, cast);
  }
  // Плита по полигону плана [[x,z],…]: y от yBot до yTop
  function polySlab(poly, yBot, yTop, mk, kind, floor, cast = true) {
    const pts = poly.map(p => new THREE.Vector2(p[0], p[1]));
    const shape = new THREE.Shape(pts);
    const g = new THREE.ExtrudeGeometry(shape, { depth: yTop - yBot, bevelEnabled: false, curveSegments: 1 });
    g.rotateX(Math.PI / 2);              // (x, y=z_plan, z) → (x, −z, y): высота становится −depth..0
    g.translate(0, yTop, 0);
    push(g, mk, kind, floor, cast);
  }

  // ---------- интервалы / разрезка стен ----------
  function subtract(segs, h0, h1) {
    const out = [];
    for (const s of segs) {
      if (h1 <= s[0] || h0 >= s[1]) { out.push(s); continue; }
      if (h0 > s[0]) out.push([s[0], h0]);
      if (h1 < s[1]) out.push([h1, s[1]]);
    }
    return out;
  }
  // Прямоугольник стены [u0,u1]×[v0,v1] минус дыры [hu0,hu1,hv0,hv1] → куски
  function pieces(u0, u1, v0, v1, holes) {
    const us = [u0, u1];
    holes.forEach(h => { us.push(h[0], h[1]); });
    const U = Array.from(new Set(us.filter(u => u >= u0 - 1e-6 && u <= u1 + 1e-6).map(u => Math.round(u * 1e4) / 1e4))).sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < U.length - 1; i++) {
      const a = U[i], b = U[i + 1];
      if (b - a < 1e-4) continue;
      const mid = (a + b) / 2;
      let segs = [[v0, v1]];
      holes.forEach(h => { if (h[0] < mid && h[1] > mid) segs = subtract(segs, h[2], h[3]); });
      segs.forEach(s => { if (s[1] - s[0] > 1e-4) out.push([a, b, s[0], s[1]]); });
    }
    out.sort((p, q) => (p[2] - q[2]) || (p[3] - q[3]) || (p[0] - q[0]));
    const merged = [];
    for (const p of out) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(last[2] - p[2]) < 1e-6 && Math.abs(last[3] - p[3]) < 1e-6 && Math.abs(last[1] - p[0]) < 1e-6) last[1] = p[1];
      else merged.push(p.slice());
    }
    return merged;
  }
  // Перемычки: объединение перекрывающихся по длине интервалов с одинаковыми отметками
  function lintelsFor(ops, uMin, uMax) {
    const raw = ops.map(o => [Math.max(uMin, o.from - LIN_OVER), Math.min(uMax, o.to + LIN_OVER), o.top, Math.min(CEIL, o.top + LIN_H)])
      .filter(l => l[3] - l[2] > 0.02);
    raw.sort((a, b) => (a[2] - b[2]) || (a[0] - b[0]));
    const out = [];
    for (const l of raw) {
      const last = out[out.length - 1];
      if (last && Math.abs(last[2] - l[2]) < 1e-6 && Math.abs(last[3] - l[3]) < 1e-6 && l[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], l[1]);
      else out.push(l.slice());
    }
    // разные отметки, перекрывающиеся по длине: нижняя перемычка уступает верхней дыре (дыра проёма важнее)
    return out;
  }
  function rectMinus(r, h) {
    const [x0, z0, x1, z1] = r, [hx0, hz0, hx1, hz1] = h;
    if (hx1 <= x0 || hx0 >= x1 || hz1 <= z0 || hz0 >= z1) return [r];
    const res = [];
    if (hz0 > z0) res.push([x0, z0, x1, hz0]);
    if (hz1 < z1) res.push([x0, hz1, x1, z1]);
    const mz0 = Math.max(z0, hz0), mz1 = Math.min(z1, hz1);
    if (hx0 > x0) res.push([x0, mz0, hx0, mz1]);
    if (hx1 < x1) res.push([hx1, mz0, x1, mz1]);
    return res;
  }

  // ---------- помещения (для стороны открывания дверей) ----------
  function roomAt(x, z) {
    for (const r of L.rooms) {
      const rs = r.rects || [r.rect];
      for (const q of rs) if (x >= q[0] && x <= q[2] && z >= q[1] && z <= q[3]) return r;
    }
    return null;
  }
  // проходные помещения (холл/коридор/тамбур/прихожая) — по флагу r.pass или по id/имени
  const isPass = (r) => !!r && (r.pass || /hall|corr|tamb|entr|холл|коридор|тамбур|прихож/i.test(r.id + ' ' + (r.name || '')));
  const isTech = (r) => !!r && (r.tech || /boiler|котел|котёл/i.test(r.id + ' ' + (r.name || '')));

  // ---------- наружный контур ----------
  const P = L.ext;
  const N = P.length;
  let area2 = 0;
  for (let i = 0; i < N; i++) { const a = P[i], b = P[(i + 1) % N]; area2 += a[0] * b[1] - b[0] * a[1]; }
  const orient = Math.sign(area2) || 1;
  function insidePoly(x, z) {
    let c = false;
    for (let i = 0, j = N - 1; i < N; j = i++) {
      const xi = P[i][0], zi = P[i][1], xj = P[j][0], zj = P[j][1];
      if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) c = !c;
    }
    return c;
  }
  // Ребро: axis 'x' (вдоль X, line = z) или 'z' (вдоль Z, line = x); n — внутренняя нормаль (±1 по перпендикулярной оси)
  const edges = [];
  for (let i = 0; i < N; i++) {
    const a = P[i], b = P[(i + 1) % N];
    const axis = Math.abs(a[1] - b[1]) < 1e-6 ? 'x' : 'z';
    const line = axis === 'x' ? a[1] : a[0];
    const ua = axis === 'x' ? a[0] : a[1], ub = axis === 'x' ? b[0] : b[1];
    const mid = (ua + ub) / 2;
    let n = 1;
    { const px = axis === 'x' ? mid : line + 0.05, pz = axis === 'x' ? line + 0.05 : mid; n = insidePoly(px, pz) ? 1 : -1; }
    // вогнутые (reflex) вершины → продлеваем внутреннюю грань на T, чтобы закрыть внутренний угол
    const prev = P[(i - 1 + N) % N], next = P[(i + 2) % N];
    const reflex = (p0, p1, p2) => {
      const d1x = p1[0] - p0[0], d1z = p1[1] - p0[1], d2x = p2[0] - p1[0], d2z = p2[1] - p1[1];
      const c = d1x * d2z - d1z * d2x;
      return Math.sign(c) === -orient;
    };
    const s = Math.sign(ub - ua);
    let u0 = Math.min(ua, ub), u1 = Math.max(ua, ub);
    const extA = reflex(prev, a, b), extB = reflex(a, b, next);
    if (extA) { if (s > 0) u0 -= T; else u1 += T; }
    if (extB) { if (s > 0) u1 += T; else u0 -= T; }
    // выпуклые углы: их квадрат T×T занимает ребро вдоль X, ребро вдоль Z укорачиваем (без наложения граней)
    if (axis === 'z') {
      if (!extA) { if (s > 0) u0 += T; else u1 -= T; }
      if (!extB) { if (s > 0) u1 -= T; else u0 += T; }
    }
    edges.push({ axis, line, n, uMin: Math.min(ua, ub), uMax: Math.max(ua, ub), u0, u1 });
  }
  // (u, v, w) → мир; w — глубина внутрь от внешней грани
  function eBox(e, u0, u1, v0, v1, w0, w1, mk, kind, floor, cast = true) {
    if (e.axis === 'x') box(u0, v0, e.line + e.n * w0, u1, v1, e.line + e.n * w1, mk, kind, floor, cast);
    else box(e.line + e.n * w0, v0, u0, e.line + e.n * w1, v1, u1, mk, kind, floor, cast);
  }
  // В координатах проёма: точка (u, v, w) и единичные векторы
  function wp(axis, line, side, u, v, w) {
    return axis === 'x' ? new THREE.Vector3(u, v, line + side * w) : new THREE.Vector3(line + side * w, v, u);
  }
  const UVEC = (axis) => (axis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1));
  const NVEC = (axis, side) => (axis === 'x' ? new THREE.Vector3(0, 0, side) : new THREE.Vector3(side, 0, 0));

  // ---------- окно (рама, импосты, стекло, подоконник, отлив) ----------
  // wc — глубина центра рамы от «нулевой» грани (по side); depth — толщина стены (для подоконника)
  function buildWindow(axis, line, side, o, wc, wallFaceIn, wallFaceOut) {
    const u0 = o.from, u1 = o.to, v0 = o.sill, v1 = o.top;
    const FW = 0.06, FD = 0.07, MW = 0.05;
    const W = u1 - u0, H = v1 - v0;
    const bw = (a0, a1, b0, b1, c0, c1, mk, cast) => {
      const p0 = wp(axis, line, side, a0, b0, c0), p1 = wp(axis, line, side, a1, b1, c1);
      box(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, mk, 'window', 0, cast);
    };
    const c0 = wc - FD / 2, c1 = wc + FD / 2;
    // рама
    bw(u0, u1, v0, v0 + FW, c0, c1, 'frame', true);
    bw(u0, u1, v1 - FW, v1, c0, c1, 'frame', true);
    bw(u0, u0 + FW, v0, v1, c0, c1, 'frame', true);
    bw(u1 - FW, u1, v0, v1, c0, c1, 'frame', true);
    // импосты
    const n = Math.max(1, Math.round(W / 0.9));
    for (let i = 1; i < n; i++) { const u = u0 + (W * i) / n; bw(u - MW / 2, u + MW / 2, v0 + FW, v1 - FW, c0 + 0.005, c1 - 0.005, 'frame', true); }
    if (H > 1.75) { const v = v1 - 0.55; bw(u0 + FW, u1 - FW, v - MW / 2, v + MW / 2, c0 + 0.005, c1 - 0.005, 'frame', true); }
    // стекло
    bw(u0 + FW, u1 - FW, v0 + FW, v1 - FW, wc - 0.006, wc + 0.006, 'glass', false);
    // подоконник (внутри) и отлив (снаружи) — если окно не до пола
    if (v0 > 0.2) {
      bw(u0 - 0.05, u1 + 0.05, v0 - 0.03, v0, c1, wallFaceIn + 0.05, 'sill', true);
      if (wallFaceOut != null) bw(u0 - 0.03, u1 + 0.03, v0 - 0.045, v0 - 0.005, wallFaceOut - 0.05, c0, 'drip', true);
    }
  }

  // ---------- двери ----------
  // Полотно: локальная система петли — X вдоль полотна (0..Lw), Y вверх, Z толщина
  function leafMatrix(hinge, dirU, dirN, angleDeg, sgnU) {
    const a = THREE.MathUtils.degToRad(angleDeg);
    const lx = dirU.clone().multiplyScalar(Math.cos(a) * sgnU).add(dirN.clone().multiplyScalar(Math.sin(a))).normalize();
    const ly = new THREE.Vector3(0, 1, 0);
    const lz = new THREE.Vector3().crossVectors(lx, ly).normalize();
    const m = new THREE.Matrix4().makeBasis(lx, ly, lz);
    m.setPosition(hinge);
    return m;
  }
  function leaf(m, Lw, H, style) {
    const TH = 0.04;
    if (style === 'glazed') {
      const FW = 0.08;
      boxM(m, 0, 0, -TH / 2, Lw, FW + 0.04, TH / 2, 'frame', 'door', 0);
      boxM(m, 0, H - FW, -TH / 2, Lw, H, TH / 2, 'frame', 'door', 0);
      boxM(m, 0, 0, -TH / 2, FW, H, TH / 2, 'frame', 'door', 0);
      boxM(m, Lw - FW, 0, -TH / 2, Lw, H, TH / 2, 'frame', 'door', 0);
      boxM(m, FW, H * 0.42, -TH / 2 + 0.005, Lw - FW, H * 0.42 + 0.05, TH / 2 - 0.005, 'frame', 'door', 0);
      boxM(m, FW, FW + 0.04, -0.005, Lw - FW, H - FW, 0.005, 'glass', 'door', 0, false);
    } else {
      boxM(m, 0, 0, -TH / 2, Lw, H, TH / 2, style === 'dark' ? 'doorDark' : 'doorLight', 'door', 0);
    }
    // ручка с обеих сторон
    const hx = Lw - 0.09, hy = 1.0;
    boxM(m, hx - 0.07, hy - 0.012, TH / 2, hx + 0.05, hy + 0.012, TH / 2 + 0.05, 'handle', 'door', 0, false);
    boxM(m, hx - 0.07, hy - 0.012, -TH / 2 - 0.05, hx + 0.05, hy + 0.012, -TH / 2, 'handle', 'door', 0, false);
  }
  // Дверной блок: коробка + полотно(а). wIn/wOut — глубины граней стены (по side, side — к помещению открывания)
  function buildDoor(axis, line, side, o, wA, wB, style, double) {
    const u0 = o.from, u1 = o.to, v1 = o.top;
    const FR = 0.05;
    const bw = (a0, a1, b0, b1, c0, c1, mk) => {
      const p0 = wp(axis, line, side, a0, b0, c0), p1 = wp(axis, line, side, a1, b1, c1);
      box(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, mk, 'door', 0, true);
    };
    const wMin = Math.min(wA, wB), wMax = Math.max(wA, wB);
    const casing = style === 'glazed' ? 'frame' : 'casing';
    // коробка (по всей толщине стены)
    bw(u0, u0 + FR, 0, v1, wMin, wMax, casing);
    bw(u1 - FR, u1, 0, v1, wMin, wMax, casing);
    bw(u0, u1, v1 - FR, v1, wMin, wMax, casing);
    // наличники на обеих гранях (только межкомнатные)
    if (style === 'light') {
      [[wMin - 0.015, wMin], [wMax, wMax + 0.015]].forEach(([c0, c1]) => {
        bw(u0 - 0.07, u0, 0, v1 + 0.07, c0, c1, 'casing');
        bw(u1, u1 + 0.07, 0, v1 + 0.07, c0, c1, 'casing');
        bw(u0 - 0.07, u1 + 0.07, v1, v1 + 0.07, c0, c1, 'casing');
      });
    }
    // полотна: петли у грани со стороны открывания (wMax — грань к помещению side)
    const dirU = UVEC(axis), dirN = NVEC(axis, side);
    const H = v1 - FR - 0.01;
    const clear = (u1 - u0) - 2 * FR - 0.01;
    if (double) {
      const Lw = clear / 2;
      leaf(leafMatrix(wp(axis, line, side, u0 + FR, 0.005, wMax), dirU, dirN, OPEN_DEG, 1), Lw, H, style);
      leaf(leafMatrix(wp(axis, line, side, u1 - FR, 0.005, wMax), dirU, dirN, OPEN_DEG, -1), Lw, H, style);
    } else {
      leaf(leafMatrix(wp(axis, line, side, u0 + FR, 0.005, wMax), dirU, dirN, OPEN_DEG, 1), clear, H, style);
    }
  }

  // =====================================================================
  // НАРУЖНЫЕ СТЕНЫ: от земли до низа покрытия, проёмы + перемычки; покрытие и парапет
  // =====================================================================
  const extOps = L.openings.filter(o => o.wall === 'ext');
  for (const e of edges) {
    const ops = extOps.filter(o => o.axis === e.axis && Math.abs(o.line - e.line) < 0.01 && o.from >= e.uMin - 0.01 && o.to <= e.uMax + 0.01);
    const holes = ops.map(o => [o.from, o.to, o.sill, o.top]);
    const lints = lintelsFor(ops, e.u0, e.u1);
    pieces(e.u0, e.u1, GY, CEIL, holes.concat(lints)).forEach(p => eBox(e, p[0], p[1], p[2], p[3], 0, T, 'brick', 'extWall', 0, true));
    lints.forEach(l => {
      // перемычка без перекрытия с дырами проёмов (дыры важнее)
      pieces(l[0], l[1], l[2], l[3], holes).forEach(p => eBox(e, p[0], p[1], p[2], p[3], 0, T, 'brick', 'lintel', 0, true));
    });
    // парапет и отлив
    eBox(e, e.u0, e.u1, ROOF, PAR, 0, T, 'brick', 'roof', 'roof', true);
    eBox(e, e.u0, e.u1, PAR, PAR + 0.02, -0.04, T + 0.04, 'coping', 'roof', 'roof', false);
    // окна и двери
    for (const o of ops) {
      const side = e.n;                      // внутрь здания
      if (o.type === 'window') buildWindow(e.axis, e.line, side, o, 0.16, T, 0);
      else if (o.type === 'extdoor') {
        const main = o.main != null ? !!o.main : (o.room === 'tambour' || /tamb|entr|тамбур|прихож/i.test(String(o.room || '')));
        const W = o.to - o.from;
        buildDoor(e.axis, e.line, side, o, 0.1, T, main ? 'dark' : 'glazed', !main && W > 1.3);
        if (main) { // порог
          const p0 = wp(e.axis, e.line, side, o.from, -0.02, 0), p1 = wp(e.axis, e.line, side, o.to, 0.0, T);
          box(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, 'drip', 'door', 0, false);
        }
      }
    }
  }
  // Плита покрытия по внешнему контуру (3.00…3.25), кровельный слой внутри парапета
  polySlab(P, CEIL, ROOF, 'concreteRaw', 'roof', 'roof', true);
  {
    // внутренний контур (смещение на T внутрь): для прямоугольных полигонов — через внутренние нормали рёбер
    const inner = [];
    for (let i = 0; i < N; i++) {
      const ePrev = edges[(i - 1 + N) % N], eCur = edges[i];
      // вершина i = пересечение смещённых линий ePrev и eCur
      const off = (e) => e.line + e.n * T;
      let x, z;
      if (ePrev.axis === 'z') { x = off(ePrev); z = off(eCur); } else { z = off(ePrev); x = off(eCur); }
      inner.push([x, z]);
    }
    polySlab(inner, ROOF, ROOF + 0.02, 'membrane', 'roof', 'roof', false);
  }

  // =====================================================================
  // ПЛИТА ПО ГРУНТУ, ПЕРЕГОРОДКИ, ШАХТЫ
  // =====================================================================
  polySlab(P, GY, SLAB_TOP, 'concreteRaw', 'floorSlab', 0, false);

  const intOps = L.openings.filter(o => o.wall === 'int');
  L.walls.forEach(w => {
    const axis = Math.abs(w.a[1] - w.b[1]) < 1e-6 ? 'x' : 'z';
    const line = axis === 'x' ? w.a[1] : w.a[0];
    const u0 = axis === 'x' ? Math.min(w.a[0], w.b[0]) : Math.min(w.a[1], w.b[1]);
    const u1 = axis === 'x' ? Math.max(w.a[0], w.b[0]) : Math.max(w.a[1], w.b[1]);
    const t = w.t || 0.12, hw = t / 2;
    const ops = intOps.filter(o => o.axis === axis && Math.abs(o.line - line) < 0.01 && o.from >= u0 - 0.01 && o.to <= u1 + 0.01);
    const holes = ops.map(o => [o.from, o.to, SLAB_TOP - 0.01, o.top]);
    const lints = lintelsFor(ops, u0, u1);
    const ib = (a0, a1, b0, b1, kind) => {
      if (axis === 'x') box(a0, b0, line - hw, a1, b1, line + hw, 'brick', kind, 0, true);
      else box(line - hw, b0, a0, line + hw, b1, a1, 'brick', kind, 0, true);
    };
    pieces(u0, u1, SLAB_TOP, CEIL, holes.concat(lints)).forEach(p => ib(p[0], p[1], p[2], p[3], 'wall'));
    lints.forEach(l => pieces(l[0], l[1], l[2], l[3], holes).forEach(p => ib(p[0], p[1], p[2], p[3], 'lintel')));
    // двери
    for (const o of ops) {
      if (o.type === 'opening') continue;
      const mid = (o.from + o.to) / 2;
      const sample = (s) => (axis === 'x' ? roomAt(mid, line + s * (hw + 0.4)) : roomAt(line + s * (hw + 0.4), mid));
      const rp = sample(1), rn = sample(-1);
      let side = 1;
      const score = (r) => (!r ? -9 : isTech(r) ? -5 : isPass(r) ? 0 : r.wet ? 3 : 2);
      side = score(rp) >= score(rn) ? 1 : -1;
      buildDoor(axis, line, side, o, -hw, hw, 'light', false);
    }
  });
  (L.shafts || []).forEach(s => box(s[0], SLAB_TOP, s[1], s[2], CEIL, s[3], 'brick', 'shaft', 0, true));

  // =====================================================================
  // УЧАСТОК: земля, терраса, крыльцо с колоннами и навесом, площадка ТН
  // =====================================================================
  const S = L.site || {};
  const bb = L.bbox || { x0: 0, x1: 16, z0: 0, z1: 17 };
  {
    const g = new THREE.PlaneGeometry(80, 80, 1, 1);
    g.rotateX(-Math.PI / 2);
    g.translate((bb.x0 + bb.x1) / 2, GY, (bb.z0 + bb.z1) / 2);
    push(g, 'soilSite', 'site', 'site', false);
  }
  if (S.terrace) {
    const t = S.terrace;
    let rs = [[t.x0, t.z0, t.x1, t.z1]];
    // вычесть выступ гостиной (части здания, попадающие в прямоугольник террасы)
    // выступ гостиной (часть здания внутри прямоугольника террасы): рёбра контура правее x0 террасы
    const xs = P.map(p => p[0]).filter(x => x > t.x0 + 1e-6);
    const bx1 = xs.length ? Math.max(...xs) : t.x0;
    const zs = P.filter(p => p[0] > t.x0 + 1e-6).map(p => p[1]);
    const bump = zs.length ? [t.x0, Math.min(...zs), bx1, Math.max(...zs)] : [0, 0, 0, 0];
    rs = rs.flatMap(r => rectMinus(r, bump));
    rs.forEach(r => box(r[0], GY, r[1], r[2], t.y, r[3], 'tile', 'site', 'site', false));
  }
  if (S.porch) {
    const p = S.porch;
    box(p.x0, GY, p.z0, p.x1, p.y, p.z1, 'tile', 'porch', 'site', false);
    // ступень к земле по фронту
    box(p.x0 + 0.3, GY, p.z1, p.x1 - 0.3, (p.y + GY) / 2, p.z1 + 0.32, 'tile', 'porch', 'site', false);
  }
  (S.porchColumns || []).forEach(c => box(c[0] - 0.175, S.porch ? S.porch.y : GY, c[1] - 0.175, c[0] + 0.175, CEIL, c[1] + 0.175, 'brick', 'porch', 'site', true));
  if (S.porchCanopy) {
    const c = S.porchCanopy;
    box(c.x0, c.y, c.z0, c.x1, c.y + c.t, c.z1, 'concreteRaw', 'porch', 'site', true);
    box(c.x0, c.y + c.t, c.z0, c.x1, c.y + c.t + 0.02, c.z1, 'coping', 'porch', 'site', false);
  }
  if (S.hpPad) {
    const p = S.hpPad;
    box(p.x0, GY - 0.02, p.z0, p.x1, GY + 0.1, p.z1, 'concreteRaw', 'site', 'site', true);
  }

  // =====================================================================
  // ФИНАЛИЗАЦИЯ
  // =====================================================================
  for (const b of buckets.values()) {
    const geos = b.geos.map(normGeo);
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!merged) { console.warn('house: merge failed for', b.kind, b.floor, b.mk); continue; }
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    const mesh = new THREE.Mesh(merged, M(b.mk));
    mesh.name = b.kind + '_' + b.floor + '_' + b.mk;
    mesh.castShadow = !!b.cast;
    mesh.receiveShadow = b.mk !== 'glass';
    if (b.mk === 'glass') mesh.renderOrder = 3;
    mesh.userData.kind = b.kind; mesh.userData.floor = b.floor; mesh.userData.matKey = b.mk;
    root.add(mesh);
    items.push({ object: mesh, kind: b.kind, floor: b.floor });
  }

  // точка входа в помещение: r.spawn из LAYOUT, иначе центр наибольшего прямоугольника помещения
  const rooms = L.rooms.map(r => {
    const rs = r.rects || [r.rect];
    const big = rs.reduce((m, q) => ((q[2] - q[0]) * (q[3] - q[1]) > (m[2] - m[0]) * (m[3] - m[1]) ? q : m), rs[0]);
    const [x0, z0, x1, z1] = big;
    const sp = r.spawn || [(x0 + x1) / 2, (z0 + z1) / 2];
    return {
      id: r.id, name: r.name, area: r.area, label: r.name + (r.area ? ' · ' + String(r.area).replace('.', ',') + ' м²' : ''),
      floor: 0,
      center: new THREE.Vector3((x0 + x1) / 2, 0.1, (z0 + z1) / 2),
      walkSpawn: { x: sp[0], z: sp[1] },
    };
  });

  return { root, items, rooms };
}
