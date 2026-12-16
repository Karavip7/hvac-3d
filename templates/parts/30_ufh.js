
  // =====================================================================
  // 2. ТЁПЛЫЙ ПОЛ — зоны (наибольший свободный прямоугольник), полосы, «улитки», подводки A* (ярус U)
  // =====================================================================
  const YRAY = -0.03, YHOP = -0.052;
  M.lining = std({ color: 0xdcd8d0, roughness: 0.9 });
  CAST.add('lining');
  const MANREC = [];
  const ALv = (m) => (m.along === 'z' ? [0, 0, 1] : [1, 0, 0]);
  const xz = (m, across, along) => (m.along === 'z' ? [across, along] : [along, across]);
  const p3 = (m, across, y, along) => (m.along === 'z' ? [across, y, along] : [along, y, across]);
  const alongOf = (m, p) => (m.along === 'z' ? p[1] : p[0]);
  const acrossOf = (m, p) => (m.along === 'z' ? p[0] : p[1]);
  function mbox(b, m, across, y, along, sAcross, sy, sAlong) {
    const F = { o: [0, 0, 0], ax: ALv(m), ay: UP, az: cross(ALv(m), UP) };
    box(b, F, along, y, m.along === 'z' ? -across : across, sAlong, sy, sAcross);
  }
  // короб-обшивка 0.1 м вдоль стены (грань wall, нормаль n), по оси along [a0, a1]; holes — ниши [a0, a1, y0, y1]
  function lining(m, a0, a1, holes) {
    const t = 0.1, xc = m.wall + m.n * t / 2, b = B('pipes', 0, '', 'lining'), y0 = SLAB, y1 = CEIL;
    const hs = holes.slice().sort((p, q) => p[0] - q[0]); let z = a0;
    for (const h of hs) {
      if (h[0] > z + 1e-3) mbox(b, m, xc, (y0 + y1) / 2, (z + h[0]) / 2, t, y1 - y0, h[0] - z);
      mbox(b, m, xc, (y0 + h[2]) / 2, (h[0] + h[1]) / 2, t, h[2] - y0, h[1] - h[0]);
      mbox(b, m, xc, (h[3] + y1) / 2, (h[0] + h[1]) / 2, t, y1 - h[3], h[1] - h[0]);
      z = h[1];
    }
    if (a1 > z + 1e-3) mbox(b, m, xc, (y0 + y1) / 2, (z + a1) / 2, t, y1 - y0, a1 - z);
  }
  function cabinet(m, lay, pk, c0, c1, cy0, ch) {
    const cb = B(lay, 0, pk, 'cabinet'), d = 0.1, zc = (c0 + c1) / 2, w = c1 - c0, xw = m.wall, n = m.n;
    mbox(cb, m, xw + n * 0.004, cy0 + ch / 2, zc, 0.008, ch, w);
    for (const z of [c0 + 0.005, c1 - 0.005]) mbox(cb, m, xw + n * d / 2, cy0 + ch / 2, z, d, ch, 0.01);
    for (const y of [cy0 + 0.005, cy0 + ch - 0.005]) mbox(cb, m, xw + n * d / 2, y, zc, d, 0.01, w);
    const fr = B(lay, 0, pk, 'whitePl'), tf = 0.006, xr = xw + n * (d + tf / 2);
    mbox(fr, m, xr, cy0 - 0.015, zc, tf, 0.03, w + 0.06); mbox(fr, m, xr, cy0 + ch + 0.015, zc, tf, 0.03, w + 0.06);
    for (const z of [c0 - 0.015, c1 + 0.015]) mbox(fr, m, xr, cy0 + ch / 2, z, tf, ch, 0.03);
    MANREC.push({ id: m.id, along: m.along, xw, n, front: xw + n * (d + tf), lining: xw + n * d, z0: c0 - 0.03, z1: c1 + 0.03, y0: cy0 - 0.03, y1: cy0 + ch + 0.03 });
    // зона обслуживания перед шкафом
    const p0 = p3(m, xw + n * (d + 0.02), 0.25, c0), p1 = p3(m, xw + n * (d + 0.62), 1.8, c1);
    SERVICE.push({ id: 'шкаф ' + m.id, min: [Math.min(p0[0], p1[0]), 0.25, Math.min(p0[2], p1[2])], max: [Math.max(p0[0], p1[0]), 1.8, Math.max(p0[2], p1[2])], pipesOnly: true });
  }
  // ---- объекты коллекторов из ниш ----
  const MAN = {};
  function layoutNiche(N) {
    let a = N.a0;
    for (const m of N.mans) {
      m.c0 = a; m.a0 = a + 0.12; m.ports = [];
      for (let i = 0; i < m.cnt; i++) m.ports.push(m.a0 + i * m.pitch);
      m.aA = m.a0 - 0.1; m.aB = m.a0 + (m.cnt - 1) * m.pitch + 0.1;
      m.c1 = m.aB + (m.kind === 'ufh' ? 0.14 : m.kind === 'fc' ? 0.15 : 0.11);
      a = m.c1 + 0.06;
    }
    N.a1 = a - 0.06;
  }
  for (const N of NICHES) {
    if (!N.side) continue;
    for (const mm of N.mans) {
      Object.assign(mm, { along: N.side.axis === 'z' ? 'z' : 'x', wall: N.side.line, n: N.side.n, YS: 0.78, YR: 0.58, niche: N });
      mm.bar = mm.wall + mm.n * 0.045; MAN[mm.id] = mm;
    }
    layoutNiche(N);
  }
  for (const [id, cnt] of [['КФ', FCP.length], ['КР', RADP.length]]) if (MAN[id] && MAN[id].cnt !== cnt) { MAN[id].cnt = cnt; layoutNiche(MAN[id].niche); }
  const DROP = 0.045;
  const dropOf = (m, i) => xz(m, m.bar + m.n * DROP, m.ports[i]);
  function preM(m, p) { const a = alongOf(m, p); return [p3(m, m.bar, m.YS - 0.016, a), p3(m, m.bar, m.YS - 0.05, a), p3(m, m.bar + m.n * DROP, m.YS - 0.07, a), p3(m, m.bar + m.n * DROP, PY, a)]; }
  function postM(m, p) { const a = alongOf(m, p); return [p3(m, m.bar + m.n * 0.005, PY, a), p3(m, m.bar + m.n * 0.005, m.YR - 0.016, a)]; }

  // ---- зоны ----
  const MRG = 0.15;
  const NOUFH = new Uint8Array(GN);
  for (const fu of FURN) if (/shower|counter/.test(fu.id)) paintRect(fu.min[0] - 0.05, fu.min[2] - 0.05, fu.max[0] + 0.05, fu.max[2] + 0.05, (c) => { NOUFH[c] = 1; });
  for (const N of NICHES) if (N.side) { const s = N.side; const a0 = N.a0 - 0.1, a1 = N.a1 + 0.1; if (s.axis === 'z') paintRect(Math.min(s.line, s.line + s.n * 0.35), a0, Math.max(s.line, s.line + s.n * 0.35), a1, (c) => { NOUFH[c] = 1; }); else paintRect(a0, Math.min(s.line, s.line + s.n * 0.35), a1, Math.max(s.line, s.line + s.n * 0.35), (c) => { NOUFH[c] = 1; }); }
  function zoneOf(rm, foreign) {
    const q = ROOMI(rm); const mask = new Uint8Array(GN);
    for (let c = 0; c < GN; c++) if (RIX[c] === q && !NOUFH[c] && !(foreign && OWN.U[c] >= 0 && OWN.U[c] !== q)) mask[c] = 1;
    const r = maxRect(mask); if (!r) return null;
    const z = [r[0] + MRG, r[1] + MRG, r[2] - MRG, r[3] - MRG];
    return (z[2] - z[0] > 0.4 && z[3] - z[1] > 0.4) ? z : null;
  }
  function strips(zone, side, n, gap) {
    const out = []; const alongZ = side[0] === 'x';
    const a0 = alongZ ? zone[1] : zone[0], a1 = alongZ ? zone[3] : zone[2];
    const w = (a1 - a0 - gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) { const s0 = a0 + i * (w + gap), s1 = s0 + w; out.push(alongZ ? [zone[0], s0, zone[2], s1] : [s0, zone[1], s1, zone[3]]); }
    return out;
  }
  function mapper(z, side, hint) {
    const [x0, z0, x1, z1] = z; let C, eu, ev, W, H;
    if (side === 'x0' || side === 'x1') {
      const cx = side === 'x0' ? x0 : x1; const cz = Math.abs(hint - z0) <= Math.abs(hint - z1) ? z0 : z1;
      C = [cx, cz]; eu = [0, cz === z0 ? 1 : -1]; ev = [side === 'x0' ? 1 : -1, 0]; W = z1 - z0; H = x1 - x0;
    } else {
      const cz = side === 'z0' ? z0 : z1; const cx = Math.abs(hint - x0) <= Math.abs(hint - x1) ? x0 : x1;
      C = [cx, cz]; eu = [cx === x0 ? 1 : -1, 0]; ev = [0, side === 'z0' ? 1 : -1]; W = x1 - x0; H = z1 - z0;
    }
    const f = (u, v) => [C[0] + eu[0] * u + ev[0] * (H - v), C[1] + eu[1] * u + ev[1] * (H - v)];
    return { W, H, f, C, eu, ev };
  }
  const sidePts = (z, sd, k) => { const o = []; for (let i = 0; i <= k; i++) { const t = i / k; o.push(sd === 'x0' ? [z[0], z[1] + (z[3] - z[1]) * t] : sd === 'x1' ? [z[2], z[1] + (z[3] - z[1]) * t] : sd === 'z0' ? [z[0] + (z[2] - z[0]) * t, z[1]] : [z[0] + (z[2] - z[0]) * t, z[3]]); } return o; };
  const outward = (sd) => (sd === 'x0' ? [-1, 0] : sd === 'x1' ? [1, 0] : sd === 'z0' ? [0, -1] : [0, 1]);
  const UFH = [];       // { rm, m, zone, side, hint, n, s, list:[strip], loops:[] }
  const nicheFront = (m) => xz(m, m.wall + m.n * 0.3, (m.aA + m.aB) / 2);
  const DFM = {}; for (const m of Object.values(MAN)) DFM[m.id] = distField([cellOf(nicheFront(m))]);
  function planRoom(U, zone) {
    const D = DFM[U.m.id];
    let best = null;
    for (const sd of ['x0', 'x1', 'z0', 'z1']) {
      const o = outward(sd);
      for (const p of sidePts(zone, sd, 8)) { const v = D[cellOf([p[0] + o[0] * 0.12, p[1] + o[1] * 0.12])]; if (isFinite(v) && (!best || v < best.v)) best = { v, sd, p }; }
    }
    if (!best) best = { v: 10, sd: 'x0', p: [zone[0], zone[1]] };
    const s = stepOf(U.rm);
    const area = (zone[2] - zone[0]) * (zone[3] - zone[1]);
    let n = Math.max((U.rm.ufh && U.rm.ufh.loops) || 1, Math.ceil((area / s + 2 * best.v + 3) / 76));      // цель ≤ 76 м (≤ 90 м — жёстко), меньше разброс в коллекторе
    // полоса подводок вдоль стороны входа
    const lane = 0.06 + 0.085 * n; const z = zone.slice();
    if (lane > MRG) { const e = lane - MRG; if (best.sd === 'x0') z[0] += e; else if (best.sd === 'x1') z[2] -= e; else if (best.sd === 'z0') z[1] += e; else z[3] -= e; }
    Object.assign(U, { zone: z, side: best.sd, hint: best.sd[0] === 'x' ? best.p[1] : best.p[0], n, s, trunkEst: best.v });
    balance(U);
  }
  // полосы неравной ширины: длины контуров ≈ одинаковые (дальние от коллектора полосы — уже)
  function stripsW(zone, side, ws, gap) {
    const out = []; const alongZ = side[0] === 'x'; let a = alongZ ? zone[1] : zone[0];
    for (const w of ws) { out.push(alongZ ? [zone[0], a, zone[2], a + w] : [a, zone[1], a + w, zone[3]]); a += w + gap; }
    return out;
  }
  function balance(U) {
    const z = U.zone, n = U.n, s = U.s, D = DFM[U.m.id];
    const alongZ = U.side[0] === 'x', Wt = (alongZ ? z[3] - z[1] : z[2] - z[0]) - 0.15 * (n - 1), H = alongZ ? z[2] - z[0] : z[3] - z[1];
    let ws = new Array(n).fill(Wt / n);
    for (let it = 0; it < 4 && n > 1; it++) {
      const L0 = stripsW(z, U.side, ws, 0.15);
      const Ds = L0.map((st) => { const mp = mapper(st, U.side, U.hint); const p = mp.f(s / 2, mp.H); const v = D[cellOf(p)]; return isFinite(v) ? v : U.trunkEst; });
      const T = (Wt * H / s + 2 * Ds.reduce((a, b) => a + b, 0)) / n;
      let nw = Ds.map((d) => Math.max(0.6, (T - 2 * d) * s / H)); const sc = Wt / nw.reduce((a, b) => a + b, 0); nw = nw.map((w) => w * sc);
      ws = ws.map((w, i) => (w + nw[i]) / 2);
    }
    U.list = stripsW(z, U.side, ws, 0.15);
    U.mids = U.list.map((st) => { const mp = mapper(st, U.side, U.hint); return mp.f(s / 2, mp.H); });
  }
  for (const m of Object.values(MAN)) if (m.kind === 'ufh') for (const rm of m.rooms) {
    const z = zoneOf(rm, false); if (!z) { stats.warnings.push(rm.name + ': нет зоны под тёплый пол'); continue; }
    const U = { rm, m }; planRoom(U, z); UFH.push(U);
  }
  const zonePen = (val, except) => {
    const pen = new Float32Array(GN);
    for (const U of UFH) U.list.forEach((st, i) => { if (except && except[0] === U && except[1] === i) return; paintRect(st[0] - 0.04, st[1] - 0.04, st[2] + 0.04, st[3] + 0.04, (c) => { pen[c] = val; }); });
    return pen;
  };
  // фаза 1: предварительные подводки от центра ниши (мягкий штраф зон) → «чужие» трассы вырезаются из зон
  { const pen = zonePen(6);
    for (const U of UFH) U.mids.forEach((mid) => { route2(nicheFront(U.m), mid, 'U', { pen, owner: ROOMI(U.rm), half: 0.06, occ: 30, name: 'ТП* ' + U.rm.id }); }); }
  for (const U of UFH) { const z = zoneOf(U.rm, true); if (z) planRoom(U, z); }
  // фаза 2: окончательные подводки (зоны — жёсткий штраф), порядок — от крайних портов
  const D_PAIR = 0.025;
  const clipPts = [];
  function addClips(path, y) {
    const step = 0.5; let acc = step * 0.5;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], c = path[i + 1]; const dx = c[0] - a[0], dz = c[1] - a[1]; const l = Math.hypot(dx, dz); if (l < 1e-4) continue;
      let t = acc; while (t < l) { const f = t / l; clipPts.push([a[0] + dx * f, y, a[1] + dz * f, Math.atan2(-dz, dx)]); t += step; }
      acc = t - l;
    }
  }
  const CLASH = (typeof globalThis !== 'undefined' && globalThis.__CLASH) ? [] : null;
  let builtLoops = [];
  function phase2() {
    OCC.U.fill(0); OWN.U.fill(-1); builtLoops = []; ROUTES.length = Math.min(ROUTES.length, ROUTES.length);
    UL = []; for (const U of UFH) U.mids.forEach((mid, i) => UL.push({ U, i, mid }));
    // порты: по положению входа в зону вдоль гребёнки
    for (const m of Object.values(MAN)) {
      if (m.kind !== 'ufh') continue;
      const mine = UL.filter((l) => l.U.m === m);
      const ac = (m.aA + m.aB) / 2;
      mine.sort((p, q) => (alongOf(m, p.mid) - ac) - (alongOf(m, q.mid) - ac) || (acrossOf(m, q.mid) - acrossOf(m, p.mid)) * m.n);
      if (mine.length !== m.cnt) { m.cnt = mine.length; layoutNiche(m.niche); }
      mine.forEach((l, i) => { l.port = i; });
    }

    for (const l of UL.slice().sort((p, q) => p.U.m.id.localeCompare(q.U.m.id) || p.port - q.port)) {
      const { U, i } = l; const m = U.m;
      const pen = zonePen(300, [U, i]);
      const S = dropOf(m, l.port);
      const tr = route2(S, l.mid, 'U', { pen, owner: ROOMI(U.rm), half: 0.055, occ: 45, name: 'ТП ' + m.id + '.' + (l.port + 1) });
      const st = U.list[i]; const mp = mapper(st, U.side, U.hint);
      const sl = spiralLocal(mp.W, mp.H, U.s);
      const supW = sl.sup.map((p) => mp.f(p[0], p[1])), retW = sl.ret.map((p) => mp.f(p[0], p[1]));
      const routeC = dedupe2(tr);
      const oa = offset2D(routeC, D_PAIR), ob = offset2D(routeC, -D_PAIR);
      const es = supW[0], er = retW[retW.length - 1];
      let sr = oa, rr = ob;
      if (d2(ob[ob.length - 1], es) + d2(oa[oa.length - 1], er) < d2(oa[oa.length - 1], es) + d2(ob[ob.length - 1], er)) { sr = ob; rr = oa; }
      const path2 = dedupe2([...sr, ...supW, ...retW, ...rr.slice().reverse()]);
      let total = 0; for (let k = 1; k < path2.length; k++) total += d2(path2[k], path2[k - 1]);
      total += 2 * (m.YS - PY) + 0.2;
      builtLoops.push({ def: { man: m.id, port: l.port }, rm: U.rm, m, zone: st, s: U.s, sr, rr, supW, retW, path2, total, route: routeC });
    }

  }
  let UL = [];
  phase2();
  // контур > 88 м → в помещении +1 контур (полосы уже), пересчёт подводок
  for (let it = 0; it < 3; it++) {
    const bad = new Set(builtLoops.filter((l) => l.total > 88).map((l) => l.rm));
    if (!bad.size) break;
    for (const U of UFH) if (bad.has(U.rm)) { U.n += 1; balance(U); }
    phase2();
  }
  for (const lp of builtLoops.sort((a, b) => a.m.id.localeCompare(b.m.id) || a.def.port - b.def.port)) {
    const { def, m } = lp;
    const pts = [...preM(m, lp.sr[0]), ...lp.path2.map((p) => [p[0], PY, p[1]]), ...postM(m, lp.rr[0])];
    const len3 = tube(B('ufh', 0, 'ufhPipe', 'ufh'), pts, 0.008, LOW ? 5 : 6, { bend: 0.06, colorFn: lerpCol });
    if (CLASH) CLASH.push({ mat: 'ufh', r: 0.008, pts: clean3(pts) });
    addClips(lp.path2, PY);
    const area = (lp.zone[2] - lp.zone[0]) * (lp.zone[3] - lp.zone[1]);
    stats.ufhLoops.push({ id: def.man + '.' + (def.port + 1), room: lp.rm.id, roomId: lp.rm.id, roomName: lp.rm.name, manifold: def.man, port: def.port + 1,
      lengthM: Math.round(len3 * 10) / 10, stepM: lp.s, areaM2: Math.round(area * 10) / 10, diam: '16×2', qW: 0, flowLpm: 0,
      anchor: [r3((lp.zone[0] + lp.zone[2]) / 2), r3(PY), r3((lp.zone[1] + lp.zone[3]) / 2)], floor: 0 });
  }
  {
    const byRoom = {};
    stats.ufhLoops.forEach((u) => { byRoom[u.roomId] = (byRoom[u.roomId] || 0) + u.areaM2; });
    stats.ufhLoops.forEach((u) => { const rm = roomById(u.roomId); const q = (rm.load || 0) * (u.areaM2 / (byRoom[u.roomId] || u.areaM2)); u.qW = Math.round(q); u.flowLpm = Math.round(q / (1.163 * 5) / 60 * 100) / 100; });
    // разброс длин в коллекторе
    stats.ufhSpread = {};
    for (const m of Object.values(MAN)) if (m.kind === 'ufh') { const ls = stats.ufhLoops.filter((u) => u.manifold === m.id).map((u) => u.lengthM); if (ls.length) stats.ufhSpread[m.id] = Math.round((Math.max(...ls) - Math.min(...ls)) / Math.max(...ls) * 100); }
  }
  // ---- утеплитель ЭППС 50 мм с фольгой, демпферная лента ----
  function plate(x0, z0, x1, z1, th) { th = th || INS_T; if (x1 - x0 < 0.02 || z1 - z0 < 0.02) return; box(B('ufh', 0, '', 'foil'), null, (x0 + x1) / 2, SLAB + th / 2, (z0 + z1) / 2, x1 - x0, th, z1 - z0); }
  function damper(rect) {
    const [x0, z0, x1, z1] = rect; const bd = B('ufh', 0, '', 'damper'), t = 0.008, hh = 0.1, yc = INS + hh / 2;
    box(bd, null, (x0 + x1) / 2, yc, z0 + t / 2, x1 - x0, hh, t); box(bd, null, (x0 + x1) / 2, yc, z1 - t / 2, x1 - x0, hh, t);
    box(bd, null, x0 + t / 2, yc, (z0 + z1) / 2, t, hh, z1 - z0); box(bd, null, x1 - t / 2, yc, (z0 + z1) / 2, t, hh, z1 - z0);
  }
  const rectDiff = (r, e) => {
    if (e[2] <= r[0] || e[0] >= r[2] || e[3] <= r[1] || e[1] >= r[3]) return [r];
    const o = []; const ix0 = Math.max(r[0], e[0]), ix1 = Math.min(r[2], e[2]);
    if (e[1] > r[1]) o.push([r[0], r[1], r[2], e[1]]); if (e[3] < r[3]) o.push([r[0], e[3], r[2], r[3]]);
    const zm0 = Math.max(r[1], e[1]), zm1 = Math.min(r[3], e[3]);
    if (ix0 > r[0]) o.push([r[0], zm0, ix0, zm1]); if (ix1 < r[2]) o.push([ix1, zm0, r[2], zm1]);
    return o;
  };
  for (const rm of L.rooms) {
    if (!rm.ufh || isBoilerRm(rm)) continue;
    for (const r of rectsOf(rm)) { let ps = [r]; for (const e of SHAFTS) ps = ps.flatMap((p) => rectDiff(p, e)); for (const p of ps) plate(p[0], p[1], p[2], p[3]); }
    damper(mainRect(rm));
  }
  for (const op of L.openings) {
    if (op.wall !== 'int' || op.sill > 0.05) continue;
    const w = opWall(op); const t = (w ? w.t : 0.2) / 2 + 0.01;
    if (op.axis === 'z') plate(op.line - t, op.from, op.line + t, op.to, INS_T - 0.002); else plate(op.from, op.line - t, op.to, op.line + t, INS_T - 0.002);
  }
  // ---- гребёнки коллекторов ТП ----
  function manifoldBody(m) {
    const lay = 'ufh', pk = 'ufhManifold';
    const used = builtLoops.filter((l) => l.m === m);
    const aA = m.aA, aB = m.aB;
    const st = B(lay, 0, pk, 'steel'), br = B(lay, 0, pk, 'brass');
    cyl(st, p3(m, m.bar, m.YS, aA), p3(m, m.bar, m.YS, aB), 0.017, 18);
    cyl(st, p3(m, m.bar, m.YR, aA), p3(m, m.bar, m.YR, aB), 0.017, 18);
    for (const a of [aA + 0.04, aB - 0.06]) mbox(B(lay, 0, pk, 'graphite'), m, m.wall + m.n * 0.012, (m.YS + m.YR) / 2, a, 0.016, m.YS - m.YR + 0.1, 0.03);
    cabinet(m, lay, pk, m.c0, m.c1, 0.3, 0.66);
    for (const y of [m.YS, m.YR]) { cyl(br, p3(m, m.bar, y, aA - 0.015), p3(m, m.bar, y, aA), 0.018, 6); cyl(br, p3(m, m.bar, y, aA - 0.008), p3(m, m.bar, y + 0.05, aA - 0.008), 0.009, 10); }
    const nvm = p3(m, m.n, 0, 0), dA = mul(ALv(m), -1);
    const LM = { layer: lay, node: m.id, floor: 0 };
    KA('ballValve', Object.assign({}, LM, { pos: p3(m, m.bar, m.YS, aB - 0.03), dir: dA, d: 0.034, handle: 'butterfly', handleColor: 'red', up: nvm, label: 'Кран шаровой 1″ (подача)' }));
    KA('ballValve', Object.assign({}, LM, { pos: p3(m, m.bar, m.YR, aB - 0.03), dir: dA, d: 0.034, handle: 'butterfly', handleColor: 'blue', up: nvm, label: 'Кран шаровой 1″ (обратка)' }));
    KA('thermoManometer', Object.assign({}, LM, { pos: add(p3(m, m.bar, m.YS, aB - 0.075), mul(nvm, 0.02)), dir: nvm, label: 'Термометр подачи' }));
    for (const y of [m.YS, m.YR]) KA('airVent', Object.assign({}, LM, { pos: p3(m, m.bar, y + 0.055, aA - 0.008), up: UP, label: y === m.YS ? 'Воздухоотводчик / сливной кран' : undefined }));
    for (const l of used) {
      const as = alongOf(m, l.sr[0]), ar = alongOf(m, l.rr[0]);
      cyl(B(lay, 0, pk, 'glassFl'), p3(m, m.bar, m.YS + 0.015, as), p3(m, m.bar, m.YS + 0.1, as), 0.010, 14);
      cyl(B(lay, 0, pk, 'handleRed'), p3(m, m.bar, m.YS + 0.045, as), p3(m, m.bar, m.YS + 0.06, as), 0.007, 10);
      cyl(br, p3(m, m.bar, m.YS - 0.03, as), p3(m, m.bar, m.YS - 0.012, as), 0.012, 6);
      cyl(br, p3(m, m.bar, m.YR - 0.03, ar), p3(m, m.bar, m.YR - 0.012, ar), 0.012, 6);
      cyl(B(lay, 0, pk, 'whitePl'), p3(m, m.bar, m.YR + 0.012, ar), p3(m, m.bar, m.YR + 0.065, ar), 0.016, 16);
      KA('euroCone', Object.assign({}, LM, { pos: p3(m, m.bar, m.YS - 0.034, as), dir: [0, -1, 0], d: 0.016, label: l === used[0] ? 'Евроконус 16×2 · контур' : undefined }));
      KA('euroCone', Object.assign({}, LM, { pos: p3(m, m.bar, m.YR - 0.034, ar), dir: [0, -1, 0], d: 0.016 }));
    }
    const ac = (m.c0 + m.c1) / 2;
    const nc = p3(m, m.bar + m.n * 0.05, (m.YS + m.YR) / 2, ac);
    const vp = add(add(nc, mul(nvm, 1.25)), add([0, 0.35, 0], mul(ALv(m), 0.25)));
    KN(m.id, { title: 'Узел коллектора ' + m.id + ' (' + m.cnt + ' выходов, ниша в коробе)', key: 'ufhManifold', center: nc.map(r3), view: { pos: vp.map(r3), target: nc.map(r3) }, layer: lay });
    const anchor = p3(m, m.wall + m.n * 0.15, 0.3 + 0.66 + 0.08, ac);
    const hostName = m.niche && m.niche.room ? m.niche.room.name.toLowerCase() : 'ниша';
    stats.manifolds.push({ id: m.id, name: 'Коллектор ТП ' + m.id + ' (' + hostName + ', ниша)', ports: m.cnt, anchor: anchor.map(r3), floor: 0 });
    return { anchor, ac };
  }
  const MB = {};
  for (const m of Object.values(MAN)) if (m.kind === 'ufh') MB[m.id] = manifoldBody(m);
