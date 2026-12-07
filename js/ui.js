import * as THREE from 'three';

// Desktop status panel (HTML) and a small, unobtrusive in-VR status strip.

export class StatusUI {
  constructor(el) {
    this.el = el;
    this.last = 0;
  }
  update(now, rows) {
    if (now - this.last < 200) return; // 5 Hz is plenty for text
    this.last = now;
    this.el.innerHTML = rows.map(([k, v]) =>
      `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd>`).join('');
  }
}

export class VRStatusPanel {
  constructor(camera) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 640; this.canvas.height = 150;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false });
    this.geometry = new THREE.PlaneGeometry(0.28, 0.066);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    // Low in the field of view, 0.6 m ahead: readable when glancing down, out of the way otherwise.
    this.mesh.position.set(0, -0.26, -0.6);
    this.mesh.rotation.x = -0.35;
    this.mesh.renderOrder = 999;
    this.mesh.visible = false;
    camera.add(this.mesh);
    this.last = 0;
    this.lastText = '';
  }
  set visible(v) { this.mesh.visible = v; }
  update(now, line1, line2, line3 = '') {
    if (!this.mesh.visible || now - this.last < 250) return;
    this.last = now;
    const text = line1 + '|' + line2 + '|' + line3;
    if (text === this.lastText) return;
    this.lastText = text;
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(5,28,36,0.86)';
    roundRect(ctx, 0, 0, canvas.width, canvas.height, 18); ctx.fill();
    ctx.fillStyle = '#ffd98a'; ctx.font = '600 30px system-ui, sans-serif';
    ctx.fillText(line1, 18, 40);
    ctx.fillStyle = '#f1e9d4'; ctx.font = '600 28px system-ui, sans-serif';
    ctx.fillText(line2, 18, 84);
    ctx.fillStyle = '#9cc0c0'; ctx.font = '22px system-ui, sans-serif';
    ctx.fillText(line3.slice(0, 52), 18, 126);
    this.texture.needsUpdate = true;
  }
  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.texture.dispose(); this.material.dispose(); this.geometry.dispose();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
