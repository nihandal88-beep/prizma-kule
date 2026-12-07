// Prizma Kule scene: translucent prism blocks, tunnels, stairs/ladder marks, glow beams, rings, sparks, pick targets.
import * as THREE from 'three';
import { GN, C } from './tower.js';

const OPEN = [[0.22, 0], [0.78, 0], [0.78, 0.75], [0.66, 0.9], [0.34, 0.9], [0.22, 0.75]]; // walkable arch (1.8 m)
const _c = new THREE.Color();
function rgba(arr, i, h, s, l, a) { _c.setHSL((((h % 360) + 360) % 360) / 360, s / 100, Math.min(1, l / 100)); arr[i] = _c.r; arr[i + 1] = _c.g; arr[i + 2] = _c.b; arr[i + 3] = Math.max(0, Math.min(1, a)); }
const nodeHue = (n) => (n.col * 29 + (n.f - 1) * 14) % 360;
export const nodeCentre = (n) => new THREE.Vector3((n.x + 0.5 - GN / 2) * C, n.f * C, (n.y + 0.5 - GN / 2) * C);

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}

// face table: point on face (u,v ∈ 0..1), base lightness, alpha factor, saturation, is top
const FACES = {
  px: [(o, u, v) => [o[0] + C, o[1] + v * C, o[2] + u * C], 38, 0.95, 75],
  nx: [(o, u, v) => [o[0], o[1] + v * C, o[2] + u * C], 38, 0.95, 75],
  pz: [(o, u, v) => [o[0] + u * C, o[1] + v * C, o[2] + C], 50, 0.85, 75],
  nz: [(o, u, v) => [o[0] + u * C, o[1] + v * C, o[2]], 50, 0.85, 75],
  top: [(o, u, v) => [o[0] + u * C, o[1] + C, o[2] + v * C], 68, 1, 80, true],
  bot: [(o, u, v) => [o[0] + u * C, o[1], o[2] + v * C], 30, 0.5, 70]
};
const QUAD = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
const ARCH = (() => { // square wall with the arch hole, triangulated once
  const outer = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y)), hole = OPEN.map(([x, y]) => new THREE.Vector2(x, y));
  const pts = outer.concat(hole), tris = THREE.ShapeUtils.triangulateShape(outer, [hole]);
  return tris.flat().map((i) => [pts[i].x, pts[i].y]);
})();

