// ===== revitrender.js (v6): отрисовка «как в Revit» — экранные кромки, визуальные стили, фон =====
// Публичная функция: createRevitRenderer(renderer, opts)
//   opts = { background: 'auto' | 'gradient' | 'white', noEdges?(mesh) → bool }
// Возвращает { render(scene, camera), setSize(w, h, pixelRatio), setStyle(style), getStyle(),
//              setEnabled(bool), setBackground(mode), invalidate(), dispose() }
// style: 'wire' | 'hidden' | 'shaded' (по умолчанию) | 'consistent' | 'realistic'
function createRevitRenderer(renderer, opts) {
  opts = opts || {};
  const STYLES = ['wire', 'hidden', 'shaded', 'consistent', 'realistic'];
  let style = 'shaded';
  let enabled = true;
  let failed = false;
  let bgMode = opts.background || 'auto';
  const isTouch = (() => { try { return window.matchMedia('(pointer:coarse)').matches; } catch (e) { return false; } })();

  // трубы тёплого пола (тысячи витков) и явно помеченные объекты — без собственных кромок
  const noEdges = typeof opts.noEdges === 'function' ? opts.noEdges : (m) =>
    !!(m.userData && m.userData.noEdges) || (typeof m.name === 'string' && m.name.indexOf('heat:ufh') === 0);

  // ---------- фон ----------
  const gradTex = (() => {
    const c = document.createElement('canvas'); c.width = 2; c.height = 256;
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#c9d6e3'); gr.addColorStop(0.62, '#e6ebf0'); gr.addColorStop(1, '#f2f4f6');
    g.fillStyle = gr; g.fillRect(0, 0, 2, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
    return t;
  })();
  const whiteBg = new THREE.Color(0xffffff);
  function pickBackground(camera) {
    if (bgMode === 'white') return whiteBg;
    if (bgMode === 'gradient') return gradTex;
    return camera && camera.isOrthographicCamera ? whiteBg : gradTex;
  }

  // ---------- цели рендера ----------
  let W = 1, H = 1, PR = 1;
  let rt = null;
  const _size = new THREE.Vector2();
  function ensureRT() {
    renderer.getDrawingBufferSize(_size);
    const w = Math.max(1, Math.floor(_size.x)), h = Math.max(1, Math.floor(_size.y));
    if (rt && rt.width === w && rt.height === h) return;
    if (rt) { rt.depthTexture && rt.depthTexture.dispose(); rt.dispose(); }
    const dt = new THREE.DepthTexture(w, h);
    dt.type = THREE.UnsignedIntType;
    dt.minFilter = THREE.NearestFilter; dt.magFilter = THREE.NearestFilter;
    rt = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      type: THREE.UnsignedByteType, depthBuffer: true, stencilBuffer: false,
      depthTexture: dt, samples: 0,
    });
    rt.texture.generateMipmaps = false;
    edgeMat.uniforms.resolution.value.set(w, h);
  }

  // ---------- материалы проходов ----------
  const normalMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
  const markerMat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, toneMapped: false });
  const whiteMats = new Map();   // side → белый материал для «Скрытых линий»
  const wireMats = new Map();
  const basicCache = new Map();  // uuid исходного материала → MeshBasic для «Согласованных цветов»
  function whiteFor(orig, wire) {
    const side = orig && orig.side != null ? orig.side : THREE.FrontSide;
    const map = wire ? wireMats : whiteMats;
    let m = map.get(side);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: wire ? 0xf6f8fa : 0xffffff, side, toneMapped: false,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      map.set(side, m);
    }
    return m;
  }
  function basicFor(orig) {
    let m = basicCache.get(orig.uuid);
    if (!m) {
      m = new THREE.MeshBasicMaterial({
        color: orig.color ? orig.color.clone() : new THREE.Color(0xcccccc),
        vertexColors: !!orig.vertexColors,
        side: orig.side != null ? orig.side : THREE.FrontSide,
        transparent: !!orig.transparent,
        opacity: orig.opacity != null ? orig.opacity : 1,
        depthWrite: orig.depthWrite !== false,
      });
      basicCache.set(orig.uuid, m);
    } else if (orig.color) {
      m.color.copy(orig.color);
      m.opacity = orig.opacity != null ? orig.opacity : 1;
    }
    return m;
  }

  // ---------- шейдер кромок ----------
  const edgeMat = new THREE.ShaderMaterial({
    uniforms: {
      tNormal: { value: null },
      tDepth: { value: null },
      resolution: { value: new THREE.Vector2(1, 1) },
      cameraNear: { value: 0.1 },
      cameraFar: { value: 1000 },
      isOrtho: { value: 0 },
      px: { value: 1 },
      lineColor: { value: new THREE.Vector3(0.13, 0.13, 0.14) },
      opacity: { value: 0.9 },
      normalThr: { value: 0.22 },
      depthThr: { value: 0.012 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */`
      #include <packing>
      uniform sampler2D tNormal;
      uniform sampler2D tDepth;
      uniform vec2 resolution;
      uniform float cameraNear;
      uniform float cameraFar;
      uniform float isOrtho;
      uniform float px;
      uniform vec3 lineColor;
      uniform float opacity;
      uniform float normalThr;
      uniform float depthThr;
      varying vec2 vUv;

      float rawDepth(vec2 uv) { return texture2D(tDepth, uv).x; }
      // «плоская» мера глубины: на плоскостях меняется линейно по экрану (1/z для перспективы, z для орто)
      float planarDepth(float d) {
        if (isOrtho > 0.5) return -orthographicDepthToViewZ(d, cameraNear, cameraFar);
        return 1.0 / max(1e-4, -perspectiveDepthToViewZ(d, cameraNear, cameraFar));
      }
      float viewDist(float d) {
        if (isOrtho > 0.5) return -orthographicDepthToViewZ(d, cameraNear, cameraFar);
        return -perspectiveDepthToViewZ(d, cameraNear, cameraFar);
      }
      bool isMarker(vec3 c) { return dot(c, c) < 0.0004; }

      void main() {
        vec2 t = px / resolution;
        vec2 uvL = vUv - vec2(t.x, 0.0), uvR = vUv + vec2(t.x, 0.0);
        vec2 uvD = vUv - vec2(0.0, t.y), uvU = vUv + vec2(0.0, t.y);

        float d0 = rawDepth(vUv);
        if (d0 >= 0.99999) { discard; }                 // фон — линий нет
        vec3 c0 = texture2D(tNormal, vUv).rgb;
        if (isMarker(c0)) { discard; }                  // объект без кромок (трубы ТП)

        float dL = rawDepth(uvL), dR = rawDepth(uvR), dD = rawDepth(uvD), dU = rawDepth(uvU);
        vec3 cL = texture2D(tNormal, uvL).rgb, cR = texture2D(tNormal, uvR).rgb;
        vec3 cD = texture2D(tNormal, uvD).rgb, cU = texture2D(tNormal, uvU).rgb;

        float edge = 0.0;

        // 1) силуэт на фоне
        if (dL >= 0.99999 || dR >= 0.99999 || dD >= 0.99999 || dU >= 0.99999) edge = 1.0;

        // 2) излом поверхности по нормалям (копланарные стыки сегментов дают одинаковую нормаль → линии нет)
        vec3 n0 = normalize(c0 * 2.0 - 1.0);
        float nd = 0.0;
        if (!isMarker(cL) && dL < 0.99999) nd = max(nd, 1.0 - dot(n0, normalize(cL * 2.0 - 1.0)));
        if (!isMarker(cR) && dR < 0.99999) nd = max(nd, 1.0 - dot(n0, normalize(cR * 2.0 - 1.0)));
        if (!isMarker(cD) && dD < 0.99999) nd = max(nd, 1.0 - dot(n0, normalize(cD * 2.0 - 1.0)));
        if (!isMarker(cU) && dU < 0.99999) nd = max(nd, 1.0 - dot(n0, normalize(cU * 2.0 - 1.0)));
        if (nd > normalThr) edge = 1.0;

        // 3) разрыв глубины (предмет перед предметом): вторая разность «плоской» глубины ≈ 0 на любой плоскости
        if (edge < 0.5 && dL < 0.99999 && dR < 0.99999 && dD < 0.99999 && dU < 0.99999) {
          float p0 = planarDepth(d0);
          float sx = abs(planarDepth(dL) + planarDepth(dR) - 2.0 * p0);
          float sy = abs(planarDepth(dD) + planarDepth(dU) - 2.0 * p0);
          float rel = max(sx, sy) / max(1e-5, abs(p0));
          float thr = (isOrtho > 0.5) ? depthThr * 4.0 : depthThr;
          if (rel > thr) {
            // линию рисуем только с ближней стороны разрыва — тонкая линия в 1 пиксель
            float v0 = viewDist(d0);
            float vmax = max(max(viewDist(dL), viewDist(dR)), max(viewDist(dD), viewDist(dU)));
            if (vmax - v0 > 0.004 * max(1.0, v0)) edge = 1.0;
          }
        }
        if (edge < 0.5) discard;
        gl_FragColor = vec4(lineColor, opacity * edge);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  edgeMat.clipping = false;
  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), edgeMat);
  quad.frustumCulled = false;
  quadScene.add(quad);

  // ---------- служебное ----------
  const _clear = new THREE.Color();
  const meshes = [], hidden = [];
  function collect(scene) {
    meshes.length = 0; hidden.length = 0;
    scene.traverseVisible((o) => {
      if (o.isMesh) meshes.push(o);
      else if (o.isLine || o.isPoints || o.isSprite) hidden.push(o);
    });
  }
  function isTransparentMat(m) {
    if (!m) return false;
    if (Array.isArray(m)) return m.some(isTransparentMat);
    return !!m.transparent && (m.opacity == null || m.opacity < 0.999 || m.depthWrite === false);
  }

  // цветной проход (на экран)
  function colorPass(scene, camera) {
    const prevBg = scene.background;
    scene.background = pickBackground(camera);
    if (style === 'shaded' || style === 'realistic') {
      renderer.render(scene, camera);
    } else {
      const swaps = [];
      for (const m of meshes) {
        const orig = m.material;
        if (!orig || Array.isArray(orig)) continue;
        let rep = null;
        if (style === 'hidden') rep = orig.transparent ? null : whiteFor(orig, false);
        else if (style === 'wire') rep = orig.transparent ? null : whiteFor(orig, true);
        else if (style === 'consistent') rep = (orig.isShaderMaterial || orig.isMeshBasicMaterial) ? null : basicFor(orig);
        if (rep) { swaps.push(m, orig); m.material = rep; }
      }
      try { renderer.render(scene, camera); }
      finally { for (let i = 0; i < swaps.length; i += 2) swaps[i].material = swaps[i + 1]; }
    }
    scene.background = prevBg;
  }

  // проход нормалей + глубины в RT
  function normalPass(scene, camera) {
    ensureRT();
    const prevRT = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    const prevBg = scene.background;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.getClearColor(_clear);
    const prevAlpha = renderer.getClearAlpha();
    const swaps = [];
    for (const m of meshes) {
      const orig = m.material;
      if (isTransparentMat(orig)) { m.visible = false; swaps.push(m, orig, 1); continue; }
      m.material = noEdges(m) ? markerMat : normalMat;
      swaps.push(m, orig, 0);
    }
    for (const o of hidden) o.visible = false;
    try {
      scene.background = null;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.autoClear = true;
      renderer.clear(true, true, false);
      renderer.render(scene, camera);
    } finally {
      for (let i = 0; i < swaps.length; i += 3) {
        const m = swaps[i];
        m.material = swaps[i + 1];
        if (swaps[i + 2] === 1) m.visible = true;
      }
      for (const o of hidden) o.visible = true;
      scene.background = prevBg;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.setRenderTarget(prevRT);
      renderer.setClearColor(_clear, prevAlpha);
      renderer.autoClear = prevAuto;
    }
  }

  function edgePass(camera) {
    const u = edgeMat.uniforms;
    u.tNormal.value = rt.texture;
    u.tDepth.value = rt.depthTexture;
    u.cameraNear.value = camera.near;
    u.cameraFar.value = camera.far;
    u.isOrtho.value = camera.isOrthographicCamera ? 1 : 0;
    const pr = renderer.getPixelRatio();
    u.px.value = Math.max(1, Math.round(pr));
    u.opacity.value = style === 'wire' ? 1.0 : style === 'hidden' ? 0.95 : 0.85;
    const prevAuto = renderer.autoClear;
    const prevTM = renderer.toneMapping;
    renderer.autoClear = false;
    renderer.toneMapping = THREE.NoToneMapping;
    try { renderer.render(quadScene, quadCam); }
    finally { renderer.autoClear = prevAuto; renderer.toneMapping = prevTM; }
  }

  function render(scene, camera) {
    if (!enabled || failed) {
      const prevBg = scene.background;
      if (enabled) scene.background = pickBackground(camera);
      renderer.render(scene, camera);
      scene.background = prevBg;
      return;
    }
    try {
      collect(scene);
      if (style !== 'realistic') normalPass(scene, camera);
      colorPass(scene, camera);
      if (style !== 'realistic') edgePass(camera);
    } catch (e) {
      failed = true;
      try { console.warn('revitrender: переход на обычный рендер', e); } catch (_) { /* noop */ }
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    }
  }

  return {
    render,
    setSize(w, h, pixelRatio) {
      W = w; H = h; PR = pixelRatio || renderer.getPixelRatio();
      if (rt) ensureRT();
    },
    setStyle(s) { if (STYLES.includes(s)) style = s; },
    getStyle() { return style; },
    setEnabled(b) { enabled = !!b; },
    setBackground(mode) { if (['auto', 'gradient', 'white'].includes(mode)) bgMode = mode; },
    invalidate() { /* список объектов собирается каждый кадр — метод оставлен для совместимости */ },
    dispose() {
      if (rt) { rt.depthTexture && rt.depthTexture.dispose(); rt.dispose(); rt = null; }
      normalMat.dispose(); markerMat.dispose(); edgeMat.dispose(); quad.geometry.dispose(); gradTex.dispose();
      whiteMats.forEach((m) => m.dispose()); wireMats.forEach((m) => m.dispose()); basicCache.forEach((m) => m.dispose());
    },
  };
}
