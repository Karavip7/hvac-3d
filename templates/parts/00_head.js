// ===== HEATING v7: ТН воздух–вода + тёплый пол + ГВС + охлаждение фанкойлами (одноэтажный дом) =====
// Публичная функция: buildHeating(ctx). Все хелперы — внутри.
// v8: всё строится ТОЛЬКО по LAYOUT/EQUIPMENT (правила — v7/RULES.md): сетка трассировки плана + A*,
// автоматическое размещение коллекторов, приборов, фанкойлов, сантехники, термостатов; котельная — в локальном кадре.
function buildHeating(ctx) {
  const L = ctx.L, EQ = ctx.eq || {}, MS = ctx.mats || {};
  const LOW = ctx.quality === 'low';
  const root = new THREE.Group(); root.name = 'heating';
  const items = [], pickables = [], fans = [];
  const stats = { ufhLoops: [], manifolds: [], fancoils: [], pipes: [], equipmentAnchors: {}, totals: {}, warnings: [], drawCalls: 0 };
  // Отметки (стадия монтажа, стяжки нет): плита −0.12, ЭППС 50 мм до −0.07, ось труб ТП −0.062
  const SLAB = -0.12, INS_T = 0.05, INS = SLAB + INS_T, PY = INS + 0.008;
  const MAIN_Y = -0.094;                         // ярус A: магистрали, ГВС/ХВС, лучи ФК — в слое утеплителя
  const CEIL = (L.ceilH != null ? L.ceilH : 3.0);
  const UP = [0, 1, 0];
  const r3 = (v) => Math.round(v * 1000) / 1000;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const roomById = (id) => L.rooms.find((r) => r.id === id);
  const dimOf = (key, prop, def) => {
    const e = EQ[key]; const d = e && e.dims; const v = d ? d[prop] : undefined;
    return (typeof v === 'number' && isFinite(v) && v > 0) ? v : def;
  };

  // ---------------- векторная математика (чистые числа) ----------------
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const nrm = (a) => { const l = len(a); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; };
  function basisFrom(axis) {
    const t = nrm(axis); const ref = Math.abs(t[1]) < 0.9 ? UP : [1, 0, 0];
    const u = nrm(cross(t, ref)); const w = cross(t, u); return [t, u, w];
  }
  // Локальная система: ax — вдоль, ay — вверх, az — нормаль (правая тройка)
  const WF = { o: [0, 0, 0], ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1] };
  function frame(o, n) { const ax = cross(UP, n); return { o, ax, ay: UP, az: n }; }
  const fp = (F, x, y, z) => [F.o[0] + F.ax[0] * x + F.ay[0] * y + F.az[0] * z, F.o[1] + F.ax[1] * x + F.ay[1] * y + F.az[1] * z, F.o[2] + F.ax[2] * x + F.ay[2] * y + F.az[2] * z];
  const fn = (F, x, y, z) => [F.ax[0] * x + F.ay[0] * y + F.az[0] * z, F.ax[1] * x + F.ay[1] * y + F.az[1] * z, F.ax[2] * x + F.ay[2] * y + F.az[2] * z];

  // ---------------- процедурные текстуры ----------------
  function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function mkTex(c, srgb, rep) {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4; if (rep) t.repeat.set(rep[0], rep[1]);
    return t;
  }
  function chevrons(g, w, h) {
    for (let k = 0; k < 2; k++) for (let half = 0; half < 2; half++) {
      const x0 = k * (w / 2) + 30, yc = h * (half * 0.5 + 0.25), hh = h * 0.2;
      g.beginPath(); g.moveTo(x0, yc - hh); g.lineTo(x0 + 34, yc); g.lineTo(x0, yc + hh);
      g.lineTo(x0 + 20, yc + hh); g.lineTo(x0 + 54, yc); g.lineTo(x0 + 20, yc - hh); g.closePath(); g.fill();
    }
  }
  const flowMap = (() => {
    const w = 256, h = 64, c = mkCanvas(w, h), g = c.getContext('2d');
    g.fillStyle = 'rgb(208,208,208)'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgb(255,255,255)'; chevrons(g, w, h);
    return mkTex(c, true, [2.5, 1]);
  })();
  const flowEmi = (() => {
    const w = 256, h = 64, c = mkCanvas(w, h), g = c.getContext('2d');
    g.fillStyle = '#000000'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff'; chevrons(g, w, h);
    return mkTex(c, true, [2.5, 1]);
  })();
  const screenTex = (() => {
    const c = mkCanvas(256, 128), g = c.getContext('2d');
    g.fillStyle = '#03080d'; g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#1d5a7a'; g.lineWidth = 4; g.strokeRect(6, 6, 244, 116);
    g.fillStyle = '#62d6ff'; g.font = 'bold 56px sans-serif'; g.fillText('45.2°', 22, 74);
    g.font = '22px sans-serif'; g.fillStyle = '#9fe8a8'; g.fillText('1.8 bar  ▲ ТН', 24, 108);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const gaugeTex = (() => {
    const c = mkCanvas(128, 128), g = c.getContext('2d');
    g.fillStyle = '#f7f7f4'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#222'; g.lineWidth = 3;
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * (0.75 + 1.5 * i / 10);
      g.beginPath(); g.moveTo(64 + Math.cos(a) * 44, 64 + Math.sin(a) * 44); g.lineTo(64 + Math.cos(a) * 54, 64 + Math.sin(a) * 54); g.stroke();
    }
    g.strokeStyle = '#d02020'; g.lineWidth = 4; g.beginPath(); g.moveTo(64, 64);
    g.lineTo(64 + Math.cos(Math.PI * 1.6) * 46, 64 + Math.sin(Math.PI * 1.6) * 46); g.stroke();
    g.fillStyle = '#222'; g.beginPath(); g.arc(64, 64, 6, 0, Math.PI * 2); g.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const foilTex = (() => {
    // Плита ЭППС с фольгой: 1 текстура = 1 м × 1 м; разметка сетки 5 см, усиленная каждые 50 см, стыки плит 1.0 × 0.5 м
    const S = LOW ? 256 : 512, c = mkCanvas(S, S), g = c.getContext('2d'), k = S / 1.0;
    const gr = g.createLinearGradient(0, 0, S, S); gr.addColorStop(0, '#c3ccd6'); gr.addColorStop(0.5, '#d3dae2'); gr.addColorStop(1, '#bfc9d3');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 900; i++) { const x = Math.random() * S, y = Math.random() * S, w = 4 + Math.random() * 30; g.fillStyle = 'rgba(255,255,255,' + (Math.random() * 0.08).toFixed(3) + ')'; g.fillRect(x, y, w, 1 + Math.random() * 2); }
    g.strokeStyle = 'rgba(40,70,120,0.33)'; g.lineWidth = Math.max(1, S / 512);
    for (let i = 0; i <= 20; i++) { const q = Math.round(i * 0.05 * k) + 0.5; g.beginPath(); g.moveTo(q, 0); g.lineTo(q, S); g.stroke(); g.beginPath(); g.moveTo(0, q); g.lineTo(S, q); g.stroke(); }
    g.strokeStyle = 'rgba(30,60,130,0.6)'; g.lineWidth = Math.max(1.5, S / 256);
    for (const q of [0.5 * k]) { g.beginPath(); g.moveTo(q, 0); g.lineTo(q, S); g.stroke(); g.beginPath(); g.moveTo(0, q); g.lineTo(S, q); g.stroke(); }
    g.fillStyle = 'rgba(30,60,130,0.55)'; g.font = Math.round(S / 40) + 'px sans-serif';
    for (let i = 0; i < 10; i++) for (let j = 0; j < 2; j++) g.fillText(String(5 + i * 5), i * 0.1 * k + 3, j * 0.5 * k + S / 34);
    g.fillStyle = 'rgba(200,40,40,0.55)'; for (let j = 0; j < 2; j++) g.fillRect(0.62 * k, (j * 0.5 + 0.23) * k, 0.18 * k, S / 120);
    g.fillStyle = 'rgba(20,25,35,0.75)'; g.fillRect(0, 0, S, Math.max(2, S / 200)); g.fillRect(0, S / 2, S, Math.max(2, S / 200)); g.fillRect(0, 0, Math.max(2, S / 200), S);
    return mkTex(c, true, [1, 1]);
  })();

  // ---------------- материалы (цвета систем по контракту) ----------------
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const phys = (o) => new THREE.MeshPhysicalMaterial(o);
  const flowMat = (color, emi, rough) => std({ color, roughness: rough != null ? rough : 0.4, metalness: 0.02, map: flowMap, emissive: emi, emissiveMap: flowEmi, emissiveIntensity: 0.45 });
  const M = {
    supply: flowMat(0xe03131, 0xff7a6a), ret: flowMat(0x1c7ed6, 0x7fb4ff),
    fcSup: flowMat(0x0ca678, 0x63e6be, 0.75), fcRet: flowMat(0x087f5b, 0x38d9a9, 0.75),
    cond: flowMat(0xae3ec9, 0xe599f7, 0.6),
    dhw: flowMat(0xf08c00, 0xffc078, 0.7), recirc: flowMat(0xd9480f, 0xff8c5a, 0.7), cold: flowMat(0x22b8cf, 0x99e9f2, 0.7),
    ufh: std({ color: 0xffffff, vertexColors: true, roughness: 0.38, metalness: 0.0, map: flowMap, emissive: 0xffffff, emissiveMap: flowEmi, emissiveIntensity: 0.3 }),
    insul: std({ color: 0x343a40, roughness: 0.92 }),
    brass: std({ color: 0xc9a14c, metalness: 1, roughness: 0.32 }),
    chrome: MS.chrome || std({ color: 0xf2f2f2, metalness: 1, roughness: 0.08 }),
    steel: MS.steelBrushed || std({ color: 0xb9bdc2, metalness: 1, roughness: 0.35 }),
    enamel: phys({ color: 0xf1f1ee, roughness: 0.3, metalness: 0.05, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
    cassette: std({ color: 0xf8f9fa, roughness: 0.4, metalness: 0.02 }),
    casing: phys({ color: 0xd4d7d9, roughness: 0.42, metalness: 0.35, clearcoat: 0.3, clearcoatRoughness: 0.4 }),
    graphite: std({ color: 0x43474c, roughness: 0.5, metalness: 0.3 }),
    shroud: std({ color: 0x1c1e20, roughness: 0.6, side: THREE.DoubleSide }),
    whitePl: std({ color: 0xeeeeea, roughness: 0.42 }),
    redTank: phys({ color: 0xbf1f1f, roughness: 0.3, clearcoat: 0.7 }),
    blueTank: phys({ color: 0x1f56b8, roughness: 0.3, clearcoat: 0.7 }),
    dhwShell: phys({ color: 0x74c0fc, roughness: 0.35, metalness: 0.05, clearcoat: 0.5 }),
    bufShell: std({ color: 0x2b2f33, roughness: 0.85 }),             // буфер в антиконденсатной изоляции
    pumpGreen: phys({ color: 0x2f8f55, roughness: 0.35, clearcoat: 0.5 }),
    pumpRed: phys({ color: 0xb81e22, roughness: 0.35, clearcoat: 0.5 }),
    castIron: std({ color: 0x3f454c, roughness: 0.55, metalness: 0.6 }),
    glassFl: phys({ color: 0xe8f4ff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.38, depthWrite: false }),
    screen: std({ color: 0x050a10, roughness: 0.2, emissive: 0xffffff, emissiveMap: screenTex, emissiveIntensity: 1.0 }),
    gauge: std({ color: 0xffffff, roughness: 0.3, map: gaugeTex }),
    foil: std({ color: 0xf2f5f8, metalness: 0.35, roughness: 0.5, map: foilTex }),
    damper: std({ color: 0x4f8ee8, roughness: 0.95 }),
    concrete: MS.concrete || std({ color: 0x9c9b96, roughness: 0.9 }),
    fan: std({ color: 0x26282b, roughness: 0.45, metalness: 0.1, side: THREE.DoubleSide }),
    grille: std({ color: 0x2b2e31, metalness: 0.6, roughness: 0.4 }),
    lamp: std({ color: 0xffffff, emissive: 0xfff3dd, emissiveIntensity: 1.4 }),
    ledG: std({ color: 0x20ff60, emissive: 0x20ff60, emissiveIntensity: 2.0 }),
    handleRed: std({ color: 0xd02424, roughness: 0.45 }),
    handleBlue: std({ color: 0x2456c8, roughness: 0.45 }),
    cabinet: std({ color: 0xe9ecef, roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide }),
    gravel: std({ color: 0x8f8e88, roughness: 1.0 }),
    drainW: std({ color: 0xced4da, roughness: 0.5 }),
    sewer: std({ color: 0x8d949b, roughness: 0.62 }),
    sanit: phys({ color: 0xfbfbf9, roughness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
  };
  const CAST = new Set(['enamel', 'casing', 'graphite', 'pumpGreen', 'pumpRed', 'redTank', 'blueTank', 'dhwShell', 'bufShell', 'whitePl', 'castIron', 'concrete', 'cabinet', 'chrome', 'brass', 'insul', 'fan', 'cassette']);

  // ---------------- детали узлов (src/details.js, API createDetails — см. CONTRACT7 v7b) ----------------
  const K = (() => {
    if (typeof createDetails !== 'function') return null;
    try { return createDetails(ctx); } catch (e) { stats.warnings.push('createDetails: ' + (e && e.message)); return null; }
  })();
  let kErr = 0;
  // ---- локальный кадр (котельная/наружный блок строятся в осях u — вдоль стены групп, v — от неё; затем переносятся в мир) ----
  let XF = null;
  const xfP = (p) => (XF ? [XF.o[0] + XF.eu[0] * p[0] + XF.ev[0] * p[2], p[1], XF.o[1] + XF.eu[1] * p[0] + XF.ev[1] * p[2]] : p);
  const xfD = (d) => (XF ? [XF.eu[0] * d[0] + XF.ev[0] * d[2], d[1], XF.eu[1] * d[0] + XF.ev[1] * d[2]] : d);
  const XP_KEYS = ['pos', 'from', 'to', 'center'], XD_KEYS = ['dir', 'up', 'dirIn', 'dirOut', 'dirMain', 'dirBranch', 'dirFrom', 'dirTo', 'normal', 'side'];
  function xfOpts(o) {
    if (!XF || !o) return o; const q = Object.assign({}, o);
    for (const k of XP_KEYS) if (Array.isArray(q[k])) q[k] = xfP(q[k]);
    for (const k of XD_KEYS) if (Array.isArray(q[k])) q[k] = xfD(q[k]);
    if (q.view) q.view = { pos: xfP(q.view.pos), target: xfP(q.view.target) };
    return q;
  }
  function KA(type, opts) {
    if (!K) return;
    opts = xfOpts(opts);
    try { K.add(type, opts); } catch (e) { if (kErr++ < 6) stats.warnings.push('details.add(' + type + '): ' + (e && e.message)); }
  }
  function KN(id, def) {
    if (!K) return;
    def = xfOpts(def);
    try { K.node(id, def); } catch (e) { if (kErr++ < 6) stats.warnings.push('details.node(' + id + '): ' + (e && e.message)); }
  }
  // нормаль «от трубы к ближайшей стене» (для хомутов), перпендикулярная оси трубы
  function nearestWallN(p, t) {
    let best = null;
    for (const rm of L.rooms) {
      for (const r of (rm.rects || [rm.rect])) {
        if (p[0] < r[0] - 0.02 || p[0] > r[2] + 0.02 || p[2] < r[1] - 0.02 || p[2] > r[3] + 0.02) continue;
        for (const [d, n] of [[p[0] - r[0], [-1, 0, 0]], [r[2] - p[0], [1, 0, 0]], [p[2] - r[1], [0, 0, -1]], [r[3] - p[2], [0, 0, 1]]]) {
          if (t && Math.abs(n[0] * t[0] + n[2] * t[2]) > 0.1) continue;
          if (!best || d < best.d) best = { d, n };
        }
      }
    }
    return best || { d: Infinity, n: [0, 1, 0] };
  }
  // пересечения горизонтального отрезка трассы с перегородками → гильзы
  function wallCrossings(a, c) {
    const out = [];
    if (Math.abs(a[1] - c[1]) > 0.05) return out;
    for (const w of L.walls) {
      const vert = Math.abs(w.a[0] - w.b[0]) < 1e-6;          // стена вдоль Z (x = const)
      if (vert) {
        const x = w.a[0]; if ((a[0] - x) * (c[0] - x) >= 0 || Math.abs(c[0] - a[0]) < 1e-6) continue;
        const f = (x - a[0]) / (c[0] - a[0]); const z = a[2] + (c[2] - a[2]) * f;
        if (z < Math.min(w.a[1], w.b[1]) || z > Math.max(w.a[1], w.b[1])) continue;
        out.push({ p: [x, a[1], z], t: w.t || 0.2 });
      } else {
        const z = w.a[1]; if ((a[2] - z) * (c[2] - z) >= 0 || Math.abs(c[2] - a[2]) < 1e-6) continue;
        const f = (z - a[2]) / (c[2] - a[2]); const x = a[0] + (c[0] - a[0]) * f;
        if (x < Math.min(w.a[0], w.b[0]) || x > Math.max(w.a[0], w.b[0])) continue;
        out.push({ p: [x, a[1], z], t: w.t || 0.2 });
      }
    }
    return out;
  }
  const crossingLog = [];
  // ---- регистр базовой геометрии для проверки «висящих концов» (детали узлов НЕ учитываются — трасса должна быть цельной и без них) ----
  const REG = { segs: [], boxes: [], pipes: [] };
  let OWNTAG = null;                     // «свои» трубы прибора (для автотеста throughFurniture)
  const regOK = (b) => !b || !(b.mat === 'ufh' || b.mat === 'foil' || b.mat === 'damper' || b.mat === 'lining');

  // ---------------- батчи геометрии (один меш на слой/этаж/узел/материал) ----------------
  const batches = new Map();
  // сокращаем число draw calls: визуально близкие материалы объединяются
  const ALIAS = { plastic: 'graphite', dark: 'graphite', rubber: 'graphite', cable: 'graphite', pvc: 'whitePl', cabinet: 'whitePl', copper: 'brass', handleYel: 'handleRed', floatRed: 'handleRed' };
  // мелкие акцентные материалы (индикаторы, циферблаты, ручки) — общий батч слоя без привязки к выбору: меньше draw calls
  const SMALL = new Set(['ledG', 'screen', 'gauge', 'handleRed', 'handleBlue']);
  function B(layer, floor, pick, mat) {
    mat = ALIAS[mat] || mat;
    if (SMALL.has(mat)) pick = '';
    const k = layer + '|' + floor + '|' + (pick || '') + '|' + mat;
    let b = batches.get(k);
    if (!b) { b = { layer, floor, pick: pick || '', mat, pos: [], nor: [], uv: [], col: [], idx: [], n: 0 }; batches.set(k, b); }
    return b;
  }
  function vtx(b, p, n, u, v, c) {
    b.pos.push(p[0], p[1], p[2]); b.nor.push(n[0], n[1], n[2]); b.uv.push(u, v);
    if (c) b.col.push(c[0], c[1], c[2]);
    return b.n++;
  }
  // Ящик в локальной системе F, UV — в метрах
  const BOX_FACES = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  function box(b, F, cx, cy, cz, sx, sy, sz) {
    F = F || WF; const h = [sx / 2, sy / 2, sz / 2];
    if (regOK(b)) REG.boxes.push({ F, c: [cx, cy, cz], h });
    for (const [n, u, v] of BOX_FACES) {
      const ud = u[0] ? 0 : u[1] ? 1 : 2, vd = v[0] ? 0 : v[1] ? 1 : 2;
      const c = [cx + n[0] * h[0], cy + n[1] * h[1], cz + n[2] * h[2]];
      const hu = h[ud], hv = h[vd];
      const N = nrm(fn(F, n[0], n[1], n[2]));
      const i0 = b.n;
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        vtx(b, fp(F, c[0] + u[0] * hu * su + v[0] * hv * sv, c[1] + u[1] * hu * su + v[1] * hv * sv, c[2] + u[2] * hu * su + v[2] * hv * sv), N, (su + 1) * hu, (sv + 1) * hv);
      }
      b.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    }
  }
  // Прямоугольник лицом по +az, UV 0..1
  function quad(b, F, cx, cy, cz, w, h) {
    F = F || WF; const N = nrm(fn(F, 0, 0, 1)); const i0 = b.n;
    vtx(b, fp(F, cx - w / 2, cy - h / 2, cz), N, 0, 0); vtx(b, fp(F, cx + w / 2, cy - h / 2, cz), N, 1, 0);
    vtx(b, fp(F, cx + w / 2, cy + h / 2, cz), N, 1, 1); vtx(b, fp(F, cx - w / 2, cy + h / 2, cz), N, 0, 1);
    b.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  }
  function disc(b, c, n, r, seg) {
    seg = seg || 20; const [t, u, w] = basisFrom(n); const i0 = b.n;
    vtx(b, c, t, 0.5, 0.5);
    for (let j = 0; j <= seg; j++) {
      const a = j / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      vtx(b, add(c, add(mul(u, ca * r), mul(w, sa * r))), t, 0.5 + 0.5 * ca, 0.5 + 0.5 * sa);
    }
    for (let j = 0; j < seg; j++) b.idx.push(i0, i0 + 1 + j, i0 + 2 + j);
  }
  function cyl(b, p0, p1, r, seg, caps, r1) {
    seg = seg || 12; const ax = sub(p1, p0); const l = len(ax); if (l < 1e-6) return;
    if (regOK(b)) REG.segs.push([p0, p1, Math.max(r, r1 == null ? r : r1)]);
    const [t, u, w] = basisFrom(ax); const rT = (r1 == null ? r : r1); const base = b.n;
    for (let j = 0; j <= seg; j++) {
      const a = j / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const d = [u[0] * ca + w[0] * sa, u[1] * ca + w[1] * sa, u[2] * ca + w[2] * sa];
      vtx(b, add(p0, mul(d, r)), d, a * r, 0); vtx(b, add(p1, mul(d, rT)), d, a * r, l);
    }
    for (let j = 0; j < seg; j++) { const a = base + j * 2; b.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    if (caps !== false) {
      for (const [pc, rr, s] of [[p0, r, -1], [p1, rT, 1]]) {
        const nn = mul(t, s); const c0 = vtx(b, pc, nn, 0, 0); const r0 = b.n;
        for (let j = 0; j <= seg; j++) {
          const a = j / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
          vtx(b, add(pc, add(mul(u, ca * rr), mul(w, sa * rr))), nn, ca * rr, sa * rr);
        }
        for (let j = 0; j < seg; j++) { if (s > 0) b.idx.push(c0, r0 + j, r0 + j + 1); else b.idx.push(c0, r0 + j + 1, r0 + j); }
      }
    }
  }
  function sphere(b, c, r, ws, hs) {
    ws = ws || 12; hs = hs || 8; const base = b.n;
    if (regOK(b)) REG.segs.push([c, c, r]);
    for (let i = 0; i <= hs; i++) {
      const th = i / hs * Math.PI, st = Math.sin(th), ct = Math.cos(th);
      for (let j = 0; j <= ws; j++) { const ph = j / ws * Math.PI * 2; const n = [st * Math.cos(ph), ct, st * Math.sin(ph)]; vtx(b, add(c, mul(n, r)), n, j / ws, i / hs); }
    }
    for (let i = 0; i < hs; i++) for (let j = 0; j < ws; j++) {
      const a = base + i * (ws + 1) + j, bb = a + ws + 1;
      b.idx.push(a, a + 1, bb, a + 1, bb + 1, bb);
    }
  }
  // Тело вращения вокруг вертикали; prof [[r, y], ...] снизу вверх (y — абсолютная)
  function lathe(b, c, prof, seg) {
    seg = seg || 28; const base = b.n; const np = prof.length;
    if (regOK(b)) { let rm = 0, y0 = Infinity, y1 = -Infinity; for (const [r, y] of prof) { rm = Math.max(rm, r); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } REG.segs.push([[c[0], y0, c[1]], [c[0], y1, c[1]], rm]); }
    for (let i = 0; i < np; i++) {
      const [r, y] = prof[i]; const p0 = prof[Math.max(0, i - 1)], p1 = prof[Math.min(np - 1, i + 1)];
      const dr = p1[0] - p0[0], dy = p1[1] - p0[1]; const l = Math.hypot(dr, dy) || 1; const nr = dy / l, ny = -dr / l;
      for (let j = 0; j <= seg; j++) {
        const ph = j / seg * Math.PI * 2, cp = Math.cos(ph), sp = Math.sin(ph);
        vtx(b, [c[0] + r * cp, y, c[1] + r * sp], [nr * cp, ny, nr * sp], j / seg * 2 * Math.PI * Math.max(r, 0.01), y);
      }
    }
    for (let i = 0; i < np - 1; i++) for (let j = 0; j < seg; j++) {
      const a = base + i * (seg + 1) + j, bb = a + seg + 1;
      b.idx.push(a, bb, a + 1, a + 1, bb, bb + 1);
    }
  }
  const _m4 = new THREE.Matrix4();
  function addGeom(b, geo, pos) {
    if (pos) { _m4.makeTranslation(pos[0], pos[1], pos[2]); geo.applyMatrix4(_m4); }
    try { if (regOK(b)) { geo.computeBoundingBox(); const bb = geo.boundingBox; if (bb && isFinite(bb.min.x)) REG.boxes.push({ F: WF, c: [(bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2], h: [(bb.max.x - bb.min.x) / 2, (bb.max.y - bb.min.y) / 2, (bb.max.z - bb.min.z) / 2] }); } } catch (e) { /* ignore */ }
    const A = geo.attributes; const P = A.position.array, N = A.normal ? A.normal.array : null, U = A.uv ? A.uv.array : null;
    const cnt = Math.floor(P.length / 3); const base = b.n;
    for (let i = 0; i < cnt; i++) {
      b.pos.push(P[3 * i], P[3 * i + 1], P[3 * i + 2]);
      if (N) b.nor.push(N[3 * i], N[3 * i + 1], N[3 * i + 2]); else b.nor.push(0, 1, 0);
      if (U) b.uv.push(U[2 * i], U[2 * i + 1]); else b.uv.push(0, 0);
    }
    b.n += cnt;
    if (geo.index) { const I = geo.index.array; for (let i = 0; i < I.length; i++) b.idx.push(base + I[i]); }
    else for (let i = 0; i < cnt; i++) b.idx.push(base + i);
    geo.dispose();
  }
  // Гофрированная (рифлёная) лицевая панель радиатора
  function corr(b, F, x0, x1, y0, y1, z0, pitch, depth) {
    const n = Math.max(4, Math.round((x1 - x0) / pitch * (LOW ? 4 : 6))); const base = b.n;
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n; const ph = ((x - x0) / pitch) % 1;
      const s = Math.sin(Math.PI * ph); const z = z0 + depth * s * s;
      const dz = depth * Math.PI / pitch * Math.sin(2 * Math.PI * ph);
      const N = nrm(fn(F, -dz, 0, 1));
      vtx(b, fp(F, x, y0, z), N, x, y0); vtx(b, fp(F, x, y1, z), N, x, y1);
    }
    for (let i = 0; i < n; i++) { const a = base + i * 2; b.idx.push(a, a + 2, a + 3, a, a + 3, a + 1); }
  }

  // ---------------- трубы: свип по полилинии со скруглёнными углами ----------------
  function clean3(pts) { const o = []; for (const p of pts) { if (!o.length || len(sub(p, o[o.length - 1])) > 1e-4) o.push(p); } return o; }
  function fillet(P, rad) {
    const n = P.length; if (n < 3) return P.slice(); const out = [P[0]];
    for (let i = 1; i < n - 1; i++) {
      const a = P[i - 1], p = P[i], c = P[i + 1];
      const d1 = sub(p, a), d2 = sub(c, p); const l1 = len(d1), l2 = len(d2);
      if (l1 < 1e-6 || l2 < 1e-6) { out.push(p); continue; }
      const u1 = mul(d1, 1 / l1), u2 = mul(d2, 1 / l2);
      if (dot(u1, u2) > 0.9995) { out.push(p); continue; }
      const t = Math.min(rad, l1 * 0.45, l2 * 0.45);
      const s = sub(p, mul(u1, t)), e = add(p, mul(u2, t)); const K = 5;
      for (let q = 0; q <= K; q++) {
        const tt = q / K, a1 = (1 - tt) * (1 - tt), a2 = 2 * (1 - tt) * tt, a3 = tt * tt;
        out.push([s[0] * a1 + p[0] * a2 + e[0] * a3, s[1] * a1 + p[1] * a2 + e[1] * a3, s[2] * a1 + p[2] * a2 + e[2] * a3]);
      }
    }
    out.push(P[n - 1]); return out;
  }
  function tube(b, pts, r, seg, o) {
    o = o || {}; seg = seg || 8;
    let P = clean3(pts); if (P.length < 2) return 0;
    if (regOK(b)) { for (let i = 0; i < P.length - 1; i++) REG.segs.push([P[i], P[i + 1], r]); if (o.asPipe) REG.pipes.push({ mat: o.asPipe, layer: b.layer, pts: P, r, own: OWNTAG }); }
    P = clean3(fillet(P, o.bend != null ? o.bend : Math.max(r * 3, 0.03)));
    const n = P.length; const Ls = [0];
    for (let i = 1; i < n; i++) Ls.push(Ls[i - 1] + len(sub(P[i], P[i - 1])));
    const total = Ls[n - 1] || 1; const u0 = o.u0 || 0;
    const T = []; for (let i = 0; i < n; i++) T.push(nrm(sub(P[Math.min(n - 1, i + 1)], P[Math.max(0, i - 1)])));
    let N; { const t = T[0]; const ref = Math.abs(t[1]) < 0.9 ? UP : [1, 0, 0]; N = nrm(cross(t, ref)); }
    const base = b.n;
    for (let i = 0; i < n; i++) {
      const t = T[i]; const pr = sub(N, mul(t, dot(N, t)));
      if (len(pr) < 1e-6) { const ref = Math.abs(t[1]) < 0.9 ? UP : [1, 0, 0]; N = nrm(cross(t, ref)); } else N = nrm(pr);
      const Bn = cross(t, N); const col = o.colorFn ? o.colorFn(Ls[i] / total) : null;
      for (let j = 0; j <= seg; j++) {
        const a = j / seg * Math.PI * 2; const d = add(mul(N, Math.cos(a)), mul(Bn, Math.sin(a)));
        vtx(b, add(P[i], mul(d, r)), d, u0 + Ls[i], j / seg, col);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) {
      const a = base + i * (seg + 1) + j, c = a + seg + 1;
      b.idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
    return Ls[n - 1];
  }
  function ringPath(c, axis, r, n) { const [, u, w] = basisFrom(axis); const o = []; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; o.push(add(c, add(mul(u, Math.cos(a) * r), mul(w, Math.sin(a) * r)))); } return o; }

  function clamps(layer, floor, P, r) {
    const b = B(layer, floor, '', 'steel');
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], c = P[i]; const d = sub(c, a); const l = len(d); if (l < 0.5) continue;
      const k = Math.max(1, Math.floor(l / 0.9)); const t = nrm(d);
      for (let q = 1; q <= k; q++) { const m = add(a, mul(d, q / (k + 1))); cyl(b, add(m, mul(t, -0.009)), add(m, mul(t, 0.009)), r * 1.45, 10); }
    }
  }

  // ---------------- стрелки направления потока (InstancedMesh при финализации) ----------------
  const ARROW_COL = { supply: 0xe03131, ret: 0x1c7ed6, fcSup: 0x0ca678, fcRet: 0x087f5b, cond: 0xae3ec9, dhw: 0xf08c00, recirc: 0xd9480f, cold: 0x22b8cf };
  const arrowSets = new Map();
  function arrowsAlong(lay, floor, P, r, mat, up) {
    const key = lay + '|' + floor; let set = arrowSets.get(key); if (!set) { set = { lay, floor, list: [] }; arrowSets.set(key, set); }
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], c = P[i + 1]; const d = sub(c, a); const l = len(d); if (l < 0.45) continue;
      const t = nrm(d); const k = l < 1.6 ? 1 : Math.floor(l / 1.2);
      for (let q = 0; q < k; q++) {
        const f = k === 1 ? 0.5 : (q + 0.5) / k; const pc = add(a, mul(d, f));
        // наклейка сверху (для потолочных трасс — снизу, её видно из комнаты)
        let n = up === false ? [0, -1, 0] : [0, 1, 0]; n = sub(n, mul(t, dot(n, t))); if (len(n) < 1e-3) n = [1, 0, 0]; n = nrm(n);
        set.list.push({ p: add(pc, mul(n, r + 0.0018)), t, n, col: ARROW_COL[mat], s: clamp(r / 0.014, 0.8, 1.6) });
      }
    }
  }
  // Трубопровод: батч layer/floor/pick/mat, хомуты и стрелки
  const SYS_COL = { supply: 0xe03131, ret: 0x1c7ed6, fcSup: 0x0ca678, fcRet: 0x087f5b, cond: 0xae3ec9, dhw: 0xf08c00, recirc: 0xd9480f, cold: 0x22b8cf };
  function pipe(mat, pts, r, o) {
    o = o || {}; const lay = o.layer || 'boiler', fl = o.floor != null ? o.floor : 0;
    const bend = o.bend != null ? o.bend : Math.max(r * 3, 0.03);
    tube(B(lay, fl, o.pick || '', mat), pts, r, o.seg || (LOW ? 8 : 12), { bend, asPipe: mat });
    if (o.det && K) detailPipe(mat, pts, r, bend, lay, fl, o.det);
    else if (o.clamps !== false) clamps(lay, fl, pts, r);
    if (o.det && o.det.sleeves !== false) sleeves(lay, fl, pts, r);
    if (o.arrows !== false && ARROW_COL[mat]) arrowsAlong(lay, fl, pts, r, mat, o.arrowsUp);
  }
  function inDoorway(p) {
    for (const op of L.openings) {
      if (op.wall !== 'int' || op.sill > 0.05) continue;
      const onLine = op.axis === 'z' ? Math.abs(p[0] - op.line) < 0.15 : Math.abs(p[2] - op.line) < 0.15;
      const along = op.axis === 'z' ? p[2] : p[0];
      if (onLine && along > op.from - 0.01 && along < op.to + 0.01) return true;
    }
    return false;
  }
  // гильзы в местах прохода через перегородки
  function sleeves(lay, fl, pts, r) {
    const P = clean3(pts);
    for (let i = 0; i < P.length - 1; i++) {
      for (const cr of wallCrossings(P[i], P[i + 1])) {
        if (cr.p[1] < 0.15 && inDoorway(cr.p)) continue;          // под порогом дверного проёма гильза не нужна
        const t = nrm(sub(P[i + 1], P[i])); const h = cr.t / 2 + 0.012;
        cyl(B(lay, fl, '', 'graphite'), add(cr.p, mul(t, -h)), add(cr.p, mul(t, h)), r * 1.32 + 0.004, 14);
        crossingLog.push({ layer: lay, p: cr.p, r });
      }
    }
  }
  // отводы, муфты, хомуты по трассе (через createDetails)
  function detailPipe(mat, pts, r, bend, lay, fl, det) {
    const P = clean3(pts); const n = P.length; if (n < 2) return;
    const col = det.color != null ? det.color : (SYS_COL[mat] || 0x9aa0a6);
    const base = { layer: lay, floor: fl, node: det.node || null };
    const dd = 2 * r;
    for (let i = 1; i < n - 1; i++) {
      const d1 = sub(P[i], P[i - 1]), dv = sub(P[i + 1], P[i]); const l1 = len(d1), l2 = len(dv);
      if (l1 < 1e-6 || l2 < 1e-6) continue;
      const u1 = mul(d1, 1 / l1), u2 = mul(dv, 1 / l2);
      if (dot(u1, u2) > 0.9995) continue;
      KA('elbow', Object.assign({}, base, { pos: P[i], dirIn: u1, dirOut: u2, d: dd, r: Math.min(bend, l1 * 0.45, l2 * 0.45), color: col }));
    }
    for (let i = 0; i < n - 1; i++) {
      const a = P[i], c = P[i + 1]; const dv = sub(c, a); const l = len(dv); if (l < 0.45) continue;
      const t = mul(dv, 1 / l); const vert = Math.abs(t[1]) > 0.9;
      if (det.socket) for (let s = 1.25; s < l - 0.3; s += 2.5) KA('socket', Object.assign({}, base, { pos: add(a, mul(t, s)), dir: t, d: dd, color: col }));
      if (det.clamp !== false) {
        for (let s = 0.4; s < l - 0.25; s += 1.2) {
          const p = add(a, mul(t, s));
          let nn;
          if (det.clampN) nn = det.clampN;
          else if (vert) { const w = nearestWallN(p, t); if (w.d > 0.45) continue; nn = w.n; }
          else if (p[1] > 2.3) nn = [0, 1, 0];
          else { const w = nearestWallN(p, t); nn = w.d < 0.4 ? w.n : [0, -1, 0]; }
          if (Math.abs(dot(nn, t)) > 0.2) continue;
          KA('clamp', Object.assign({}, base, { pos: p, dir: t, d: dd, normal: nn }));
        }
      }
    }
  }

  // базовая (всегда видимая) гибкая подводка — та же кривая Безье, что у детали flexHose, но чуть тоньше:
  // при скрытии деталей по LOD соединение остаётся цельным
  function hoseBase(lay, fl, pick, a, b, d, sag, t0, t1) {
    const L0 = len(sub(b, a)); if (L0 < 1e-4) return;
    t0 = nrm(t0 || sub(b, a)); t1 = nrm(t1 || sub(b, a));
    const k = L0 * 0.35; const P1 = add(add(a, mul(t0, k)), [0, -sag, 0]), P2 = add(sub(b, mul(t1, k)), [0, -sag, 0]);
    const pts = [];
    for (let i = 0; i <= 18; i++) { const t = i / 18, it = 1 - t; pts.push(add(add(mul(a, it * it * it), mul(P1, 3 * it * it * t)), add(mul(P2, 3 * it * t * t), mul(b, t * t * t)))); }
    tube(B(lay, fl, pick, 'steel'), pts, 0.34 * d, 8, { bend: 0.001, asPipe: 'hose' });
  }

  // ---------------- арматура ----------------
  function valve(layer, floor, pick, pos, dir, handleMat, r) {
    r = r || 0.014; const t = nrm(dir); const bB = B(layer, floor, pick, 'brass');
    cyl(bB, add(pos, mul(t, -0.035)), add(pos, mul(t, 0.035)), r * 1.55, 14);
    cyl(bB, add(pos, mul(t, -0.05)), add(pos, mul(t, -0.035)), r * 1.5, 6);
    cyl(bB, add(pos, mul(t, 0.035)), add(pos, mul(t, 0.05)), r * 1.5, 6);
    let up = Math.abs(t[1]) < 0.9 ? UP : [0, 0, 1]; up = nrm(sub(up, mul(t, dot(up, t))));
    cyl(bB, add(pos, mul(up, r * 1.4)), add(pos, mul(up, r * 1.4 + 0.022)), 0.005, 8);
    const F = { o: add(pos, mul(up, r * 1.4 + 0.026)), ax: t, ay: up, az: cross(t, up) };
    box(B(layer, floor, pick, handleMat), F, 0.03, 0, 0, 0.085, 0.008, 0.02);
  }
  function dial(layer, floor, pick, pos, normal, rad) {
    const n = nrm(normal);
    cyl(B(layer, floor, pick, 'graphite'), add(pos, mul(n, -0.004)), add(pos, mul(n, 0.012)), rad, 20);
    disc(B(layer, floor, pick, 'gauge'), add(pos, mul(n, 0.0125)), n, rad * 0.86, 20);
  }
  function circulator(layer, floor, pick, pos, motorMat) {
    const ci = B(layer, floor, pick, 'castIron'), br = B(layer, floor, pick, 'brass');
    cyl(ci, add(pos, [0, -0.07, 0]), add(pos, [0, 0.07, 0]), 0.03, 14);
    cyl(ci, add(pos, [0, 0, -0.012]), add(pos, [0, 0, 0.05]), 0.056, 22);
    cyl(br, add(pos, [0, -0.095, 0]), add(pos, [0, -0.07, 0]), 0.025, 6);
    cyl(br, add(pos, [0, 0.07, 0]), add(pos, [0, 0.095, 0]), 0.025, 6);
    const mm = B(layer, floor, pick, motorMat);
    cyl(mm, add(pos, [0, 0, 0.05]), add(pos, [0, 0, 0.145]), 0.047, 24);
    for (let k = 0; k < 6; k++) { const z = 0.06 + k * 0.014; cyl(B(layer, floor, pick, 'graphite'), add(pos, [0, 0, z]), add(pos, [0, 0, z + 0.004]), 0.0495, 24, false); }
    box(B(layer, floor, pick, 'graphite'), null, pos[0], pos[1], pos[2] + 0.16, 0.078, 0.078, 0.03);
    quad(B(layer, floor, pick, 'screen'), null, pos[0], pos[1] + 0.012, pos[2] + 0.1755, 0.046, 0.024);
    sphere(B(layer, floor, pick, 'ledG'), [pos[0] - 0.026, pos[1] - 0.026, pos[2] + 0.176], 0.003, 6, 4);
  }

  // ---------------- группы и финализация ----------------
  const groups = new Map();
  function G(layer, floor, pick) {
    const k = layer + '|' + floor + '|' + (pick || '');
    let g = groups.get(k);
    if (!g) {
      g = new THREE.Group(); g.name = 'heat:' + k; g.userData = { layer, floor, pick: pick || '' };
      groups.set(k, g); root.add(g); items.push({ object: g, layer, floor });
      if (pick) pickables.push({ object: g, key: pick });
    }
    return g;
  }

  // =====================================================================
  // 1. ТЁПЛЫЙ ПОЛ — генератор
  // =====================================================================
  function spiralLocal(W, H, s) {
    const p = 2 * s;
    const sp = (a0, b0, a1, b1) => {
      const o = [[a0, b1]]; let g = 0;
      while (a1 - a0 > p + 1e-6 && b1 - b0 > p + 1e-6 && g++ < 300) { o.push([a0, b0], [a1, b0], [a1, b1], [a0 + p, b1]); a0 += p; b0 += p; a1 -= p; b1 -= p; }
      o.push([a0, b0 + Math.max(0, b1 - b0) * 0.5]); return o;
    };
    const sup = sp(0, 0, W, H); const ret = sp(s, s, W - s, H - s).reverse(); ret.push([s, H]);
    return { sup, ret };
  }
  function dedupe2(pts) { const o = []; for (const p of pts) { if (!o.length || Math.hypot(p[0] - o[o.length - 1][0], p[1] - o[o.length - 1][1]) > 1e-4) o.push(p); } return o; }
  function offset2D(pts, d) {
    const n = pts.length, segN = [], out = [];
    for (let i = 0; i < n - 1; i++) { const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1]; const l = Math.hypot(dx, dz) || 1; segN.push([-dz / l, dx / l]); }
    for (let i = 0; i < n; i++) {
      let nn;
      if (i === 0) nn = segN[0]; else if (i === n - 1) nn = segN[n - 2];
      else {
        const a = segN[i - 1], c = segN[i]; let mx = a[0] + c[0], mz = a[1] + c[1]; const ml = Math.hypot(mx, mz);
        if (ml < 1e-6) nn = a; else { mx /= ml; mz /= ml; const sc = 1 / Math.max(mx * a[0] + mz * a[1], 0.3); nn = [mx * sc, mz * sc]; }
      }
      out.push([pts[i][0] + nn[0] * d, pts[i][1] + nn[1] * d]);
    }
    return out;
  }
  const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const colRed = [0.88, 0.19, 0.19], colBlue = [0.11, 0.49, 0.84];
  const lerpCol = (f) => { const g = f * f * (3 - 2 * f); return [colRed[0] + (colBlue[0] - colRed[0]) * g, colRed[1] + (colBlue[1] - colRed[1]) * g, colRed[2] + (colBlue[2] - colRed[2]) * g]; };
