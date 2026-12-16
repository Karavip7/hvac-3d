// ===== Инженерные аннотации (проект 2): марки помещений, контуры ТП, фанкойлы, выноски трубопроводов, марки оборудования, размеры =====
// buildAnnotations(ctx, house, heating) → { root, items: [{object, layer, floor}], labels: [{id, text, html, pos, layer, floor, priority}] }
function buildAnnotations(ctx, house, heating) {
  const L = (ctx && ctx.L) || LAYOUT;
  const EQ = (ctx && ctx.eq) || (typeof EQUIPMENT !== 'undefined' ? EQUIPMENT : {});
  const st = (heating && heating.stats) || {};
  const FY0 = (L.floorY && L.floorY[0]) || 0;
  const CEIL = FY0 + (L.ceilH || 3.0);
  const root = new THREE.Group(); root.name = 'annotations';
  const items = [], labels = [];

  const SYS = {
    T1: { hex: 0xe03131, css: '#e03131', mark: 'Т1' },
    T2: { hex: 0x1c7ed6, css: '#1c7ed6', mark: 'Т2' },
    X1: { hex: 0x0ca678, css: '#0ca678', mark: 'Х1' },
    X2: { hex: 0x087f5b, css: '#087f5b', mark: 'Х2' },
    KN: { hex: 0xae3ec9, css: '#ae3ec9', mark: 'Кн' },
    T3: { hex: 0xf08c00, css: '#f08c00', mark: 'Т3' },
    T4: { hex: 0xd9480f, css: '#d9480f', mark: 'Т4' },
    B1: { hex: 0x22b8cf, css: '#22b8cf', mark: 'В1' },
    HP: { hex: 0x7048e8, css: '#7048e8', mark: 'Т1/Т2' },
  };
  // допускаем и «старые» имена систем
  const SYS_ALIAS = { supply: 'T1', return: 'T2', ret: 'T2', dhw: 'T3', cw: 'B1', hp: 'HP', 'Т1': 'T1', 'Т2': 'T2', 'Х1': 'X1', 'Х2': 'X2', 'Кн': 'KN', 'Т3': 'T3', 'Т4': 'T4', 'В1': 'B1' };
  const sysOf = (s) => { const k = SYS[s] ? s : (SYS_ALIAS[s] || String(s || '').toUpperCase()); return SYS[k] ? k : 'T1'; };
  const COL = { room: '#6b7280', equip: '#111827', dim: '#374151', fc: '#0ca678' };

  // ---------- форматирование ----------
  function grp(n) { // 12000 → «12 000»
    if (n == null || !isFinite(n)) return '—';
    const s = String(Math.round(Math.abs(n))); let o = '';
    for (let i = 0; i < s.length; i++) { if (i && (s.length - i) % 3 === 0) o += ' '; o += s[i]; }
    return (n < 0 ? '−' : '') + o;
  }
  function dec(n, d) { if (n == null || !isFinite(n)) return '—'; return Number(n).toFixed(d).replace('.', ','); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function dot(color) { return '<i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:' + color + ';margin-right:5px;vertical-align:middle"></i>'; }
  function V(a) { return new THREE.Vector3(a[0], a[1], a[2]); }
  function okArr(a) { return Array.isArray(a) && a.length >= 3 && a.every((v) => isFinite(v)); }
  function addLabel(id, layer, floor, priority, pos, color, bold, rest) {
    const text = bold + (rest ? ' · ' + rest : '');
    const html = dot(color) + '<b>' + esc(bold) + '</b>' + (rest ? ' <span>' + esc(rest) + '</span>' : '');
    labels.push({ id, text, html, pos: pos.isVector3 ? pos : V(pos), layer, floor, priority, color });
    return labels[labels.length - 1];
  }
  function addItem(object, layer, floor) { root.add(object); items.push({ object, layer, floor }); }

  // ---------- линии (LineSegments по группам) ----------
  const lineBuckets = new Map();
  function seg(key, a, b) {
    let bk = lineBuckets.get(key);
    if (!bk) { bk = []; lineBuckets.set(key, bk); }
    bk.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  }
  function flushLines() {
    for (const [key, arr] of lineBuckets) {
      if (!arr.length) continue;
      const [layer, floorS, colS] = key.split('|');
      const floor = floorS === '0' ? 0 : floorS;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      const m = new THREE.LineBasicMaterial({ color: Number(colS), transparent: true, opacity: 0.95, depthTest: true });
      const ls = new THREE.LineSegments(g, m); ls.name = 'anno:' + key; ls.renderOrder = 3;
      ls.raycast = () => {};
      addItem(ls, layer, floor);
    }
  }

  const rooms = L.rooms || [];
  const roomById = (id) => rooms.find((r) => r.id === id);
  const areaOf = (r) => r.area || (r.rects || [r.rect]).reduce((s, q) => s + (q[2] - q[0]) * (q[3] - q[1]), 0);

  // =====================================================================
  // 1. Марки помещений: «Гостиная · 36,10 м² · Q=2600 Вт · Qх=4400 Вт»
  // =====================================================================
  rooms.forEach((r, i) => {
    try {
      const num = '1.' + String(i + 1).padStart(2, '0');
      const rect = r.rect || (r.rects && r.rects[0]);
      if (!rect) return;
      const parts = [dec(areaOf(r), 2) + ' м²'];
      if (r.load) parts.push('Q=' + grp(r.load) + ' Вт');
      if (r.cool) parts.push('Qх=' + grp(r.cool) + ' Вт');
      let cx = (rect[0] + rect[2]) / 2, cz = (rect[1] + rect[3]) / 2;
      const hs = house && Array.isArray(house.rooms) ? house.rooms.find((h) => h.id === r.id) : null;
      if (hs && hs.center && isFinite(hs.center.x)) { cx = hs.center.x; cz = hs.center.z; }
      addLabel('room-' + r.id, 'tagRooms', 0, 3, [cx, FY0 + 0.1, cz], COL.room, num + ' ' + r.name, parts.join(' · '));
    } catch (e) { /* пропустить */ }
  });

  // =====================================================================
  // 2. Контуры тёплого пола
  // =====================================================================
  (st.ufhLoops || []).forEach((u, i) => {
    if (!u || !okArr(u.anchor)) return;
    const id = u.id || ((u.manifold || 'К') + '.' + (u.port != null ? u.port : i + 1));
    const rest = [];
    if (u.lengthM != null) rest.push(grp(u.lengthM) + ' м');
    rest.push('шаг ' + Math.round((u.stepM || 0.15) * 1000));
    rest.push(u.diam || '16×2');
    if (u.flowLpm != null) rest.push(dec(u.flowLpm, 1) + ' л/мин');
    if (u.qW) rest.push(grp(u.qW) + ' Вт');
    const a = u.anchor.slice(); a[1] += 0.06;
    addLabel('ufh-' + i, 'tagUfh', 0, 2, a, SYS.T1.css, id, rest.join(' · '));
  });

  // =====================================================================
  // 3. Фанкойлы: «ФК-1 FP-2PGD · 3,5 кВт (нагр. 1,95)» — только настенные
  // =====================================================================
  (st.fancoils || []).forEach((f, i) => {
    if (!f || !okArr(f.anchor)) return;
    const r = roomById(f.room);
    const id = f.id || ('ФК-' + (i + 1));
    const rest = [f.model || ''];
    const fm = (typeof EQUIPMENT !== 'undefined' && EQUIPMENT.fcWall && EQUIPMENT.fcWall.models && EQUIPMENT.fcWall.models[f.model]) || {};
    const cw = f.coolW || fm.coolW;
    let kw = cw ? dec(cw / 1000, 1) + ' кВт' : '';
    if (r && r.cool) kw += (kw ? ' ' : '') + '(нагр. ' + dec(r.cool / 1000, 2) + ')';
    if (kw) rest.push(kw);
    const up = 0.3;   // все фанкойлы настенные — выноска вверх
    const a = f.anchor.slice(), lp = [a[0], a[1] + up, a[2]];
    seg('tagFC|0|' + SYS.X1.hex, a, lp);
    addLabel('fc-' + i, 'tagFC', 0, 2, lp, COL.fc, id, rest.filter(Boolean).join(' · '));
  });

  // =====================================================================
  // 3б. Радиаторы «Р-n · тип 22 500×1000 · 520 Вт (50/40)» и полотенцесушители «ПС-n · 300 Вт»
  // =====================================================================
  {
    const RS = (typeof EQUIPMENT !== 'undefined' && EQUIPMENT.radiator && Array.isArray(EQUIPMENT.radiator.sizes)) ? EQUIPMENT.radiator.sizes : [];
    const mm = (v) => (v == null ? null : (v < 10 ? Math.round(v * 1000) : Math.round(v)));
    (Array.isArray(st.radiators) ? st.radiators : []).forEach((rd, i) => {
      if (!rd || !okArr(rd.anchor)) return;
      const z = RS.find((q) => q.room === rd.room) || {};
      const id = rd.id || ('Р-' + (i + 1));
      const type = rd.type || z.type;
      const h = mm(rd.h != null ? rd.h : z.h), l = mm(rd.l != null ? rd.l : z.l);
      const w = rd.watts || rd.wattsReq || z.watts;
      const rest = [];
      if (type) rest.push('тип ' + type + (h && l ? ' ' + h + '×' + l : ''));
      else if (h && l) rest.push(h + '×' + l);
      if (w) rest.push(grp(w) + ' Вт (50/40)');
      const a = rd.anchor.slice(), lp = [a[0], a[1] + 0.25, a[2]];
      seg('tagRad|0|' + SYS.T1.hex, a, lp);
      addLabel('rad-' + i, 'tagRad', 0, 2, lp, SYS.T1.css, id, rest.join(' · '));
    });
    (Array.isArray(st.towelRails) ? st.towelRails : []).forEach((t, i) => {
      if (!t || !okArr(t.anchor)) return;
      const id = t.id || ('ПС-' + (i + 1));
      const a = t.anchor.slice(), lp = [a[0], a[1] + 0.2, a[2]];
      seg('tagRad|0|' + SYS.T1.hex, a, lp);
      addLabel('towel-' + i, 'tagRad', 0, 2, lp, SYS.T1.css, id, grp(t.watts || 300) + ' Вт');
    });
  }

  // =====================================================================
  // 4. Трубопроводы: выноски + стрелки направления (по 1 мешу на систему)
  // =====================================================================
  const arrowBuckets = new Map();
  const UPV = new THREE.Vector3(0, 1, 0);
  function arrowGeo(pos, dir, len) {
    const d = V(dir); if (d.lengthSq() < 1e-6) d.set(1, 0, 0); d.normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(UPV, d);
    const m = new THREE.Matrix4();
    const head = new THREE.ConeGeometry(0.035, 0.1, 12, 1);
    head.translate(0, len / 2 - 0.05, 0);
    const shaft = new THREE.CylinderGeometry(0.009, 0.009, len - 0.1, 8, 1);
    shaft.translate(0, -0.05, 0);
    m.compose(V(pos), q, new THREE.Vector3(1, 1, 1));
    head.applyMatrix4(m); shaft.applyMatrix4(m);
    return [head.toNonIndexed(), shaft.toNonIndexed()];
  }
  (st.pipes || []).forEach((p, i) => {
    if (!p || !okArr(p.anchor)) return;
    const sk = sysOf(p.system), S = SYS[sk];
    const floor = (p.floor === 'site') ? 'site' : 0;
    const dir = okArr(p.dir) ? p.dir : [1, 0, 0];
    // стрелка, слегка вынесенная от оси трубы, чтобы не тонуть в изоляции
    const ceilingRun = p.anchor[1] > CEIL - 0.6;
    const off = Math.abs(dir[1]) > 0.5 ? [0, 0, 0.07] : [0, ceilingRun ? -0.07 : 0.07, 0];
    const ap = [p.anchor[0] + off[0], p.anchor[1] + off[1], p.anchor[2] + off[2]];
    const key = sk + '|' + floor;
    let bk = arrowBuckets.get(key); if (!bk) { bk = { sk, floor, geos: [] }; arrowBuckets.set(key, bk); }
    try { bk.geos.push(...arrowGeo(ap, dir, 0.32)); } catch (e) { /* ignore */ }
    const lp = [ap[0] + off[0] * 2.5, ap[1] + off[1] * 2.5 + (ceilingRun ? -0.1 : 0.08), ap[2] + off[2] * 2.5];
    seg('tagPipes|' + floor + '|' + S.hex, ap, lp);
    const head = p.label ? String(p.label) : (S.mark + (p.dn ? ' ' + p.dn : ''));
    const rest = p.label && p.dn && String(p.label).indexOf(p.dn) < 0 ? p.dn : (p.note || '');
    addLabel('pipe-' + i, 'tagPipes', floor, 1, lp, S.css, head, rest);
  });
  for (const bk of arrowBuckets.values()) {
    if (!bk.geos.length) continue;
    let g = null;
    try { g = bk.geos.length === 1 ? bk.geos[0] : mergeGeometries(bk.geos, false); } catch (e) { g = null; }
    if (!g) continue;
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: SYS[bk.sk].hex }));
    m.name = 'anno:arrows:' + bk.sk + ':' + bk.floor; m.renderOrder = 3; m.raycast = () => {};
    addItem(m, 'tagPipes', bk.floor);
  }

  // =====================================================================
  // 5. Марки оборудования
  // =====================================================================
  function num(re, s, def) { const m = re.exec(String(s || '')); return m ? m[1] : def; }
  const e = (k) => EQ[k] || {};
  const hpModel = String(e('heatPump').model || 'ТН').split(' ')[0];
  const hpKw = e('heatPump').kw || num(/(\d+(?:[.,]\d+)?)\s*кВт/, (e('heatPump').specs || []).map((x) => x[1]).join(' '), null) || num(/-(\d+)/, hpModel, '');
  const TAGS = {
    heatPump: ['ТН-1', hpModel + (hpKw ? ' · ' + hpKw + ' кВт' : '') + ' · тепло / холод / ГВС', 'site'],
    dhwTank: ['Б-1', 'Бойлер ГВС ' + num(/(\d+)\s*л/, e('dhwTank').title, '300') + ' л', 0],
    bufferTank: ['БЕ-1', 'Буфер ' + num(/(\d+)\s*л/, e('bufferTank').title, '150') + ' л', 0],
    pumpGroupUFH: ['Н-1', 'Смесительная группа · ТП', 0],
    pumpGroupFC: ['Н-2', 'Прямая группа · фанкойлы', 0],
    expansionTank: ['РБ-1', 'Расширительные баки', 0],
    safetyGroup: ['ГБ-1', 'Группа безопасности 3 бар', 0],
    filter: ['Ф-1', 'Магнитный шламоотделитель', 0],
    controller: ['АУ-1', 'Контроллер ТН + термостаты', 0],
  };
  const A = st.equipmentAnchors || {};
  for (const k of Object.keys(TAGS)) {
    const a = A[k]; if (!okArr(a)) continue;
    const [mark, txt, floor] = TAGS[k];
    const lp = [a[0], a[1] + 0.22, a[2]];
    seg('tagEquip|' + floor + '|' + 0x111827, a, lp);
    const lb = addLabel('eq-' + k, 'tagEquip', floor, 1, lp, COL.equip, mark, txt);
    lb.key = k;
  }
  // коллекторы — каждый отдельно
  const mans = Array.isArray(st.manifolds) ? st.manifolds : [];
  mans.forEach((mf, i) => {
    if (!mf || !okArr(mf.anchor)) return;
    const lp = [mf.anchor[0], mf.anchor[1] + 0.25, mf.anchor[2]];
    seg('tagEquip|0|' + 0x111827, mf.anchor, lp);
    const lb = addLabel('man-' + i, 'tagEquip', 0, 1, lp, COL.equip, mf.id || ('К' + (i + 1)), 'Коллектор ТП · ' + (mf.ports || '?') + ' вых.');
    lb.key = 'ufhManifold';
  });
  if (!mans.length && okArr(A.ufhManifold)) {
    const a = A.ufhManifold, lp = [a[0], a[1] + 0.25, a[2]];
    seg('tagEquip|0|' + 0x111827, a, lp);
    addLabel('eq-ufhManifold', 'tagEquip', 0, 1, lp, COL.equip, 'К1/К2', 'Коллекторы ТП').key = 'ufhManifold';
  }

  // регуляторы: комнатные термостаты ТП и пульты фанкойлов (stats.controls: [{anchor, kind, id, room}])
  const ctrls = Array.isArray(st.controls) ? st.controls : [];
  ctrls.forEach((c, i) => {
    if (!c || !okArr(c.anchor)) return;
    const fc = /fc|fan|фанк/i.test(c.kind || '');
    const lp = [c.anchor[0], c.anchor[1] + 0.16, c.anchor[2]];
    seg('tagCtrl|0|' + 0x111827, c.anchor, lp);
    const mark = c.id || (fc ? 'ПУ' : 'Т') + (i + 1);
    const lb = addLabel('ctrl-' + i, 'tagCtrl', 0, 0, lp, fc ? COL.fc : COL.equip, mark, (fc ? 'Пульт фанкойла' : 'Термостат ТП') + (c.room ? ' · ' + c.room : ''));
    lb.key = 'controller';
  });

  // =====================================================================
  // 6. Размеры и отметки
  // =====================================================================
  const DIM = 0x374151, gY = (L.groundY != null ? L.groundY : -0.45) + 0.02;
  // размерная линия с выносными и засечками 45°
  function dimLine(layerFloor, a, b, offDir, off, text, id) {
    const k = 'dims|' + layerFloor + '|' + DIM;
    const o = [offDir[0] * off, offDir[1] * off, offDir[2] * off];
    const A2 = [a[0] + o[0], a[1] + o[1], a[2] + o[2]], B2 = [b[0] + o[0], b[1] + o[1], b[2] + o[2]];
    seg(k, A2, B2);
    const ex = 0.15;
    if (off > 0.05) {
      seg(k, [a[0] + offDir[0] * 0.1, a[1] + offDir[1] * 0.1, a[2] + offDir[2] * 0.1], [A2[0] + offDir[0] * ex, A2[1] + offDir[1] * ex, A2[2] + offDir[2] * ex]);
      seg(k, [b[0] + offDir[0] * 0.1, b[1] + offDir[1] * 0.1, b[2] + offDir[2] * 0.1], [B2[0] + offDir[0] * ex, B2[1] + offDir[1] * ex, B2[2] + offDir[2] * ex]);
    }
    const d = [B2[0] - A2[0], B2[1] - A2[1], B2[2] - A2[2]]; const ln = Math.hypot(d[0], d[1], d[2]) || 1;
    const u = [d[0] / ln, d[1] / ln, d[2] / ln];
    const t = 0.09;
    const s = [(u[0] + offDir[0]) * t, (u[1] + offDir[1]) * t, (u[2] + offDir[2]) * t];
    for (const P of [A2, B2]) seg(k, [P[0] - s[0], P[1] - s[1], P[2] - s[2]], [P[0] + s[0], P[1] + s[1], P[2] + s[2]]);
    const mid = [(A2[0] + B2[0]) / 2 + offDir[0] * 0.14, (A2[1] + B2[1]) / 2 + 0.05 + offDir[1] * 0.14, (A2[2] + B2[2]) / 2 + offDir[2] * 0.14];
    const fl = layerFloor === 'site' ? 'site' : 0;
    labels.push({ id, text, html: '<b>' + esc(text) + '</b>', pos: V(mid), layer: 'dims', floor: fl, priority: 2, color: COL.dim, dim: true });
  }
  const EXT = Array.isArray(L.ext) && L.ext.length > 2 ? L.ext : null;
  const BB = L.bbox || { x0: 0, x1: 15.55, z0: 0, z1: 16.5 };
  // цепочка по сторонам полигона (наружу на 1.2 м)
  let fullX = false, fullZ = false;   // сторона контура уже равна габариту → общий размер не дублируем
  if (EXT) {
    let a2 = 0; for (let i = 0; i < EXT.length; i++) { const p = EXT[i], q = EXT[(i + 1) % EXT.length]; a2 += p[0] * q[1] - q[0] * p[1]; }
    const sg = a2 >= 0 ? 1 : -1;   // ориентация обхода контура
    for (let i = 0; i < EXT.length; i++) {
      const a = EXT[i], b = EXT[(i + 1) % EXT.length];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      if (len < 0.3) continue;
      const ox = sg * dz / len, oz = -sg * dx / len; // наружу при любом направлении обхода
      if (Math.abs(dz) < 1e-6 && Math.abs(len - (BB.x1 - BB.x0)) < 0.02 && Math.abs(a[1] - BB.z0) < 0.02) fullX = true;
      if (Math.abs(dx) < 1e-6 && Math.abs(len - (BB.z1 - BB.z0)) < 0.02 && Math.abs(a[0] - BB.x0) < 0.02) fullZ = true;
      dimLine('site', [a[0], gY, a[1]], [b[0], gY, b[1]], [ox, 0, oz], 1.2, grp(len * 1000), 'dim-e' + i);
    }
  }
  // общие габариты (наружу на 2.6 м)
  if (!fullX) dimLine('site', [BB.x0, gY, BB.z0], [BB.x1, gY, BB.z0], [0, 0, -1], 2.6, grp((BB.x1 - BB.x0) * 1000), 'dim-X');
  if (!fullZ) dimLine('site', [BB.x0, gY, BB.z0], [BB.x0, gY, BB.z1], [-1, 0, 0], 2.6, grp((BB.z1 - BB.z0) * 1000), 'dim-Z');
  // высотные отметки на юго-западном углу: треугольник + полка
  {
    const x = BB.x0 - 0.35, z = BB.z1 + 0.35, k = 'dims|site|' + DIM;
    const roof = L.roofTop != null ? L.roofTop : CEIL + 0.25;
    const par = L.parapetTop != null ? L.parapetTop : roof + 0.5;
    const marks = [[L.groundY != null ? L.groundY : -0.45, '−0,450 (земля)'], [FY0, '±0,000'], [CEIL, '+' + dec(CEIL, 3)], [par, '+' + dec(par, 3) + ' (парапет)']];
    marks.forEach(([y, txt], i) => {
      const h = 0.14, w = 0.09;
      seg(k, [x, y, z], [x + w, y + h, z]); seg(k, [x, y, z], [x - w, y + h, z]); seg(k, [x - w, y + h, z], [x - 1.0, y + h, z]);
      seg(k, [x + 0.12, y, z], [x + 0.5, y, z]);
      labels.push({ id: 'lvl-' + i, text: txt, html: '<b>' + esc(txt) + '</b>', pos: V([x - 0.6, y + h + 0.1, z]), layer: 'dims', floor: 'site', priority: 2, color: COL.dim, dim: true });
    });
    dimLine('site', [BB.x0, FY0, BB.z1], [BB.x0, CEIL, BB.z1], [-1, 0, 0], 1.4, grp((CEIL - FY0) * 1000), 'dim-h1');
    dimLine('site', [BB.x0, CEIL, BB.z1], [BB.x0, par, BB.z1], [-1, 0, 0], 1.4, grp((par - CEIL) * 1000), 'dim-h2');
  }

  flushLines();
  return { root, items, labels };
}
