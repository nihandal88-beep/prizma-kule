// Settings. URL overrides: ?walk=1.0&turn=30
const params = new URLSearchParams(window.location.search);
function num(name, fallback, min, max) {
  const raw = params.get(name); const v = raw === null ? NaN : Number(raw);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}
export const CONFIG = {
  eyeHeight: 1.6,
  walkSpeed: num('walk', 1.4, 0.2, 5),   // m/s
  turnSpeedDeg: num('turn', 45, 5, 180), // °/s
  startPosition: { x: -2, z: 9.6 },      // on the ground, in front of the low corner steps (block 2,6)
  startYawDeg: 0,                        // facing -z: towards the tower
  // Same thresholds as the previous hand-tracking projects
  gestures: {
    xr: { press: 0.20, release: 0.30 },
    webcam: { press: 0.28, release: 0.40 },
    ambiguityMargin: 0.07,
    confirmMs: 40,
    lostTimeoutMs: 300
  },
  // Hand editing (only while standing on the tower): 12 cm of hand travel = one block
  edit: { metresPerBlock: 0.12, rebuildMs: 90, touchCooldownMs: 260 },
  mediapipe: {
    bundle: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs',
    wasm: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
    model: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
  }
};
