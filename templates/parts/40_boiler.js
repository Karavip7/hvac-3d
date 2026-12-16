
  // =====================================================================
  // 3. КОТЕЛЬНАЯ (генерик, локальный кадр): u — вдоль глухой «стены групп» от стены ввода ТН, v — от стены групп.
  // Буфер — угол (ввод ТН × стена групп), бойлер ГВС — угол у стены ввода напротив; между ними — «полоса ввода» ТН.
  // Гребёнка и насосные группы — на стене групп за зоной обслуживания буфера; далее расш. бак, контроллер, щит.
  // Перед буфером, бойлером, группами, контроллером и щитом — свободно ≥ 0.6 м (трубы выше 0.25 м — только у стен).
  // =====================================================================
  const LB = 'boiler';
  const BR = BRW;
  // циркуляционный насос с осью двигателя ax (горизонтальной)
  function circulatorAx(layer, floor, pick, pos, ax, motorMat) {
    const F = { o: pos, ax: nrm(cross(UP, ax)), ay: UP, az: nrm(ax) };
    const ci = B(layer, floor, pick, 'castIron'), br = B(layer, floor, pick, 'brass');
    cyl(ci, fp(F, 0, -0.07, 0), fp(F, 0, 0.07, 0), 0.03, 14);
    cyl(ci, fp(F, 0, 0, -0.012), fp(F, 0, 0, 0.05), 0.056, 22);
    cyl(br, fp(F, 0, -0.095, 0), fp(F, 0, -0.07, 0), 0.025, 6); cyl(br, fp(F, 0, 0.07, 0), fp(F, 0, 0.095, 0), 0.025, 6);
    cyl(B(layer, floor, pick, motorMat), fp(F, 0, 0, 0.05), fp(F, 0, 0, 0.145), 0.047, 24);
    box(B(layer, floor, pick, 'graphite'), F, 0, 0, 0.16, 0.078, 0.078, 0.03);
    quad(B(layer, floor, pick, 'screen'), F, 0, 0.012, 0.1755, 0.046, 0.024);
  }
  const BF = (() => {
    const sides = sidesOf(BR);
    const extLen = (s) => s.cuts.filter((c) => c.k === 'ext').reduce((a, c) => a + c.b - c.a, 0);
    const hpp = TECH.hpPenetration, pad = L.site && L.site.hpPad;
    let hp = null;
    if (hpp) hp = sides.find((s) => (s.axis === 'z' ? Math.abs(s.line - hpp.x) <= EXT_T + 0.06 && hpp.z > s.a0 && hpp.z < s.a1 : Math.abs(s.line - hpp.z) <= EXT_T + 0.06 && hpp.x > s.a0 && hpp.x < s.a1));
    if (!hp) {
      const ext = sides.filter((s) => extLen(s) > s.len * 0.5);
      const pc = pad ? [(pad.x0 + pad.x1) / 2, (pad.z0 + pad.z1) / 2] : null;
      ext.sort((a, b) => (pc ? d2(pc, a.axis === 'z' ? [a.line, (a.a0 + a.a1) / 2] : [(a.a0 + a.a1) / 2, a.line]) - d2(pc, b.axis === 'z' ? [b.line, (b.a0 + b.a1) / 2] : [(b.a0 + b.a1) / 2, b.line]) : a.len - b.len));
      hp = ext[0] || sides[0];
    }
    const perp = sides.filter((s) => s.axis !== hp.axis);
    const score = (s) => (s.ops.length ? -10 : 0) + (s.ops.some((o) => o.type === 'door' || o.type === 'extdoor') ? -20 : 0) + (extLen(s) < 0.1 ? 1 : 0);
    perp.sort((a, b) => score(b) - score(a));
    const g = perp[0];
    const o = hp.axis === 'z' ? [hp.line, g.line] : [g.line, hp.line];
    const eu = hp.axis === 'z' ? [hp.n, 0] : [0, hp.n], ev = g.axis === 'z' ? [g.n, 0] : [0, g.n];
    const Lu = hp.axis === 'z' ? BR[2] - BR[0] : BR[3] - BR[1], D = g.axis === 'z' ? BR[2] - BR[0] : BR[3] - BR[1];
    const det = eu[0] * ev[1] - ev[0] * eu[1];
    const toL = (x, z) => [(x - o[0]) * eu[0] + (z - o[1]) * eu[1], (x - o[0]) * ev[0] + (z - o[1]) * ev[1]];
    const door = sides.filter((s) => s !== hp && s !== g).flatMap((s) => s.ops.filter((op) => op.type === 'door').map((op) => ({ s, op })));
    return { o, eu, ev, det, Lu, D, hp, g, toL, door };
  })();
  const { Lu: BLu, D: BD } = BF;
  const XFB = { o: BF.o, eu: BF.eu, ev: BF.ev, det: BF.det };
  // перенос геометрии, созданной в локальном кадре, в мир
  function localScope(T, fnc) {
    const snapB = new Map(); for (const [k, b] of batches) snapB.set(k, { n: b.n, idx: b.idx.length });
    const sR = { pipes: REG.pipes.length, segs: REG.segs.length, boxes: REG.boxes.length };
    const sA = new Map(); for (const [k, s] of arrowSets) sA.set(k, s.list.length);
    const fan0 = fans.length;
    const prev = XF; XF = T;
    try { fnc(); } finally { XF = prev; }
    const P = (p) => { const x = T.o[0] + T.eu[0] * p[0] + T.ev[0] * p[2], z = T.o[1] + T.eu[1] * p[0] + T.ev[1] * p[2]; p[0] = x; p[2] = z; };
    const Dd = (d) => { const x = T.eu[0] * d[0] + T.ev[0] * d[2], z = T.eu[1] * d[0] + T.ev[1] * d[2]; d[0] = x; d[2] = z; };
    for (const [k, b] of batches) {
      const s0 = snapB.get(k) || { n: 0, idx: 0 };
      for (let i = s0.n; i < b.n; i++) {
        const x = b.pos[i * 3], z = b.pos[i * 3 + 2]; b.pos[i * 3] = T.o[0] + T.eu[0] * x + T.ev[0] * z; b.pos[i * 3 + 2] = T.o[1] + T.eu[1] * x + T.ev[1] * z;
        const nx = b.nor[i * 3], nz = b.nor[i * 3 + 2]; b.nor[i * 3] = T.eu[0] * nx + T.ev[0] * nz; b.nor[i * 3 + 2] = T.eu[1] * nx + T.ev[1] * nz;
      }
      if (T.det < 0) for (let j = s0.idx; j < b.idx.length; j += 3) { const t = b.idx[j + 1]; b.idx[j + 1] = b.idx[j + 2]; b.idx[j + 2] = t; }
    }
    const seen = new Set();
    const PP = (p) => { if (!seen.has(p)) { seen.add(p); P(p); } };
    for (let i = sR.pipes; i < REG.pipes.length; i++) REG.pipes[i].pts.forEach(PP);
    for (let i = sR.segs; i < REG.segs.length; i++) { PP(REG.segs[i][0]); PP(REG.segs[i][1]); }
    for (let i = sR.boxes; i < REG.boxes.length; i++) {
      const bx = REG.boxes[i]; const F = bx.F || WF;
      const nF = { o: F.o.slice(), ax: F.ax.slice(), ay: F.ay.slice(), az: F.az.slice() }; P(nF.o); Dd(nF.ax); Dd(nF.ay); Dd(nF.az); bx.F = nF;
    }
    for (const [k, s] of arrowSets) { const s0 = sA.get(k) || 0; for (let i = s0; i < s.list.length; i++) { const a = s.list[i]; a.p = a.p.slice(); P(a.p); a.t = a.t.slice(); Dd(a.t); a.n = a.n.slice(); Dd(a.n); } }
    for (let i = fan0; i < fans.length; i++) {
      const f = fans[i]; const p = [f.position.x, f.position.y, f.position.z]; P(p); f.position.set(p[0], p[1], p[2]);
      f.rotation.order = 'YXZ'; f.rotation.set(0, Math.atan2(-T.eu[1], T.eu[0]), 0);
    }
  }
  // AABB в мире из локального прямоугольника
  const lbox = (u0, u1, v0, v1, y0, y1) => { const a = xfP([u0, y0, v0]), b = xfP([u1, y1, v1]); return { min: [Math.min(a[0], b[0]), y0, Math.min(a[2], b[2])], max: [Math.max(a[0], b[0]), y1, Math.max(a[2], b[2])] }; };
  const RM = 0.016, RS = 0.012;
  const bufD = clamp(dimOf('bufferTank', 'diameter', 0.55), 0.4, 0.6), bufH = clamp(dimOf('bufferTank', 'h', 1.15), 0.8, 1.3);
  const bufR = bufD / 2, bufX = 0.07 + bufR, bufZ = 0.10 + bufR;
  const bufY0 = SLAB + 0.1, bufTop = bufY0 + bufH, bufE = bufX + bufR;
  const dD = clamp(dimOf('dhwTank', 'diameter', 0.65), 0.45, 0.7), dH = clamp(dimOf('dhwTank', 'h', 1.8), 1.2, 1.95);
  const dR = dD / 2, dX = 0.07 + dR, dZ = BD - 0.08 - dR, dY0 = SLAB + 0.1, dTop = dY0 + dH;
  const bufSz = (u) => bufZ + Math.sqrt(Math.max(0, bufR * bufR - (u - bufX) * (u - bufX)));   // грань буфера к полосе ввода
  const tankN = (u) => dZ - Math.sqrt(Math.max(0, dR * dR - (u - dX) * (u - dX)));         // грань бойлера к полосе ввода
  const vb0 = bufZ + bufR, vb1 = dZ - dR;
  if (vb1 - vb0 < 0.16) stats.warnings.push('Котельная узкая: между буфером и бойлером ' + r3(vb1 - vb0) + ' м (нужно ≥ 0.16)');
  const hppL = TECH.hpPenetration ? BF.toL(TECH.hpPenetration.x, TECH.hpPenetration.z) : null;
  const vH = clamp(hppL ? hppL[1] : (vb0 + vb1) / 2, vb0 + 0.07, vb1 - 0.07);
  const HPZs = vH - 0.05, HPZr = vH + 0.05, HPY = (TECH.hpPenetration && TECH.hpPenetration.y) || 0.4;
  const uV3 = Math.max(bufE, dX + dR) + 0.13;
  const zN = 0.1, zG = 0.155, yDist = 1.47;
  const uDist0 = bufE + 0.05 + 0.6 + 0.25;
  const needFC = FCP.length > 0, needUFH = builtLoops.length > 0, needRad = RADP.length > 0;
  const GROUPS = [];
  if (needFC) GROUPS.push({ key: 'pumpGroupFC', kind: 'fc', mixing: false, motor: 'pumpGreen', title: 'Группа фанкойлов (прямая)' });
  if (needUFH) GROUPS.push({ key: 'pumpGroupUFH', kind: 'ufh', mixing: true, motor: 'pumpRed', title: 'Группа ТП 35/30 (смесительная)' });
  if (needRad) GROUPS.push({ key: 'pumpGroupRad', kind: 'rad', mixing: true, motor: 'pumpRed', title: 'Группа радиаторов 50/40 (смесительная)' });
  GROUPS.forEach((g, j) => { const base = uDist0 + 0.13 + 0.44 * j; g.s = base + 0.14; g.r = base; g.mans = Object.values(MAN).filter((m) => m.kind === g.kind); });
  const uDist1 = uDist0 + 0.13 + 0.44 * Math.max(0, GROUPS.length - 1) + 0.14 + 0.15;
  const uExp = uDist1 + 0.3, uCtl = uExp + 0.55;
  let uPan = uCtl + 0.6, panOnFar = false;
  if (uPan + 0.3 > BLu - 0.05) { panOnFar = true; uPan = BLu - 0.4; }
  const uIN = dX + dR + 0.05 + 0.6 + 0.2;
  if (uCtl + 0.2 > BLu) stats.warnings.push('Котельная короткая для гребёнки и групп: ' + r3(BLu) + ' м');
  const GOUT = [];      // выходы групп в пол (мир): { g, m, s:[x,z], r:[x,z] }
  const DHWOUT = {};    // выходы ГВС в пол (мир)
  const DIST_EQ = [];
  localScope(XFB, () => {
    const P0 = { layer: LB, det: { node: 'Котельная', sleeves: false } };
    function tankLathe(b, cx, cz, R, y0, H) {
      const dm = Math.min(0.08, R * 0.35), y1 = y0 + H;
      lathe(b, [cx, cz], [[0.001, y0], [R * 0.55, y0 + dm * 0.2], [R * 0.88, y0 + dm * 0.6], [R, y0 + dm], [R, y1 - dm], [R * 0.88, y1 - dm * 0.6], [R * 0.55, y1 - dm * 0.2], [0.001, y1]], LOW ? 20 : 32);
    }
    function legs(b, cx, cz, R, y1) { for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2 + 0.3; const x = cx + Math.cos(a) * R * 0.7, z = cz + Math.sin(a) * R * 0.7; cyl(b, [x, SLAB, z], [x, y1, z], 0.018, 8); cyl(b, [x, SLAB, z], [x, SLAB + 0.006, z], 0.04, 10); } }
    const stub = (b, p, dir, l, r) => cyl(b, p, add(p, mul(nrm(dir), l)), r || 0.02, 12);
    const zone = (id, u0, u1, v0, v1) => { const bx = lbox(u0, u1, v0, v1, 0.25, 1.8); SERVICE.push(Object.assign({ id }, bx)); };
    const eqb = (id, u0, u1, v0, v1, y0, y1) => EQBOX.push(Object.assign({ id }, lbox(u0, u1, v0, v1, y0, y1)));
    // --- буфер ---
    const ldU = bufX + bufR * 0.53, ldV = bufZ - bufR * 0.85;      // патрубки контура нагрузки — к стене (полоса у стены)
    {
      const pk = 'bufferTank';
      tankLathe(B(LB, 0, pk, 'bufShell'), bufX, bufZ, bufR, bufY0, bufH);
      legs(B(LB, 0, pk, 'graphite'), bufX, bufZ, bufR, bufY0 + 0.02);
      for (const y of [bufY0 + 0.12, bufTop - 0.1]) cyl(B(LB, 0, pk, 'graphite'), [bufX, y, bufZ], [bufX, y + 0.014, bufZ], bufR + 0.004, 32, false);
      const st = B(LB, 0, pk, 'steel');
      stub(st, [ldU - 0.02, 0.95, ldV], [1, 0, 0], 0.07); stub(st, [ldU - 0.02, 0.26, ldV], [1, 0, 0], 0.07);
      stub(st, [bufX + 0.155, 0.95, bufSz(bufX + 0.155) - 0.01], [0, 0, 1], 0.06); stub(st, [bufX + 0.05, 0.26, bufSz(bufX + 0.05) - 0.01], [0, 0, 1], 0.05);
      cyl(st, [bufX, bufTop - 0.02, bufZ], [bufX, bufTop + 0.04, bufZ], 0.02, 12);
      dial(LB, 0, pk, [bufE + 0.004, bufY0 + bufH * 0.62, bufZ], [1, 0, 0], 0.03);
      // сливной кран внизу
      KA('ballValve', { layer: LB, node: 'Котельная', pos: [bufX + bufR * 0.6, bufY0 + 0.1, bufZ + bufR * 0.85], dir: [0.6, 0, 0.8], d: 0.02, handle: 'lever', handleColor: 'blue', label: 'Сливной кран буфера' });
      eqb('буфер', bufX - bufR, bufE, bufZ - bufR, bufZ + bufR, bufY0, bufTop + 0.3);
      zone('буфер', bufE + 0.05, bufE + 0.65, 0.15, vb0);
    }
    // --- бойлер ГВС ---
    {
      const pk = 'dhwTank';
      tankLathe(B(LB, 0, pk, 'dhwShell'), dX, dZ, dR, dY0, dH);
      legs(B(LB, 0, pk, 'graphite'), dX, dZ, dR, dY0 + 0.02);
      for (const y of [dY0 + 0.12, dTop - 0.14]) cyl(B(LB, 0, pk, 'graphite'), [dX, y, dZ], [dX, y + 0.014, dZ], dR + 0.004, 32, false);
      cyl(B(LB, 0, pk, 'graphite'), [dX, dTop - 0.03, dZ], [dX, dTop + 0.012, dZ], dR * 0.55, 28);
      cyl(B(LB, 0, pk, 'graphite'), [dX + dR * 0.75, dY0 + 0.55, dZ + dR * 0.55], [dX + dR * 0.75 + 0.05, dY0 + 0.55, dZ + dR * 0.55 + 0.04], 0.07, 24);   // ТЭН
      dial(LB, 0, pk, [dX + dR, dY0 + dH * 0.82, dZ], [1, 0, 0], 0.035);
      cyl(B(LB, 0, pk, 'steel'), [dX, dTop, dZ], [dX, dTop + 0.05, dZ], 0.016, 12);
      eqb('бойлер', dX - dR, dX + dR, dZ - dR, dZ + dR, dY0, dTop + 0.1);
      zone('бойлер', dX + dR + 0.05, dX + dR + 0.65, vb1, BD - 0.15);
    }
    // --- ввод ТН: антифриз-клапаны, краны, фильтры, 3-ходовой клапан ---
    {
      const pk = 'heatPump';
      for (const z of [HPZs, HPZr]) { cyl(B(LB, 0, pk, 'graphite'), [0, HPY, z], [0.015, HPY, z], 0.03, 16); cyl(B(LB, 0, pk, 'steel'), [0.015, HPY, z], [0.1, HPY, z], 0.019, 16); }
      box(B(LB, 0, pk, 'brass'), null, uV3, HPY, HPZs, 0.075, 0.075, 0.075);
      cyl(B(LB, 0, pk, 'graphite'), [uV3, HPY - 0.035, HPZs], [uV3, HPY - 0.13, HPZs], 0.034, 20);            // сервопривод (вниз)
      box(B(LB, 0, pk, 'whitePl'), null, uV3 + 0.04, HPY - 0.11, HPZs, 0.03, 0.05, 0.05);
      valve(LB, 0, pk, [0.48, HPY, HPZs], [1, 0, 0], 'handleRed', RM);
      valve(LB, 0, pk, [0.58, HPY, HPZr], [1, 0, 0], 'handleBlue', RM);
      const LBd = { layer: LB, node: 'Котельная', floor: 0 };
      KA('antifreezeValve', Object.assign({}, LBd, { pos: [0.15, HPY, HPZs], dir: [1, 0, 0], up: [0, 1, 0], d: 2 * RM, label: 'Антифриз-клапан (сброс при угрозе замерзания)' }));
      KA('antifreezeValve', Object.assign({}, LBd, { pos: [0.15, HPY, HPZr], dir: [1, 0, 0], up: [0, 1, 0], d: 2 * RM }));
      KA('strainer', Object.assign({}, LBd, { pos: [0.27, HPY, HPZr], dir: [-1, 0, 0], d: 2 * RM, label: 'Фильтр сетчатый 1¼″ перед ТН' }));
      KA('thermoManometer', Object.assign({}, LBd, { pos: [0.33, HPY, HPZs - 0.03], dir: [0, 0, -1], label: 'Термоманометр подачи ТН' }));
      // магнитный фильтр на обратке (снизу)
      const fx = 0.52;
      cyl(B(LB, 0, 'filter', 'brass'), [fx, HPY - 0.016, HPZr], [fx, HPY - 0.05, HPZr], 0.02, 8);
      cyl(B(LB, 0, 'filter', 'graphite'), [fx, HPY - 0.05, HPZr], [fx, 0.08, HPZr], 0.04, 24);
      cyl(B(LB, 0, 'filter', 'handleRed'), [fx, 0.2, HPZr], [fx, 0.16, HPZr], 0.042, 24, false);
      stats.equipmentAnchors.filter = xfP([fx, 0.25, HPZr]).map(r3);
      eqb('ввод ТН', 0, uV3 + 0.15, HPZs - 0.03, HPZr + 0.03, 0.05, HPY + 0.1);
    }
    // --- группа безопасности (верх буфера) → сброс в воронку А (полоса ввода) ---
    const funA = [0.27, vH];
    {
      const pk = 'safetyGroup', c = [bufX, bufTop + 0.22, bufZ], br = B(LB, 0, pk, 'brass');
      cyl(br, [bufX, bufTop + 0.04, bufZ], [bufX, c[1] - 0.025, bufZ], 0.012, 10);
      box(br, null, c[0], c[1], c[2], 0.05, 0.05, 0.05);
      dial(LB, 0, pk, [c[0] + 0.026, c[1], c[2]], [1, 0, 0], 0.03);
      cyl(B(LB, 0, pk, 'handleRed'), [c[0], c[1], c[2] + 0.025], [c[0], c[1], c[2] + 0.06], 0.02, 14);
      KA('airVent', { layer: LB, node: 'Котельная', pos: [c[0], c[1] + 0.025, c[2]], up: UP, label: 'Группа безопасности 3 бар: клапан, манометр, воздухоотводчик' });
      stats.equipmentAnchors.safetyGroup = xfP([bufX, bufTop + 0.42, bufZ]).map(r3);
      pipe('drainW', [[c[0], c[1] - 0.01, c[2] + 0.06], [c[0], c[1] - 0.05, vH], [funA[0], c[1] - 0.09, vH], [funA[0], 0.3, vH]], 0.01, { layer: LB, pick: 'safetyGroup', arrows: false, clamps: false, det: { node: 'Котельная', sleeves: false, color: 0xced4da } });
    }
    // воронка с разрывом струи и сифоном → в пол (канализация)
    function funnel(u, v, yTop, pk) {
      const b = B(LB, 0, pk, 'whitePl');
      lathe(b, [u, v], [[0.012, yTop - 0.11], [0.03, yTop - 0.06], [0.045, yTop - 0.01], [0.047, yTop]], 18);
      tube(B(LB, 0, pk, 'graphite'), [[u, yTop - 0.11, v], [u, yTop - 0.2, v], [u + 0.05, yTop - 0.24, v], [u + 0.05, yTop - 0.3, v], [u, yTop - 0.34, v], [u, SLAB + 0.01, v]], 0.016, 10, { bend: 0.025, asPipe: 'sewerD' });
      box(B(LB, 0, pk, 'steel'), null, u, SLAB + 0.004, v, 0.12, 0.008, 0.12);
    }
    funnel(funA[0], funA[1], 0.29, 'safetyGroup');
    // --- контур ТН: подача → 3-ходовой → буфер (A) / змеевик бойлера (B, верхом над зоной обслуживания) ---
    pipe('supply', [[0.1, HPY, HPZs], [uV3 - 0.04, HPY, HPZs]], RM, P0);
    const uBs = bufX + 0.155, uBr = bufX + 0.05;
    pipe('supply', [[uV3, HPY + 0.04, HPZs], [uV3, 0.95, HPZs], [uBs, 0.95, HPZs], [uBs, 0.95, bufSz(uBs) + 0.05]], RM, P0);
    const uC = dX + dR * 0.55, vC = tankN(uC) - 0.045;
    pipe('supply', [[uV3 + 0.04, HPY, HPZs], [uV3 + 0.12, HPY, HPZs], [uV3 + 0.12, 1.9, HPZs], [uV3 + 0.12, 1.9, vC], [uC, 1.9, vC], [uC, 1.02, vC], [uC, 1.02, tankN(uC) + 0.01]], RM, P0);
    KA('airVent', { layer: LB, node: 'Котельная', pos: [uV3 + 0.12, 1.9 + RM, (HPZs + vC) / 2], up: UP, label: 'Воздухоотводчик в верхней точке контура ТН' });
    const uC2 = dX + dR * 0.75;
    pipe('ret', [[uC2, 0.3, tankN(uC2) + 0.01], [uC2, 0.3, HPZr], [uC2, HPY, HPZr], [0.1, HPY, HPZr]], RM, P0);
    pipe('ret', [[uBr, 0.26, bufSz(uBr) + 0.04], [uBr, 0.26, HPZr], [uBr, HPY - RM, HPZr]], RM, P0);
    KA('ballValve', { layer: LB, node: 'Котельная', pos: [uBr, 0.2, HPZr], dir: [0, -1, 0], d: 0.02, handle: 'lever', handleColor: 'blue', label: 'Сливной кран (нижняя точка контура ТН)' });
    cyl(B(LB, 0, 'heatPump', 'brass'), [uBr, 0.26, HPZr], [uBr, 0.19, HPZr], 0.012, 8);
    for (const st of [[uC, 1.02, tankN(uC) - 0.03], [uC2, 0.3, tankN(uC2) - 0.03]]) cyl(B(LB, 0, 'dhwTank', 'steel'), st, [st[0], st[1], st[2] + 0.06], 0.02, 12);
    // --- гидрострелка-распределитель на стене групп, насосные группы под ней (выходы — вниз в пол) ---
    {
      const pk = 'pumpGroupUFH', g = B(LB, 0, pk, 'graphite');
      const xc = (uDist0 + uDist1) / 2, wl = uDist1 - uDist0;
      box(g, null, xc, yDist, zN + 0.055, wl, 0.07, 0.18);
      box(B(LB, 0, pk, 'steel'), null, xc, yDist, zN + 0.055, wl + 0.004, 0.012, 0.01);
      for (const x of [uDist0, uDist1]) box(g, null, x, yDist, zN + 0.055, 0.03, 0.12, 0.2);
      for (const x of [uDist0 + 0.25, uDist1 - 0.25]) box(g, null, x, yDist + 0.08, 0.02, 0.04, 0.16, 0.04);
      KA('airVent', { layer: LB, node: 'Котельная', pos: [xc, yDist + 0.04, zN], up: UP, label: 'Автоматический воздухоотводчик гидрострелки' });
      KA('ballValve', { layer: LB, node: 'Котельная', pos: [uDist1 - 0.03, yDist - 0.06, zN + 0.055], dir: [0, -1, 0], d: 0.02, handle: 'lever', handleColor: 'blue', label: 'Сливной кран гидрострелки' });
    }
    function pumpGroup(g) {
      const pk = g.key, z = zG, xs = g.s, xr = g.r, xa = Math.min(xs, xr), xb = Math.max(xs, xr);
      box(B(LB, 0, pk, 'graphite'), null, (xa + xb) / 2, 1.0, 0.03, xb - xa + 0.16, 0.74, 0.05);
      for (const x of [xs, xr]) cyl(B(LB, 0, pk, 'steel'), [x, yDist - 0.035, z], [x, 0.55, z], RM, 12);
      valve(LB, 0, pk, [xs, 1.3, z], [0, 1, 0], 'handleRed', RM); dial(LB, 0, pk, [xs, 1.3, z + 0.03], [0, 0, 1], 0.026);
      valve(LB, 0, pk, [xr, 1.3, z], [0, 1, 0], 'handleBlue', RM); dial(LB, 0, pk, [xr, 1.3, z + 0.03], [0, 0, 1], 0.026);
      circulator(LB, 0, pk, [xs, 1.0, z], g.motor);
      cyl(B(LB, 0, pk, 'brass'), [xr, 0.95, z], [xr, 1.05, z], 0.022, 12);
      if (g.mixing) {
        const br = B(LB, 0, pk, 'brass');
        box(br, null, xs, 0.74, z, 0.055, 0.075, 0.055); cyl(br, [xs, 0.74, z], [xr, 0.74, z], 0.011, 10);
        cyl(B(LB, 0, pk, 'graphite'), [xs, 0.74, z + 0.028], [xs, 0.74, z + 0.1], 0.032, 20);
      }
      box(B(LB, 0, '', 'whitePl'), null, (xa + xb) / 2, 1.42, 0.058, 0.16, 0.035, 0.004);
      const LBd = { layer: LB, node: 'Котельная', floor: 0 };
      KA('union', Object.assign({}, LBd, { pos: [xs, 1.38, z], dir: [0, 1, 0], d: 2 * RM, label: 'Американка насоса · ' + g.title }));
      KA('union', Object.assign({}, LBd, { pos: [xs, 0.62, z], dir: [0, 1, 0], d: 2 * RM }));
      KA('checkValve', Object.assign({}, LBd, { pos: [xs, 0.86, z], dir: [0, -1, 0], d: 2 * RM, label: 'Обратный клапан · ' + g.title }));
      stats.equipmentAnchors[pk] = xfP([(xs + xr) / 2, 1.62, z]).map(r3);
      eqb('группа ' + g.kind, xa - 0.09, xb + 0.09, 0, 0.33, 0.5, 1.55);
      zone('группа ' + g.kind, xa - 0.08, xb + 0.08, 0.36, 0.96);
      // выходы в пол: по ветке на каждый коллектор (тройники на вертикалях)
      const isFC = g.kind === 'fc';
      const rP = isFC ? 0.016 + 0.013 : 0.02, yF = isFC ? SLAB + rP + 0.001 : YA;
      g.mans.forEach((m, j) => {
        const vO = zG + 0.1 * j, yT = 0.5 - 0.07 * j;
        for (const [x, mat] of [[xs, isFC ? 'fcSup' : 'supply'], [xr, isFC ? 'fcRet' : 'ret']]) {
          const pts = j === 0 ? [[x, 0.55, z], [x, yF, z]] : [[x, yT, z], [x, yT, vO], [x, yF, vO]];
          pipe(mat, pts, isFC ? rP : 0.02, isFC ? { layer: 'pipesFC', pick: 'fcPipe', arrows: false, det: { color: mat === 'fcSup' ? 0x0ca678 : 0x087f5b, sleeves: false } } : { layer: 'pipes', arrows: false, det: { color: mat === 'supply' ? 0xc92a2a : 0x1864ab, sleeves: false } });
          if (j > 0) KA('tee', { layer: LB, node: 'Котельная', pos: [x, yT, z], dirMain: [0, -1, 0], dirBranch: [0, 0, 1], d: 0.04, dBranch: 0.04, color: mat === 'supply' || mat === 'fcSup' ? 0xc92a2a : 0x1864ab });
        }
        const sw = xfP([xs, yF, vO]), rw = xfP([xr, yF, vO]);
        GOUT.push({ g, m, s: [sw[0], sw[2]], r: [rw[0], rw[2]], y: yF });
      });
      if (!g.mans.length) stats.warnings.push(g.title + ': нет коллектора');
    }
    GROUPS.forEach(pumpGroup);
    // буфер ↔ гидрострелка (у стены: v ≤ 0.15 — вне зон обслуживания)
    const uBV = uDist0 - 0.12, uBR = uDist0 - 0.07;
    pipe('supply', [[ldU + 0.05, 0.95, ldV], [uBV, 0.95, ldV], [uBV, 0.95, zN], [uBV, yDist, zN], [uDist0 - 0.015, yDist, zN]], RM, P0);
    pipe('ret', [[uDist0 - 0.015, yDist, zN + 0.11], [uBR, yDist, zN + 0.11], [uBR, 0.26, zN + 0.11], [uBR, 0.26, ldV], [ldU + 0.05, 0.26, ldV]], RM, P0);
    KA('flange', { layer: LB, node: 'Котельная', pos: [ldU + 0.03, 0.95, ldV], dir: [1, 0, 0], d: 0.04, label: 'Фланец буфера (подача на гидрострелку)' });
    // --- расширительный бак 24 л ---
    {
      const pk = 'expansionTank', r = 0.17, x = uExp, z = 0.2, y0 = 0.72, top = 1.24;
      lathe(B(LB, 0, pk, 'redTank'), [x, z], [[0.001, y0], [r * 0.6, y0 + 0.005], [r * 0.95, y0 + 0.03], [r, y0 + 0.06], [r, top - 0.07], [r * 0.85, top - 0.025], [r * 0.4, top - 0.005], [0.001, top]], 28);
      box(B(LB, 0, pk, 'graphite'), null, x, (y0 + top) / 2, 0.015, 0.1, 0.3, 0.03);
      pipe('ret', [[x, top - 0.01, z], [x, yDist, z], [uDist1 + 0.015, yDist, z]], RS, { layer: LB, pick: pk, arrows: false, det: { node: 'Котельная', sleeves: false } });
      stats.equipmentAnchors.expansionTank = xfP([x, 1.4, z]).map(r3);
      eqb('расш. бак', x - r, x + r, z - r, z + r, y0, top);
    }
    // --- контроллер, щит, светильник ---
    {
      const pk = 'controller';
      box(B(LB, 0, pk, 'whitePl'), null, uCtl, 1.5, 0.04, 0.32, 0.3, 0.08);
      quad(B(LB, 0, pk, 'screen'), null, uCtl, 1.54, 0.0805, 0.2, 0.11);
      for (let k = 0; k < 4; k++) cyl(B(LB, 0, pk, 'graphite'), [uCtl - 0.07 + k * 0.045, 1.42, 0.08], [uCtl - 0.07 + k * 0.045, 1.42, 0.088], 0.009, 12);
      eqb('контроллер', uCtl - 0.16, uCtl + 0.16, 0, 0.08, 1.35, 1.65); zone('контроллер', uCtl - 0.2, uCtl + 0.2, 0.15, 0.75);
      const pv = panOnFar ? BD - 0.06 : 0.06, ps = panOnFar ? -1 : 1;
      box(B(LB, 0, pk, 'whitePl'), null, uPan, 1.6, pv, 0.5, 0.6, 0.12);
      box(B(LB, 0, pk, 'glassFl'), null, uPan, 1.67, pv + ps * 0.061, 0.36, 0.12, 0.004);
      for (let k = 0; k < 8; k++) box(B(LB, 0, pk, 'graphite'), null, uPan - 0.15 + k * 0.042, 1.67, pv + ps * 0.07, 0.016, 0.07, 0.03);
      sphere(B(LB, 0, pk, 'ledG'), [uPan + 0.2, 1.83, pv + ps * 0.061], 0.005, 6, 4);
      eqb('щит', uPan - 0.25, uPan + 0.25, pv - 0.06, pv + 0.06, 1.3, 1.9);
      zone('щит', uPan - 0.25, uPan + 0.25, panOnFar ? BD - 0.72 : 0.17, panOnFar ? BD - 0.17 : 0.72);
      box(B(LB, 0, '', 'graphite'), null, BLu / 2, CEIL - 0.025, BD / 2, Math.min(1.2, BLu * 0.4), 0.03, 0.1);
      box(B(LB, 0, '', 'lamp'), null, BLu / 2, CEIL - 0.045, BD / 2, Math.min(1.14, BLu * 0.4 - 0.06), 0.012, 0.07);
      stats.equipmentAnchors.controller = xfP([uCtl, 1.72, 0.06]).map(r3);
    }
    // --- ввод ХВС (у дальней стены), водомер, фильтр, обратный клапан, бак ГВС; клапан ГВС 6 бар → воронка Б ---
    const vW = BD - 0.06;
    {
      const IN = [uIN, BD - 0.08];
      const LBd = { layer: LB, node: 'Котельная', floor: 0 };
      KA('ballValve', Object.assign({}, LBd, { pos: [IN[0], 0.25, IN[1]], dir: [0, 1, 0], d: 0.032, handle: 'lever', handleColor: 'blue', label: 'Кран на вводе ХВС' }));
      KA('strainer', Object.assign({}, LBd, { pos: [IN[0], 0.42, IN[1]], dir: [0, 1, 0], d: 0.032, label: 'Фильтр ХВС' }));
      KA('checkValve', Object.assign({}, LBd, { pos: [IN[0], 0.74, IN[1]], dir: [0, 1, 0], d: 0.032, label: 'Обратный клапан ХВС' }));
      box(B(LB, 0, 'filter', 'whitePl'), null, IN[0], 0.58, IN[1] - 0.035, 0.07, 0.08, 0.05);
      quad(B(LB, 0, 'filter', 'gauge'), null, IN[0], 0.58, IN[1] - 0.061, 0.04, 0.04);
      const rb = 0.11, zb = BD - 0.12;
      lathe(B(LB, 0, 'expansionTank', 'blueTank'), [IN[0], zb], [[0.001, 1.2], [rb * 0.5, 1.205], [rb * 0.95, 1.24], [rb, 1.27], [rb, 1.53], [rb * 0.85, 1.57], [rb * 0.4, 1.59], [0.001, 1.595]], 24);
      eqb('ввод ХВС', IN[0] - 0.12, IN[0] + 0.12, BD - 0.24, BD, 0.1, 1.6);
      // ХВС: ввод → +0.9 → вдоль дальней стены → тыл бойлера (вход внизу); отвод в дом — вниз в пол
      const B1H = 0.9;
      pipe('cold', [[IN[0], SLAB, IN[1]], [IN[0], B1H, IN[1]], [IN[0], B1H, vW], [dX + 0.12, B1H, vW], [dX + 0.12, 0.15, vW], [dX + 0.12, 0.15, dZ + Math.sqrt(Math.max(0, dR * dR - 0.0144)) - 0.01]], 0.016, { layer: 'dhw', pick: 'fcPipe', arrows: false, det: { sleeves: false, clampN: null } });
      pipe('cold', [[IN[0], 1.2, IN[1]], [IN[0], B1H, IN[1]]], RS, { layer: LB, pick: 'expansionTank', arrows: false, clamps: false });
      const uB1 = IN[0] + 0.14;
      pipe('cold', [[IN[0], B1H, vW], [uB1, B1H, vW], [uB1, YA, vW]], 0.016, { layer: 'dhw', pick: 'fcPipe', arrows: false, det: { sleeves: false, clampN: null } });
      KA('tee', { layer: 'dhw', node: null, pos: [IN[0], B1H, vW], dirMain: [1, 0, 0], dirBranch: [0, -1, 0], d: 0.032, dBranch: 0.032, color: SYS_COL.cold });
      const w = xfP([uB1, YA, vW]); DHWOUT.cold = [w[0], w[2]];
      // клапан ГВС 6 бар на подаче ХВС в бойлер → воронка Б
      const uSv = dX + dR + 0.12;
      box(B(LB, 0, 'safetyGroup', 'brass'), null, uSv, B1H + 0.05, vW, 0.04, 0.06, 0.04);
      cyl(B(LB, 0, 'safetyGroup', 'handleBlue'), [uSv, B1H + 0.08, vW], [uSv, B1H + 0.11, vW], 0.018, 12);
      pipe('drainW', [[uSv + 0.02, B1H + 0.05, vW], [uSv + 0.1, B1H, vW], [uSv + 0.1, 0.62, vW]], 0.01, { layer: LB, pick: 'safetyGroup', arrows: false, clamps: false, det: { node: 'Котельная', sleeves: false, color: 0xced4da } });
      funnel(uSv + 0.1, vW, 0.6, 'safetyGroup');
      KA('ballValve', { layer: 'dhw', node: null, pos: [dX + 0.12, 0.22, vW], dir: [0, 1, 0], d: 0.032, handle: 'lever', handleColor: 'blue', label: 'Кран подачи ХВС в бойлер' });
      // ГВС Т3: верх бойлера → к дальней стене → вниз в пол (угол за бойлером)
      const T3H = dTop + 0.12, uT3 = Math.max(0.12, dX - dR * 0.6);
      pipe('dhw', [[dX, dTop + 0.05, dZ], [dX, T3H, dZ], [dX, T3H, vW], [uT3, T3H, vW], [uT3, YA, vW]], 0.016, { layer: 'dhw', pick: 'fcPipe', arrows: false, det: { sleeves: false, clampN: null } });
      KA('airVent', { layer: 'dhw', node: null, pos: [dX, T3H + 0.016, (dZ + vW) / 2], up: UP });
      const wt = xfP([uT3, YA, vW]); DHWOUT.hot = [wt[0], wt[2]];
      // рециркуляция Т4: из пола у дальней стены (за вводом) → насос → верхом над баком ГВС-расширителя → в бойлер (+1.3, с тыла)
      const uT4 = uIN - 0.3, T4H = 1.3, vT4 = BD - 0.135;
      pipe('recirc', [[uT4, YA, vT4], [uT4, 1.72, vT4], [uT4, 1.72, vW + 0.01], [dX + 0.05, 1.72, vW + 0.01], [dX + 0.05, T4H, vW + 0.01], [dX + 0.05, T4H, dZ + Math.sqrt(Math.max(0, dR * dR - 0.0025)) - 0.01]], 0.014, { layer: 'dhw', pick: 'fcPipe', arrows: false, det: { sleeves: false, clampN: null } });
      circulatorAx('dhw', 0, 'fcPipe', [uT4, 0.62, vT4], [1, 0, 0], 'pumpGreen');
      const w4 = xfP([uT4, YA, vT4]); DHWOUT.recirc = [w4[0], w4[2]];
      KA('ballValve', { layer: 'dhw', node: null, pos: [dX + dR * 0.2, dY0 + 0.08, dZ - dR * 0.98], dir: [0, 0, -1], d: 0.02, handle: 'lever', handleColor: 'blue', label: 'Сливной кран бойлера' });
    }
    KN('Котельная', { title: 'Котельная: ТН, буфер, бойлер ГВС, ' + GROUPS.length + ' насосные группы (выходы в пол)', key: GROUPS.length ? GROUPS[0].key : 'heatPump',
      center: [(uDist0 + uDist1) / 2, 0.9, 0.4], view: { pos: [Math.min(BLu - 0.3, uDist1 + 1.2), 2.15, BD - 0.1], target: [(uDist0 + uDist1) / 2 - 0.2, 0.75, 0.3] }, layer: LB });
    stats.equipmentAnchors.bufferTank = xfP([bufX, bufTop + 0.45, bufZ]).map(r3);
    stats.equipmentAnchors.dhwTank = xfP([dX, dTop + 0.3, dZ]).map(r3);
    // =================== наружный блок ТН (в том же кадре: наружная грань стены ввода — u = −EXT_T) ===================
    {
      const lay = 'outdoor', fl = 'site', pk = 'heatPump';
      const hpW = clamp(dimOf('heatPump', 'w', 1.255), 0.8, 1.6), hpH = clamp(dimOf('heatPump', 'h', 1.48), 0.7, 1.8), hpD = clamp(dimOf('heatPump', 'd', 0.435), 0.3, 0.6);
      const sp = L.site && L.site.hpPad; let pad;
      if (sp) { const a = BF.toL(sp.x0, sp.z0), b = BF.toL(sp.x1, sp.z1); pad = { u0: Math.min(a[0], b[0]), u1: Math.max(a[0], b[0]), v0: Math.min(a[1], b[1]), v1: Math.max(a[1], b[1]) }; }
      if (!pad || pad.u1 > -EXT_T + 0.01) pad = { u0: -EXT_T - 1.15, u1: -EXT_T - 0.2, v0: vH - 0.85, v1: vH + 0.85 };
      const gY = L.groundY, padTop = gY + 0.1, EF = -EXT_T;
      // щебёночная подушка (дренаж оттайки) + бетонная площадка
      box(B(lay, fl, '', 'gravel'), null, (pad.u0 + pad.u1) / 2 - 0.1, gY + 0.005, (pad.v0 + pad.v1) / 2, pad.u1 - pad.u0 + 0.6, 0.05, pad.v1 - pad.v0 + 0.6);
      box(B(lay, fl, '', 'concrete'), null, (pad.u0 + pad.u1) / 2, gY + 0.04, (pad.v0 + pad.v1) / 2, pad.u1 - pad.u0, 0.12, pad.v1 - pad.v0);
      const xb = Math.min(EF - 0.42, pad.u1 - 0.17), xf = xb - hpD, xc = (xb + xf) / 2, zc = (pad.v0 + pad.v1) / 2, yb = padTop + 0.26;
      for (const s of [-1, 1]) {
        const zr = zc + s * (hpW / 2 - 0.12);
        box(B(lay, fl, pk, 'graphite'), null, xc, padTop + 0.02, zr, hpD + 0.16, 0.04, 0.06);
        for (const sx of [-1, 1]) { box(B(lay, fl, pk, 'graphite'), null, xc + sx * (hpD / 2 - 0.02), padTop + 0.125, zr, 0.04, 0.17, 0.05); cyl(B(lay, fl, pk, 'graphite'), [xc + sx * (hpD / 2 - 0.02), padTop + 0.21, zr], [xc + sx * (hpD / 2 - 0.02), yb, zr], 0.028, 14); }
      }
      addGeom(B(lay, fl, pk, 'casing'), new RoundedBoxGeometry(hpD, hpH, hpW, 3, 0.022), [xc, yb + hpH / 2, zc]);
      box(B(lay, fl, pk, 'casing'), null, xc, yb + hpH + 0.009, zc, hpD + 0.03, 0.018, hpW + 0.03);
      stats.equipmentAnchors.heatPump = xfP([xc, yb + hpH + 0.1, zc]).map(r3);
      // слив конденсата оттайки: патрубок поддона → вниз в щебёночный приямок
      tube(B(lay, fl, '', 'graphite'), [[xc, yb, zc - hpW * 0.25], [xc, padTop + 0.04, zc - hpW * 0.25], [xc - 0.05, padTop + 0.01, zc - hpW * 0.25 - 0.05], [pad.u0 - 0.15, gY + 0.01, zc - hpW * 0.25 - 0.05], [pad.u0 - 0.15, gY - 0.3, zc - hpW * 0.25 - 0.05]], 0.012, 8, { bend: 0.03, asPipe: 'drain' });
      box(B(lay, fl, '', 'gravel'), null, pad.u0 - 0.15, gY + 0.012, zc - hpW * 0.25 - 0.05, 0.32, 0.02, 0.32);
      const nF = hpH > 1.15 ? 2 : 1, fr = Math.min(hpW * 0.36, hpH / nF * 0.39), fz = zc - hpW * 0.08;
      const gr = B(lay, fl, pk, 'grille');
      for (let i = 0; i < nF; i++) {
        const yc = yb + hpH * (i + 0.5) / nF;
        disc(B(lay, fl, pk, 'graphite'), [xf - 0.002, yc, fz], [-1, 0, 0], fr + 0.01, 36);
        cyl(B(lay, fl, pk, 'shroud'), [xf, yc, fz], [xf - 0.05, yc, fz], fr + 0.012, 36, false);
        for (const k of [0.28, 0.5, 0.72, 0.9, 1.0]) tube(gr, ringPath([xf - 0.055, yc, fz], [1, 0, 0], fr * k + (k === 1 ? 0.01 : 0), 40), 0.0028, 6, { bend: 0.001 });
        for (let s = 0; s < 8; s++) { const a = s / 8 * Math.PI * 2; cyl(gr, [xf - 0.055, yc + Math.cos(a) * 0.05, fz + Math.sin(a) * 0.05], [xf - 0.055, yc + Math.cos(a) * (fr + 0.01), fz + Math.sin(a) * (fr + 0.01)], 0.0026, 6, false); }
        const bl = { pos: [], nor: [], uv: [], col: [], idx: [], n: 0 };
        cyl(bl, [0.01, 0, 0], [-0.03, 0, 0], 0.06, 24);
        for (let k = 0; k < 3; k++) {
          const a = k / 3 * Math.PI * 2; const rd = [0, Math.cos(a), Math.sin(a)], tg = [0, -Math.sin(a), Math.cos(a)];
          const ay = nrm(add(mul(tg, Math.cos(0.42)), mul([1, 0, 0], Math.sin(0.42))));
          box(bl, { o: add(mul(rd, fr * 0.55), [-0.01, 0, 0]), ax: rd, ay, az: cross(rd, ay) }, 0, 0, 0, fr * 0.78, fr * 0.42, 0.004);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(bl.pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(bl.nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(bl.uv, 2));
        geo.setIndex(bl.idx); geo.computeBoundingSphere();
        const fm = new THREE.Mesh(geo, M.fan); fm.name = 'heat:outdoor:fan'; fm.position.set(xf - 0.025, yc, fz); fm.castShadow = true;
        G(lay, fl, pk).add(fm); fans.push(fm);
      }
      box(B(lay, fl, pk, 'graphite'), null, xb + 0.003, yb + hpH / 2, zc, 0.006, hpH - 0.12, hpW - 0.12);
      const stp = LOW ? 0.05 : 0.03;
      for (let y = yb + 0.08; y < yb + hpH - 0.07; y += stp) cyl(gr, [xb + 0.01, y, zc - hpW / 2 + 0.06], [xb + 0.01, y, zc + hpW / 2 - 0.06], 0.0025, 6, false);
      const zR = zc + hpW / 2 + 0.002;
      box(B(lay, fl, pk, 'casing'), null, xc, yb + hpH * 0.55, zR + 0.004, hpD * 0.7, hpH * 0.35, 0.008);
      quad(B(lay, fl, pk, 'whitePl'), WF, xc, yb + hpH * 0.45, zR + 0.0085, hpD * 0.4, 0.07);
      const yc0 = yb + 0.12;
      for (const [z, mat] of [[HPZs, 'supply'], [HPZr, 'ret']]) {
        const zu = zc + (z - vH);          // патрубки блока против ввода
        cyl(B(lay, fl, pk, 'brass'), [xb, yc0, zu], [xb + 0.045, yc0, zu], 0.02, 6);
        const xIns = xb + 0.13;
        const LO = { layer: lay, node: 'ТН', floor: fl };
        KA('union', Object.assign({}, LO, { pos: [xb + 0.055, yc0, zu], dir: [1, 0, 0], d: 0.04, label: mat === 'supply' ? 'Американка 1¼″' : undefined }));
        KA('flexHose', Object.assign({}, LO, { from: [xb + 0.065, yc0, zu], to: [xIns, yc0, zu], d: 0.036, sag: 0.004, label: mat === 'supply' ? 'Гибкая виброизолирующая вставка' : undefined }));
        KA('insulationEnd', Object.assign({}, LO, { pos: [xIns, yc0, zu], dir: [1, 0, 0], d: 0.06, color: 0x343a40 }));
        cyl(B(lay, fl, pk, 'steel'), [xb + 0.045, yc0, zu], [xIns, yc0, zu], 0.018, 10);
        const pth = [[xIns, yc0, zu], [EF - 0.16, yc0, zu], [EF - 0.16, HPY, zu], [EF - 0.16, HPY, z], [0.02, HPY, z]];
        tube(B(lay, fl, '', 'insul'), pth, 0.03, 14, { bend: 0.06, asPipe: 'hpLine' });
        for (const [xm, ym] of [[EF - 0.2, yc0], [EF - 0.08, HPY]]) cyl(B(lay, fl, '', mat === 'supply' ? 'handleRed' : 'handleBlue'), [xm, ym, mat === 'supply' && ym === HPY ? z : (ym === HPY ? z : zu)], [xm + 0.03, ym, ym === HPY ? z : zu], 0.0315, 16, false);
        // сливной кран в нижней точке трассы у блока
        cyl(B(lay, fl, pk, 'brass'), [EF - 0.16, yc0, zu], [EF - 0.16, yc0 - 0.06, zu], 0.012, 8);
        KA('ballValve', Object.assign({}, LO, { pos: [EF - 0.16, yc0 - 0.075, zu], dir: [0, -1, 0], d: 0.02, handle: 'lever', handleColor: mat === 'supply' ? 'red' : 'blue', label: mat === 'supply' ? 'Сливной кран (опорожнение трассы при остановке зимой)' : undefined }));
      }
      box(B(lay, fl, '', 'whitePl'), null, EF - 0.04, HPY, vH, 0.08, 0.3, 0.42);
      tube(B(lay, fl, '', 'graphite'), [[xc, yb + 0.3, zR], [xc, yb + 0.3, zR + 0.25], [EF - 0.07, yb + 0.3, zR + 0.25], [EF - 0.07, 0.95, zR + 0.25]], 0.007, 8, { bend: 0.05 });
      box(B(lay, fl, '', 'whitePl'), null, EF - 0.04, 1.05, zR + 0.25, 0.08, 0.2, 0.14);
      box(B(lay, fl, '', 'handleRed'), null, EF - 0.085, 1.07, zR + 0.25, 0.012, 0.05, 0.03);
      KA('cableGland', { layer: lay, node: 'ТН', floor: fl, pos: [EF - 0.07, 0.95, zR + 0.25], dir: [0, 1, 0], label: 'Кабельный ввод питания 380 В' });
      const nc = [xc, yb + 0.55, zc]; const vp = [xc - 2.1, padTop + 1.35, zc + 1.35];
      KN('ТН', { title: 'Наружный блок ТН: подключение, сливные краны, дренаж оттайки', key: 'heatPump', center: nc.map(r3), view: { pos: vp.map(r3), target: nc.map(r3) }, layer: lay });
      stats.hpLine = { from: xfP([xc, yc0, zc]).map(r3), wall: xfP([EF, HPY, vH]).map(r3) };
    }
  });
