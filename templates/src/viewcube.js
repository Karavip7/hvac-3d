// ===== viewcube.js (v6): видовой куб в стиле Revit (2D canvas, без отдельного WebGL-контекста) =====
// Публичная функция: createViewCube(host, opts)
//   opts = { getCamera(), getTarget(), onOrient(dirVec3, upVec3), onHome(), onDrag?(dx, dy) }
//   dirVec3 — единичный вектор ОТ цели К камере (мировые оси), upVec3 — «верх» камеры.
// Возвращает { update(), dispose(), setVisible(bool), element }
function createViewCube(host, opts) {
  opts = opts || {};
  const coarse = (() => { try { return window.matchMedia('(pointer:coarse)').matches; } catch (e) { return false; } })();
  const SIZE = coarse ? 76 : 96;
  const DPR = Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);

  // ---------- DOM ----------
  const wrap = document.createElement('div');
  wrap.className = 'viewcube';
  wrap.style.cssText = 'position:relative;width:' + SIZE + 'px;height:' + SIZE + 'px;touch-action:none;user-select:none;-webkit-user-select:none;';
  const cv = document.createElement('canvas');
  cv.width = Math.round(SIZE * DPR); cv.height = Math.round(SIZE * DPR);
  cv.style.cssText = 'width:' + SIZE + 'px;height:' + SIZE + 'px;display:block;cursor:pointer;';
  wrap.appendChild(cv);
  const home = document.createElement('button');
  home.type = 'button';
  home.title = 'Домой';
  home.setAttribute('aria-label', 'Вид по умолчанию');
  home.style.cssText = 'position:absolute;left:0;top:0;width:22px;height:22px;padding:0;border:0;background:transparent;cursor:pointer;color:#5b6570;display:flex;align-items:center;justify-content:center;';
  home.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/></svg>';
  wrap.appendChild(home);
  if (host) host.appendChild(wrap);
  const g = cv.getContext('2d');

  // ---------- геометрия куба ----------
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // n — нормаль грани, u/v — оси подписи на грани (v — «вверх» текста)
  const FACES = [
    { key: 'top',    label: 'СВЕРХУ',  n: V(0, 1, 0),  u: V(1, 0, 0),  v: V(0, 0, -1) },
    { key: 'bottom', label: 'СНИЗУ',   n: V(0, -1, 0), u: V(1, 0, 0),  v: V(0, 0, 1) },
    { key: 'front',  label: 'СПЕРЕДИ', n: V(0, 0, 1),  u: V(1, 0, 0),  v: V(0, 1, 0) },
    { key: 'back',   label: 'СЗАДИ',   n: V(0, 0, -1), u: V(-1, 0, 0), v: V(0, 1, 0) },
    { key: 'left',   label: 'СЛЕВА',   n: V(-1, 0, 0), u: V(0, 0, 1),  v: V(0, 1, 0) },
    { key: 'right',  label: 'СПРАВА',  n: V(1, 0, 0),  u: V(0, 0, -1), v: V(0, 1, 0) },
  ];
  const EDGE = 0.22;           // зона ребра/угла от края грани (доля)
  const HALF = 0.5;
  const COMPASS = [
    { t: 'С', d: V(0, 0, -1) }, { t: 'Ю', d: V(0, 0, 1) },
    { t: 'З', d: V(-1, 0, 0) }, { t: 'В', d: V(1, 0, 0) },
  ];

  // ---------- состояние ----------
  const qInv = new THREE.Quaternion();
  const lastQ = new THREE.Quaternion(2, 2, 2, 2);
  let visible = true;
  let hover = null;            // { face, du, dv }
  let dirty = true;
  let proj = [];               // для хит-теста: [{face, cx, cy, a, b, c, d, z}]
  const tmp = new THREE.Vector3();

  const scale = () => SIZE * 0.30;               // пикселей CSS на единицу куба
  const cx0 = SIZE / 2, cy0 = SIZE / 2 - 2;

  function toView(w) { return tmp.copy(w).applyQuaternion(qInv); }
  function P(w) { const t = toView(w); return [cx0 + t.x * scale(), cy0 - t.y * scale(), t.z]; }

  function draw() {
    const cam = opts.getCamera ? opts.getCamera() : null;
    if (!cam) return;
    qInv.copy(cam.quaternion).invert();
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.clearRect(0, 0, SIZE, SIZE);

    // компас: кольцо в плоскости XZ под кубом
    const ringR = 0.95, ringY = -0.62;
    g.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const p = P(V(Math.cos(a) * ringR, ringY, Math.sin(a) * ringR));
      if (i === 0) g.moveTo(p[0], p[1]); else g.lineTo(p[0], p[1]);
    }
    g.strokeStyle = 'rgba(110,120,130,0.55)'; g.lineWidth = coarse ? 3 : 4; g.stroke();
    g.font = '600 ' + (coarse ? 9 : 10) + 'px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const c of COMPASS) {
      const p = P(V(c.d.x * ringR * 1.08, ringY, c.d.z * ringR * 1.08));
      g.fillStyle = c.t === 'С' ? '#c92a2a' : '#5b6570';
      g.fillText(c.t, p[0], p[1]);
    }

    // грани
    proj = [];
    const list = [];
    for (const f of FACES) {
      const nz = toView(f.n).z;
      if (nz <= 0.001) continue;
      const c = P(f.n.clone().multiplyScalar(HALF));
      const pu = toView(f.u); const ux = pu.x * scale(), uy = -pu.y * scale();
      const pv = toView(f.v); const vx = pv.x * scale(), vy = -pv.y * scale();
      list.push({ f, nz, cx: c[0], cy: c[1], ux, uy, vx, vy });
    }
    list.sort((a, b) => a.nz - b.nz);
    for (const it of list) {
      const { f, cx, cy, ux, uy, vx, vy } = it;
      const corner = (su, sv) => [cx + (ux * su + vx * sv) * HALF, cy + (uy * su + vy * sv) * HALF];
      const pts = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      const shade = 0.86 + 0.12 * it.nz;
      const base = Math.round(232 * shade);
      g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath();
      g.fillStyle = 'rgb(' + base + ',' + (base + 2) + ',' + (base + 5) + ')';
      g.fill();
      g.strokeStyle = '#7d8790'; g.lineWidth = 1; g.stroke();

      // подсветка наведения (грань, ребро или угол)
      if (hover && hover.face === f) {
        const du = hover.du, dv = hover.dv;
        const u0 = du === 0 ? -1 + 2 * EDGE : du > 0 ? 1 - 2 * EDGE : -1;
        const u1 = du === 0 ? 1 - 2 * EDGE : du > 0 ? 1 : -1 + 2 * EDGE;
        const v0 = dv === 0 ? -1 + 2 * EDGE : dv > 0 ? 1 - 2 * EDGE : -1;
        const v1 = dv === 0 ? 1 - 2 * EDGE : dv > 0 ? 1 : -1 + 2 * EDGE;
        const hp = [corner(u0, v0), corner(u1, v0), corner(u1, v1), corner(u0, v1)];
        g.beginPath(); hp.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath();
        g.fillStyle = 'rgba(143,195,234,0.85)'; g.fill();
      }

      // подпись грани (аффинное преобразование по осям грани; 100 единиц = ребро куба)
      const k = 1 / 100;
      g.save();
      g.setTransform(DPR * ux * k, DPR * uy * k, DPR * -vx * k, DPR * -vy * k, DPR * cx, DPR * cy);
      g.font = '700 ' + (f.label.length > 6 ? 15 : 17) + 'px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#3a434c';
      g.fillText(f.label, 0, 1);
      g.restore();
      g.setTransform(DPR, 0, 0, DPR, 0, 0);

      proj.push({ f, cx, cy, ux, uy, vx, vy });
    }
    dirty = false;
  }

  // экранная точка → { face, lu, lv } (lu, lv ∈ [−0.5, 0.5])
  function hit(x, y) {
    for (let i = proj.length - 1; i >= 0; i--) {
      const p = proj[i];
      const det = p.ux * p.vy - p.vx * p.uy;
      if (Math.abs(det) < 1e-6) continue;
      const dx = x - p.cx, dy = y - p.cy;
      const lu = (dx * p.vy - p.vx * dy) / det;
      const lv = (p.ux * dy - dx * p.uy) / det;
      if (Math.abs(lu) <= HALF && Math.abs(lv) <= HALF) return { face: p.f, lu, lv };
    }
    return null;
  }
  function region(h) {
    const lim = HALF - EDGE;
    return { face: h.face, du: h.lu > lim ? 1 : h.lu < -lim ? -1 : 0, dv: h.lv > lim ? 1 : h.lv < -lim ? -1 : 0 };
  }
  function orientFor(r) {
    const f = r.face;
    const dir = f.n.clone();
    if (r.du) dir.addScaledVector(f.u, r.du);
    if (r.dv) dir.addScaledVector(f.v, r.dv);
    dir.normalize();
    let up = V(0, 1, 0);
    if (Math.abs(dir.y) > 0.99) up = dir.y > 0 ? V(0, 0, -1) : V(0, 0, 1);   // план: север (−Z) вверх
    return { dir, up };
  }

  // ---------- ввод ----------
  let down = null, dragging = false;
  function local(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function onDown(e) {
    down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, id: e.pointerId };
    dragging = false;
    try { cv.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
    e.preventDefault();
  }
  function onMove(e) {
    if (down && e.pointerId === down.id) {
      const dx = e.clientX - down.lx, dy = e.clientY - down.ly;
      if (!dragging && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) dragging = true;
      if (dragging && typeof opts.onDrag === 'function') opts.onDrag(dx, dy);
      down.lx = e.clientX; down.ly = e.clientY;
      if (dragging) { if (hover) { hover = null; dirty = true; } return; }
    }
    if (e.pointerType === 'mouse') {
      const [x, y] = local(e);
      const h = hit(x, y);
      const r = h ? region(h) : null;
      const same = (!r && !hover) || (r && hover && r.face === hover.face && r.du === hover.du && r.dv === hover.dv);
      if (!same) { hover = r; dirty = true; }
    }
  }
  function onUp(e) {
    if (!down || e.pointerId !== down.id) return;
    try { cv.releasePointerCapture(e.pointerId); } catch (_) { /* noop */ }
    const wasDrag = dragging;
    down = null; dragging = false;
    if (wasDrag) return;
    const [x, y] = local(e);
    const h = hit(x, y);
    if (h && typeof opts.onOrient === 'function') {
      const o = orientFor(region(h));
      opts.onOrient(o.dir, o.up);
    }
  }
  function onLeave() { if (hover) { hover = null; dirty = true; } }
  function onHome(e) { e.preventDefault(); e.stopPropagation(); if (typeof opts.onHome === 'function') opts.onHome(); }

  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);
  cv.addEventListener('pointerleave', onLeave);
  home.addEventListener('click', onHome);

  function update() {
    if (!visible) return;
    const cam = opts.getCamera ? opts.getCamera() : null;
    if (!cam) return;
    const q = cam.quaternion;
    if (!dirty && Math.abs(q.x - lastQ.x) < 1e-5 && Math.abs(q.y - lastQ.y) < 1e-5 &&
        Math.abs(q.z - lastQ.z) < 1e-5 && Math.abs(q.w - lastQ.w) < 1e-5) return;
    lastQ.copy(q);
    draw();
  }

  return {
    element: wrap,
    update,
    setVisible(b) { visible = !!b; wrap.style.display = visible ? '' : 'none'; if (visible) dirty = true; },
    dispose() {
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointercancel', onUp);
      cv.removeEventListener('pointerleave', onLeave);
      home.removeEventListener('click', onHome);
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    },
  };
}
