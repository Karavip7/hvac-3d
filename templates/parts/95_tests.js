
  // ---- данные для аннотаций ----
  {
    const A = stats.equipmentAnchors;
    A.ufhManifold = MB['К2'] ? MB['К2'].anchor.map(r3) : (Object.values(MB)[0] ? Object.values(MB)[0].anchor.map(r3) : [0, 1, 0]);
    A.ufhPipe = stats.ufhLoops.length ? stats.ufhLoops[0].anchor : [6, PY, 6];
    const fw = stats.fancoils.find((f) => f.type === 'wall'); if (fw) A.fcWall = fw.anchor;
    if (fcNodes.length) A.fcKit = fcNodes[0].center.map(r3);
    if (firstTrap) A.condensateKit = [firstTrap[0], firstTrap[1] - 0.15, firstTrap[2]].map(r3);
    if (FIXS.length) { const F = fixFrame(FIXS[0]); A.fcPipe = fp(F, 0, 0.3, 0.06).map(r3); }
    if (stats.hpLine) stats.pipes.push({ system: 'HP', label: 'Т1/Т2', dn: '2 × Ø40 в изоляции', anchor: stats.hpLine.wall, dir: [0, 1, 0], floor: 0, note: 'трассы ТН → котельная' });
    if (DHWOUT.cold) stats.pipes.push({ system: 'B1', label: 'В1', dn: 'PP-R Ø25', anchor: [DHWOUT.cold[0], 0.2, DHWOUT.cold[1]].map(r3), dir: [0, 1, 0], floor: 0, note: 'ХВС из котельной' });
  }
  stats.ufhTotalM = Math.round(stats.ufhLoops.reduce((s, l) => s + l.lengthM, 0));
  stats.totals = { ufhM: stats.ufhTotalM, heatW: L.rooms.reduce((s, r) => s + (r.load || 0), 0), coolW: L.rooms.reduce((s, r) => s + (r.cool || 0), 0), fancoils: stats.fancoils.length };
  for (const u of stats.ufhLoops) if (u.lengthM > 90) stats.warnings.push(u.id + ' (' + u.roomName + '): ' + u.lengthM + ' м > 90 м');
  stats.plan = {
    manifolds: Object.values(MAN).map((m) => ({ id: m.id, kind: m.kind, ports: m.cnt, wall: (m.along === 'z' ? 'x=' : 'z=') + r3(m.wall), from: r3(m.c0), to: r3(m.c1), room: m.niche && m.niche.room ? m.niche.room.id : null })),
    fancoils: FCP.map((f) => ({ room: f.rid, wall: (f.plane === 'x' ? 'x=' : 'z=') + r3(f.face), c: r3(f.c), cond: f.cond })),
    fixtures: FIXS.map((f) => ({ id: f.id, kind: f.kind, wall: (f.plane === 'x' ? 'x=' : 'z=') + r3(f.face), c: r3(f.c) })),
    risers: RISERS.map((q) => [r3(q[0]), r3(q[1]), q[2]]),
    boiler: { Lu: r3(BLu), D: r3(BD), hpWall: BF.hp.sd, groupWall: BF.g.sd, groups: GROUPS.map((g) => g.kind) },
  };

  // ---- проверка «висящих концов» трасс ----
  {
    const segD = (p, a, c) => { const ab = sub(c, a); const L2 = dot(ab, ab); let t = L2 > 1e-12 ? dot(sub(p, a), ab) / L2 : 0; t = Math.max(0, Math.min(1, t)); return len(sub(p, add(a, mul(ab, t)))); };
    const boxD = (p, bx) => { const F = bx.F || WF; const q = sub(p, fp(F, bx.c[0], bx.c[1], bx.c[2])); const l = [dot(q, F.ax), dot(q, F.ay), dot(q, F.az)]; let dd = 0; for (let i = 0; i < 3; i++) { const e = Math.max(0, Math.abs(l[i]) - bx.h[i]); dd += e * e; } return Math.sqrt(dd); };
    const dangling = [];
    for (const pp of REG.pipes) {
      const P = pp.pts; if (P.length < 2) continue;
      for (const e of [P[0], P[P.length - 1]]) {
        let ok = false; const tol = pp.r + 0.03;
        for (const q of REG.pipes) { if (q === pp) continue; for (let i = 0; i < q.pts.length - 1 && !ok; i++) if (segD(e, q.pts[i], q.pts[i + 1]) <= tol + q.r) ok = true; if (ok) break; }
        if (!ok) for (const sg of REG.segs) { if (segD(e, sg[0], sg[1]) <= tol + sg[2] && !(pp.pts.some((x) => x === sg[0]))) { ok = true; break; } }
        if (!ok) for (const bx of REG.boxes) { if (boxD(e, bx) <= tol) { ok = true; break; } }
        if (!ok && e[1] <= SLAB + 0.05) ok = true;
        if (!ok) dangling.push({ mat: pp.mat, layer: pp.layer, end: e.map(r3) });
      }
    }
    stats.dangling = dangling;
    if (dangling.length) stats.warnings.push('Висящих концов трасс: ' + dangling.length);
  }

  // ---- правила трассировки (автотесты; описание — RULES.md) ----
  {
    const rules = { ceilingPipes: 0, overOpenings: 0, manifoldFlush: 0, manifoldInDoorway: 0, manifoldOnShaft: 0, boilerHigh: 0, dangling: 0, serviceZone: 0, throughFurniture: 0, loopsOver90: 0 };
    const viol = [];
    const inBR = (p) => p[0] > BR[0] - 0.05 && p[0] < BR[2] + 0.05 && p[2] > BR[1] - 0.05 && p[2] < BR[3] + 0.05;
    const nearFC = (p) => p[1] <= 2.55 && fcNodes.some((n) => Math.hypot(p[0] - n.rise[0], p[2] - n.rise[2]) < 0.75);
    const cxH = (L.bbox.x0 + L.bbox.x1) / 2, czH = (L.bbox.z0 + L.bbox.z1) / 2;
    const OB = L.openings.map((op) => {
      let d0, d1;
      if (op.wall === 'ext') { const e = extInner(op); d0 = Math.min(op.line, e.face) - 0.3; d1 = Math.max(op.line, e.face) + 0.3; }
      else { d0 = op.line - 0.3; d1 = op.line + 0.3; }
      return { op, d0, d1, a0: op.from - 0.15, a1: op.to + 0.15, y0: Math.max(op.sill - 0.1, 0.02), y1: op.top + 0.25 };
    });
    void cxH; void czH;
    const hitOB = (p) => OB.find((o) => { const dd = o.op.axis === 'z' ? p[0] : p[2], aa = o.op.axis === 'z' ? p[2] : p[0]; return dd > o.d0 && dd < o.d1 && aa > o.a0 && aa < o.a1 && p[1] > o.y0 && p[1] < o.y1; });
    const inBox = (p, bx, pad) => p[0] > bx.min[0] - pad && p[0] < bx.max[0] + pad && p[1] > bx.min[1] - pad && p[1] < bx.max[1] + pad && p[2] > bx.min[2] - pad && p[2] < bx.max[2] + pad;
    const FOWN = {}; for (const f of FIXS) FOWN[f.id] = f;
    const furnOwn = (pp, fu) => { if (!pp.own) return false; if (pp.own === fu.id) return true; const f = FOWN[pp.own]; return !!(f && fu.id === 'counter:' + f.room && f.kind === 'kitchen'); };
    const svcSkip = new Set(['hose', 'fcBare', 'condBase', 'trap', 'hpLine', 'drain']);
    for (const pp of REG.pipes) {
      const P = pp.pts;
      for (let i = 0; i < P.length - 1; i++) {
        const a = P[i], c = P[i + 1]; const n = Math.max(1, Math.ceil(len(sub(c, a)) / 0.03));
        for (let k = 0; k <= n; k++) {
          const p = add(a, mul(sub(c, a), k / n));
          if (p[1] > 2.5 && !inBR(p) && !nearFC(p)) { rules.ceilingPipes++; if (viol.length < 60) viol.push({ rule: 'ceiling', mat: pp.mat, p: p.map(r3) }); }
          if (p[1] > 2.2 && inBR(p)) { rules.boilerHigh++; if (viol.length < 60) viol.push({ rule: 'boilerHigh', mat: pp.mat, p: p.map(r3) }); }
          const o = hitOB(p); if (o) { rules.overOpenings++; if (viol.length < 60) viol.push({ rule: 'opening', mat: pp.mat, layer: pp.layer, p: p.map(r3), op: o.op.type + '@' + o.op.line + ':' + o.op.from }); }
          if (!svcSkip.has(pp.mat) && p[1] > 0.25) for (const z of SERVICE) if (inBox(p, z, -pp.r)) { rules.serviceZone++; if (viol.length < 60) viol.push({ rule: 'serviceZone', zone: z.id, mat: pp.mat, p: p.map(r3) }); break; }
          if (p[1] > 0.02) for (const fu of FURN) if (!furnOwn(pp, fu) && inBox(p, fu, -0.005)) { rules.throughFurniture++; if (viol.length < 60) viol.push({ rule: 'furniture', f: fu.id, mat: pp.mat, own: pp.own, p: p.map(r3) }); break; }
        }
      }
    }
    for (const z of SERVICE) if (!z.pipesOnly) for (const e of EQBOX) {
      if (z.id === e.id) continue;
      const ov = [0, 1, 2].every((i) => e.min[i] < z.max[i] - 1e-3 && e.max[i] > z.min[i] + 1e-3);
      if (ov) { rules.serviceZone++; viol.push({ rule: 'serviceZoneEq', zone: z.id, eq: e.id }); }
    }
    for (const mr of MANREC) {
      const prot = (mr.front - mr.lining) * mr.n;
      mr.protrusion = r3(prot);
      if (prot > 0.02) { rules.manifoldFlush++; viol.push({ rule: 'flush', id: mr.id, prot }); }
      const ax = mr.along === 'z' ? 'z' : 'x';
      for (const o of OB) {
        if (o.op.axis !== ax || Math.abs(o.op.line - mr.xw) > 0.35) continue;
        if (mr.z1 > o.a0 + 1e-6 && mr.z0 < o.a1 - 1e-6 && mr.y1 > o.y0 && mr.y0 < o.y1) { rules.manifoldInDoorway++; viol.push({ rule: 'doorway', id: mr.id, op: o.op.type + '@' + o.op.line + ':' + o.op.from }); }
      }
      for (const sh of SHAFTS) {
        const [w0, w1, a0, a1] = ax === 'z' ? [sh[0], sh[2], sh[1], sh[3]] : [sh[1], sh[3], sh[0], sh[2]];
        if (mr.z1 > a0 && mr.z0 < a1 && mr.xw >= w0 - 0.01 && mr.xw <= w1 + 0.01) { rules.manifoldOnShaft++; viol.push({ rule: 'shaft', id: mr.id }); }
      }
    }
    rules.dangling = (stats.dangling || []).length;
    rules.loopsOver90 = stats.ufhLoops.filter((u) => u.lengthM > 90).length;
    stats.rules = rules; stats.ruleViolations = viol;
    stats.serviceZones = SERVICE.map((z) => ({ id: z.id, min: z.min.map(r3), max: z.max.map(r3) }));
    stats.furniture = FURN.map((f) => ({ id: f.id, min: f.min.map(r3), max: f.max.map(r3) }));
    stats.manifoldCabinets = MANREC.map((m) => ({ id: m.id, wall: (m.along === 'z' ? 'x=' : 'z=') + r3(m.xw), range: [r3(m.z0), r3(m.z1)], protrusion: m.protrusion }));
    for (const k of Object.keys(rules)) if (rules[k]) stats.warnings.push('Правило ' + k + ': ' + rules[k]);
  }
  stats.routes = ROUTES.length;
  // ---- отладка: пересечения труб одного яруса (только при globalThis.__CLASH) ----
  if (CLASH) {
    const skip = new Set(['hose', 'fcBare', 'condBase', 'trap']);
    const all = REG.pipes.filter((p) => !skip.has(p.mat)).concat(CLASH);
    const segs = []; all.forEach((pp, pi) => { for (let i = 0; i < pp.pts.length - 1; i++) segs.push({ a: pp.pts[i], c: pp.pts[i + 1], r: pp.r, pi }); });
    const cell = 0.3, grid = new Map();
    segs.forEach((s, si) => {
      const x0 = Math.floor((Math.min(s.a[0], s.c[0]) - s.r) / cell), x1 = Math.floor((Math.max(s.a[0], s.c[0]) + s.r) / cell);
      const z0 = Math.floor((Math.min(s.a[2], s.c[2]) - s.r) / cell), z1 = Math.floor((Math.max(s.a[2], s.c[2]) + s.r) / cell);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = x + ',' + z; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(si); }
    });
    function closest(p1, q1, p2, q2) {
      const d1 = sub(q1, p1), d2v = sub(q2, p2), r = sub(p1, p2); const a = dot(d1, d1), e = dot(d2v, d2v), f = dot(d2v, r);
      let s, t; if (a < 1e-12 && e < 1e-12) { s = t = 0; } else if (a < 1e-12) { s = 0; t = clamp(f / e, 0, 1); } else { const c = dot(d1, r); if (e < 1e-12) { t = 0; s = clamp(-c / a, 0, 1); } else { const b = dot(d1, d2v), den = a * e - b * b; s = den > 1e-12 ? clamp((b * f - c * e) / den, 0, 1) : 0; t = (b * s + f) / e; if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); } } }
      const c1 = add(p1, mul(d1, s)), c2 = add(p2, mul(d2v, t)); return { d: len(sub(c1, c2)), c1, c2 };
    }
    const endNear = (pp, p) => { const P = pp.pts; return len(sub(P[0], p)) < 0.07 || len(sub(P[P.length - 1], p)) < 0.07; };
    const seen = new Set(), out = [];
    for (const l of grid.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const A = segs[l[i]], Bs = segs[l[j]]; if (A.pi === Bs.pi) continue;
      const key = Math.min(l[i], l[j]) + ':' + Math.max(l[i], l[j]); if (seen.has(key)) continue; seen.add(key);
      const res = closest(A.a, A.c, Bs.a, Bs.c);
      if (res.d < A.r + Bs.r - 0.002) { const pa = all[A.pi], pb = all[Bs.pi]; if (endNear(pa, res.c1) || endNear(pb, res.c2)) continue; out.push({ a: pa.mat + '/' + pa.layer, b: pb.mat + '/' + pb.layer, p: res.c1.map(r3), d: r3(res.d) }); }
    }
    stats.clash = out;
  }
  // ---- детали узлов: сборка ----
  let kOut = null;
  if (K) { try { kOut = K.build(); } catch (e) { stats.warnings.push('details.build: ' + (e && e.message)); kOut = null; } }
  const nodes = (kOut && kOut.nodes) || [];
  if (kOut) {
    if (kOut.root && !kOut.root.parent) root.add(kOut.root);
    for (const it of (kOut.items || [])) { if (!it || !it.object) continue; if (!it.object.parent) root.add(it.object); items.push(it); }
    for (const pk of (kOut.pickables || [])) pickables.push(pk);
  }
  stats.detailNodes = nodes.map((n) => n.id);
  stats.wallCrossings = crossingLog.length;
  stats.crossings = crossingLog.map((c) => ({ layer: c.layer, p: c.p.map(r3) }));
  function lod(camera) { if (kOut && typeof kOut.lod === 'function') kOut.lod(camera); }
  function setForced(id) { if (kOut && typeof kOut.setForced === 'function') kOut.setForced(id == null ? null : id); }
  function setLodDistance(m) { if (kOut && typeof kOut.setLodDistance === 'function') kOut.setLodDistance(m); }
  function update(t, dt) {
    const tt = (typeof t === 'number' && isFinite(t)) ? t : 0;
    const off = -((tt * 0.45) % 1);
    flowMap.offset.x = off; flowEmi.offset.x = off;
    const d = (typeof dt === 'number' && isFinite(dt)) ? Math.min(dt, 0.1) : 0.016;
    for (const f of fans) f.rotation.x += d * 9;
  }
  return { root, items, pickables, update, stats, nodes, lod, setForced, setLodDistance };
}
