// The jointed figures of the original, rebuilt in 3D. Same pose library, limbs swing in the figure's facing plane.
import * as THREE from 'three';
import { GN, C } from './tower.js';

const B = (o) => Object.assign({ l: [0.04, 0], r: [-0.04, 0], al: [0.12, 0.1], ar: [-0.12, 0.1], bob: 0, lean: 0, sit: 0 }, o);
export const POSE = {
  idle: (t) => { const s = Math.sin(t * 2.2); return B({ al: [0.12 + 0.04 * s, 0.1], ar: [-0.12 - 0.04 * s, 0.1], bob: 0.004 * s }); },
  walk: (ph) => { const s = Math.sin(ph); return B({ l: [s * 0.75, 0.15 + Math.max(0, -Math.sin(ph + 0.6)) * 0.9], r: [-s * 0.75, 0.15 + Math.max(0, Math.sin(ph + 0.6)) * 0.9], al: [-s * 0.7, 0.35], ar: [s * 0.7, 0.35], bob: Math.abs(Math.cos(ph)) * 0.035, lean: 0.1 }); },
  jump: (t) => { const cr = t < 0.14 ? 1 - t / 0.14 : t > 0.86 ? (t - 0.86) / 0.14 : 0, a = 1 - cr; return B({ l: [0.5 * cr + 0.8 * a, 1.1 * cr + 1.2 * a], r: [0.5 * cr + 0.4 * a, 1.1 * cr + 0.9 * a], al: [0.5 * cr + 2.5 * a, 0.3], ar: [0.5 * cr + 2.9 * a, 0.3], bob: -0.13 * cr, lean: -0.12 * a }); },
  climb: (ph) => { const s = Math.sin(ph); return B({ al: [2.7 + s * 0.4, 0.4], ar: [2.7 - s * 0.4, 0.4], l: [0.5 + s * 0.6, 0.9 + s * 0.4], r: [0.5 - s * 0.6, 0.9 - s * 0.4], lean: -0.05 }); },
  wave: (t) => { const s = Math.sin(t * 9); return B({ ar: [2.4 + 0.25 * s, 0.7 + 0.5 * s], lean: 0.02 }); },
  dance: (t) => { const s = Math.sin(t * 8); return B({ al: [2.3 + s * 0.8, 0.5], ar: [2.3 - s * 0.8, 0.5], l: [s * 0.4, 0.3 + Math.abs(s) * 0.5], r: [-s * 0.4, 0.3 + Math.abs(s) * 0.5], bob: Math.abs(s) * 0.07, lean: s * 0.2 }); },
  sit: () => B({ l: [1.5, 0.15], r: [1.4, 0.2], al: [0.5, 0.6], ar: [0.8, 0.5], sit: 1, lean: 0.1 })
};

const U = C * 0.9; // one original figure unit ≈ 1.8 m tall figure
const cyl = new THREE.CylinderGeometry(1, 1, 1, 7, 1);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

function labelSprite(text, color) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const x = c.getContext('2d'); x.font = '700 92px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = color; x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 8; x.fillText(text, 64, 68);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  s.scale.set(0.45, 0.45, 1); return s;
}

