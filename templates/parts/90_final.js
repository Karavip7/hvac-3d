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
