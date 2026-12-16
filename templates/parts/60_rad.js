
  // =====================================================================
  // 6. РАДИАТОРЫ 50/40 °C — под окнами; полотенцесушители — на глухой стене С/У; лучи PE-Xa 16 от КР (ярус R)
  // =====================================================================
  const RR = 0.0125, RAD_HALF = 0.02, RAD_Y0 = 0.12, RAD_OFF = 0.05;
  const radFrame = (r) => {
    const nv = r.plane === 'x' ? [r.n, 0, 0] : [0, 0, r.n]; const aR = nrm(cross(UP, nv));
    const o = r.plane === 'x' ? [r.face, 0, r.c] : [r.c, 0, r.face];
    const P = (a, y, off) => [o[0] + aR[0] * a + nv[0] * off, y, o[2] + aR[2] * a + nv[2] * off];
    return { nv, aR, o, P, F: { o, ax: aR, ay: UP, az: nv } };
  };
  function radiatorBody(fr, sz, aM, offStub) {
    const lay = 'radiators', pk = 'radiator';
    const l = sz.l / 1000, h = sz.h / 1000, np = String(sz.type) === '33' ? 3 : 2, D = np === 3 ? 0.155 : 0.1;
    const en = B(lay, 0, pk, 'enamel'), gr = B(lay, 0, pk, 'graphite'), ch = B(lay, 0, pk, 'chrome'), wp = B(lay, 0, pk, 'whitePl');
    const F = fr.F, y0 = RAD_Y0, y1 = RAD_Y0 + h, ym = (y0 + y1) / 2;
    for (let k = 0; k < np; k++) { const off = RAD_OFF + 0.011 + k * (D - 0.022) / (np - 1); box(en, F, 0, ym, off, l, h, 0.02); if (k === np - 1) corr(en, F, -l / 2, l / 2, y0 + 0.004, y1 - 0.004, off + 0.0102, 0.033, 0.0035); }
    box(gr, F, 0, y1 - 0.03, RAD_OFF + D / 2, l - 0.02, 0.05, D - 0.045);
    const nb = Math.max(4, Math.round(l / 0.06));
    for (let k = 0; k <= nb; k++) box(en, F, -l / 2 + 0.01 + k * (l - 0.02) / nb, y1 + 0.003, RAD_OFF + D / 2, 0.006, 0.004, D - 0.006);
    box(en, F, 0, y1 + 0.003, RAD_OFF + 0.004, l, 0.006, 0.008); box(en, F, 0, y1 + 0.003, RAD_OFF + D - 0.004, l, 0.006, 0.008);
    for (const s of [-1, 1]) box(en, F, s * (l / 2 + 0.003), ym, RAD_OFF + D / 2, 0.005, h - 0.006, D);
    for (const s of [-1, 1]) for (const yy of [y0 + 0.06, y1 - 0.06]) box(gr, F, s * (l / 2 - 0.12), yy, RAD_OFF / 2 + 0.003, 0.035, 0.05, RAD_OFF - 0.006);
    const tv = fr.P(l / 2 + 0.003, y1 - 0.055, RAD_OFF + D / 2);
    cyl(ch, tv, add(tv, mul(fr.aR, 0.03)), 0.011, 12);
    cyl(wp, add(tv, mul(fr.aR, 0.03)), add(tv, mul(fr.aR, 0.105)), 0.026, 18);
    for (let k = 0; k < 5; k++) { const a0 = 0.04 + k * 0.013; cyl(B(lay, 0, pk, 'graphite'), add(tv, mul(fr.aR, a0)), add(tv, mul(fr.aR, a0 + 0.004)), 0.0268, 18, false); }
    const hv = B(lay, 0, pk, 'chrome');
    box(hv, F, aM, 0.08, offStub, 0.095, 0.04, 0.034);
    for (const s of [-1, 1]) {
      cyl(hv, fr.P(aM + s * RAD_HALF, 0.1, offStub), fr.P(aM + s * RAD_HALF, y0 + 0.006, offStub), 0.0095, 12);
      cyl(hv, fr.P(aM + s * 0.06, 0.08, offStub), fr.P(aM + s * 0.06, 0.08, offStub + 0.03), 0.007, 10);
      cyl(B(lay, 0, pk, s < 0 ? 'handleBlue' : 'handleRed'), fr.P(aM + s * 0.06, 0.08, offStub + 0.03), fr.P(aM + s * 0.06, 0.08, offStub + 0.04), 0.012, 10);
    }
    return { top: fr.P(0, y1 + 0.12, RAD_OFF + D / 2) };
  }
  function towelBody(fr, offStub) {
    const lay = 'radiators', pk = 'towelRail';
    const ch = B(lay, 0, pk, 'chrome'), y0 = 0.35, y1 = 1.15, wv = 0.23;
    for (const s of [-1, 1]) cyl(ch, fr.P(s * wv, y0, offStub), fr.P(s * wv, y1, offStub), 0.014, 14);
    for (let k = 0; k < 11; k++) { const y = y0 + 0.03 + k * (y1 - y0 - 0.06) / 10; cyl(ch, fr.P(-wv, y, offStub), fr.P(wv, y, offStub), 0.0095, 10, false); }
    for (const s of [-1, 1]) for (const y of [y0 + 0.1, y1 - 0.1]) { cyl(ch, fr.P(s * wv, y, offStub), fr.P(s * wv, y, 0.002), 0.006, 8); cyl(ch, fr.P(s * wv, y, 0.0), fr.P(s * wv, y, 0.008), 0.018, 14); }
    cyl(ch, fr.P(-wv, y0 + 0.03, offStub), fr.P(wv, y0 + 0.03, offStub), 0.0095, 10, false);
    for (const s of [-1, 1]) {
      cyl(ch, fr.P(s * RAD_HALF, y0 + 0.03, offStub), fr.P(s * RAD_HALF, 0.32, offStub), 0.009, 10);
      box(ch, fr.F, s * RAD_HALF, 0.3, offStub, 0.026, 0.04, 0.026);
      cyl(B(lay, 0, pk, s < 0 ? 'handleBlue' : 'handleRed'), fr.P(s * RAD_HALF, 0.3, offStub), fr.P(s * RAD_HALF + s * 0.035, 0.3, offStub), 0.009, 10);
    }
    return { top: fr.P(0, y1 + 0.1, offStub) };
  }
  const KR = MAN['КР'];
  if (KR) {
    const DFR = distField([cellOf(xz(KR, KR.wall + KR.n * 0.3, (KR.aA + KR.aB) / 2))]);
    const geo = RADP.map((r) => {
      const fr = radFrame(r); const isT = r.kind === 'towel';
      const sz = isT ? { type: 'лесенка', h: 800, l: 500, watts: 300, nominal: 500 } : r.size;
      const l = sz.l / 1000, D = String(sz.type) === '33' ? 0.155 : 0.1;
      const aM = isT ? 0 : l / 2 - 0.045, offStub = isT ? 0.065 : RAD_OFF + D / 2;
      const st = fr.P(aM, 0, offStub);
      return { r, fr, isT, sz, aM, offStub, stub: [st[0], st[2]], ap: (() => { const p = fr.P(aM, 0, 0.5); return [p[0], p[2]]; })() };
    });
    geo.map((g, i) => ({ g, i, a: alongOf(KR, g.ap) })).sort((p, q) => p.a - q.a).forEach((q, k) => { q.g.port = k; });
    geo.sort((a, b) => a.port - b.port);
    for (const g of geo) {
      const { r, fr, isT, sz, aM, offStub } = g;
      const rm = roomById(r.room);
      const yTop = isT ? 0.28 : 0.06;
      const body = isT ? towelBody(fr, offStub) : radiatorBody(fr, sz, aM, offStub);
      const zp = KR.ports[g.port];
      const S0 = xz(KR, KR.bar + KR.n * 0.02, zp), S1 = xz(KR, KR.wall + KR.n * 0.3, zp);
      const mid = route2(S1, g.ap, 'R', { half: 0.045, occ: 45, name: 'луч КР → ' + r.room });
      const C = dedupe2([S0, ...mid, g.stub]);
      const oA = offset2D(C, RAD_HALF), oB = offset2D(C, -RAD_HALF);
      const S2 = alongOf(KR, oA[0]) < alongOf(KR, oB[0]) ? oA : oB, R2 = S2 === oA ? oB : oA;
      let rayLen = 0;
      for (const [mat, P2, yBar] of [['supply', S2, KR.YS], ['ret', R2, KR.YR]]) {
        const a0 = alongOf(KR, P2[0]);
        const head = mat === 'supply'
          ? [p3(KR, KR.bar, yBar - 0.016, a0), p3(KR, KR.bar, yBar - 0.05, a0), p3(KR, KR.bar + KR.n * 0.045, yBar - 0.07, a0), p3(KR, KR.bar + KR.n * 0.045, YRR, a0)]
          : [p3(KR, KR.bar, yBar - 0.016, a0), p3(KR, KR.bar, YRR, a0)];
        const bodyP = P2.slice(1).map((q) => [q[0], YRR, q[1]]);
        const e = bodyP[bodyP.length - 1];
        const pts = [...head, ...bodyP, [e[0], yTop, e[2]]];
        pipe(mat, pts, RR, { layer: 'radiators', pick: 'radiator', bend: 0.05, det: { color: mat === 'supply' ? 0xc92a2a : 0x1864ab } });
        rayLen = Math.max(rayLen, plen(pts));
      }
      const id = (isT ? 'ПС-' : 'Р-') + (isT ? stats.towelRails.length + 1 : stats.radiators.length + 1);
      const rec = { id, room: r.room, roomName: rm ? rm.name : r.room, type: sz.type, h: sz.h, l: sz.l, watts: sz.watts, nominal: sz.nominal, port: g.port + 1, anchor: body.top.map(r3), floor: 0 };
      if (isT) stats.towelRails.push(rec); else stats.radiators.push(rec);
      stats.radLoops.push({ id: 'КР.' + (g.port + 1), to: id, room: r.room, roomName: rec.roomName, lengthM: Math.round(rayLen * 10) / 10, diam: 'PE-Xa 16×2,2' });
      g.rise = fr.P(aM, 0.3, offStub); g.rec = rec;
      if (g.port % 4 === 1) { const k = Math.max(1, Math.floor(C.length / 2)); const mm = C[k], mm0 = C[k - 1]; stats.pipes.push({ system: 'T1', label: 'Т1/Т2 · КР.' + (g.port + 1), dn: 'PE-Xa 16 → ' + id + ' · ' + (Math.round(rayLen * 10) / 10) + ' м', anchor: [(mm[0] + mm0[0]) / 2, YRR, (mm[1] + mm0[1]) / 2].map(r3), dir: nrm([mm[0] - mm0[0], 0, mm[1] - mm0[1]]), floor: 0, note: 'луч радиатора в полу' }); }
    }
    stats.radGeo = geo.map((g) => ({ room: g.r.room, rise: g.rise }));
    void DFR;
    // ---- коллектор КР ----
    {
      const lay = 'radiators', pk = 'radManifold', m = KR;
      const st = B(lay, 0, pk, 'steel'), br = B(lay, 0, pk, 'brass');
      for (const y of [m.YS, m.YR]) { cyl(st, p3(m, m.bar, y, m.aA), p3(m, m.bar, y, m.aB), 0.017, 18); cyl(br, p3(m, m.bar, y, m.aA - 0.012), p3(m, m.bar, y, m.aA), 0.019, 6); cyl(br, p3(m, m.bar, y, m.aA - 0.008), p3(m, m.bar, y + 0.05, m.aA - 0.008), 0.009, 10); }
      for (const a of [m.aA + 0.02, m.aB - 0.06]) mbox(B(lay, 0, pk, 'graphite'), m, m.wall + m.n * 0.012, (m.YS + m.YR) / 2, a, 0.016, m.YS - m.YR + 0.1, 0.03);
      for (const p of m.ports) {
        const zs = p - RAD_HALF, zr = p + RAD_HALF;
        cyl(B(lay, 0, pk, 'glassFl'), p3(m, m.bar, m.YS + 0.015, zs), p3(m, m.bar, m.YS + 0.1, zs), 0.010, 14);
        cyl(B(lay, 0, pk, 'handleRed'), p3(m, m.bar, m.YS + 0.045, zs), p3(m, m.bar, m.YS + 0.06, zs), 0.007, 10);
        cyl(br, p3(m, m.bar, m.YR + 0.012, zr), p3(m, m.bar, m.YR + 0.05, zr), 0.011, 6);
        cyl(B(lay, 0, pk, 'handleBlue'), p3(m, m.bar, m.YR + 0.05, zr), p3(m, m.bar, m.YR + 0.065, zr), 0.013, 12);
        KA('euroCone', { layer: lay, node: 'КР', floor: 0, pos: p3(m, m.bar, m.YS - 0.03, zs), dir: [0, -1, 0], d: 0.016, label: p === m.ports[0] ? 'Евроконус 16 · луч радиатора' : undefined });
        KA('euroCone', { layer: lay, node: 'КР', floor: 0, pos: p3(m, m.bar, m.YR - 0.03, zr), dir: [0, -1, 0], d: 0.016 });
      }
      cabinet(m, lay, pk, m.c0, m.c1, 0.3, 0.66);
      const LM = { layer: lay, node: 'КР', floor: 0 }; const nvm = p3(m, m.n, 0, 0), dA = mul(ALv(m), -1);
      KA('ballValve', Object.assign({}, LM, { pos: p3(m, m.bar, m.YS, m.aB - 0.03), dir: dA, d: 0.034, handle: 'butterfly', handleColor: 'red', up: nvm, label: 'Кран шаровой 1″ (подача Т1)' }));
      KA('ballValve', Object.assign({}, LM, { pos: p3(m, m.bar, m.YR, m.aB - 0.03), dir: dA, d: 0.034, handle: 'butterfly', handleColor: 'blue', up: nvm, label: 'Кран шаровой 1″ (обратка Т2)' }));
      for (const y of [m.YS, m.YR]) KA('airVent', Object.assign({}, LM, { pos: p3(m, m.bar, y + 0.055, m.aA - 0.008), up: UP, label: y === m.YS ? 'Воздухоотводчик + сливной кран' : undefined }));
      KA('thermoManometer', Object.assign({}, LM, { pos: add(p3(m, m.bar, m.YS, m.aB - 0.075), mul(nvm, 0.02)), dir: nvm, label: 'Термометр подачи 50 °C' }));
      const ac = (m.c0 + m.c1) / 2;
      const nc = p3(m, m.bar + m.n * 0.05, (m.YS + m.YR) / 2, ac), vp = add(add(nc, mul(nvm, 1.2)), add([0, 0.35, 0], mul(ALv(m), 0.3)));
      KN('КР', { title: 'Коллектор радиаторов КР (' + m.cnt + ' лучей, ниша в коробе)', key: 'radManifold', center: nc.map(r3), view: { pos: vp.map(r3), target: nc.map(r3) }, layer: lay });
      stats.manifolds.push({ id: 'КР', name: 'Коллектор радиаторов (лучевая система)', ports: m.cnt, anchor: p3(m, m.wall + m.n * 0.15, 1.04, ac).map(r3), floor: 0 });
      stats.equipmentAnchors.radManifold = p3(m, m.wall + m.n * 0.15, 1.06, ac).map(r3);
    }
  }
  // короба (обшивка 0.1 м) с нишами шкафов
  for (const N of NICHES) {
    if (!N.side || !N.mans.length) continue;
    const m0 = N.mans[0];
    const holes = N.mans.map((m) => [m.c0, m.c1, 0.3, 0.96]);
    // короб — на всю свободную длину простенка вокруг ниши (до проёмов/углов), но не меньше ниши + 0.15
    const ivs = freeIntervals(N.side, { kinds: ['int'], opPad: 0.08 });
    const iv = ivs.find(([a, b]) => a <= N.a0 + 0.01 && b >= N.a1 - 0.01) || [N.a0 - 0.15, N.a1 + 0.15];
    lining(m0, Math.max(iv[0], N.a0 - 1.2), Math.min(iv[1], N.a1 + 1.2), holes);
  }
  if (stats.radiators.length) stats.equipmentAnchors.radiator = stats.radiators[0].anchor;
  if (stats.towelRails.length) stats.equipmentAnchors.towelRail = stats.towelRails[0].anchor;
