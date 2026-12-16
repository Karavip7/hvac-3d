
  // =====================================================================
  // 0. АНАЛИЗ ПЛАНА (генерик): помещения, стены, проёмы, сетка трассировки 5 см, A*, поля расстояний
  // =====================================================================
  const TECH = L.tech || {};
  const EXT_T = L.extWall || 0.4;
  const YA = MAIN_Y;                       // −0.094 ярус A: магистрали, ГВС/ХВС, лучи ФК
  const YRR = -0.03;                       // ярус R: лучи радиаторов, конденсат
  const FYM = -0.092;
  const rectsOf = (rm) => rm.rects || [rm.rect];
  const inRect = (r, x, z, e) => { e = e || 0; return x >= r[0] - e && x <= r[2] + e && z >= r[1] - e && z <= r[3] + e; };
  const roomAt = (x, z, e) => L.rooms.find((rm) => rectsOf(rm).some((r) => inRect(r, x, z, e)));
  const roomName = (rm) => (rm.id + ' ' + (rm.name || '')).toLowerCase();
  const isBoilerRm = (rm) => !!rm.tech || /boiler|котел|котёл/.test(roomName(rm));
  const isWetRm = (rm) => !!(rm.wet || rm.towel) || /bath|wc|с\/у|санузел|ванн/.test(roomName(rm));
  const isKitchenRm = (rm) => /kitchen|кухн/.test(roomName(rm));
  const isCircRm = (rm) => rm.circulation === true || /hall|corr|tambour|vestib|entry|холл|коридор|тамбур|прихож/.test(roomName(rm));
  const BRm = L.rooms.find(isBoilerRm);
  const BRW = TECH.boilerRoom || (BRm && BRm.rect);
  const areaR = (r) => (r[2] - r[0]) * (r[3] - r[1]);
  const mainRect = (rm) => rectsOf(rm).slice().sort((a, b) => areaR(b) - areaR(a))[0];
  const ctrOf = (r) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
  function inPoly(x, z, P) {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const xi = P[i][0], zi = P[i][1], xj = P[j][0], zj = P[j][1];
      if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) c = !c;
    }
    return c;
  }
  function segDist2(x, z, a, b) {
    const dx = b[0] - a[0], dz = b[1] - a[1]; const l2 = dx * dx + dz * dz;
    let t = l2 > 1e-12 ? ((x - a[0]) * dx + (z - a[1]) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t));
    const px = a[0] + dx * t - x, pz = a[1] + dz * t - z; return Math.sqrt(px * px + pz * pz);
  }
  const EXTP = L.ext;
  const extDist = (x, z) => { let m = Infinity; for (let i = 0; i < EXTP.length; i++) m = Math.min(m, segDist2(x, z, EXTP[i], EXTP[(i + 1) % EXTP.length])); return m; };
  const insideHouse = (x, z) => inPoly(x, z, EXTP) && extDist(x, z) > EXT_T - 0.005;
  // проёмы: геометрия в плане
  function opWall(op) {
    return L.walls.find((w) => (op.axis === 'z' ? Math.abs(w.a[0] - op.line) < 0.03 && Math.abs(w.b[0] - op.line) < 0.03 : Math.abs(w.a[1] - op.line) < 0.03 && Math.abs(w.b[1] - op.line) < 0.03));
  }
  // внутренняя грань наружного проёма (line — внешняя грань)
  function extInner(op) {
    const tx = op.axis === 'z' ? op.line + EXT_T : (op.from + op.to) / 2, tz = op.axis === 'z' ? (op.from + op.to) / 2 : op.line + EXT_T;
    const s = insideHouse(tx + (op.axis === 'z' ? 0.05 : 0), tz + (op.axis === 'x' ? 0.05 : 0)) ? 1 : -1;
    return { face: op.line + s * EXT_T, n: s };
  }
  // ---- сетка ----
  const GH = 0.05, GX0 = L.bbox.x0, GZ0 = L.bbox.z0;
  const GNX = Math.ceil((L.bbox.x1 - GX0) / GH) + 1, GNZ = Math.ceil((L.bbox.z1 - GZ0) / GH) + 1, GN = GNX * GNZ;
  const gi = (x) => clamp(Math.floor((x - GX0) / GH), 0, GNX - 1), gk = (z) => clamp(Math.floor((z - GZ0) / GH), 0, GNZ - 1);
  const cellOf = (p) => gk(p[1]) * GNX + gi(p[0]);
  const cc = (c) => [GX0 + (c % GNX + 0.5) * GH, GZ0 + (((c / GNX) | 0) + 0.5) * GH];
  const WALLC = 34;
  const BASE = new Float32Array(GN);       // 0 — непроходимо, 1 — помещение, WALLC — под перегородкой
  const RIX = new Int16Array(GN).fill(-1); // индекс помещения
  const DOORC = new Uint8Array(GN);
  for (let k = 0; k < GNZ; k++) for (let i = 0; i < GNX; i++) {
    const c = k * GNX + i, x = GX0 + (i + 0.5) * GH, z = GZ0 + (k + 0.5) * GH;
    let ri = -1;
    for (let q = 0; q < L.rooms.length && ri < 0; q++) if (rectsOf(L.rooms[q]).some((r) => x > r[0] && x < r[2] && z > r[1] && z < r[3])) ri = q;
    if (ri >= 0) { BASE[c] = 1; RIX[c] = ri; } else BASE[c] = insideHouse(x, z) ? 1 : 0;
  }
  const paintRect = (x0, z0, x1, z1, fnc) => { for (let k = gk(z0); k <= gk(z1); k++) for (let i = gi(x0); i <= gi(x1); i++) { const p = cc(k * GNX + i); if (p[0] >= x0 - 1e-6 && p[0] <= x1 + 1e-6 && p[1] >= z0 - 1e-6 && p[1] <= z1 + 1e-6) fnc(k * GNX + i); } };
  for (const w of L.walls) {
    const t = (w.t || 0.2) / 2;
    const x0 = Math.min(w.a[0], w.b[0]) - (Math.abs(w.a[0] - w.b[0]) < 1e-6 ? t : 0), x1 = Math.max(w.a[0], w.b[0]) + (Math.abs(w.a[0] - w.b[0]) < 1e-6 ? t : 0);
    const z0 = Math.min(w.a[1], w.b[1]) - (Math.abs(w.a[1] - w.b[1]) < 1e-6 ? t : 0), z1 = Math.max(w.a[1], w.b[1]) + (Math.abs(w.a[1] - w.b[1]) < 1e-6 ? t : 0);
    paintRect(x0, z0, x1, z1, (c) => { if (BASE[c] > 0 && RIX[c] < 0) BASE[c] = WALLC; });
  }
  for (const op of L.openings) {
    if (op.wall !== 'int' || op.sill > 0.05) continue;
    const w = opWall(op); const t = (w ? w.t : 0.2) / 2 + 0.03;
    const f = (c) => { if (BASE[c] > 0) { BASE[c] = 1; DOORC[c] = 1; } };
    if (op.axis === 'z') paintRect(op.line - t, op.from + 0.02, op.line + t, op.to - 0.02, f); else paintRect(op.from + 0.02, op.line - t, op.to - 0.02, op.line + t, f);
  }
  const SHAFTS = (L.shafts || []).slice();
  for (const rm of L.rooms) for (const e of (rm.exclude || [])) if (!SHAFTS.some((s) => Math.abs(s[0] - e[0]) < 1e-6 && Math.abs(s[1] - e[1]) < 1e-6)) SHAFTS.push(e);
  for (const s of SHAFTS) paintRect(s[0] - 0.02, s[1] - 0.02, s[2] + 0.02, s[3] + 0.02, (c) => { BASE[c] = 0; RIX[c] = -1; });
  // расстояние до стены (в ячейках), «прижим» трасс к стенам
  const WD = new Uint16Array(GN).fill(999);
  { const q = []; for (let c = 0; c < GN; c++) if (RIX[c] < 0) { WD[c] = 0; q.push(c); }
    for (let h = 0; h < q.length; h++) { const c = q[h], i = c % GNX; for (const n of [c - 1, c + 1, c - GNX, c + GNX]) { if (n < 0 || n >= GN) continue; if ((n === c - 1 && i === 0) || (n === c + 1 && i === GNX - 1)) continue; if (WD[n] > WD[c] + 1) { WD[n] = WD[c] + 1; q.push(n); } } } }
  const HUG = new Float32Array(GN); for (let c = 0; c < GN; c++) HUG[c] = WD[c] <= 6 ? 1 : 1.25;
  const OCC = { A: new Float32Array(GN), U: new Float32Array(GN), R: new Float32Array(GN) };
  const OWN = { U: new Int16Array(GN).fill(-1) };        // владелец ячейки (индекс помещения), для зон ТП
  // ---- двоичная куча ----
  function Heap() { this.k = []; this.v = []; this.size = 0; }
  Heap.prototype.push = function (v, key) {
    let i = this.size++; this.k[i] = key; this.v[i] = v;
    while (i > 0) { const p = (i - 1) >> 1; if (this.k[p] <= key) break; this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p; }
    this.k[i] = key; this.v[i] = v;
  };
  Heap.prototype.pop = function () {
    const top = this.v[0]; const n = --this.size; if (n <= 0) return top;
    const key = this.k[n], v = this.v[n]; let i = 0;
    for (;;) { let l = 2 * i + 1; if (l >= n) break; const r = l + 1; if (r < n && this.k[r] < this.k[l]) l = r; if (this.k[l] >= key) break; this.k[i] = this.k[l]; this.v[i] = this.v[l]; i = l; }
    this.k[i] = key; this.v[i] = v; return top;
  };
  const AG = new Float64Array(GN * 4), AP = new Int32Array(GN * 4), ACL = new Uint8Array(GN * 4);
  const TURN = 7;
  const DI = [1, 0, -1, 0], DK = [0, 1, 0, -1];
  function nbr(c, d) { const i = c % GNX + DI[d], k = ((c / GNX) | 0) + DK[d]; return (i < 0 || k < 0 || i >= GNX || k >= GNZ) ? -1 : k * GNX + i; }
  // A* по ячейкам с штрафом за поворот; cost(c) → стоимость входа в ячейку (Infinity — нельзя)
  function astar(S, T, cost) {
    let s = cellOf(S); const t = cellOf(T);
    if (s === t) return [s];
    AG.fill(Infinity); AP.fill(-1); ACL.fill(0);
    const ti = t % GNX, tk = (t / GNX) | 0;
    const hh = (c) => Math.abs(c % GNX - ti) + Math.abs(((c / GNX) | 0) - tk);
    const hp = new Heap();
    for (let d = 0; d < 4; d++) { AG[s * 4 + d] = 0; hp.push(s * 4 + d, hh(s)); }
    let found = -1, it = 0;
    while (hp.size) {
      const st = hp.pop(); if (ACL[st]) continue; ACL[st] = 1;
      const c = st >> 2, d = st & 3;
      if (c === t) { found = st; break; }
      if (++it > 3e6) break;
      for (let nd = 0; nd < 4; nd++) {
        if (nd === ((d + 2) & 3)) continue;
        const nc = nbr(c, nd); if (nc < 0) continue;
        const sc = nc === t ? 1 : cost(nc);
        if (!(sc < Infinity)) continue;
        const ns = nc * 4 + nd; const ng = AG[st] + sc + (nd !== d ? TURN : 0);
        if (ng < AG[ns]) { AG[ns] = ng; AP[ns] = st; hp.push(ns, ng + hh(nc)); }
      }
    }
    if (found < 0) return null;
    const cells = []; for (let st = found; st >= 0; st = AP[st]) cells.push(st >> 2);
    return cells.reverse();
  }
  function cellsToPoly(cells) {
    const P = [cc(cells[0])];
    for (let i = 1; i < cells.length - 1; i++) {
      const a = cc(cells[i - 1]), b = cc(cells[i]), c2 = cc(cells[i + 1]);
      if ((Math.abs(a[0] - b[0]) < 1e-6) !== (Math.abs(b[0] - c2[0]) < 1e-6)) P.push(b);
    }
    if (cells.length > 1) P.push(cc(cells[cells.length - 1]));
    return P;
  }
  // привязать концы ортогональной ломаной к точным S/T
  function snapEnds(P, S, T) {
    if (P.length < 2) return [S, [T[0], S[1]], T].filter((q, i, a) => i === 0 || d2(q, a[i - 1]) > 1e-4);
    const Q = P.map((p) => p.slice());
    const hz0 = Math.abs(Q[0][1] - Q[1][1]) < 1e-6;           // первый участок вдоль X
    if (Q.length === 2) { return dedupe2(hz0 ? [S, [T[0], S[1]], T] : [S, [S[0], T[1]], T]); }
    if (hz0) Q[1][1] = S[1]; else Q[1][0] = S[0];
    Q[0] = S.slice();
    const n = Q.length; const hzN = Math.abs(Q[n - 1][1] - Q[n - 2][1]) < 1e-6;
    if (hzN) Q[n - 2][1] = T[1]; else Q[n - 2][0] = T[0];
    Q[n - 1] = T.slice();
    return dedupe2(Q);
  }
  function costFn(tier, o) {
    o = o || {}; const occ = tier ? OCC[tier] : null; const pen = o.pen || null; const room = o.room != null ? o.room : -1;
    return (c) => {
      const b = BASE[c]; if (b === 0) return Infinity;
      let v = b * HUG[c] + (occ ? occ[c] : 0) + (pen ? pen[c] : 0);
      if (room >= 0 && RIX[c] !== room && !DOORC[c]) v += o.roomPen != null ? o.roomPen : 4;
      return v;
    };
  }
  // трасса в плане: S, T — [x, z]; tier — ярус занятости; возвращает ломаную [[x,z]…]
  const ROUTES = [];
  function route2(S, T, tier, o) {
    o = o || {};
    const cells = astar(S, T, costFn(tier, o));
    let P;
    if (!cells) { stats.warnings.push('трасса не найдена: ' + (o.name || '') + ' ' + S.map(r3) + ' → ' + T.map(r3)); P = dedupe2([S, [T[0], S[1]], T]); }
    else P = snapEnds(cellsToPoly(cells), S, T);
    if (o.mark !== false && tier) occMark(tier, P, o.half != null ? o.half : 0.05, o.occ != null ? o.occ : 45, o.owner);
    ROUTES.push({ name: o.name || '', tier, P });
    return P;
  }
  function occMark(tier, P, half, val, owner) {
    const occ = OCC[tier];
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], b = P[i + 1];
      paintRect(Math.min(a[0], b[0]) - half, Math.min(a[1], b[1]) - half, Math.max(a[0], b[0]) + half, Math.max(a[1], b[1]) + half, (c) => {
        occ[c] = Math.max(occ[c], val); if (owner != null && OWN[tier]) OWN[tier][c] = owner;
      });
    }
  }
  // поле расстояний (Дейкстра) от набора ячеек по стоимости сетки
  function distField(srcCells) {
    const D = new Float64Array(GN).fill(Infinity); const hp = new Heap(); const done = new Uint8Array(GN);
    for (const c of srcCells) { D[c] = 0; hp.push(c, 0); }
    while (hp.size) {
      const c = hp.pop(); if (done[c]) continue; done[c] = 1; const dc = D[c];
      for (let d = 0; d < 4; d++) { const n = nbr(c, d); if (n < 0) continue; const b = BASE[n]; if (b === 0) continue; const nd = dc + b * GH; if (nd < D[n]) { D[n] = nd; hp.push(n, nd); } }
    }
    return D;
  }
  const roomCells = (q) => { const o = []; for (let c = 0; c < GN; c++) if (RIX[c] === q) o.push(c); return o; };
  const ROOMI = (rm) => L.rooms.indexOf(rm);
  // наибольший свободный прямоугольник в маске (гистограммы)
  function maxRect(mask) {
    const h = new Int32Array(GNX); let best = null, bestA = 0;
    for (let k = 0; k < GNZ; k++) {
      for (let i = 0; i < GNX; i++) h[i] = mask[k * GNX + i] ? h[i] + 1 : 0;
      const st = [];
      for (let i = 0; i <= GNX; i++) {
        const hi = i < GNX ? h[i] : 0; let start = i;
        while (st.length && st[st.length - 1][1] >= hi) {
          const [si, sh] = st.pop(); const a = sh * (i - si);
          if (a > bestA) { bestA = a; best = [si, k - sh + 1, i - 1, k]; }
          start = si;
        }
        st.push([start, hi]);
      }
    }
    if (!best) return null;
    return [GX0 + best[0] * GH, GZ0 + best[1] * GH, GX0 + (best[2] + 1) * GH, GZ0 + (best[3] + 1) * GH];
  }
  // стороны прямоугольника помещения: стена (внутренняя/наружная/нет), свободные интервалы без проёмов
  function sidesOf(r) {
    const S = [];
    for (const [sd, axis, line, n, a0, a1] of [['x0', 'z', r[0], 1, r[1], r[3]], ['x1', 'z', r[2], -1, r[1], r[3]], ['z0', 'x', r[1], 1, r[0], r[2]], ['z1', 'x', r[3], -1, r[0], r[2]]]) {
      // что за гранью: наружная стена / перегородка / проём в открытое пространство
      const probe = (a, off) => axis === 'z' ? [line - n * off, a] : [a, line - n * off];
      const kind = (a) => { const p = probe(a, 0.06); const c = cellOf(p); if (!insideHouse(p[0], p[1])) return 'ext'; if (BASE[c] === 0) return 'shaft'; if (BASE[c] === WALLC || DOORC[c]) return 'int'; return 'open'; };
      const cuts = [];      // [a0, a1, type]
      const N = Math.max(2, Math.round((a1 - a0) / 0.05));
      let cur = null;
      for (let s = 0; s <= N; s++) {
        const a = a0 + (a1 - a0) * s / N; const kd = kind(a);
        if (!cur || cur.k !== kd) { if (cur) cur.b = a; cur = { k: kd, a, b: a }; cuts.push(cur); } else cur.b = a;
      }
      const ops = L.openings.filter((op) => {
        if (op.axis !== axis) return false;
        if (op.wall === 'int') { const w = opWall(op); const t = (w ? w.t : 0.2) / 2; return Math.abs(op.line - (line - n * t)) < 0.06 && op.to > a0 && op.from < a1; }
        const e = extInner(op); return Math.abs(e.face - line) < 0.06 && op.to > a0 && op.from < a1;
      });
      S.push({ sd, axis, line, n, a0, a1, cuts, ops, len: a1 - a0 });
    }
    return S;
  }
  // свободные интервалы стороны: только «стена» (int/ext по выбору), минус проёмы с запасом, минус шахты
  function freeIntervals(side, o) {
    o = o || {}; const kinds = o.kinds || ['int'];
    let iv = side.cuts.filter((c) => kinds.includes(c.k)).map((c) => [c.a + 0.03, c.b - 0.03]);
    const cut = (x0, x1) => { const out = []; for (const [a, b] of iv) { if (x1 <= a || x0 >= b) out.push([a, b]); else { if (x0 > a) out.push([a, x0]); if (x1 < b) out.push([x1, b]); } } iv = out; };
    for (const op of side.ops) { if (o.allowHighWindows && op.type === 'window' && op.sill >= (o.allowHighWindows)) continue; cut(op.from - (o.opPad != null ? o.opPad : 0.2), op.to + (o.opPad != null ? o.opPad : 0.2)); }
    for (const s of SHAFTS) { if (side.axis === 'z') { if (Math.abs(s[0] - side.line) < 0.05 || Math.abs(s[2] - side.line) < 0.05) cut(s[1] - 0.05, s[3] + 0.05); } else if (Math.abs(s[1] - side.line) < 0.05 || Math.abs(s[3] - side.line) < 0.05) cut(s[0] - 0.05, s[2] + 0.05); }
    for (const b of (o.block || [])) if (b.axis === side.axis && Math.abs(b.line - side.line) < 0.06) cut(b.a0, b.a1);
    // проёмы на перпендикулярных стенах рядом с углом: ничего ближе 0.35 м к плоскости проёма (автотест overOpenings)
    if (o.perp !== false) for (const q of OPB) if (q.axis !== side.axis && side.line > q.a0 - 0.45 && side.line < q.a1 + 0.45) cut(q.d0 - 0.35, q.d1 + 0.35);
    return iv.filter(([a, b]) => b - a > 0.05);
  }
  // плоскости проёмов: axis — ось стены проёма, [d0, d1] — толщина стены поперёк, [a0, a1] — проём вдоль стены
  const OPB = L.openings.map((op) => {
    if (op.wall === 'ext') { const e = extInner(op); return { axis: op.axis, d0: Math.min(op.line, e.face), d1: Math.max(op.line, e.face), a0: op.from, a1: op.to, op }; }
    const w = opWall(op); const t = (w ? w.t : 0.2) / 2; return { axis: op.axis, d0: op.line - t, d1: op.line + t, a0: op.from, a1: op.to, op };
  });
  // занятые отрезки стен (шкафы, приборы, ФК, мебель): { axis, line, a0, a1, what }
  const WALLUSE = [];
  const wallUse = (axis, line, a0, a1, what) => WALLUSE.push({ axis, line, a0, a1, what });
  // мебель/приборы для автотеста throughFurniture: { id, min:[x,y,z], max:[x,y,z] }
  const FURN = [];
  // зоны обслуживания: { id, min, max, wallBand:[…] }; оборудование для проверки: { id, min, max }
  const SERVICE = [], EQBOX = [];
