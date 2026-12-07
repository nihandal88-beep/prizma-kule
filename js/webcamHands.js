import { CONFIG } from './config.js';
import { sampleFromMediaPipe, ACTIONS } from './gestures.js';

// Desktop webcam hand tracking with MediaPipe Hand Landmarker.
// The library is loaded only after the user clicks Start Camera (and never in VR).

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]
];
const ACTION_TIP = { [ACTIONS.WALK]: 8, [ACTIONS.TURN_LEFT]: 16, [ACTIONS.TURN_RIGHT]: 20 };

export class WebcamHands {
  constructor(video, canvas) {
    this.video = video;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.landmarker = null;
    this.stream = null;
    this.running = false;
    this.lastVideoTime = -1;
    this.lastResultAt = 0;
    this.samples = [];
    this.landmarks = [];
    this.ids = [];
  }

  async _createLandmarker() {
    const mp = CONFIG.mediapipe;
    const { FilesetResolver, HandLandmarker } = await import(mp.bundle);
    const fileset = await FilesetResolver.forVisionTasks(mp.wasm);
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: mp.model, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
    try {
      return await HandLandmarker.createFromOptions(fileset, opts('GPU'));
    } catch (e) {
      console.warn('GPU delegate failed, falling back to CPU', e);
      return await HandLandmarker.createFromOptions(fileset, opts('CPU'));
    }
  }

  // Must be called from a user action (button click).
  async start(onMessage) {
    if (this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser cannot access a webcam. Use Chrome or Edge over HTTPS.');
    }
    try {
      onMessage('Requesting camera permission …');
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false
      });
    } catch (e) {
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') {
        throw new Error('Camera permission was denied. Click the camera icon in the address bar, choose Allow, then press Start Camera again. Keyboard controls still work.');
      }
      if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') {
        throw new Error('No webcam was found. Connect a camera or use the keyboard controls.');
      }
      if (e.name === 'NotReadableError') {
        throw new Error('The webcam is in use by another app. Close it and try again.');
      }
      throw e;
    }
    this.video.srcObject = this.stream;
    await this.video.play();
    if (!this.landmarker) {
      onMessage('Loading hand-tracking model (first time only) …');
      try {
        this.landmarker = await this._createLandmarker();
      } catch (e) {
        this.stop();
        throw new Error('Could not load MediaPipe hand tracking. Check your internet connection and reload.');
      }
    }
    this.canvas.width = this.video.videoWidth || 640;
    this.canvas.height = this.video.videoHeight || 480;
    this.lastVideoTime = -1;
    this.lastResultAt = performance.now();
    this.running = true;
    onMessage('Camera on. Show your hand and pinch your thumb to a fingertip.');
  }

  stop() {
    this.running = false;
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.video.srcObject = null;
    this.samples = [];
    this.landmarks = [];
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  // Run inference on a new video frame. Returns [{ id, sample }].
  process(now) {
    if (!this.running || !this.landmarker || this.video.readyState < 2) return [];
    if (this.video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = this.video.currentTime;
      const res = this.landmarker.detectForVideo(this.video, now);
      this.lastResultAt = now;
      const used = new Set();
      this.ids = (res.handedness || []).map((h, i) => {
        // MediaPipe assumes a mirrored image; labels are only used as stable ids.
        let id = h?.[0]?.categoryName || `hand-${i}`;
        if (used.has(id)) id = `${id}-${i}`;
        used.add(id);
        return id;
      });
      this.landmarks = res.landmarks || [];
      this.samples = (res.worldLandmarks || []).map((w, i) => ({
        id: this.ids[i], sample: sampleFromMediaPipe(w),
        gesture: w.length >= 21 ? w.map((p) => [p.x, p.y, p.z]) : null, // metric 3D for gestures
        image: this.landmarks[i] || null                                 // normalised 2D for placement
      }));
    } else if (now - this.lastResultAt > CONFIG.gestures.lostTimeoutMs) {
      this.samples = [];
      this.landmarks = [];
    }
    return this.samples;
  }

  draw(actionsById) {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!this.running) return;
    const W = canvas.width, H = canvas.height;
    this.landmarks.forEach((lm, i) => {
      const action = actionsById[this.ids[i]] || ACTIONS.NONE;
      const active = action !== ACTIONS.NONE;
      ctx.lineWidth = 3;
      ctx.strokeStyle = active ? '#f6ad55' : 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      for (const [a, b] of CONNECTIONS) {
        ctx.moveTo(lm[a].x * W, lm[a].y * H);
        ctx.lineTo(lm[b].x * W, lm[b].y * H);
      }
      ctx.stroke();
      const tip = ACTION_TIP[action];
      for (let k = 0; k < lm.length; k++) {
        const big = k === 4 || k === tip;
        ctx.fillStyle = big && active ? '#f6ad55' : '#3182ce';
        ctx.beginPath();
        ctx.arc(lm[k].x * W, lm[k].y * H, big ? 7 : 4, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
}
