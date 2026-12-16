
  // =====================================================================
  // 7. ГВС Т3 / рециркуляция Т4 / ХВС В1 — в полу (ярус A, A*), к приборам — вертикально из пола у стены
  // Сантехника: унитаз у стояка Ø110, поддон 900×900 с трапом под смесителем, раковины с сифонами, отводы Ø50 с уклоном 2 %
  // =====================================================================
  const RD = 0.016, RD4 = 0.014, WOFF = 0.045;
  const PD = (o) => Object.assign({ layer: 'dhw', pick: 'fcPipe', arrowsUp: true, bend: 0.03, det: { socket: true, clampN: null } }, o || {});
  const at3 = (P, y) => P.map((p) => [p[0], y, p[1]]);
  const fixBase = (f, mat) => { const F = fixFrame(f); const a = mat === 'dhw' ? -0.06 : (f.kind === 'toilet' ? 0.14 : 0.06); return fp(F, a, YA, WOFF); };
  const wetRooms = [...new Set(FIXS.map((f) => f.room))];
  const dOf = (p) => (DF_BR ? DF_BR[cellOf(p)] : 0);
  const roomEntries = [];
  if (DHWOUT.hot) {
    for (const rid of wetRooms.slice().sort((a, b) => Math.min(...FIXS.filter((f) => f.room === a).map((f) => dOf([fixBase(f, 'cold')[0], fixBase(f, 'cold')[2]]))) - Math.min(...FIXS.filter((f) => f.room === b).map((f) => dOf([fixBase(f, 'cold')[0], fixBase(f, 'cold')[2]]))))) {
      const fx = FIXS.filter((f) => f.room === rid).sort((p, q) => dOf([fixBase(p, 'cold')[0], fixBase(p, 'cold')[2]]) - dOf([fixBase(q, 'cold')[0], fixBase(q, 'cold')[2]]));
      const rm = roomById(rid); const q = ROOMI(rm);
      for (const mat of ['dhw', 'cold']) {
        const list = fx.filter((f) => mat === 'cold' || f.kind !== 'toilet'); if (!list.length) continue;
        const b0 = fixBase(list[0], mat);
        const src = mat === 'dhw' ? DHWOUT.hot : DHWOUT.cold;
        const P = route2(src, [b0[0], b0[2]], 'A', { half: 0.035, occ: 40, name: (mat === 'dhw' ? 'Т3 → ' : 'В1 → ') + rid });
        pipe(mat, at3(P, YA), RD, PD());
        if (mat === 'dhw') roomEntries.push({ rid, p: b0, len: P.length, d: dOf([b0[0], b0[2]]) });
        for (let k = 1; k < list.length; k++) {
          const b = fixBase(list[k], mat);
          const Pk = route2([b0[0], b0[2]], [b[0], b[2]], 'A', { half: 0.03, occ: 35, room: q, roomPen: 30, name: 'разводка ' + rid });
          pipe(mat, at3(Pk, YA), RD, PD({ bend: 0.02 }));
          KA('tee', { layer: 'dhw', node: null, pos: b0, dirMain: [0, 1, 0], dirBranch: nrm([Pk[1][0] - Pk[0][0], 0, Pk[1][1] - Pk[0][1]]), d: 2 * RD, dBranch: 2 * RD, color: SYS_COL[mat] });
        }
        const k = Math.max(1, Math.floor(P.length / 2)); const mm = P[k], mm0 = P[k - 1];
        if (mat === 'dhw') stats.pipes.push({ system: 'T3', label: 'Т3/В1', dn: 'PP-R Ø25', anchor: [(mm[0] + mm0[0]) / 2, YA, (mm[1] + mm0[1]) / 2].map(r3), dir: nrm([mm[0] - mm0[0], 0, mm[1] - mm0[1]]), floor: 0, note: 'ГВС/ХВС → ' + (rm ? rm.name : rid) + ' (в полу)' });
      }
    }
    // рециркуляция — от самой дальней точки разбора
    const far = roomEntries.slice().sort((a, b) => b.d - a.d)[0];
    if (far && DHWOUT.recirc) {
      const st = [far.p[0] + 0.0, far.p[2]];
      const P = route2(st, DHWOUT.recirc, 'A', { half: 0.03, occ: 40, name: 'Т4' });
      pipe('recirc', at3(P, YA), RD4, PD());
      stats.pipes.push({ system: 'T4', label: 'Т4', dn: 'PP-R Ø20', anchor: [P[Math.floor(P.length / 2)][0], YA, P[Math.floor(P.length / 2)][1]].map(r3), dir: [1, 0, 0], floor: 0, note: 'рециркуляция ГВС от ' + (roomById(far.rid) || {}).name });
    }
  }
  // ---- приборы ----
  function fixture(f) {
    const F = fixFrame(f); const lay = 'dhw', pk = 'fcPipe';
    const ch = B(lay, 0, pk, 'chrome'), br = B(lay, 0, pk, 'brass'), sn = B(lay, 0, pk, 'sanit');
    OWNTAG = f.id;
    for (const mat of (f.kind === 'toilet' ? ['cold'] : ['dhw', 'cold'])) {
      const a = mat === 'dhw' ? -0.06 : (f.kind === 'toilet' ? 0.14 : 0.06);
      const P = [fp(F, a, YA, WOFF), fp(F, a, f.yOut, WOFF)];
      pipe(mat, P, RD, { layer: lay, pick: pk, arrows: false, bend: 0.025, det: { socket: false, clampN: null } });
      const E = fp(F, a, f.yOut, WOFF);
      cyl(br, E, fp(F, a, f.yOut, WOFF + 0.035), 0.0125, 12); sphere(br, E, 0.016, 10, 6);
      KA('ballValve', { layer: lay, node: null, pos: fp(F, a, f.yOut, WOFF + 0.05), dir: f.n, d: 2 * RD * 0.8, handle: 'lever', handleColor: mat === 'dhw' ? 'red' : 'blue' });
    }
    box(B(lay, 0, pk, 'steel'), F, 0, f.yOut, 0.012, f.kind === 'toilet' ? 0.08 : 0.2, 0.04, 0.004);
    const rz = f.riser;
    const toRiser = (W1, y, rIn) => {           // горизонтальный отвод вдоль стены к стояку с уклоном 2 %
      if (!rz) return false;
      const rp = [rz[0], rz[1]]; const across = f.plane === 'x' ? Math.abs(rp[0] - f.face) : Math.abs(rp[1] - f.face);
      if (across > 0.3) return false;
      const R0 = f.plane === 'x' ? [W1[0], 0, rp[1]] : [rp[0], 0, W1[2]];
      const run = Math.hypot(R0[0] - W1[0], R0[2] - W1[2]); if (run > 2.6) return false;
      const yE = y - 0.02 * run;
      pipe('sewer', [W1, [R0[0], yE, R0[2]], [rp[0], yE - 0.004, rp[1]]], rIn, { layer: lay, pick: pk, arrows: false, bend: 0.05, det: { socket: true, color: 0x8d949b, clampN: null } });
      KA('tee', { layer: lay, node: null, pos: [rp[0], yE - 0.004, rp[1]], dirMain: [0, 1, 0], dirBranch: nrm([R0[0] - rp[0], 0, R0[2] - rp[1]]), d: 0.11, dBranch: 2 * rIn, color: 0x8d949b });
      return true;
    };
    if (f.kind === 'shower') {
      // смеситель, лейка на штанге, поддон 900×900 с трапом под смесителем
      for (const sg of [-1, 1]) cyl(ch, fp(F, sg * 0.06, f.yOut, WOFF + 0.035), fp(F, sg * 0.06, f.yOut, 0.1), 0.011, 12);
      cyl(ch, fp(F, -0.1, f.yOut, 0.11), fp(F, 0.1, f.yOut, 0.11), 0.027, 18);
      for (const sg of [-1, 1]) cyl(ch, fp(F, sg * 0.1, f.yOut, 0.11), fp(F, sg * 0.115, f.yOut, 0.11), 0.032, 18);
      cyl(ch, fp(F, 0, f.yOut - 0.025, 0.11), fp(F, 0, f.yOut - 0.07, 0.11), 0.01, 10);
      cyl(ch, fp(F, 0.3, 1.2, 0.035), fp(F, 0.3, 2.0, 0.035), 0.0125, 12);
      for (const y of [1.2, 2.0]) cyl(ch, fp(F, 0.3, y, 0.0), fp(F, 0.3, y, 0.04), 0.014, 10);
      cyl(ch, fp(F, 0.3, 1.62, 0.05), fp(F, 0.3, 1.8, 0.07), 0.016, 12);
      cyl(ch, fp(F, 0.3, 1.8, 0.07), fp(F, 0.3, 1.83, 0.075), 0.04, 18);
      hoseBase(lay, 0, pk, fp(F, 0, f.yOut - 0.07, 0.11), fp(F, 0.3, 1.62, 0.05), 0.02, 0.35, [0, -1, 0], [0, 1, 0]);
      box(sn, F, 0, 0.06, 0.45, 0.9, 0.06, 0.9);                                   // поддон
      box(B(lay, 0, pk, 'whitePl'), F, 0, 0.02, 0.45, 0.86, 0.04, 0.86);
      box(B(lay, 0, pk, 'steel'), F, 0, 0.092, 0.16, 0.14, 0.004, 0.14);          // решётка трапа — под смесителем
      const tr = fp(F, 0, 0.03, 0.16);
      cyl(B(lay, 0, pk, 'sewer'), fp(F, 0, 0.085, 0.16), tr, 0.045, 16);
      const W1 = fp(F, 0, 0.0, 0.16);
      if (!toRiser(W1, 0.0, 0.025)) pipe('sewer', [tr, W1, [W1[0], SLAB + 0.005, W1[2]]], 0.025, { layer: lay, pick: pk, arrows: false, bend: 0.04, det: { socket: false, color: 0x8d949b, clampN: null } });
      OWNTAG = null; return;
    }
    if (f.kind === 'toilet') {
      // подвесной/напольный унитаз со смывным бачком, выпуск Ø110 прямо в стояк
      box(sn, F, 0, 0.2, 0.36, 0.36, 0.4, 0.5);
      lathe(sn, [fp(F, 0, 0, 0.42)[0], fp(F, 0, 0, 0.42)[2]], [[0.001, 0.4], [0.17, 0.4], [0.19, 0.38], [0.19, 0.32], [0.001, 0.32]], 24);
      box(sn, F, 0, 0.62, 0.1, 0.38, 0.4, 0.16);
      box(B(lay, 0, pk, 'chrome'), F, 0.08, 0.83, 0.1, 0.06, 0.006, 0.03);
      hoseBase(lay, 0, pk, fp(F, 0.14, f.yOut, WOFF + 0.04), fp(F, 0.12, 0.45, 0.1), 0.016, 0.03, [0, 0, 1], [0, 1, 0]);
      const O = fp(F, 0, 0.11, 0.2), W1 = fp(F, 0, 0.11, 0.06);
      cyl(B(lay, 0, pk, 'sewer'), O, W1, 0.055, 18);
      if (!toRiser(W1, 0.11, 0.055)) pipe('sewer', [W1, [W1[0], SLAB + 0.005, W1[2]]], 0.055, { layer: lay, pick: pk, arrows: false, bend: 0.06, det: { socket: false, color: 0x8d949b, clampN: null } });
      OWNTAG = null; return;
    }
    const top = f.kind === 'kitchen' ? 0.86 : 0.85, mo = f.kind === 'kitchen' ? 0.17 : 0.09;
    if (f.kind === 'kitchen') {
      box(B(lay, 0, pk, 'steel'), F, 0, 0.865, 0.33, 0.5, 0.012, 0.4);
      box(B(lay, 0, pk, 'graphite'), F, 0, 0.87, 0.33, 0.42, 0.004, 0.32);
    } else {
      box(sn, F, 0, top - 0.065, 0.23, 0.56, 0.13, 0.44);
      box(B(lay, 0, pk, 'graphite'), F, 0, top + 0.001, 0.25, 0.42, 0.004, 0.3);
    }
    cyl(ch, fp(F, 0, top, mo), fp(F, 0, top + (f.kind === 'kitchen' ? 0.32 : 0.13), mo), 0.019, 14);
    cyl(ch, fp(F, 0, top + (f.kind === 'kitchen' ? 0.3 : 0.11), mo), fp(F, 0, top + (f.kind === 'kitchen' ? 0.3 : 0.11), mo + (f.kind === 'kitchen' ? 0.2 : 0.11)), 0.009, 10);
    for (const sg of [-1, 1]) hoseBase(lay, 0, pk, fp(F, sg * 0.06, f.yOut, WOFF + 0.035), fp(F, sg * 0.012, top - 0.13, mo), 0.018, 0.04, f.n, [0, 1, 0]);
    const tc = f.kind === 'kitchen' ? 0.33 : 0.25;
    cyl(ch, fp(F, 0, top - 0.13, tc), fp(F, 0, 0.62, tc), 0.016, 12);
    cyl(ch, fp(F, 0, 0.62, tc), fp(F, 0, 0.5, tc), 0.03, 16);                        // сифон
    tube(ch, [fp(F, 0, 0.58, tc), fp(F, 0, 0.58, 0.15)], 0.016, 12, { asPipe: 'trap' });
    const W0 = fp(F, 0, 0.58, 0.15), W1 = fp(F, 0, 0.45, 0.15);
    pipe('sewer', [W0, W1], 0.025, { layer: lay, pick: pk, arrows: false, bend: 0.04, det: { socket: false, color: 0x8d949b, clampN: null } });
    if (!toRiser(W1, 0.45, 0.025)) pipe('sewer', [W1, [W1[0], SLAB + 0.005, W1[2]]], 0.025, { layer: lay, pick: pk, arrows: false, bend: 0.04, det: { socket: false, color: 0x8d949b, clampN: null } });
    OWNTAG = null;
  }
  for (const f of FIXS) fixture(f);
  // кухонные столешницы (корпус + столешница) — без проходов труб насквозь
  for (const ct of COUNTERS) {
    const F = fixFrame(ct); const sink = FIXS.find((f) => f.room === ct.room && f.kind === 'kitchen');
    const ds = sink ? sink.c - ct.c : 0; const sgn = f0 => f0;
    void sgn;
    const ax = F.ax; const dirA = (ct.plane === 'x' ? ax[2] : ax[0]);       // знак оси кадра вдоль стены
    const off = ds * dirA;
    box(B('dhw', 0, 'fcPipe', 'whitePl'), F, 0, 0.41, 0.31, ct.len, 0.82, 0.58);
    // проём под мойку (дверцы сняты) и столешница
    box(B('dhw', 0, 'fcPipe', 'graphite'), F, off, 0.45, 0.6, 0.8, 0.7, 0.006);
    box(B('dhw', 0, 'fcPipe', 'graphite'), F, 0, 0.84, 0.31, ct.len + 0.02, 0.04, 0.64);
  }
  // стояки Ø110 (в плиту), ревизии
  for (const [rx, rz] of RISERS) {
    const sw = B('dhw', 0, 'fcPipe', 'sewer');
    cyl(sw, [rx, SLAB, rz], [rx, 0.85, rz], 0.055, 20);
    cyl(sw, [rx, 0.62, rz], [rx, 0.72, rz], 0.062, 20);
  }

  // =====================================================================
  // 8. ТЕРМОСТАТЫ (86×86 мм, +1.5 у двери, не над трубами/приборами) и проводные пульты ФК
  // =====================================================================
  stats.thermostats = [];
  {
    const lay = 'controls', pk = 'controller';
    const vertPipes = REG.pipes.filter((pp) => pp.pts.some((p, i) => i > 0 && Math.abs(p[1] - pp.pts[i - 1][1]) > 0.3));
    const nearPipe = (p) => {
      for (const pp of vertPipes) for (let i = 0; i < pp.pts.length - 1; i++) {
        const a = pp.pts[i], c = pp.pts[i + 1]; if (Math.abs(a[1] - c[1]) < 0.3) continue;
        if (Math.max(a[1], c[1]) < 0.9) continue;
        if (Math.hypot(a[0] - p[0], a[2] - p[2]) < 0.35) return true;
      }
      return false;
    };
    for (const rm of L.rooms) {
      if (isBoilerRm(rm) || !(rm.ufh || rm.fc)) continue;
      const r = mainRect(rm); const sides = sidesOf(r);
      const cands = [];
      for (const s of sides) for (const op of s.ops) if (op.type === 'door' || op.type === 'opening') for (const a of [op.to + 0.2, op.from - 0.2, op.to + 0.45, op.from - 0.45]) cands.push({ s, a, pr: op.type === 'door' ? 0 : 1 });
      for (const s of sides) for (const [a, b] of freeIntervals(s, { kinds: ['int'], opPad: 0.2, block: WALLUSE })) cands.push({ s, a: (a + b) / 2, pr: 2 });
      for (const s of sides) for (const [a, b] of freeIntervals(s, { kinds: ['int', 'ext'], opPad: 0.3, block: WALLUSE })) cands.push({ s, a: (a + b) / 2, pr: 3, ext: true });
      cands.sort((p, q) => p.pr - q.pr);
      let pick = null;
      for (const cd of cands) {
        const iv = freeIntervals(cd.s, { kinds: cd.ext ? ['int', 'ext'] : ['int'], opPad: 0.1, block: WALLUSE });
        if (!iv.some(([a, b]) => cd.a - 0.12 >= a && cd.a + (rm.fc ? 0.25 : 0.12) <= b)) continue;
        const p = cd.s.axis === 'z' ? [cd.s.line, 1.5, cd.a] : [cd.a, 1.5, cd.s.line];
        if (nearPipe(p)) continue;
        if (!rectsOf(rm).some((q) => inRect(q, p[0], p[2], 0.02))) continue;
        pick = { s: cd.s, a: cd.a, p }; break;
      }
      if (!pick) { stats.warnings.push(rm.name + ': нет места под термостат'); continue; }
      const f = sideFix(pick.s, pick.a); const F = fixFrame(f);
      const one = (da, label, scr) => {
        box(B(lay, 0, pk, 'whitePl'), F, da, 1.5, 0.011, 0.086, 0.086, 0.022);
        quad(B(lay, 0, pk, 'screen'), F, da, 1.51, 0.0225, scr ? 0.05 : 0.036, scr ? 0.03 : 0.022);
        box(B(lay, 0, pk, 'graphite'), F, da, 1.47, 0.023, 0.03, 0.006, 0.002);
        return fp(F, da, 1.5, 0.03).map(r3);
      };
      const at = one(0, 'Термостат', false);
      const rec = { room: rm.id, roomName: rm.name, pos: at, kind: rm.ufh ? 'термостат ТП (сервоприводы коллектора)' : 'термостат' };
      if (rm.fc) { const dA = (pick.s.axis === 'z' ? -pick.s.n : pick.s.n); rec.fcRemote = one(0.12 * dA, 'Пульт ФК', true); }
      stats.thermostats.push(rec);
      wallUse(pick.s.axis, pick.s.line, pick.a - 0.1, pick.a + 0.25, 'thermostat');
    }
    if (stats.thermostats.length) stats.equipmentAnchors.thermostat = stats.thermostats[0].pos;
  }
