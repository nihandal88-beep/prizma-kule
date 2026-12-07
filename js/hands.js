import * as THREE from 'three';
import { XR_JOINT_ORDER, TIPS, HandGestureTracker, FistDetector, sampleFromJoints, ACTIONS } from './gestures.js';

// Reads hands from Quest (native XRHand joints) or the desktop webcam, runs the
// shared gesture logic, and draws the hands in the scene.

const _v = new THREE.Vector3();

export class XRHandInput {
  constructor(renderer, rig) {
    this.renderer = renderer;
    this.slots = [0, 1].map((i) => {
      const group = renderer.xr.getHand(i);
      rig.add(group); // hands move with locomotion
      const s = { group, src: null };
      group.addEventListener('connected', (e) => { s.src = e.data; });
      group.addEventListener('disconnected', () => { s.src = null; });
      return s;
    });
  }
  get controllerCount() {
    const ses = this.renderer.xr.getSession();
    return ses ? Array.from(ses.inputSources).filter((s) => !s.hand && s.targetRayMode === 'tracked-pointer').length : 0;
  }
  // [{ id, gesture: j21, world: j21 }] — gesture and world are both world-space metres here.
  read() {
    const out = [];
    for (const s of this.slots) {
      if (!s.src || !s.src.hand) continue;
      const J = s.group.joints, j21 = [];
      let ok = true;
      for (const n of XR_JOINT_ORDER) {
        const j = J[n];
        if (!j || !j.visible) { ok = false; break; }
        j.getWorldPosition(_v);
        j21.push([_v.x, _v.y, _v.z]);
      }
      out.push({ id: s.src.handedness || 'hand', gesture: ok ? j21 : null, world: ok ? j21 : null });
    }
    return out;
  }
}

// Places webcam landmarks in front of the desktop camera so hands can touch the light.
export function webcamToWorld(image, camera) {
  if (!image) return null;
  const palm = Math.hypot((image[0].x - image[9].x) * 4 / 3, image[0].y - image[9].y);
  const depth = -0.42 - Math.max(-0.2, Math.min(0.35, (palm - 0.16) * 2.2));
  return image.map((l) => {
    _v.set((0.5 - l.x) * 0.62, (0.5 - l.y) * 0.46 - 0.1, depth + l.z * 0.9);
    camera.localToWorld(_v);
    return [_v.x, _v.y, _v.z];
  });
}

// Per-hand gesture state: walk / turn pinches (Quest walkthrough rules) and
// fist / open hand (Hand Body Space rules). A fist blocks pinches.
export class HandState {
  constructor(thresholds) {
    this.tracker = new HandGestureTracker(thresholds);
    this.fistD = new FistDetector();
    this.fistT = 0; this.fist = false; this.wasFist = false;
  }
  update(j21, now, dt) {
    this.wasFist = this.fist;
    if (!j21) { this.tracker.update(null, now); this.fistD.reset(); this.fist = false; this.fistT = 0; return ACTIONS.NONE; }
    this.fist = this.fistD.update(j21);
    this.fistT = this.fist ? this.fistT + dt : 0;
    if (!this.fistD.pinchAllowed) { this.tracker.update(null, now); return ACTIONS.NONE; }
    return this.tracker.update(sampleFromJoints(j21), now);
  }
  get open() { return this.fistD.open; }
}

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];

export class HandsView {
  constructor(scene, glowTex) {
    const mk = (n, size) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const p = new THREE.Points(g, new THREE.PointsMaterial({ size, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      p.frustumCulled = false; scene.add(p); return p;
    };
    this.joints = mk(42, 0.012);
    this.tips = mk(10, 0.035);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(42 * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
    this.lines.frustumCulled = false; scene.add(this.lines);
  }
  // hands: [{ world: j21|null, fist, action }]
  update(hands) {
    const jp = this.joints.geometry.attributes.position.array, jc = this.joints.geometry.attributes.color.array;
    const tp = this.tips.geometry.attributes.position.array, tc = this.tips.geometry.attributes.color.array;
    const lp = this.lines.geometry.attributes.position.array;
    let nj = 0, nt = 0, nl = 0;
    for (const h of hands) {
      if (!h.world) continue;
      const W = h.world;
      for (const p of W) { if (nj >= 42) break; jp.set(p, nj * 3); jc.set([0.8, 0.8, 0.8], nj * 3); nj++; }
      for (const [a, b] of BONES) { if (nl >= 42) break; lp.set(W[a], nl * 6); lp.set(W[b], nl * 6 + 3); nl++; }
      if (h.fist) { const pm = [(W[0][0] + W[9][0]) / 2, (W[0][1] + W[9][1]) / 2, (W[0][2] + W[9][2]) / 2]; tp.set(pm, nt * 3); tc.set([1, 0.85, 0.5], nt * 3); nt++; }
      else for (const t of TIPS) {
        if (nt >= 10) break;
        const active = (h.action === ACTIONS.GRAB && t === 12) || (h.action === ACTIONS.WALK && t === 8) || (h.action === ACTIONS.TURN_LEFT && t === 16) || (h.action === ACTIONS.TURN_RIGHT && t === 20) || (h.action !== ACTIONS.NONE && t === 4);
        tp.set(W[t], nt * 3); tc.set(active ? [1, 0.65, 0.2] : [0.9, 0.9, 1], nt * 3); nt++;
      }
    }
    for (const [o, n] of [[this.joints, nj], [this.tips, nt]]) { o.geometry.setDrawRange(0, n); o.geometry.attributes.position.needsUpdate = true; o.geometry.attributes.color.needsUpdate = true; }
    this.tips.material.size = hands.some((h) => h.world && h.fist) ? 0.09 : 0.035;
    this.lines.geometry.setDrawRange(0, nl * 2); this.lines.geometry.attributes.position.needsUpdate = true;
  }
}