export function createWorld(scene) {
  const tex = glowTexture();
  // sky + ground (dark teal, like the original background)
  const skyG = new THREE.SphereGeometry(400, 32, 16), sc = [];
  const top = new THREE.Color(0x05202a), hor = new THREE.Color(0x1a6578), low = new THREE.Color(0x041820);
  for (let i = 0; i < skyG.attributes.position.count; i++) {
    const y = skyG.attributes.position.getY(i) / 400; const c = y > 0 ? hor.clone().lerp(top, Math.pow(y, 0.6)) : hor.clone().lerp(low, Math.min(1, -y * 6));
    sc.push(c.r, c.g, c.b);
  }
  skyG.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
  scene.add(new THREE.Mesh(skyG, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));
  scene.fog = new THREE.Fog(0x0b3c49, 40, 190);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(70, 72), new THREE.MeshBasicMaterial({ color: 0x06303b }));
  ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const grid = new THREE.GridHelper(60, 30, 0x2a8c9c, 0x15596a); grid.position.set(1, 0.01, 1);
  grid.material.transparent = true; grid.material.opacity = 0.35; scene.add(grid);

  const group = new THREE.Group(); scene.add(group);
  const faceMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const edgeMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  const markMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 });
  const dotMat = new THREE.PointsMaterial({ size: 0.32, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const pickMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  let faces, edges, marks, dots, pickables = [], cubes = [], fMeta, eMeta, G = null;

  // glow beams + halos per column (pooled)
  const beams = [], halos = [];
  const beamG = new THREE.CylinderGeometry(0.28, 0.28, 3.4 * C, 12, 1, true); beamG.translate(0, 1.7 * C, 0);
  for (let i = 0; i < GN * GN; i++) {
    const b = new THREE.Mesh(beamG, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    b.visible = h.visible = false; scene.add(b); scene.add(h); beams.push(b); halos.push(h);
  }
  // arrival rings
  const rings = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.visible = false; m.userData.t0 = -1; scene.add(m); rings.push(m);
  }
  // sparks
  const SP = 400, spPos = new Float32Array(SP * 3), spCol = new Float32Array(SP * 3), sp = [];
  const spG = new THREE.BufferGeometry();
  spG.setAttribute('position', new THREE.BufferAttribute(spPos, 3).setUsage(THREE.DynamicDrawUsage));
  spG.setAttribute('color', new THREE.BufferAttribute(spCol, 3).setUsage(THREE.DynamicDrawUsage));
  const sparksPts = new THREE.Points(spG, new THREE.PointsMaterial({ size: 0.22, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  sparksPts.frustumCulled = false; scene.add(sparksPts);
  for (let i = 0; i < SP; i++) sp.push({ age: 1, life: 0 });
  let spNext = 0;

  // hover outline + edit highlight
  const hoverLine = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
  hoverLine.renderOrder = 10; hoverLine.visible = false; scene.add(hoverLine);
  const hiBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), new THREE.LineBasicMaterial({ color: 0xffd98a, transparent: true, depthTest: false }));
  hiBox.renderOrder = 11; hiBox.visible = false; scene.add(hiBox);

  function nodePoly(n) {
    const o = [(n.x - GN / 2) * C, n.f * C, (n.y - GN / 2) * C];
    if (n.k === 't') return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => new THREE.Vector3(o[0] + u * C, o[1] + 0.02, o[2] + v * C));
    const F = FACES[n.ax === 'y' ? 'pz' : 'px'][0];
    return [[0.22, 0], [0.78, 0], [0.78, 0.9], [0.22, 0.9]].map(([u, v]) => new THREE.Vector3(...F(o, u, v)));
  }

  function build(graph) {
    G = graph;
    for (const o of [faces, edges, marks, dots]) if (o) { group.remove(o); o.geometry.dispose(); }
    pickables.forEach((p) => { group.remove(p); p.geometry.dispose(); }); pickables = [];
    cubes = []; const fp = [], ep = [], mp = []; fMeta = []; eMeta = [];
    G.cols.forEach((c) => {
      for (let z = 0; z < c.h; z++) {
        const ci = cubes.length, hollow = c.tun && z === c.h - 1 ? c.tun : null;
        cubes.push({ id: c.id, z, hue: (c.id * 29 + z * 14) % 360 });
        const o = [(c.x - GN / 2) * C, z * C, (c.y - GN / 2) * C];
        for (const key in FACES) {
          const [F, L, k, s, isTop] = FACES[key];
          const arch = hollow && ((hollow === 'x' && (key === 'px' || key === 'nx')) || (hollow === 'y' && (key === 'pz' || key === 'nz')));
          for (const [u, v] of arch ? ARCH : QUAD) { fp.push(...F(o, u, v)); fMeta.push(ci, L, k, s, isTop ? 1 : 0); }
          if (arch) for (let i = 0; i < OPEN.length; i++) { const a = OPEN[i], b = OPEN[(i + 1) % OPEN.length]; ep.push(...F(o, ...a), ...F(o, ...b)); eMeta.push(ci, 1, ci, 1); }
        }
        // 12 cube edges
        const P = (i, j, k) => [o[0] + i * C, o[1] + j * C, o[2] + k * C];
        for (const [a, b] of [[[0, 0, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1]], [[0, 1, 0], [1, 1, 0]], [[0, 1, 1], [1, 1, 1]], [[0, 0, 0], [0, 1, 0]], [[1, 0, 0], [1, 1, 0]], [[0, 0, 1], [0, 1, 1]], [[1, 0, 1], [1, 1, 1]], [[0, 0, 0], [0, 0, 1]], [[1, 0, 0], [1, 0, 1]], [[0, 1, 0], [0, 1, 1]], [[1, 1, 0], [1, 1, 1]]]) { ep.push(...P(...a), ...P(...b)); eMeta.push(ci, 0, ci, 0); }
        // stairs / ladder marks on the top block's four sides
        if (z === c.h - 1 && c.fl) for (const key of ['px', 'nx', 'pz', 'nz']) {
          const F = FACES[key][0], seg = (a, b) => mp.push(...F(o, ...a), ...F(o, ...b));
          if (c.fl === 's') for (const v of [0.33, 0.66]) seg([0, v], [1, v]);
          if (c.fl === 'l') { for (const u of [0.3, 0.7]) seg([u, 0.04], [u, 1]); for (const v of [0.2, 0.4, 0.6, 0.8]) seg([0.3, v], [0.7, v]); }
        }
      }
    });
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    fg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(fp.length / 3 * 4), 4).setUsage(THREE.DynamicDrawUsage));
    faces = new THREE.Mesh(fg, faceMat); faces.renderOrder = 1;
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3));
    eg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ep.length / 3 * 4), 4).setUsage(THREE.DynamicDrawUsage));
    edges = new THREE.LineSegments(eg, edgeMat); edges.renderOrder = 2;
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3));
    marks = new THREE.LineSegments(mg, markMat); marks.renderOrder = 3;
    // node dots + invisible pick targets
    const dp = [], dc = [];
    G.N.forEach((n, i) => {
      const p = nodeCentre(n); if (n.k === 'i') p.y += 0.05; dp.push(p.x, p.y + 0.06, p.z);
      _c.setHSL(nodeHue(n) / 360, 1, 0.78); dc.push(_c.r, _c.g, _c.b);
      let m;
      if (n.k === 't') { m = new THREE.Mesh(new THREE.PlaneGeometry(C, C).rotateX(-Math.PI / 2), pickMat); m.position.set(p.x, n.f * C + 0.01, p.z); }
      else { m = new THREE.Mesh(new THREE.BoxGeometry(n.ax === 'x' ? C * 1.01 : C * 0.56, C * 0.9, n.ax === 'y' ? C * 1.01 : C * 0.56), pickMat); m.position.set(p.x, n.f * C + C * 0.45, p.z); }
      m.userData.node = i; pickables.push(m); group.add(m);
    });
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3)); dg.setAttribute('color', new THREE.Float32BufferAttribute(dc, 3));
    dots = new THREE.Points(dg, dotMat); dots.renderOrder = 4;
    group.add(faces, edges, marks, dots);
    painted = -1;
  }

  let painted = -1;
  function paint(glow, A) {
    const fc = faces.geometry.attributes.color.array, ec = edges.geometry.attributes.color.array;
    for (let i = 0, n = fMeta.length / 5; i < n; i++) {
      const cu = cubes[fMeta[i * 5]], gl = glow[cu.id] || 0, top = fMeta[i * 5 + 4];
      rgba(fc, i * 4, cu.hue, fMeta[i * 5 + 3], fMeta[i * 5 + 1] + gl * (top ? 20 : 25), A * fMeta[i * 5 + 2] + gl * 0.25);
    }
    for (let i = 0, n = eMeta.length / 2; i < n; i++) {
      const cu = cubes[eMeta[i * 2]], gl = glow[cu.id] || 0, arch = eMeta[i * 2 + 1];
      rgba(ec, i * 4, cu.hue, 100, arch ? 78 : 80, arch ? 0.9 : 0.4 + gl * 0.5);
    }
    faces.geometry.attributes.color.needsUpdate = true; edges.geometry.attributes.color.needsUpdate = true;
  }

  function ring(n) {
    const m = rings.find((r) => r.userData.t0 < 0) || rings[0];
    const p = nodeCentre(n); m.position.set(p.x, p.y + 0.05, p.z); m.userData.t0 = performance.now(); m.userData.hue = nodeHue(n); m.visible = true;
  }
  function sparks(gx, gy, lvl, hue, k) {
    for (let i = 0; i < k; i++) {
      const s = sp[spNext]; spNext = (spNext + 1) % SP;
      const an = Math.random() * 6.28, v = (0.5 + Math.random() * 1.3) * C;
      Object.assign(s, { x: (gx - GN / 2) * C, y: lvl * C, z: (gy - GN / 2) * C, vx: Math.cos(an) * v, vz: Math.sin(an) * v, vy: (1.6 + Math.random() * 2.2) * C, hue: hue + Math.random() * 50 - 25, age: 0, life: 0.6 + Math.random() * 0.5 });
    }
  }
  function setHover(i) {
    if (i < 0 || !G || !G.N[i]) { hoverLine.visible = false; return; }
    hoverLine.geometry.setFromPoints(nodePoly(G.N[i])); hoverLine.visible = true;
  }
  function setHighlight(cx, cy, h) {
    if (cx === null) { hiBox.visible = false; return; }
    hiBox.position.set((cx + 0.5 - GN / 2) * C, 0, (cy + 0.5 - GN / 2) * C); hiBox.scale.set(C * 1.02, Math.max(0.05, h * C) + 0.02, C * 1.02); hiBox.visible = true;
  }

  function frame(now, dt, glow, A) {
    paint(glow, A);
    dotMat.opacity = 0.65 + 0.25 * Math.sin(now / 500);
    G.cols.forEach((c, i) => {
      const gl = glow[c.id] || 0, b = beams[i], h = halos[i], on = gl > 0.02 && c.h > 0;
      b.visible = h.visible = on; if (!on) return;
      const hue = (c.id * 29 + (c.h - 1) * 14) % 360, x = (c.x + 0.5 - GN / 2) * C, z = (c.y + 0.5 - GN / 2) * C;
      b.position.set(x, c.h * C, z); b.material.color.setHSL(hue / 360, 1, 0.7); b.material.opacity = 0.5 * gl;
      h.position.set(x, c.h * C + 0.1, z); h.material.color.setHSL(hue / 360, 1, 0.6); h.material.opacity = 0.6 * gl; h.scale.setScalar(3.8 * C * 0.6);
    });
    for (const m of rings) {
      if (m.userData.t0 < 0) continue;
      const t = (now - m.userData.t0) / 800; if (t >= 1) { m.visible = false; m.userData.t0 = -1; continue; }
      m.scale.setScalar(C * (0.3 + t * 1.2)); m.material.color.setHSL(m.userData.hue / 360, 1, 0.7); m.material.opacity = 1 - t;
    }
    for (let i = 0; i < SP; i++) {
      const q = sp[i];
      if (q.age >= q.life) { spPos[i * 3 + 1] = -999; continue; }
      q.age += dt; q.x += q.vx * dt; q.z += q.vz * dt; q.vy -= 7 * C * dt; q.y += q.vy * dt;
      spPos.set([q.x, q.y, q.z], i * 3); const a = 1 - q.age / q.life; _c.setHSL((((q.hue % 360) + 360) % 360) / 360, 1, 0.7); spCol.set([_c.r * a, _c.g * a, _c.b * a], i * 3);
    }
    spG.attributes.position.needsUpdate = true; spG.attributes.color.needsUpdate = true;
  }

  return { build, frame, ring, sparks, setHover, setHighlight, get pickables() { return pickables; }, target: new THREE.Vector3(0, 3.2, 0) };
}