export class Figure {
  constructor(scene, p) {
    this.g = new THREE.Group(); scene.add(this.g);
    this.front = new THREE.MeshBasicMaterial({ color: 0xf4fbfa });
    this.back = new THREE.MeshBasicMaterial({ color: 0xa9bebb });
    const seg = (m) => { const s = new THREE.Mesh(cyl, m); this.g.add(s); return s; };
    this.segs = { torso: seg(this.front) };
    for (const k of ['l', 'r', 'al', 'ar']) this.segs[k] = [seg(k === 'l' || k === 'al' ? this.front : this.back), seg(k === 'l' || k === 'al' ? this.front : this.back)];
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.105 * U, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff })); this.g.add(this.head);
    this.hatMat = new THREE.MeshBasicMaterial({ color: 0xffcc66 });
    this.hat = new THREE.Mesh(new THREE.ConeGeometry(0.1 * U, 0.27 * U, 12), this.hatMat); this.g.add(this.hat);
    this.halo = new THREE.Mesh(new THREE.SphereGeometry(0.16 * U, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffcc66, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false })); this.g.add(this.halo);
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshBasicMaterial({ color: 0x000a14, transparent: true, opacity: 0.4, depthWrite: false }));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 40), new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide }));
    for (const m of [this.shadow, this.ring]) { m.rotation.x = -Math.PI / 2; scene.add(m); }
    this.label = labelSprite(p.name, p.color); this.g.add(this.label);
  }
  _seg(mesh, a, b, r) {
    _d.subVectors(b, a); const len = _d.length() || 1e-4;
    mesh.position.addVectors(a, b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(_up, _d.multiplyScalar(1 / len));
    mesh.scale.set(r, len, r);
  }
  update(p, hue) {
    const q = p.pose; if (!q) return;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), sx = Math.cos(p.yaw), sz = -Math.sin(p.yaw);
    const wx = (p.cur.x - GN / 2) * C, wz = (p.cur.y - GN / 2) * C, wy = p.cur.z * C, gy = p.cur.gz * C;
    // local helpers: forward f, side s, up u  →  world vector
    const V = (f, s, u, out) => out.set(wx + fx * f + sx * s, wy + u, wz + fz * f + sz * s);
    const hipH = (q.sit ? 0.12 : 0.46 + q.bob) * U;
    const limb = (key, side, x0f, y0u, ang, k, L1, L2, r) => {
      const a = V(x0f, side, y0u, new THREE.Vector3());
      const f1 = x0f + Math.sin(ang) * L1 * U, u1 = y0u - Math.cos(ang) * L1 * U;
      const a2 = ang + k, f2 = f1 + Math.sin(a2) * L2 * U, u2 = u1 - Math.cos(a2) * L2 * U;
      V(f1, side, u1, _a); V(f2, side, u2, _b);
      this._seg(this.segs[key][0], a, _a, r); this._seg(this.segs[key][1], _a, _b, r);
    };
    const shF = Math.sin(q.lean) * 0.3 * U, shU = hipH + 0.3 * U * Math.cos(q.lean);
    limb('r', -0.05 * U, 0, hipH, q.r[0], -q.r[1], 0.23, 0.23, 0.035 * U);
    limb('l', 0.05 * U, 0, hipH, q.l[0], -q.l[1], 0.23, 0.23, 0.035 * U);
    this._seg(this.segs.torso, V(0, 0, hipH, new THREE.Vector3()), V(shF, 0, shU, new THREE.Vector3()), 0.085 * U);
    limb('ar', -0.11 * U, shF, shU - 0.03 * U, q.ar[0], q.ar[1], 0.17, 0.16, 0.035 * U);
    limb('al', 0.11 * U, shF, shU - 0.03 * U, q.al[0], q.al[1], 0.17, 0.16, 0.035 * U);
    V(shF + 0.02 * U, 0, shU + 0.14 * U, this.head.position);
    this.halo.position.copy(this.head.position);
    V(shF - 0.03 * U, 0, shU + 0.14 * U + 0.05 * U + 0.135 * U, this.hat.position);
    this.hat.rotation.set(0, 0, 0); this.hat.rotateOnWorldAxis(new THREE.Vector3(sx, 0, sz), -0.25);
    V(shF, 0, shU + 0.62 * U, this.label.position);
    this.hatMat.color.setHSL(hue / 360, 0.9, 0.6); this.halo.material.color.setHSL(hue / 360, 1, 0.65);
    const k = 1 / (1 + (p.cur.z - p.cur.gz) * 0.4);
    this.shadow.position.set(wx, gy + 0.03, wz); this.shadow.scale.setScalar(0.28 * U * k);
    this.ring.position.set(wx, gy + 0.035, wz); this.ring.scale.setScalar(0.34 * U);
  }
}
