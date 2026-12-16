
  // =====================================================================
  // 4. МАГИСТРАЛИ: выходы групп → пол (ярус A) → подъём в нишу к торцу гребёнки (A*, парой)
  // =====================================================================
  const RMR = 0.02;
  const ortho = (A, Bp, alongX) => (Math.abs(A[0] - Bp[0]) < 1e-4 || Math.abs(A[1] - Bp[1]) < 1e-4) ? [] : [alongX ? [Bp[0], A[1]] : [A[0], Bp[1]]];
  // пара труб по общей оси: Sa/Sb → Ta/Tb (точки в плане); возвращает [Pa, Pb]
  function pairRoute(Sa, Sb, Ta, Tb, tier, half, o) {
    const Sm = [(Sa[0] + Sb[0]) / 2, (Sa[1] + Sb[1]) / 2], Tm = [(Ta[0] + Tb[0]) / 2, (Ta[1] + Tb[1]) / 2];
    const C = route2(Sm, Tm, tier, Object.assign({ half: half + 0.045 }, o));
    if (C.length < 2) return [dedupe2([Sa, ...ortho(Sa, Ta, true), Ta]), dedupe2([Sb, ...ortho(Sb, Tb, true), Tb])];
    const oa = offset2D(C, half), ob = offset2D(C, -half);
    let A = oa, Bq = ob;
    if (d2(ob[0], Sa) + d2(oa[0], Sb) < d2(oa[0], Sa) + d2(ob[0], Sb)) { A = ob; Bq = oa; }
    const fix = (Q, S, T) => {
      const q = Q.map((p) => p.slice()); const n = q.length;
      const ax0 = Math.abs(q[0][1] - q[1][1]) < 1e-6, axN = Math.abs(q[n - 1][1] - q[n - 2][1]) < 1e-6;
      const head = [S, ...ortho(S, q[0], !ax0)], tail = [...ortho(q[n - 1], T, axN), T];
      return dedupe2([...head, ...q, ...tail]);
    };
    // для «хвостов» Ta/Tb — какая из линий ближе
    let pA = fix(A, Sa, Ta), pB = fix(Bq, Sb, Tb);
    if (d2(A[A.length - 1], Tb) + d2(Bq[Bq.length - 1], Ta) < d2(A[A.length - 1], Ta) + d2(Bq[Bq.length - 1], Tb)) { pA = fix(A, Sa, Tb).slice(0, -1).concat([Ta]); pB = fix(Bq, Sb, Ta).slice(0, -1).concat([Tb]); }
    return [pA, pB];
  }
  const riseOf = (m) => { const ex = m.kind === 'ufh' ? 0.14 : m.kind === 'fc' ? 0.15 : 0.11; return { s: xz(m, m.bar - m.n * 0.01, m.aB + ex - 0.03), r: xz(m, m.bar + m.n * 0.045, m.aB + 0.035) }; };
  const PM = (col) => ({ layer: 'pipes', bend: 0.05, det: { color: col, sleeves: true } });
  const COL_INS = { fcSup: 0x0ca678, fcRet: 0x087f5b };
  const INS_MM = 0.013;                                  // изоляция труб холода 13 мм
  const ins = (dmm) => dmm / 2000 + INS_MM;
  // порядок: сначала дальние коллекторы
  for (const go of GOUT.slice().sort((a, b) => d2(b.s, riseOf(b.m).s) - d2(a.s, riseOf(a.m).s))) {
    const m = go.m, R = riseOf(m), isFC = m.kind === 'fc';
    const r = isFC ? 0.016 + INS_MM : RMR, y = go.y;
    const [Ps, Pr] = pairRoute(go.s, go.r, R.s, R.r, 'A', isFC ? 0.05 : 0.04, { occ: 50, name: 'магистраль ' + m.id });
    const aS = alongOf(m, R.s), aR = alongOf(m, R.r);
    const sup = [...Ps.map((p) => [p[0], y, p[1]]), [R.s[0], m.YS, R.s[1]], p3(m, m.bar, m.YS, m.aB + 0.005)];
    const ret = [p3(m, m.bar, m.YR, m.aB + 0.005), [R.r[0], m.YR, R.r[1]], ...Pr.slice().reverse().map((p) => [p[0], y, p[1]])];
    void aS; void aR;
    if (isFC) {
      pipe('fcSup', sup, r, { layer: 'pipesFC', pick: 'fcPipe', arrowsUp: true, bend: r * 2.2, det: { color: COL_INS.fcSup, clampN: null } });
      pipe('fcRet', ret, r, { layer: 'pipesFC', pick: 'fcPipe', arrowsUp: true, bend: r * 2.2, det: { color: COL_INS.fcRet, clampN: null } });
    } else {
      pipe('supply', sup, r, PM(0xc92a2a)); pipe('ret', ret, r, PM(0x1864ab));
    }
    const k = Math.max(1, Math.floor(Ps.length / 2)); const mid = Ps[k], mid0 = Ps[k - 1];
    stats.pipes.push({ system: isFC ? 'X1' : 'T1', label: isFC ? 'Х1/Х2' : (m.kind === 'rad' ? 'Т1Р/Т2Р' : 'Т1/Т2'), dn: isFC ? 'Ø32 в изоляции 13 мм' : 'PE-Xa 32×4,4',
      anchor: [(mid[0] + mid0[0]) / 2, y, (mid[1] + mid0[1]) / 2].map(r3), dir: nrm([mid[0] - mid0[0], 0, mid[1] - mid0[1]]), floor: 0, note: 'котельная → ' + m.id + ' (в полу)' });
  }

  // =====================================================================
  // 5. ФАНКОЙЛЫ — настенные; лучи от КФ в полу (ярус A, изоляция 13 мм), подъём вертикально у стены справа от блока
  // =====================================================================
  const FCY = 2.25, RAY_HALF = 0.04, Y_INS_END = 1.55, R_BARE = 0.01;
  stats.radiators = []; stats.towelRails = []; stats.radLoops = [];
  function fcFrame(f) {
    const nv = f.plane === 'x' ? [f.n, 0, 0] : [0, 0, f.n];
    const aR = nrm(cross(UP, nv));
    const o = f.plane === 'x' ? [f.face, 0, f.c] : [f.c, 0, f.face];
    const P = (a, y, off) => [o[0] + aR[0] * a + nv[0] * off, y, o[2] + aR[2] * a + nv[2] * off];
    return { nv, aR, o, P, F: (a, y, off) => ({ o: P(a, y, off), ax: aR, ay: UP, az: nv }) };
  }
  function fcBody(f, md, fr, OFF_S, OFF_R) {
    const pk = 'fcWall', lay = 'fancoils';
    const w = md.w, h = md.h, d = md.d;
    const body = B(lay, 0, pk, 'cassette'), gr = B(lay, 0, pk, 'graphite'), cs = B(lay, 0, pk, 'casing');
    { const geo = new RoundedBoxGeometry(w, h, d - 0.025, 3, Math.min(0.03, h * 0.12)); const F = fr.F(0, FCY + h / 2, (d - 0.025) / 2 + 0.004);
      const mm = new THREE.Matrix4().makeBasis(new THREE.Vector3(...F.ax), new THREE.Vector3(...F.ay), new THREE.Vector3(...F.az)); mm.setPosition(F.o[0], F.o[1], F.o[2]);
      geo.applyMatrix4(mm); addGeom(body, geo); }
    { const tilt = 0.087, ay = nrm(add(mul(UP, Math.cos(tilt)), mul(fr.nv, -Math.sin(tilt)))), az = nrm(cross(fr.aR, ay));
      const F = { o: fr.P(0, FCY + h * 0.58, d - 0.016), ax: fr.aR, ay, az };
      box(body, F, 0, 0, 0, w - 0.012, h * 0.74, 0.014);
      box(gr, F, w * 0.3, -h * 0.25, 0.0075, 0.075, 0.02, 0.002);
      sphere(B(lay, 0, pk, 'ledG'), fp(F, w * 0.36, -h * 0.25, 0.009), 0.0035, 6, 4);
      box(cs, F, 0, -h * 0.36, 0.0075, w - 0.06, 0.004, 0.002); }
    for (const s of [-1, 1]) box(cs, fr.F(s * (w / 2 - 0.006), FCY + h / 2, d / 2), 0, 0, 0, 0.012, h - 0.01, d - 0.012);
    box(gr, fr.F(0, FCY + 0.004, d * 0.62), 0, 0, 0, w * 0.84, 0.008, d * 0.48);
    for (let k = 0; k < 4; k++) { const ang = 0.55, ay = nrm(add(mul(UP, Math.cos(ang)), mul(fr.nv, Math.sin(ang)))), az = nrm(cross(fr.aR, ay)); box(B(lay, 0, pk, 'whitePl'), { o: fr.P(0, FCY + 0.006, d * 0.44 + k * 0.032), ax: fr.aR, ay, az }, 0, 0, 0, w * 0.82, 0.026, 0.003); }
    for (let k = 0; k < 9; k++) box(gr, fr.F(0, FCY + h + 0.0005, 0.03 + k * (d - 0.07) / 8), 0, 0, 0, w * 0.86, 0.002, 0.006);
    box(B(lay, 0, pk, 'steel'), fr.F(0, FCY + h * 0.55, 0.002), 0, 0, 0, w * 0.9, h * 0.7, 0.004);
    const br = B(lay, 0, pk, 'brass');
    const pS = fr.P(w / 2, FCY + 0.07, OFF_S), pR = fr.P(w / 2, FCY + 0.15, OFF_R);
    cyl(br, fr.P(w / 2 - 0.01, FCY + 0.07, OFF_S), add(pS, mul(fr.aR, 0.025)), 0.009, 12);
    cyl(br, fr.P(w / 2 - 0.01, FCY + 0.15, OFF_R), add(pR, mul(fr.aR, 0.025)), 0.009, 12);
    return { tipS: add(pS, mul(fr.aR, 0.025)), tipR: add(pR, mul(fr.aR, 0.025)) };
  }
  const FU = {}; const fcNodes = []; stats.fcLoops = [];
  let firstTrap = null;
  const plen = (Pp) => { let L0 = 0; for (let k = 1; k < Pp.length; k++) L0 += len(sub(Pp[k], Pp[k - 1])); return L0; };
  const condInlets = [];
  const KF = MAN['КФ'];
  if (KF) {
    const DFK2 = distField([cellOf(xz(KF, KF.wall + KF.n * 0.3, (KF.aA + KF.aB) / 2))]);
    // порты — по положению фанкойла вдоль гребёнки
    const ord = FCP.map((f) => { const fr = fcFrame(f); const p = fr.P(f.md.w / 2 + 0.12, 0, 0.1); return { f, a: alongOf(KF, [p[0], p[2]]) }; }).sort((p, q) => p.a - q.a);
    ord.forEach((q, i) => { q.f.port = i; });
    const ins20 = ins(20);
    FCP.slice().sort((a, b) => a.port - b.port).forEach((f, i) => {
      const rm = roomById(f.rid); const id = 'ФК-' + (i + 1); const md = f.md;
      const fr = fcFrame(f); const w = md.w, h = md.h, d = md.d; const aT = w / 2 + 0.12;
      const dmm = (md.coolW || 3500) > 4500 ? 25 : 20; const rOut = ins(dmm);
      const port = KF.ports[f.port];
      const OFFC = 0.09;
      const R0 = fr.P(aT, 0, OFFC);
      const apA = fr.P(aT + 0.4, 0, OFFC), apB = fr.P(aT - 0.45, 0, OFFC);
      const pick = (p) => { const c = cellOf([p[0], p[2]]); return RIX[c] === ROOMI(rm) ? DFK2[c] : Infinity; };
      const Ap = pick(apA) <= pick(apB) ? apA : apB;
      const S0 = xz(KF, KF.bar + KF.n * 0.02, port), S1 = xz(KF, KF.wall + KF.n * 0.3, port);
      const mid = route2(S1, [Ap[0], Ap[2]], 'A', { half: 0.08, occ: 50, name: 'луч ' + id });
      const C = dedupe2([S0, ...mid, [R0[0], R0[2]]]);
      const oA = offset2D(C, RAY_HALF), oB = offset2D(C, -RAY_HALF);
      const S2 = alongOf(KF, oA[0]) < alongOf(KF, oB[0]) ? oA : oB, R2 = S2 === oA ? oB : oA;
      const wallOff = (q) => (f.plane === 'x' ? Math.abs(q[0] - f.face) : Math.abs(q[1] - f.face));
      const OFF_S = wallOff(S2[S2.length - 1]), OFF_R = wallOff(R2[R2.length - 1]);
      const tips = fcBody(f, md, fr, OFF_S, OFF_R);
      stats.fancoils.push({ id, room: f.rid, roomName: rm.name, type: 'wall', model: f.model, coolW: rm.cool || 0, heatW: rm.load || 0,
        capCoolW: md.coolW, capHeatW: md.heatW, airflow: md.air, anchor: fr.P(0, FCY + h + 0.12, d / 2).map(r3) });
      const yFA = SLAB + rOut + 0.001;
      let rayLen = 0;
      for (const [mat, P2, yBar] of [['fcSup', S2, KF.YS], ['fcRet', R2, KF.YR]]) {
        const a0 = alongOf(KF, P2[0]);
        const head = mat === 'fcSup'
          ? [p3(KF, KF.bar, yBar - 0.018, a0), p3(KF, KF.bar, yBar - 0.06, a0), p3(KF, KF.bar + KF.n * 0.045, yBar - 0.085, a0), p3(KF, KF.bar + KF.n * 0.045, yFA, a0)]
          : [p3(KF, KF.bar, yBar - 0.018, a0), p3(KF, KF.bar, yFA, a0)];
        const body = P2.slice(1).map((q) => [q[0], yFA, q[1]]);
        const e = body[body.length - 1];
        const pts = [...head, ...body, [e[0], Y_INS_END, e[2]]];
        pipe(mat, pts, rOut, { layer: 'pipesFC', pick: 'fcPipe', arrowsUp: true, bend: rOut * 2.2, det: { color: COL_INS[mat], clampN: null } });
        KA('insulationEnd', { layer: 'pipesFC', node: id, pos: [e[0], Y_INS_END, e[2]], dir: [0, 1, 0], d: 2 * rOut, color: COL_INS[mat] });
        rayLen = Math.max(rayLen, plen(pts));
      }
      stats.fcLoops.push({ id: 'КФ.' + (f.port + 1), fc: id, room: f.rid, roomName: rm.name, port: f.port + 1, lengthM: Math.round(rayLen * 10) / 10, diam: 'PE-Xa ' + dmm + ' в изоляции 13 мм' });
      { const k = Math.max(1, Math.floor(C.length / 2)); const mm = C[k], mm0 = C[k - 1];
        stats.pipes.push({ system: 'X1', label: 'Х1/Х2 · КФ.' + (f.port + 1), dn: 'PE-Xa ' + dmm + ' → ' + id + ' · ' + (Math.round(rayLen * 10) / 10) + ' м', anchor: [(mm[0] + mm0[0]) / 2, FYM, (mm[1] + mm0[1]) / 2].map(r3), dir: nrm([mm[0] - mm0[0], 0, mm[1] - mm0[1]]), floor: 0, note: 'луч в полу' }); }
      // ---- обвязка ----
      const L0 = { layer: 'pipesFC', node: id, floor: 0 };
      const ySE = FCY + 0.07, yRE = FCY + 0.15;
      const sx = (y, off) => fr.P(aT, y, off);
      const bare = B('pipesFC', 0, 'fcKit', 'whitePl');
      const hS0 = add(sx(ySE, OFF_S), mul(fr.aR, -0.03)), hR0 = add(sx(yRE, OFF_R), mul(fr.aR, -0.03));
      tube(bare, [sx(Y_INS_END - 0.02, OFF_S), sx(ySE, OFF_S), hS0], R_BARE, 10, { bend: 0.022, asPipe: 'fcBare' });
      tube(bare, [sx(Y_INS_END - 0.02, OFF_R), sx(yRE, OFF_R), hR0], R_BARE, 10, { bend: 0.022, asPipe: 'fcBare' });
      const up = [0, 1, 0], dB = 2 * R_BARE;
      hoseBase('pipesFC', 0, 'fcKit', hS0, tips.tipS, dB, 0.012, mul(fr.aR, -1), mul(fr.aR, -1));
      hoseBase('pipesFC', 0, 'fcKit', hR0, tips.tipR, dB, 0.012, mul(fr.aR, -1), mul(fr.aR, -1));
      KA('ballValve', Object.assign({}, L0, { pos: sx(1.66, OFF_S), dir: up, d: dB, handle: 'butterfly', handleColor: 'red', up: fr.nv, label: 'Кран шаровой ½″ (подача)' }));
      KA('strainer', Object.assign({}, L0, { pos: sx(1.78, OFF_S), dir: up, d: dB, up: fr.nv, label: 'Фильтр сетчатый ½″' }));
      KA('valve2way', Object.assign({}, L0, { pos: sx(1.93, OFF_S), dir: up, d: dB, actuator: true, up: fr.nv, label: 'Клапан 2-ходовой с термоприводом' }));
      KA('cableGland', Object.assign({}, L0, { pos: add(sx(1.93, OFF_S), mul(fr.nv, 0.05)), dir: fr.nv }));
      KA('union', Object.assign({}, L0, { pos: sx(2.07, OFF_S), dir: up, d: dB, label: 'Американка ½″' }));
      KA('elbow', Object.assign({}, L0, { pos: sx(ySE, OFF_S), dirIn: up, dirOut: mul(fr.aR, -1), d: dB, r: 0.022, color: 0xf1f3f5 }));
      KA('flexHose', Object.assign({}, L0, { from: hS0, to: tips.tipS, d: dB, sag: 0.012, dirFrom: mul(fr.aR, -1), dirTo: mul(fr.aR, -1), label: 'Подводка гибкая (подача)' }));
      KA('ballValve', Object.assign({}, L0, { pos: sx(1.66, OFF_R), dir: up, d: dB, handle: 'butterfly', handleColor: 'blue', up: fr.nv, label: 'Кран шаровой ½″ (обратка)' }));
      KA('balancingValve', Object.assign({}, L0, { pos: sx(1.82, OFF_R), dir: up, d: dB, up: fr.nv, label: 'Балансировочный клапан' }));
      KA('union', Object.assign({}, L0, { pos: sx(2.07, OFF_R), dir: up, d: dB }));
      KA('elbow', Object.assign({}, L0, { pos: sx(yRE, OFF_R), dirIn: up, dirOut: mul(fr.aR, -1), d: dB, r: 0.022, color: 0xf1f3f5 }));
      KA('flexHose', Object.assign({}, L0, { from: hR0, to: tips.tipR, d: dB, sag: 0.012, dirFrom: mul(fr.aR, -1), dirTo: mul(fr.aR, -1), label: 'Подводка гибкая (обратка)' }));
      KA('airVent', Object.assign({}, L0, { pos: fr.P(w / 2 - 0.045, FCY + h + 0.004, d * 0.4), up: UP, label: 'Воздухоотводчик' }));
      // ---- конденсат: поддон (слева) → сифон → вниз по стене → к стояку в том же помещении (≤ 3 м) или в трап у стены ----
      const side = -1, aP = side * (w / 2 - 0.06), offP = d * 0.55, OW = 0.035;
      const pan = fr.P(aP, FCY - 0.004, offP), trap = fr.P(aP, 2.14, offP);
      const LC = { layer: 'condensate', node: id, floor: 0 };
      KA('drainPan', Object.assign({}, LC, { pos: pan, w: 0.07, d: 0.05 }));
      tube(B('condensate', 0, 'condensateKit', 'whitePl'), [fr.P(aP, FCY - 0.012, offP), fr.P(aP, 2.08, offP)], 0.008, 10, { asPipe: 'condBase' });
      KA('trap', Object.assign({}, LC, { pos: trap, up: UP, label: 'Сифон конденсата с сухим затвором' }));
      if (!firstTrap) firstTrap = trap;
      const foot = fr.P(aP, 0, OW); const Y0 = -0.005;
      const kpts = [fr.P(aP, 2.085, offP), fr.P(aP, 2.03, offP), fr.P(aP, 1.98, OW), [foot[0], Y0, foot[2]]];
      const near = RISERS.filter((q) => q[2] === f.rid || roomAt(q[0], q[1], 0.05) === rm).sort((p, q) => d2(p, [foot[0], foot[2]]) - d2(q, [foot[0], foot[2]]))[0];
      if (near && d2(near, [foot[0], foot[2]]) < 3.0) {
        const hit0 = [near[0], near[1]];
        const pth = route2([foot[0], foot[2]], hit0, 'R', { half: 0.03, occ: 30, name: 'конденсат ' + id, room: ROOMI(rm), roomPen: 40 });
        let acc = 0; let prev = pth[0];
        for (let k = 1; k < pth.length - 1; k++) { acc += d2(pth[k], prev); kpts.push([pth[k][0], Y0 - acc * 0.01, pth[k][1]]); prev = pth[k]; }
        const dv = nrm([prev[0] - near[0], 0, prev[1] - near[1]]);
        acc += d2(prev, hit0) - 0.055;
        const hit = [near[0] + dv[0] * 0.055, Y0 - acc * 0.01, near[1] + dv[2] * 0.055];
        kpts.push(hit);
        pipe('cond', kpts, 0.016, { layer: 'condensate', pick: 'condensateKit', arrowsUp: false, bend: 0.035, det: { socket: true, color: 0xae3ec9 } });
        KA('tee', { layer: 'condensate', node: null, pos: [near[0], hit[1], near[1]], dirMain: [0, 1, 0], dirBranch: dv, d: 0.11, dBranch: 0.032, color: 0x8d949b });
        f.cond = 'стояк';
      } else {
        kpts.push([foot[0], SLAB + 0.01, foot[2]]);
        pipe('cond', kpts, 0.016, { layer: 'condensate', pick: 'condensateKit', arrowsUp: false, bend: 0.03, det: { socket: true, color: 0xae3ec9 } });
        condInlets.push([foot[0], foot[2]]); f.cond = 'трап';
      }
      const nc = fr.P(aT - 0.06, 1.95, 0.11);
      const vp = add(add(add(nc, mul(fr.nv, 1.15)), [0, 0.15, 0]), mul(fr.aR, 0.3));
      KN(id, { title: 'Узел обвязки ' + id + ' · ' + rm.name, key: 'fcKit', center: nc.map(r3), view: { pos: vp.map(r3), target: nc.map(r3) }, layer: 'pipesFC' });
      fcNodes.push({ id, center: nc, rise: sx(1.8, (OFF_S + OFF_R) / 2), fr, aT, w, room: f.rid, f });
      FU[f.rid] = { fr, md, aT };
    });
    void ins20;
    for (const q of condInlets) {
      cyl(B('condensate', 0, 'condensateKit', 'graphite'), [q[0], SLAB, q[1]], [q[0], -0.012, q[1]], 0.028, 16);
      cyl(B('condensate', 0, 'condensateKit', 'steel'), [q[0], -0.012, q[1]], [q[0], -0.004, q[1]], 0.04, 16);
    }
    // ---- коллектор КФ ----
    {
      const lay = 'pipesFC', pk = 'fcManifold', m = KF;
      const st = B(lay, 0, pk, 'steel'), br = B(lay, 0, pk, 'brass'), insb = B(lay, 0, pk, 'insul');
      for (const y of [m.YS, m.YR]) {
        cyl(st, p3(m, m.bar, y, m.aA), p3(m, m.bar, y, m.aB), 0.017, 18);
        cyl(insb, p3(m, m.bar, y, m.aA + 0.04), p3(m, m.bar, y, m.aB - 0.04), 0.022, 18);
        cyl(br, p3(m, m.bar, y, m.aA - 0.012), p3(m, m.bar, y, m.aA), 0.019, 6);
      }
      for (const a of [m.aA + 0.02, m.aB - 0.06]) mbox(B(lay, 0, pk, 'graphite'), m, m.wall + m.n * 0.012, (m.YS + m.YR) / 2, a, 0.016, m.YS - m.YR + 0.1, 0.03);
      cabinet(m, lay, pk, m.c0, m.c1, 0.3, 0.66);
      for (const p of m.ports) {
        cyl(B(lay, 0, pk, 'glassFl'), p3(m, m.bar, m.YS + 0.03, p - RAY_HALF), p3(m, m.bar, m.YS + 0.115, p - RAY_HALF), 0.011, 14);
        cyl(B(lay, 0, pk, 'handleRed'), p3(m, m.bar, m.YS + 0.06, p - RAY_HALF), p3(m, m.bar, m.YS + 0.075, p - RAY_HALF), 0.007, 10);
        cyl(B(lay, 0, pk, 'whitePl'), p3(m, m.bar, m.YR + 0.03, p + RAY_HALF), p3(m, m.bar, m.YR + 0.085, p + RAY_HALF), 0.016, 14);
        KA('euroCone', { layer: lay, node: 'КФ', floor: 0, pos: p3(m, m.bar, m.YS - 0.03, p - RAY_HALF), dir: [0, -1, 0], d: 0.02, label: p === m.ports[0] ? 'Евроконус 20 · луч ФК' : undefined });
        KA('euroCone', { layer: lay, node: 'КФ', floor: 0, pos: p3(m, m.bar, m.YR - 0.03, p + RAY_HALF), dir: [0, -1, 0], d: 0.02 });
      }
      const LM = { layer: lay, node: 'КФ', floor: 0 }; const nvm = p3(m, m.n, 0, 0), dA = mul(ALv(m), -1);
      KA('ballValve', Object.assign({}, LM, { pos: p3(m, m.bar, m.YS, m.aB - 0.03), dir: dA, d: 0.034, handle: 'butterfly', handleColor: 'red', up: nvm, label: 'Кран шаровой 1″ (подача Х1)' }));
      KA('ballValve', Object.assign({}, LM, { pos: p3(m, m.bar, m.YR, m.aB - 0.03), dir: dA, d: 0.034, handle: 'butterfly', handleColor: 'blue', up: nvm, label: 'Кран шаровой 1″ (обратка Х2)' }));
      for (const y of [m.YS, m.YR]) { cyl(br, p3(m, m.bar, y, m.aA - 0.008), p3(m, m.bar, y + 0.05, m.aA - 0.008), 0.009, 10); KA('airVent', Object.assign({}, LM, { pos: p3(m, m.bar, y + 0.055, m.aA - 0.008), up: UP, label: y === m.YS ? 'Воздухоотводчик + сливной кран' : undefined })); }
      KA('thermoManometer', Object.assign({}, LM, { pos: add(p3(m, m.bar, m.YS, m.aB - 0.075), mul(nvm, 0.02)), dir: nvm, label: 'Термометр подачи' }));
      const ac = (m.c0 + m.c1) / 2;
      const nc = p3(m, m.bar + m.n * 0.05, (m.YS + m.YR) / 2, ac), vp = add(add(nc, mul(nvm, 1.25)), add([0, 0.35, 0], mul(ALv(m), 0.25)));
      KN('КФ', { title: 'Коллектор фанкойлов КФ (' + m.cnt + ' лучей, ниша в коробе)', key: 'fcManifold', center: nc.map(r3), view: { pos: vp.map(r3), target: nc.map(r3) }, layer: lay });
      stats.manifolds.push({ id: 'КФ', name: 'Коллектор фанкойлов (лучевая система)', ports: m.cnt, anchor: p3(m, m.wall + m.n * 0.15, 1.04, ac).map(r3), floor: 0 });
      stats.equipmentAnchors.fcManifold = p3(m, m.wall + m.n * 0.15, 1.06, ac).map(r3);
    }
  }
