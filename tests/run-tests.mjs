// Run with:  node tests/run-tests.mjs
// Tests the shared gesture logic and the tower walking rules (no browser needed).
import assert from 'node:assert/strict';
import { HandGestureTracker, combineActions, pinchRatios, sampleFromMediaPipe, ACTIONS } from '../js/gestures.js';
import { FistDetector, curlRatio } from '../js/gestures.js';
import { GN, C, DEFAULT_H, copyH, buildGraph, route, findNode, remapNode, canEnter, startState, cellOf } from '../js/tower.js';
import { createGame, freq, noteName } from '../js/game.js';

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { console.error(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
};

// Palm length = 0.09 m (wrist at origin, knuckle 9 cm up). Fingertips 10 cm from the thumb when open.
const PALM = 0.09;
function hand({ index = 0.1, ring = 0.1, pinky = 0.1, middle = 0.1 } = {}) {
  const thumb = [0.05, 0.08, 0];
  const at = (d, dir) => [thumb[0] + d * dir[0], thumb[1] + d * dir[1], thumb[2] + d * dir[2]];
  return {
    wrist: [0, 0, 0], middleKnuckle: [0, PALM, 0], thumbTip: thumb,
    indexTip: at(index, [0, 1, 0]), ringTip: at(ring, [1, 0, 0]), pinkyTip: at(pinky, [0, 0, 1]), middleTip: at(middle, [-1, 0, 0])
  };
}
const make = () => new HandGestureTracker({ press: 0.2, release: 0.3, ambiguityMargin: 0.07, confirmMs: 40 });
// Feed a sample for a while (ms) at 10 ms steps and return the last action.
function hold(t, sample, startMs, durMs = 60) {
  let a; for (let ms = startMs; ms <= startMs + durMs; ms += 10) a = t.update(sample, ms); return a;
}

console.log('Gesture tests');
test('open hand -> NONE', () => assert.equal(hold(make(), hand(), 0), ACTIONS.NONE));
test('thumb+index pinch -> WALK', () => assert.equal(hold(make(), hand({ index: 0.01 }), 0), ACTIONS.WALK));
test('thumb+pinky pinch -> TURN_RIGHT', () => assert.equal(hold(make(), hand({ pinky: 0.01 }), 0), ACTIONS.TURN_RIGHT));
test('thumb+ring pinch -> TURN_LEFT', () => assert.equal(hold(make(), hand({ ring: 0.01 }), 0), ACTIONS.TURN_LEFT));
test('new pinch waits confirmMs before acting', () => {
  const t = make();
  assert.equal(t.update(hand({ index: 0.01 }), 0), ACTIONS.NONE);
  assert.equal(t.update(hand({ index: 0.01 }), 20), ACTIONS.NONE);
  assert.equal(t.update(hand({ index: 0.01 }), 45), ACTIONS.WALK);
});
test('hysteresis: stays active between press and release thresholds', () => {
  const t = make(); hold(t, hand({ index: 0.01 }), 0);
  assert.equal(t.update(hand({ index: 0.25 * PALM }), 100), ACTIONS.WALK); // ratio 0.25 (between 0.2 and 0.3)
});
test('release above threshold stops immediately', () => {
  const t = make(); hold(t, hand({ index: 0.01 }), 0);
  assert.equal(t.update(hand({ index: 0.35 * PALM }), 100), ACTIONS.NONE);
});
test('does not start between thresholds (no flicker on)', () => {
  assert.equal(hold(make(), hand({ index: 0.25 * PALM }), 0), ACTIONS.NONE);
});
test('normalised to hand size (same gesture on a 2x larger hand)', () => {
  const big = hand({ index: 0.01 });
  for (const k of Object.keys(big)) big[k] = big[k].map((v) => v * 2);
  assert.equal(hold(make(), big, 0), ACTIONS.WALK);
});
test('ring + pinky touching together -> ambiguous, NONE', () => {
  const t = make();
  assert.equal(hold(t, hand({ ring: 0.012, pinky: 0.014 }), 0), ACTIONS.NONE);
  assert.equal(t.state, 'ambiguous');
});
test('two pressed fingers, one clearly closer -> closer wins', () => {
  assert.equal(hold(make(), hand({ ring: 0.001, pinky: 0.016 }), 0), ACTIONS.TURN_LEFT);
});
test('sticky: active walk ignores accidental ring contact', () => {
  const t = make(); hold(t, hand({ index: 0.01 }), 0);
  assert.equal(t.update(hand({ index: 0.012, ring: 0.005 }), 100), ACTIONS.WALK);
});
test('tracking lost -> NONE and state reset', () => {
  const t = make(); hold(t, hand({ index: 0.01 }), 0);
  assert.equal(t.update(null, 100), ACTIONS.NONE);
  assert.equal(t.state, 'lost');
  assert.equal(t.update(hand({ index: 0.01 }), 110), ACTIONS.NONE); // must re-confirm
});
test('degenerate palm (zero length) counts as lost', () => {
  const s = hand(); s.middleKnuckle = [0, 0, 0];
  assert.equal(pinchRatios(s), null);
});
test('invalid thresholds rejected', () => {
  assert.throws(() => new HandGestureTracker({ press: 0.3, release: 0.2 }));
});

console.log('Combination tests');
test('both hands idle -> STOP', () => assert.deepEqual(combineActions([ACTIONS.NONE, ACTIONS.NONE]), { forward: 0, turn: 0, label: 'STOP' }));
test('walk + turn right on two hands -> curve', () => {
  const c = combineActions([ACTIONS.WALK, ACTIONS.TURN_RIGHT]);
  assert.equal(c.forward, 1); assert.equal(c.turn, -1);
});
test('opposite turns cancel', () => {
  const c = combineActions([ACTIONS.TURN_LEFT, ACTIONS.TURN_RIGHT]);
  assert.equal(c.turn, 0); assert.match(c.label, /CONFLICT/);
});
test('turn left is +1 (counter-clockwise around +Y)', () => assert.equal(combineActions([ACTIONS.TURN_LEFT]).turn, 1));

console.log('Adapter tests');
test('MediaPipe adapter maps landmark indices', () => {
  const lm = Array.from({ length: 21 }, (_, i) => ({ x: i, y: 0, z: 0 }));
  const s = sampleFromMediaPipe(lm);
  assert.deepEqual([s.wrist[0], s.thumbTip[0], s.indexTip[0], s.middleKnuckle[0], s.ringTip[0], s.pinkyTip[0]], [0, 4, 8, 9, 16, 20]);
  assert.equal(sampleFromMediaPipe(lm.slice(0, 10)), null);
});

console.log('Fist / open hand tests');
// 21-joint hand: wrist at origin, knuckles 9 cm up, fingertips extended or curled.
function hand21(curl) {
  const J = Array.from({ length: 21 }, () => [0, 0, 0]);
  J[9] = [0, 0.09, 0];
  const tipY = curl ? 0.07 : 0.18;
  for (const [t, x] of [[8, -0.03], [12, 0], [16, 0.02], [20, 0.04]]) J[t] = [x, tipY, curl ? 0.03 : 0];
  J[4] = [-0.05, 0.06, 0.02];
  return J;
}
test('open hand curl ≈ 2, fist curl < 1.08', () => {
  assert.ok(curlRatio(hand21(false)) > 1.55);
  assert.ok(curlRatio(hand21(true)) < 1.08);
});
test('fist needs several frames (debounce) and blocks pinches', () => {
  const f = new FistDetector({ frames: 3 });
  assert.equal(f.update(hand21(true)), false);
  f.update(hand21(true)); f.update(hand21(true));
  assert.equal(f.fist, true);
  assert.equal(f.pinchAllowed, false);
});
test('open hand is open and allows pinches', () => {
  const f = new FistDetector(); f.update(hand21(false));
  assert.equal(f.open, true); assert.equal(f.pinchAllowed, true);
});
test('lost hand resets fist', () => {
  const f = new FistDetector({ frames: 1 }); f.update(hand21(true)); f.update(hand21(true));
  f.update(null); assert.equal(f.fist, false);
});

console.log('Edit gesture tests');
test('thumb + middle pinch -> GRAB (edit), not walking', () => {
  const t = make(); assert.equal(hold(t, hand({ middle: 0.01 }), 0), ACTIONS.GRAB);
  assert.equal(combineActions([ACTIONS.GRAB]).forward, 0);
});
test('index + middle together: closer one wins or ambiguous', () => {
  assert.equal(hold(make(), hand({ index: 0.012, middle: 0.014 }), 0), ACTIONS.NONE);
});

console.log('Tower graph tests (same as the original)');
const G = buildGraph(copyH(DEFAULT_H));
test('49 columns, nodes = tops + 6 tunnels', () => { assert.equal(G.cols.length, 49); assert.equal(G.N.filter((n) => n.k === 'i').length, 6); assert.equal(G.N.filter((n) => n.k === 't').length, 47); });
test('tunnel node is one level below the top, with its axis', () => { const j = findNode(G, 3, 2, 'i'); assert.equal(G.N[j].f, 2); assert.equal(G.N[j].ax, 'x'); });
test('tunnel connects along its axis only', () => {
  const t = findNode(G, 3, 2, 'i'), w = findNode(G, 2, 2, 't'), side = findNode(G, 3, 1, 't');
  assert.equal(G.adj[t][w], 'tunnel'); assert.equal(G.adj[t][side], undefined);
});
test('jump over the empty middle edge (3,0 is a gap)', () => { assert.equal(G.adj[findNode(G, 2, 0, 't')][findNode(G, 4, 0, 't')], 'jump'); });
test('ladder / stairs flags decide the climb type', () => {
  assert.equal(G.adj[findNode(G, 1, 0, 't')][findNode(G, 0, 0, 't')], 'ladder');
  assert.equal(G.adj[findNode(G, 3, 2, 't')][findNode(G, 3, 3, 't')], 'stairs');
});
test('both players can reach each other', () => { assert.ok(route(G, findNode(G, 3, 5, 't'), findNode(G, 3, 1, 't'))); });
test('sound: C3 base, tunnel a fifth up', () => {
  assert.equal(noteName({ col: 0, k: 't' }), 'C3'); assert.ok(Math.abs(freq({ col: 0, k: 't' }) - 130.81) < 0.01);
  assert.equal(noteName({ col: 0, k: 'i' }), 'G3');
});

console.log('First-person walking rules');
const S = (cx, cy, F, inT = false, ax = null) => ({ cx, cy, F, inT, ax });
test('start is on the ground in front of the tower', () => { const s = startState(G, -2, 9.6); assert.equal(s.F, 0); assert.ok(s.cy >= GN); });
test('ground → 1 block: climb', () => assert.equal(canEnter(G, S(2, 7, 0), 2, 6, 'y').F, 1));
test('ground → 2 blocks: wall', () => assert.equal(canEnter(G, S(1, 7, 0), 1, 6, 'y'), null));
test('top → lower block: drop down', () => assert.equal(canEnter(G, S(0, 6, 3), 1, 6, 'x').F, 2));
test('walk straight into a tunnel at its level', () => { const r = canEnter(G, S(2, 2, 2), 3, 2, 'x'); assert.deepEqual([r.F, r.inT, r.ax], [2, true, 'x']); });
test('a tunnel cannot be entered from its closed side', () => { const r = canEnter(G, S(3, 1, 2), 3, 2, 'y'); assert.equal(r.inT, false); assert.equal(r.F, 3); });
test('inside a tunnel the side walls block', () => assert.equal(canEnter(G, S(3, 2, 2, true, 'x'), 3, 1, 'y'), null));
test('no climbing through the tunnel roof', () => assert.equal(canEnter(G, S(2, 3, 2, true, 'y'), 2, 2, 'y').F, 2));
test('tunnel exit into a higher block is a wall', () => {
  const H = copyH(DEFAULT_H); H[2][4] = 3; const g = buildGraph(H);
  assert.equal(canEnter(g, S(3, 2, 2, true, 'x'), 4, 2, 'x'), null);
});
test('cells: 2 m blocks centred on the origin', () => { assert.deepEqual(cellOf(0.1, 0.1), { cx: 3, cy: 3 }); assert.deepEqual(cellOf(-6.9, 6.9), { cx: 0, cy: 6 }); assert.equal(C, 2); });

console.log('Editing tests');
test('raising a column changes the graph and keeps players on their blocks', () => {
  const H = copyH(DEFAULT_H); let g = buildGraph(H);
  const glow = {}, game = createGame(() => g, { glow, status() {}, arrive() {}, sparks() {} });
  const before = game.PL.map((p) => [g.N[p.n].x, g.N[p.n].y]);
  H[5][3] = 4; const old = g; g = buildGraph(H); game.remap(old);
  assert.deepEqual(game.PL.map((p) => [g.N[p.n].x, g.N[p.n].y]), before);
  assert.equal(g.N[game.PL[0].n].f, 4);
});
test('removing a column moves its player to the nearest block', () => {
  const H = copyH(DEFAULT_H); const g0 = buildGraph(H), j = findNode(g0, 3, 5, 't');
  H[5][3] = 0; const g1 = buildGraph(H), k = remapNode(g0, g1, j), n = g1.N[k];
  assert.ok(Math.abs(n.x - 3) + Math.abs(n.y - 5) === 1);
});
test('lowered tunnel column moves the tunnel down with it', () => {
  const H = copyH(DEFAULT_H); H[2][3] = 2; const g = buildGraph(H); assert.equal(g.N[findNode(g, 3, 2, 'i')].f, 1);
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ', all good'}`);
