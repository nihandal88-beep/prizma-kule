// Shared gesture detection for BOTH input sources (Quest XRHand joints and MediaPipe).
// Pure JavaScript with no Three.js import, so it is unit-testable in Node.
//
// A "hand sample" is null (hand not tracked) or an object of [x, y, z] points:
//   { wrist, middleKnuckle, thumbTip, indexTip, ringTip, pinkyTip }
// Units do not matter: every distance is divided by palm length.

export const ACTIONS = Object.freeze({
  NONE: 'none',
  WALK: 'walk',
  TURN_LEFT: 'turn-left',
  TURN_RIGHT: 'turn-right',
  GRAB: 'grab' // thumb + middle: edit the pier (width / length)
});

// Finger -> action mapping (thumb pinches against each fingertip).
export const FINGER_ACTIONS = Object.freeze({
  index: ACTIONS.WALK,
  pinky: ACTIONS.TURN_RIGHT,
  middle: ACTIONS.GRAB,
  ring: ACTIONS.TURN_LEFT
});

const FINGERS = Object.keys(FINGER_ACTIONS);
const TIP_KEY = { index: 'indexTip', ring: 'ringTip', pinky: 'pinkyTip', middle: 'middleTip' };

export function distance(a, b) {
  const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// Returns { index, ring, pinky } pinch ratios, or null when the sample is unusable.
export function pinchRatios(sample) {
  if (!sample) return null;
  const palm = distance(sample.wrist, sample.middleKnuckle);
  if (!(palm > 1e-6)) return null;
  const out = {};
  for (const f of FINGERS) out[f] = distance(sample.thumbTip, sample[TIP_KEY[f]]) / palm;
  return out;
}

// One tracker per hand. Rules, in priority order:
// 1. Tracking lost -> NONE immediately.
// 2. Hysteresis: a finger becomes "pressed" below `press` and stays pressed until above `release`.
// 3. Sticky: the active pinch keeps control while its finger stays pressed, even if another
//    finger brushes the thumb (prevents accidental contradictory movements).
// 4. If several fingers are pressed and none is active, the closest one wins only if it is
//    clearly closer (ambiguityMargin); otherwise the hand is AMBIGUOUS and does nothing.
// 5. A new pinch must persist for confirmMs before it starts acting. Release is immediate.
export class HandGestureTracker {
  constructor({ press, release, ambiguityMargin = 0.07, confirmMs = 40 }) {
    if (!(release > press)) throw new Error('release threshold must be larger than press');
    this.press = press;
    this.release = release;
    this.ambiguityMargin = ambiguityMargin;
    this.confirmMs = confirmMs;
    this.reset();
  }

  reset() {
    this.pressed = { index: false, ring: false, pinky: false, middle: false };
    this.activeFinger = null;
    this.pending = null;       // { finger, since }
    this.ratios = null;
    this.state = 'lost';       // 'lost' | 'idle' | 'active' | 'ambiguous' | 'pending'
  }

  get action() {
    return this.activeFinger ? FINGER_ACTIONS[this.activeFinger] : ACTIONS.NONE;
  }

  update(sample, nowMs) {
    const r = pinchRatios(sample);
    if (!r) { this.reset(); return ACTIONS.NONE; }
    this.ratios = r;

    for (const f of FINGERS) {
      this.pressed[f] = this.pressed[f] ? r[f] < this.release : r[f] < this.press;
    }

    // Rule 3: keep the active pinch while it is held.
    if (this.activeFinger && this.pressed[this.activeFinger]) {
      this.state = 'active';
      return this.action;
    }
    this.activeFinger = null;

    const held = FINGERS.filter((f) => this.pressed[f]).sort((a, b) => r[a] - r[b]);
    let candidate = null;
    if (held.length === 1) candidate = held[0];
    else if (held.length > 1 && r[held[1]] - r[held[0]] >= this.ambiguityMargin) candidate = held[0];

    if (!candidate) {
      this.pending = null;
      this.state = held.length > 1 ? 'ambiguous' : 'idle';
      return ACTIONS.NONE;
    }

    // Rule 5: confirmation delay for new pinches.
    if (!this.pending || this.pending.finger !== candidate) {
      this.pending = { finger: candidate, since: nowMs };
    }
    if (nowMs - this.pending.since >= this.confirmMs) {
      this.activeFinger = candidate;
      this.pending = null;
      this.state = 'active';
      return this.action;
    }
    this.state = 'pending';
    return ACTIONS.NONE;
  }
}

// Combine the actions of all hands into one locomotion command.
// - WALK from any hand walks forward.
// - A turn from any hand turns. Walking and turning together = walking along a curve.
// - Opposite turns (left on one hand, right on the other) cancel: no turning.
export function combineActions(actions) {
  const walk = actions.includes(ACTIONS.WALK);
  const left = actions.includes(ACTIONS.TURN_LEFT);
  const right = actions.includes(ACTIONS.TURN_RIGHT);
  const turn = left && right ? 0 : left ? 1 : right ? -1 : 0; // +1 = left (counter-clockwise)
  const parts = [];
  if (walk) parts.push('WALK FORWARD');
  if (left && right) parts.push('TURN CONFLICT (ignored)');
  else if (left) parts.push('TURN LEFT');
  else if (right) parts.push('TURN RIGHT');
  return { forward: walk ? 1 : 0, turn, label: parts.length ? parts.join(' + ') : 'STOP' };
}

// --- Adapters -------------------------------------------------------------------

// MediaPipe Hand Landmarker indices.
export const MP = { WRIST: 0, THUMB_TIP: 4, INDEX_TIP: 8, MIDDLE_MCP: 9, MIDDLE_TIP: 12, RING_TIP: 16, PINKY_TIP: 20 };

export function sampleFromMediaPipe(landmarks) {
  if (!landmarks || landmarks.length < 21) return null;
  const p = (i) => [landmarks[i].x, landmarks[i].y, landmarks[i].z];
  return {
    wrist: p(MP.WRIST), middleKnuckle: p(MP.MIDDLE_MCP), thumbTip: p(MP.THUMB_TIP),
    indexTip: p(MP.INDEX_TIP), middleTip: p(MP.MIDDLE_TIP), ringTip: p(MP.RING_TIP), pinkyTip: p(MP.PINKY_TIP)
  };
}

// WebXR joint names (https://www.w3.org/TR/webxr-hand-input-1/).
export const XR_JOINTS = Object.freeze({
  wrist: 'wrist',
  middleKnuckle: 'middle-finger-phalanx-proximal',
  thumbTip: 'thumb-tip',
  indexTip: 'index-finger-tip',
  ringTip: 'ring-finger-tip',
  pinkyTip: 'pinky-finger-tip'
});

// --- Hand Body Space gestures (fist / open hand) -----------------------------
// All 21 joints in MediaPipe order, as [x, y, z]. Quest XRHand joints are mapped
// to this order, so both input sources share one classifier.
export const XR_JOINT_ORDER = Object.freeze(['wrist',
  'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip',
  'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip',
  'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip',
  'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip']);
export const TIPS = [4, 8, 12, 16, 20];

export function sampleFromJoints(j) {
  if (!j || j.length < 21) return null;
  return { wrist: j[0], middleKnuckle: j[9], thumbTip: j[4], indexTip: j[8], middleTip: j[12], ringTip: j[16], pinkyTip: j[20] };
}

// Average fingertip-to-wrist distance divided by palm length (open ≈ 1.9, fist ≈ 0.8).
export function curlRatio(j) {
  const palm = distance(j[0], j[9]);
  if (!(palm > 1e-6)) return null;
  return (distance(j[8], j[0]) + distance(j[12], j[0]) + distance(j[16], j[0]) + distance(j[20], j[0])) / 4 / palm;
}

// Same thresholds as Hand Body Space: fist starts below 1.08, ends above 1.42,
// and a change must persist for `frames` frames. Open hand = curl above 1.55.
export class FistDetector {
  constructor({ enter = 1.08, exit = 1.42, frames = 3, open = 1.55, pinchMinCurl = 1.15 } = {}) {
    Object.assign(this, { enter, exit, frames, openAt: open, pinchMinCurl });
    this.reset();
  }
  reset() { this.fist = false; this.count = 0; this.curl = null; }
  update(j) {
    const c = j ? curlRatio(j) : null;
    if (c === null) { this.reset(); return false; }
    this.curl = c;
    const raw = this.fist ? c < this.exit : c < this.enter;
    if (raw !== this.fist) { if (++this.count >= this.frames) { this.fist = raw; this.count = 0; } }
    else this.count = 0;
    return this.fist;
  }
  get open() { return !this.fist && this.curl !== null && this.curl > this.openAt; }
  // A pinch only counts when the other fingers are not curled (prevents fist = walk).
  get pinchAllowed() { return !this.fist && this.curl !== null && this.curl > this.pinchMinCurl; }
}
