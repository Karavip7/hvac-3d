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
  // =====================================================================
  // ФИНАЛИЗАЦИЯ
  // =====================================================================
  function geoFromBatch(bb) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(bb.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(bb.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(bb.uv, 2));
    geo.setIndex(bb.idx); geo.computeBoundingSphere(); return geo;
  }
  const nb = () => ({ pos: [], nor: [], uv: [], col: [], idx: [], n: 0 });
  const clipB = nb();
  for (const sz of [-1, 1]) box(clipB, null, 0, -0.0005, sz * 0.0115, 0.004, 0.025, 0.003);
  box(clipB, null, 0, 0.011, 0, 0.004, 0.003, 0.026);
  const clipGeo = geoFromBatch(clipB);
  const clipMat = std({ color: 0xf2f2ee, roughness: 0.55 });
  function instanced(geo, mat, list, layer, floor, toMatrix, colorOf) {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    const m = new THREE.Matrix4();
    for (let i = 0; i < list.length; i++) { toMatrix(m, list[i]); im.setMatrixAt(i, m); if (colorOf) im.setColorAt(i, new THREE.Color(colorOf(list[i]))); }
    im.instanceMatrix.needsUpdate = true; if (colorOf && im.instanceColor) im.instanceColor.needsUpdate = true;
    im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
    im.name = 'heat:' + layer + ':inst';
    G(layer, floor, '').add(im); stats.drawCalls++;
  }
  const _sv = new THREE.Vector3();
  instanced(clipGeo, clipMat, clipPts, 'ufh', 0, (m, c) => { m.makeRotationY(c[3]); m.setPosition(c[0], c[1], c[2]); });
  stats.ufhClips = clipPts.length;
  const arB = nb();
  { const N = [0, 1, 0], pts = [[-0.032, -0.006], [0.004, -0.006], [0.004, -0.014], [0.032, 0], [0.004, 0.014], [0.004, 0.006], [-0.032, 0.006]];
    const i0 = arB.n; for (const [x, z] of pts) vtx(arB, [x, 0, z], N, x * 10 + 0.5, z * 10 + 0.5);
    arB.idx.push(i0, i0 + 1, i0 + 5, i0, i0 + 5, i0 + 6, i0 + 2, i0 + 3, i0 + 4); }
  const arrowGeo = geoFromBatch(arB);
  const arrowMat = std({ color: 0xffffff, roughness: 0.45, side: THREE.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0.08 });
  const _vx = new THREE.Vector3(), _vy = new THREE.Vector3(), _vz = new THREE.Vector3();
  for (const set of arrowSets.values()) {
    instanced(arrowGeo, arrowMat, set.list, set.lay, set.floor, (m, a) => {
      const z = cross(a.t, a.n); _vx.set(a.t[0], a.t[1], a.t[2]); _vy.set(a.n[0], a.n[1], a.n[2]); _vz.set(z[0], z[1], z[2]);
      m.makeBasis(_vx, _vy, _vz); _sv.set(a.s, a.s, a.s); m.scale(_sv); m.setPosition(a.p[0], a.p[1], a.p[2]);
    }, (a) => a.col);
  }
  for (const b of batches.values()) {
    if (!b.n || !b.idx.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    if (b.col.length) geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    geo.setIndex(b.idx); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, M[b.mat] || M.graphite);
    mesh.name = 'heat:' + b.layer + ':' + b.mat;
    mesh.castShadow = CAST.has(b.mat) && b.layer !== 'ufh';
    mesh.receiveShadow = true;
    if (b.mat === 'glassFl') mesh.renderOrder = 2;
    G(b.layer, b.floor, b.pick).add(mesh);
    stats.drawCalls++;
  }
  stats.drawCalls += fans.length;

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
