// Optional keyboard + mouse controls so the scene can be explored without a webcam.
// W / Up = forward, S / Down = backward, A / Left = turn left, D / Right = turn right,
// Shift = faster, R = reset position. Drag with the mouse to look around.

export class DesktopControls {
  constructor(canvas, camera, locomotion, { onReset }) {
    this.keys = new Set();
    this.camera = camera;
    this.locomotion = locomotion;
    this.enabled = true;
    this.pitch = 0;

    const isTyping = (e) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName);
    this._down = (e) => {
      if (isTyping(e)) return;
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (k === 'r' && !e.repeat) onReset();
      this.keys.add(k);
    };
    this._up = (e) => this.keys.delete(e.key.toLowerCase());
    this._blur = () => this.keys.clear();
    window.addEventListener('keydown', this._down);
    window.addEventListener('keyup', this._up);
    window.addEventListener('blur', this._blur);

    let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      drag = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag || !this.enabled) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag = { x: e.clientX, y: e.clientY };
      this.locomotion.turnBy(-dx * 0.004);
      this.pitch = Math.max(-1.4, Math.min(1.4, this.pitch - dy * 0.004));
      this.camera.rotation.set(this.pitch, 0, 0);
    });
    const endDrag = () => { drag = null; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
  }

  resetPitch() {
    this.pitch = 0;
    this.camera.rotation.set(0, 0, 0);
  }

  command() {
    if (!this.enabled) return { forward: 0, turn: 0, speedMultiplier: 1 };
    const k = this.keys;
    const forward = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0);
    const turn = (k.has('a') || k.has('arrowleft') ? 1 : 0) - (k.has('d') || k.has('arrowright') ? 1 : 0);
    return { forward, turn, speedMultiplier: k.has('shift') ? 2 : 1 };
  }
}
