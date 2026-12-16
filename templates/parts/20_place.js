
  // =====================================================================
  // 1. РАЗМЕЩЕНИЕ (генерик): сантехника, радиаторы, полотенцесушители, ниши коллекторов, фанкойлы
  // Подсказки LAYOUT.tech.* (fixtures, sewerRisers, niches) и room.fc.wallHint необязательны.
  // =====================================================================
  const hintSides = (rm, x, z) => {
    let best = null;
    for (const r of rectsOf(rm)) { if (!inRect(r, x, z, 0.3)) continue; for (const s of sidesOf(r)) { const d = Math.abs((s.axis === 'z' ? x : z) - s.line); if (!best || d < best.d) best = { d, s }; } }
    return best && best.s;
  };
  // кадр прибора на стене: plane 'x' — стена вдоль Z (грань x = face), 'z' — вдоль X
  const sideFix = (s, c) => ({ plane: s.axis === 'z' ? 'x' : 'z', face: s.line, n: s.axis === 'z' ? [s.n, 0, 0] : [0, 0, s.n], c });
  const FIXS = [];              // приборы водоразбора: { id, room, kind, plane, face, n, c, yOut, riser }
  const RISERS = [];            // стояки Ø110 [x, z, room]
  const TOWELS = [];            // полотенцесушители { room, plane, face, n, c }
  const COUNTERS = [];          // кухонные столешницы { room, plane, face, n, c, len }
  const fixFrame = (f) => frame(f.plane === 'x' ? [f.face, 0, f.c] : [f.c, 0, f.face], f.n);
  const FOOT = { sink: [0.6, 0.48], kitchen: [0.9, 0.62], shower: [0.9, 0.9], toilet: [0.4, 0.7] };
  function addFurn(id, f, w, dpt, h) {
    const F = fixFrame(f); const ps = [fp(F, -w / 2, 0, 0), fp(F, w / 2, 0, 0), fp(F, -w / 2, 0, dpt), fp(F, w / 2, 0, dpt)];
    FURN.push({ id, room: f.room, min: [Math.min(...ps.map((p) => p[0])), 0.0, Math.min(...ps.map((p) => p[2]))], max: [Math.max(...ps.map((p) => p[0])), h, Math.max(...ps.map((p) => p[2]))] });
  }
  const sideOfFix = (f) => ({ axis: f.plane === 'x' ? 'z' : 'x', line: f.face });
  function useFix(f, w, what) { const s = sideOfFix(f); wallUse(s.axis, s.line, f.c - w / 2 - 0.05, f.c + w / 2 + 0.05, what); }
  const hintFix = (TECH.fixtures || []).filter((h) => h.kind !== 'drain');
  const hintRis = TECH.sewerRisers || [];
  // ---- санузлы и кухни ----
  for (const rm of L.rooms) {
    if (isBoilerRm(rm) || !(isWetRm(rm) || isKitchenRm(rm))) continue;
    const r = mainRect(rm); const sides = sidesOf(r);
    const hints = hintFix.filter((h) => h.room === rm.id);
    const myRis = hintRis.filter((q) => inRect(r, q[0], q[1], 0.1));
    if (hints.length) {
      for (const h of hints) {
        const s = hintSides(rm, h.x, h.z); if (!s) continue;
        const kind = h.kind === 'sink' && isKitchenRm(rm) ? 'kitchen' : h.kind;
        const f = Object.assign({ id: rm.id + ':' + kind + FIXS.length, room: rm.id, kind, yOut: kind === 'shower' ? 1.05 : kind === 'toilet' ? 0.2 : 0.55 }, sideFix(s, s.axis === 'z' ? h.z : h.x));
        FIXS.push(f);
      }
      for (const q of myRis) RISERS.push([q[0], q[1], rm.id]);
    } else if (isKitchenRm(rm)) {
      // столешница вдоль самой длинной глухой внутренней стены (не под окном), мойка — у угла со стояком
      let best = null;
      for (const s of sides) for (const iv of freeIntervals(s, { kinds: ['int'], opPad: 0.15, block: WALLUSE })) { const l = iv[1] - iv[0]; if (l >= 1.4 && (!best || l > best.l)) best = { s, iv, l }; }
      if (best) {
        const len0 = Math.min(2.4, best.l - 0.05); const a0 = best.iv[0] + 0.02;
        const f = Object.assign({ id: rm.id + ':kitchen', room: rm.id, kind: 'kitchen', yOut: 0.55 }, sideFix(best.s, a0 + 0.75));
        FIXS.push(f);
        const sF = sideFix(best.s, a0 + 0.13); const Fr = fixFrame(sF); const rp = fp(Fr, 0, 0, 0.13);
        RISERS.push([rp[0], rp[2], rm.id]);
        COUNTERS.push(Object.assign({ room: rm.id, len: len0, c0: a0 }, sideFix(best.s, a0 + len0 / 2)));
      } else stats.warnings.push(rm.name + ': нет глухой стены ≥ 1.4 м под кухонный фронт');
    } else {
      // санузел: угол стояка (две глухие стены), унитаз у стояка, раковина на соседней стене, поддон 900×900 дальше по стене
      const door = sides.flatMap((s) => s.ops.filter((op) => op.type === 'door').map((op) => ({ s, op })));
      const blocks = [];
      for (const { s, op } of door) {
        blocks.push({ axis: s.axis, line: s.line, a0: op.from - 0.1, a1: op.to + 0.1 });
        for (const s2 of sides) if (s2.axis !== s.axis) { const nearA = Math.abs(s2.line - op.from) < 0.95 || Math.abs(s2.line - op.to) < 0.95; if (nearA) { const a0 = s.n > 0 ? s.line : s.line - 0.95, a1 = s.n > 0 ? s.line + 0.95 : s.line; blocks.push({ axis: s2.axis, line: s2.line, a0, a1 }); } }
      }
      const ivs = sides.map((s) => freeIntervals(s, { kinds: ['int', 'ext'], opPad: 0.1, allowHighWindows: 1.3, block: blocks.concat(WALLUSE) }));
      // свободная длина от угла
      const fromCorner = (si, aC) => { for (const [a, b] of ivs[si]) { if (Math.abs(a - aC) < 0.06) return { len: b - a, dir: 1, a }; if (Math.abs(b - aC) < 0.06) return { len: b - a, dir: -1, a: b }; } return null; };
      let best = null;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const A = sides[i], Bs = sides[j]; if (A.axis === Bs.axis) continue;
        const ca = fromCorner(i, Bs.line), cb = fromCorner(j, A.line); if (!ca || !cb) continue;
        if (ca.len < 1.0 || cb.len < 0.95) continue;
        const sc = Math.min(ca.len, cb.len) + ca.len * 0.3 + (A.cuts.some((c) => c.k === 'int') ? 0.3 : 0);
        if (!best || sc > best.sc) best = { sc, i, j, ca, cb, A, Bs };
      }
      if (!best) { stats.warnings.push(rm.name + ': не найден угол с двумя глухими стенами для стояка'); continue; }
      const { A, Bs, ca, cb } = best;
      const cornerA = Bs.line, cornerB = A.line;
      const along = (c, dir, d) => c + dir * d;
      // стояк — в углу (0.13 от обеих стен)
      const rx = A.axis === 'z' ? A.line + A.n * 0.13 : along(cornerA, ca.dir, 0.13), rz = A.axis === 'z' ? along(cornerA, ca.dir, 0.13) : A.line + A.n * 0.13;
      RISERS.push([rx, rz, rm.id]);
      const ft = Object.assign({ id: rm.id + ':toilet', room: rm.id, kind: 'toilet', yOut: 0.2 }, sideFix(A, along(cornerA, ca.dir, 0.75)));
      FIXS.push(ft); useFix(ft, 0.4, 'toilet');
      const fs = Object.assign({ id: rm.id + ':sink', room: rm.id, kind: 'sink', yOut: 0.55 }, sideFix(Bs, along(cornerB, cb.dir, 0.3 + 0.3)));
      FIXS.push(fs); useFix(fs, 0.6, 'sink');
      // поддон: по стене A за унитазом, иначе по стене B за раковиной, иначе в любом свободном углу
      let sh = null;
      if (ca.len >= 0.95 + 0.15 + 0.9) sh = Object.assign({}, sideFix(A, along(cornerA, ca.dir, ca.len - 0.47)));
      else if (cb.len >= 0.9 + 0.15 + 0.9) sh = Object.assign({}, sideFix(Bs, along(cornerB, cb.dir, cb.len - 0.47)));
      else for (let si = 0; si < 4 && !sh; si++) for (const [a, b] of freeIntervals(sides[si], { kinds: ['int', 'ext'], opPad: 0.1, allowHighWindows: 1.3, block: blocks.concat(WALLUSE) })) if (b - a >= 0.92 && !sh) sh = sideFix(sides[si], a + 0.46);
      if (sh) { const f = Object.assign({ id: rm.id + ':shower', room: rm.id, kind: 'shower', yOut: 1.05 }, sh); FIXS.push(f); useFix(f, 0.9, 'shower'); }
    }
  }
  // мебель для автотеста и запрет на стены
  for (const f of FIXS) {
    const fw = FOOT[f.kind] || [0.6, 0.5];
    if (f.kind === 'kitchen') {
      const ct = COUNTERS.find((q) => q.room === f.room);
      if (!ct) COUNTERS.push(Object.assign({ room: f.room, len: 1.6, c0: f.c - 0.8 }, f, { c: f.c }));
    } else if (f.kind === 'shower') addFurn(f.id, f, 0.9, 0.9, 0.12);
    else if (f.kind === 'toilet') addFurn(f.id, f, 0.4, 0.7, 0.8);
    else addFurn(f.id, f, 0.6, 0.48, 0.9);
    if (!WALLUSE.some((u) => u.what === f.id)) useFix(f, fw[0], f.id);
  }
  for (const ct of COUNTERS) { const f = Object.assign({}, ct); addFurn('counter:' + ct.room, f, ct.len, 0.62, 0.92); useFix(f, ct.len, 'counter'); }
  // стояк к каждому прибору: ближайший в том же помещении
  for (const f of FIXS) {
    const own = RISERS.filter((q) => q[2] === f.room); if (!own.length) continue;
    const F = fixFrame(f); const b = fp(F, 0, 0, 0.15);
    f.riser = own.slice().sort((p, q) => d2([p[0], p[1]], [b[0], b[2]]) - d2([q[0], q[1]], [b[0], b[2]]))[0];
  }
  // ---- полотенцесушители: глухая стена санузла, свободная от приборов, ближе к входу ----
  for (const rm of L.rooms) {
    if (!rm.towel) continue;
    const r = mainRect(rm); const sides = sidesOf(r); let best = null;
    const door = sides.flatMap((s) => s.ops.filter((op) => op.type === 'door'));
    for (const s of sides) for (const [a, b] of freeIntervals(s, { kinds: ['int'], opPad: 0.25, block: WALLUSE })) {
      if (b - a < 0.75) continue; const c = (a + b) / 2;
      const p = s.axis === 'z' ? [s.line, c] : [c, s.line];
      const dd = door.length ? Math.min(...door.map((op) => Math.abs(c - (op.from + op.to) / 2) + Math.abs(s.line - op.line))) : 0;
      const sc = (b - a) - dd * 0.2; if (!best || sc > best.sc) best = { sc, s, c, p };
    }
    if (!best) { for (const s of sides) for (const [a, b] of freeIntervals(s, { kinds: ['int', 'ext'], opPad: 0.2, allowHighWindows: 1.2, block: WALLUSE })) if (!best && b - a >= 0.7) best = { s, c: (a + b) / 2 }; }
    if (!best) { stats.warnings.push(rm.name + ': нет места под полотенцесушитель'); continue; }
    const t = Object.assign({ room: rm.id }, sideFix(best.s, best.c)); TOWELS.push(t); useFix(t, 0.6, 'towel');
  }
  // ---- радиаторы: под окнами (по убыванию ширины окна) ----
  const RADP = [];
  const radSizesAll = (EQ.radiator && EQ.radiator.sizes) || [];
  for (const rm of L.rooms) {
    if (!rm.rad || !rm.rad.count) continue;
    const r = mainRect(rm);
    const wins = L.openings.filter((op) => op.wall === 'ext' && op.type === 'window' && op.sill >= 0.4).filter((op) => {
      const e = extInner(op); const m = (op.from + op.to) / 2; const p = op.axis === 'z' ? [e.face + e.n * 0.1, m] : [m, e.face + e.n * 0.1];
      return (op.room ? op.room === rm.id : true) && rectsOf(rm).some((q) => inRect(q, p[0], p[1], 0.05));
    }).sort((a, b) => (b.to - b.from) - (a.to - a.from));
    const sz = radSizesAll.find((s) => s.room === rm.id);
    for (let i = 0; i < Math.min(rm.rad.count, wins.length); i++) {
      const op = wins[i]; const e = extInner(op);
      const l = sz ? sz.l : Math.round(Math.min(1.4, (op.to - op.from) * 0.7) * 10) * 100;
      const p = { room: rm.id, plane: op.axis === 'z' ? 'x' : 'z', face: e.face, n: e.n, c: (op.from + op.to) / 2, kind: 'rad', size: Object.assign({ type: '22', h: 500, l, watts: 400, nominal: 1000 }, sz || {}) };
      RADP.push(p); wallUse(op.axis, e.face, p.c - l / 2000 - 0.1, p.c + l / 2000 + 0.1, 'rad');
    }
    if (wins.length < rm.rad.count) stats.warnings.push(rm.name + ': окон меньше, чем радиаторов (' + wins.length + ' < ' + rm.rad.count + ')');
  }
  for (const t of TOWELS) RADP.push({ room: t.room, plane: t.plane, face: t.face, n: t.plane === 'x' ? t.n[0] : t.n[2], c: t.c, kind: 'towel' });

  // ---- коллекторы: ТП — кластеры помещений (≤ 10…12 выходов), КР и КФ — парами с ними в нишах ----
  const UFHR = L.rooms.filter((rm) => rm.ufh && !isBoilerRm(rm));
  const stepOf = (rm) => (rm.ufh && rm.ufh.step) || (isWetRm(rm) ? 0.1 : 0.15);
  const DFC = new Map();
  const dfRoom = (rm) => { const q = ROOMI(rm); if (!DFC.has(q)) DFC.set(q, distField(roomCells(q))); return DFC.get(q); };
  const DF_BR = BRm ? dfRoom(BRm) : null;
  const zoneEst = (rm) => { const r = mainRect(rm); return Math.max(0.5, (r[2] - r[0] - 0.4) * (r[3] - r[1] - 0.4)); };
  const loopsEst = (rm, trunk) => Math.max((rm.ufh && rm.ufh.loops) || 1, Math.ceil((zoneEst(rm) / stepOf(rm) + 2 * (trunk || 9) + 3) / 84));
  const ctrRoom = (rm) => ctrOf(mainRect(rm));
  let clusters = [];
  {
    const tot = UFHR.reduce((s, rm) => s + loopsEst(rm), 0);
    const k = Math.max(1, Math.min(UFHR.length, Math.ceil(tot / 11)));
    let C = [ctrRoom(UFHR[0])];
    while (C.length < k) { let far = null, fd = -1; for (const rm of UFHR) { const p = ctrRoom(rm); const d = Math.min(...C.map((q) => d2(p, q))); if (d > fd) { fd = d; far = p; } } C.push(far); }
    let asg = [];
    for (let it = 0; it < 12; it++) {
      asg = UFHR.map((rm) => { const p = ctrRoom(rm); let bi = 0; C.forEach((q, i) => { if (d2(p, q) < d2(p, C[bi])) bi = i; }); return bi; });
      C = C.map((q, i) => { const ms = UFHR.filter((rm, j) => asg[j] === i); if (!ms.length) return q; let w = 0, x = 0, z = 0; for (const rm of ms) { const e = loopsEst(rm); const p = ctrRoom(rm); w += e; x += p[0] * e; z += p[1] * e; } return [x / w, z / w]; });
    }
    clusters = C.map((c, i) => ({ c, rooms: UFHR.filter((rm, j) => asg[j] === i) })).filter((q) => q.rooms.length);
    clusters.sort((a, b) => a.c[0] - b.c[0] || a.c[1] - b.c[1]);
  }
  const MANS = [];   // { id, kind:'ufh'|'rad'|'fc', rooms, cnt, pitch, niche }
  clusters.forEach((cl, i) => MANS.push({ id: 'К' + (i + 1), kind: 'ufh', rooms: cl.rooms, c: cl.c, cnt: cl.rooms.reduce((s, rm) => s + loopsEst(rm), 0), pitch: 0.07 }));
  const fcRooms = L.rooms.filter((rm) => rm.fc && !isBoilerRm(rm));
  const radRooms = L.rooms.filter((rm) => RADP.some((p) => p.room === rm.id));
  const cOf = (rs) => { let x = 0, z = 0; for (const rm of rs) { const p = ctrRoom(rm); x += p[0]; z += p[1]; } return [x / rs.length, z / rs.length]; };
  if (RADP.length) MANS.push({ id: 'КР', kind: 'rad', rooms: radRooms, c: cOf(radRooms), cnt: RADP.length, pitch: 0.07 });
  if (fcRooms.length) MANS.push({ id: 'КФ', kind: 'fc', rooms: fcRooms, c: cOf(fcRooms), cnt: fcRooms.length, pitch: 0.13 });
  const cabLen = (m) => (m.cnt - 1) * m.pitch + 0.2 + 0.02 + (m.kind === 'ufh' ? 0.14 : m.kind === 'fc' ? 0.15 : 0.11);
  // ниши: пары (ТП_i + КР/КФ), лишние — отдельно
  const NICHES = MANS.filter((m) => m.kind === 'ufh').map((m) => ({ mans: [m], c: m.c }));
  for (const m of MANS.filter((q) => q.kind !== 'ufh')) {
    const free = NICHES.filter((n) => n.mans.length < 2).sort((a, b) => d2(a.c, m.c) - d2(b.c, m.c));
    if (free.length) free[0].mans.push(m); else NICHES.push({ mans: [m], c: m.c });
  }
  {
    const circ = L.rooms.filter((rm) => isCircRm(rm) && !isBoilerRm(rm));
    const hostRooms = circ.length ? circ : L.rooms.filter((rm) => !isWetRm(rm) && !isBoilerRm(rm));
    const nicheHints = TECH.niches || [];
    const fcHintWalls = L.rooms.filter((rm) => rm.fc && rm.fc.wallHint).map((rm) => { const mt = /([xz])\s*=\s*(-?[\d.]+)/.exec(rm.fc.wallHint); return mt ? { room: rm.id, axis: mt[1] === 'x' ? 'z' : 'x', line: +mt[2] } : null; }).filter(Boolean);
    const order = NICHES.slice().sort((a, b) => b.mans.reduce((s, m) => s + m.cnt, 0) - a.mans.reduce((s, m) => s + m.cnt, 0));
    while (order.length) {
      const N = order.shift();
      const need = N.mans.reduce((s, m) => s + cabLen(m), 0) + 0.06 * (N.mans.length - 1);
      const hint = nicheHints.find((h) => h.ids && h.ids.includes(N.mans[0].id));
      let best = null;
      for (const rm of hostRooms) for (const r of rectsOf(rm)) for (const s of sidesOf(r)) {
        if (fcHintWalls.some((h) => h.room === rm.id && h.axis === s.axis && Math.abs(h.line - s.line) <= 0.25)) continue;   // стена занята подсказкой фанкойла
        if (hint) { const mt = /([xz])\s*=\s*(-?[\d.]+)/.exec(hint.wall || ''); if (!mt || (mt[1] === 'x') !== (s.axis === 'z') || Math.abs(+mt[2] - (s.line - s.n * 0.1)) > 0.2) continue; }
        for (const [a, b] of freeIntervals(s, { kinds: ['int'], opPad: 0.19, block: WALLUSE })) {
          if (b - a < Math.max(need - 1e-6, hint ? 0 : 1.5)) continue;
          for (let a0 = a; a0 + need <= b + 1e-6; a0 = (a0 + 0.05 + need > b && a0 + need < b - 1e-6) ? b - need : a0 + 0.05) {
            if (hint && hint.from != null && Math.abs(a0 - hint.from) > 0.051) continue;
            const ac = a0 + need / 2; const fpnt = s.axis === 'z' ? [s.line + s.n * 0.35, ac] : [ac, s.line + s.n * 0.35];
            const c = cellOf(fpnt);
            let cost = 0;
            for (const m of N.mans) for (const rr of m.rooms) { const w = m.kind === 'ufh' ? loopsEst(rr) : m.kind === 'rad' ? RADP.filter((p) => p.room === rr.id).length : 1; cost += w * dfRoom(rr)[c]; }
            cost += (DF_BR ? DF_BR[c] : 0) * 1.0 * N.mans.length;
            if (!isFinite(cost)) continue;
            if (!best || cost < best.cost) best = { cost, s, a0, rm };
          }
        }
      }
      if (!best && N.mans.length > 1) {        // пара не помещается — разносим по отдельным нишам
        const N2 = { mans: [N.mans.pop()], c: N.c }; NICHES.push(N2); order.unshift(N, N2); continue;
      }
      if (!best) { stats.warnings.push('Нет простенка ≥ 1.5 м под нишу коллекторов ' + N.mans.map((m) => m.id).join('+')); continue; }
      N.side = best.s; N.a0 = best.a0; N.room = best.rm; N.need = need;
      wallUse(best.s.axis, best.s.line, best.a0 - 0.3, best.a0 + need + 0.3, 'niche');
    }
  }
  // ---- фанкойлы: внутренняя глухая стена (подсказка wallHint), ближайшая к КФ ----
  const KFm = MANS.find((m) => m.kind === 'fc');
  const fcModelsAll = (EQ.fcWall && EQ.fcWall.models) || {};
  const FCP = [];
  if (KFm) {
    const Nk = NICHES.find((n) => n.mans.includes(KFm));
    const kfPt = Nk && Nk.side ? (Nk.side.axis === 'z' ? [Nk.side.line + Nk.side.n * 0.2, Nk.a0 + Nk.need / 2] : [Nk.a0 + Nk.need / 2, Nk.side.line + Nk.side.n * 0.2]) : ctrOf(BRW);
    const DFK = distField([cellOf(kfPt)]);
    for (const rm of fcRooms) {
      const mname = (rm.fc && rm.fc.model) || Object.keys(fcModelsAll)[0] || 'FP-2PGD';
      const md = Object.assign({ w: 0.85, h: 0.265, d: 0.21, coolW: 3500, heatW: 5400, air: 750 }, fcModelsAll[mname] || {});
      const aT = md.w / 2 + 0.12;
      const mt = rm.fc && rm.fc.wallHint ? /([xz])\s*=\s*(-?[\d.]+)/.exec(rm.fc.wallHint) : null;
      let best = null;
      for (const pass of [0, 1]) {
        for (const r of rectsOf(rm)) for (const s of sidesOf(r)) {
          if (pass === 0 && mt && ((mt[1] === 'x') !== (s.axis === 'z') || Math.abs(+mt[2] - s.line) > 0.25)) continue;
          for (const [a, b] of freeIntervals(s, { kinds: pass === 0 ? ['int'] : ['int', 'ext'], opPad: 0.3, block: WALLUSE })) {
            const need = md.w + 0.12 + 0.3; if (b - a < need) continue;
            const nv = s.axis === 'z' ? [s.n, 0, 0] : [0, 0, s.n]; const aR = nrm(cross(UP, nv)); const sg = s.axis === 'z' ? aR[2] : aR[0];   // знак «вправо» вдоль стены
            const lo = a + (sg > 0 ? md.w / 2 + 0.05 : aT + 0.1), hi = b - (sg > 0 ? aT + 0.1 : md.w / 2 + 0.05);
            if (hi < lo) continue;
            const cMid = clamp((a + b) / 2, lo, hi);
            for (const c of [cMid, lo, hi]) {
              const ra = c + sg * aT; const rp = s.axis === 'z' ? [s.line + s.n * 0.3, ra] : [ra, s.line + s.n * 0.3];
              const dk = DFK[cellOf(rp)]; if (!isFinite(dk)) continue;
              const cost = dk + Math.abs(c - (a + b) / 2) * 0.6 + (s.cuts.some((q) => q.k === 'ext') ? 3 : 0);
              if (!best || cost < best.cost) best = { cost, s, c, sg };
            }
          }
        }
        if (best) break;
      }
      if (!best) { stats.warnings.push(rm.name + ': нет глухой стены под фанкойл'); continue; }
      const s = best.s;
      FCP.push({ rid: rm.id, plane: s.axis === 'z' ? 'x' : 'z', face: s.line, n: s.n, c: best.c, model: mname, md });
      wallUse(s.axis, s.line, Math.min(best.c - md.w / 2, best.c + best.sg * aT) - 0.1, Math.max(best.c + md.w / 2, best.c + best.sg * aT) + 0.1, 'fc');
    }
  }
