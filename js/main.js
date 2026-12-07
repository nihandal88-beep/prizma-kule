import * as THREE from 'three';
import { CONFIG } from './config.js';
import { GN, C, HMAX, DEFAULT_H, copyH, buildGraph, cellOf, inGrid, canEnter, startState, nodeOfState, cellInfo, clamp } from './tower.js';
import { createGame, ac, ping, tunnelVoice, tunnelEnd, noteName, waveOf, hueOf } from './game.js';
import { POSE, Figure } from './figures.js';
import { createWorld } from './world.js';
import { XRHandInput, HandState, HandsView, webcamToWorld } from './hands.js';
import { combineActions, ACTIONS } from './gestures.js';
import { Locomotion } from './locomotion.js';
import { WebcamHands } from './webcamHands.js';
import { setupVRButton } from './xrSession.js';
import { DesktopControls } from './desktopControls.js';
import { VRStatusPanel } from './ui.js';

const $ = (id) => document.getElementById(id);
const msgEl = $('message');
const message = (t, err = false) => { msgEl.textContent = t; msgEl.classList.toggle('err', err); };
const status = (t) => { $('st').textContent = t; };

// ---------------------------------------------------------------- tower + game state
const H = copyH(DEFAULT_H);
let G = buildGraph(H);
const glow = {};
let world;
const game = createGame(() => G, {
  glow,
  status,
  arrive: (n) => { world.ring(n); world.sparks(n.x + 0.5, n.y + 0.5, n.f + 0.1, hueOf(n), 18); },
  sparks: (gx, gy, lvl, hue, k) => world.sparks(gx, gy, lvl, hue, k)
});

// ---------------------------------------------------------------- renderer + scene
THREE.ColorManagement.enabled = false; // HSL values land on screen exactly like the original canvas
const cv = $('cv');
const ren = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
ren.outputColorSpace = THREE.LinearSRGBColorSpace;
ren.setPixelRatio(Math.min(devicePixelRatio, 2));
ren.xr.enabled = true;
ren.xr.setFoveation(1);
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 900);
const rig = new THREE.Group(); rig.add(cam); scene.add(rig);
world = createWorld(scene);
world.build(G);
const figs = game.PL.map((p) => new Figure(scene, p));

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
const locomotion = new Locomotion(rig, cam, CONFIG);
const xrInput = new XRHandInput(ren, rig);
const handsView = new HandsView(scene, glowTexture());
const webcam = new WebcamHands($('video'), $('overlay'));
const vrPanel = new VRStatusPanel(cam);
const desktop = new DesktopControls(cv, cam, locomotion, { onReset: () => resetWalk() });
desktop.enabled = false;
const editLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xffd98a }));
editLine.frustumCulled = false; editLine.visible = false; scene.add(editLine);

// ---------------------------------------------------------------- bottom bar (original)
document.querySelectorAll('[data-e]').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.e === 'dance') game.dance(); else game.emote(game.PL[game.S.act], b.dataset.e);
}));
document.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => {
  game.S.act = +b.dataset.p; document.querySelectorAll('[data-p]').forEach((x) => x.classList.toggle('on', x === b));
}));
const opEl = $('op');

// ---------------------------------------------------------------- modes: tower view (original) / walk (first person)
let mode = 'orbit';
function setMode(m) {
  mode = m;
  $('mo').classList.toggle('on', m === 'orbit'); $('mw').classList.toggle('on', m === 'walk');
  desktop.enabled = m === 'walk' && !ren.xr.isPresenting;
  document.body.classList.toggle('walking', m === 'walk');
  if (m === 'orbit') { rig.position.set(0, 0, 0); rig.quaternion.identity(); cam.near = 0.1; cam.fov = 32; world.setHighlight(null); }
  else { cam.near = 0.05; cam.fov = 70; cam.position.set(0, CONFIG.eyeHeight, 0); cam.quaternion.identity(); desktop.resetPitch(); resetWalk(); world.setHover(-1); }
  cam.updateProjectionMatrix();
}
let ws = startState(G, CONFIG.startPosition.x, CONFIG.startPosition.z), floorY = 0;
const walker = { tv: null, name: 'Sen' };
let lastEnter = 0;
function resetWalk() {
  if (walker.tv) tunnelEnd(walker);
  ws = startState(G, CONFIG.startPosition.x, CONFIG.startPosition.z); floorY = ws.F * C;
  locomotion.verticalOffset = floorY + (ren.xr.isPresenting && !vr.hasFloor ? CONFIG.eyeHeight : 0);
  locomotion.reset(); if (!ren.xr.isPresenting) desktop.resetPitch();
  cam.getWorldPosition(prevHead);
}
$('mo').onclick = () => setMode('orbit');
$('mw').onclick = () => { ac(); setMode('walk'); message('Yürüme modu: W/S ileri-geri, A/D dön, sürükle bak. E/Q önündeki sütunu yükselt/alçalt.'); };
$('reset').onclick = () => { if (mode === 'walk' || ren.xr.isPresenting) resetWalk(); };

// ---------------------------------------------------------------- tower view camera (orbit) + click to send a player
let th = Math.PI / 4, ph = 1.02, rad = 46; const tg = { th, ph, rad }; const P = new Map(); let pd = 0, downAt = null;
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let hover = -1;
function pickAt(e) {
  const b = cv.getBoundingClientRect(); ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
  ray.setFromCamera(ndc, cam); const h = ray.intersectObjects(world.pickables, false);
  return h.length ? h[0].object.userData.node : -1;
}
cv.addEventListener('pointerdown', (e) => { ac(); if (mode !== 'orbit') return; cv.setPointerCapture(e.pointerId); P.set(e.pointerId, [e.clientX, e.clientY]); downAt = [e.clientX, e.clientY]; });
cv.addEventListener('pointerup', (e) => {
  if (mode === 'orbit' && downAt && P.size === 1 && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 6) { const n = pickAt(e); if (n >= 0) game.goto(game.PL[game.S.act], n); }
  P.delete(e.pointerId); pd = 0; downAt = null;
});
cv.addEventListener('pointercancel', (e) => { P.delete(e.pointerId); pd = 0; downAt = null; });
cv.addEventListener('pointermove', (e) => {
  if (mode !== 'orbit') return;
  if (!P.has(e.pointerId)) { hover = pickAt(e); world.setHover(hover); cv.style.cursor = hover >= 0 ? 'pointer' : 'grab'; return; }
  const o = P.get(e.pointerId);
  if (P.size === 1) { tg.th -= (e.clientX - o[0]) * 0.008; tg.ph = Math.min(1.5, Math.max(0.15, tg.ph - (e.clientY - o[1]) * 0.006)); }
  P.set(e.pointerId, [e.clientX, e.clientY]);
  if (P.size === 2) { const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pd) tg.rad = Math.min(110, Math.max(14, tg.rad * pd / d)); pd = d; }
});
cv.addEventListener('wheel', (e) => { if (mode !== 'orbit') return; e.preventDefault(); tg.rad = Math.min(110, Math.max(14, tg.rad * (1 + e.deltaY * 0.001))); }, { passive: false });

// keyboard: original controls in tower view; in walk mode E/Q edit the column in front
const DIRS = { ArrowUp: [0, 0, -1], ArrowDown: [0, 0, 1], ArrowLeft: [0, -1, 0], ArrowRight: [0, 1, 0], KeyW: [1, 0, -1], KeyS: [1, 0, 1], KeyA: [1, -1, 0], KeyD: [1, 1, 0] };
addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName) && e.target.type !== 'range') return;
  if (mode === 'orbit' && !ren.xr.isPresenting) {
    if (e.code === 'Space') { e.preventDefault(); game.emote(game.PL[game.S.act], 'hop'); return; }
    const d = DIRS[e.code]; if (d) { e.preventDefault(); game.nudge(game.PL[d[0]], d[1], d[2]); }
  } else if (mode === 'walk' && (e.code === 'KeyE' || e.code === 'KeyQ') && !e.repeat) {
    const t = frontCell(); if (!onTower() || !t) { message('Düzenlemek için kuleye çık (bir bloğun üstüne).'); return; }
    setHeight(t.cx, t.cy, H[t.cy][t.cx] + (e.code === 'KeyE' ? 1 : -1));
  }
});

// ---------------------------------------------------------------- editing the tower
let dirty = false, lastRebuild = 0;
function setHeight(cx, cy, h) {
  h = clamp(h, 0, HMAX); if (H[cy][cx] === h) return false;
  H[cy][cx] = h; dirty = true;
  const n = { x: cx, y: cy, f: Math.max(1, h), k: 't', col: cy * GN + cx };
  glow[n.col] = 1; ping(n, 0.7);
  return true;
}
function rebuild() {
  const oldG = G; G = buildGraph(H); world.build(G); game.remap(oldG);
  // the walker's own block never changes, but a tunnel next door might: re-validate
  const { h, tun } = cellInfo(G, ws.cx, ws.cy);
  if (ws.inT && !(tun && h - 1 === ws.F)) ws = { ...ws, inT: false, ax: null, F: h };
}
const onTower = () => (mode === 'walk' || ren.xr.isPresenting) && inGrid(ws.cx, ws.cy) && ws.F > 0;
const fwd = new THREE.Vector3(), head = new THREE.Vector3(), prevHead = new THREE.Vector3();
function frontCell() {
  cam.getWorldPosition(head); cam.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  for (const d of [C * 0.8, C * 1.3]) {
    const c = cellOf(head.x + fwd.x * d, head.z + fwd.z * d);
    if ((c.cx !== ws.cx || c.cy !== ws.cy) && inGrid(c.cx, c.cy)) return c;
  }
  return null;
}

// ---------------------------------------------------------------- first-person walking on the blocks
function enterCell(r, now) {
  const prevNode = nodeOfState(G, ws); ws = r; lastEnter = now;
  const j = nodeOfState(G, ws);
  if (j < 0) { if (walker.tv) tunnelEnd(walker); return; }
  const n = G.N[j];
  game.glowAround(n); world.ring(n); world.sparks(n.x + 0.5, n.y + 0.5, n.f + 0.1, hueOf(n), 14);
  if (n.k === 'i') tunnelVoice(walker, prevNode >= 0 ? G.N[prevNode] : n, n, 600);
  else { if (walker.tv) tunnelEnd(walker); ping(n); }
  status(`Sen: ${noteName(n)} · ${waveOf(n)} · seviye ${n.f}${n.k === 'i' ? ' · blok içi (tünel)' : ''}`);
}
// head moved from a → b this frame (thumb pinch, keyboard, or physically in VR). Walls push back.
function collide(a, b, now) {
  let x = b.x, z = b.z;
  let c = cellOf(x, a.z);
  if (c.cx !== ws.cx || c.cy !== ws.cy) { const r = canEnter(G, ws, c.cx, c.cy, 'x'); if (r) enterCell(r, now); else x = a.x; }
  c = cellOf(x, z);
  if (c.cx !== ws.cx || c.cy !== ws.cy) { const r = canEnter(G, ws, c.cx, c.cy, 'y'); if (r) enterCell(r, now); else z = a.z; }
  // inside a tunnel: drift to the middle of the arch
  if (ws.inT) {
    const mid = (ws.ax === 'x' ? ws.cy : ws.cx) + 0.5 - GN / 2, k = 0.45;
    if (ws.ax === 'x') z = clamp(z, mid * C - k, mid * C + k); else x = clamp(x, mid * C - k, mid * C + k);
  }
  rig.position.x += x - b.x; rig.position.z += z - b.z;
}

// ---------------------------------------------------------------- webcam + VR
const btnStart = $('camstart'), btnStop = $('camstop'), camBox = $('cam');
btnStart.onclick = async () => {
  btnStart.disabled = true; ac();
  try { await webcam.start(message); camBox.hidden = false; btnStop.disabled = false; if (mode !== 'walk') setMode('walk'); }
  catch (e) { message(e.message || String(e), true); btnStart.disabled = false; }
};
btnStop.onclick = stopCamera;
function stopCamera() { webcam.stop(); states.clear(); camBox.hidden = true; btnStop.disabled = true; btnStart.disabled = false; }

let vr = { hasFloor: true, frames: 0, placed: true, startedAt: 0, prevMode: 'orbit' };
$('vr').addEventListener('click', () => ac()); // the click is the user gesture that unlocks sound in the headset
setupVRButton($('vr'), ren, {
  onMessage: message,
  onStart({ hasFloor, handTrackingGranted }) {
    if (webcam.running) stopCamera();
    states.clear();
    vr = { hasFloor, frames: 0, placed: false, startedAt: performance.now(), prevMode: mode };
    mode = 'walk'; desktop.enabled = false; desktop.keys.clear(); world.setHover(-1);
    cam.near = 0.05; vrPanel.visible = true;
    rig.position.set(0, 0, 0); rig.quaternion.identity();
    message(handTrackingGranted ? 'VR açık. Kumandaları bırak ve ellerini kullan.' : 'VR açık ama el takibi izni yok: Quest Ayarlar → Hareket takibi → El takibi.');
  },
  onEnd() {
    vrPanel.visible = false; states.clear();
    cam.position.set(0, CONFIG.eyeHeight, 0); cam.quaternion.identity(); cam.scale.set(1, 1, 1);
    setMode(vr.prevMode); onResize();
    message('VR kapandı.');
  }
});
function onResize() { if (ren.xr.isPresenting) return; ren.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener('resize', onResize); onResize();

// ---------------------------------------------------------------- per frame
const states = new Map();
const stateFor = (key, source) => {
  if (!states.has(key)) { const g = CONFIG.gestures; states.set(key, new HandState({ ...g[source], ambiguityMargin: g.ambiguityMargin, confirmMs: g.confirmMs })); }
  return states.get(key);
};
const slotOf = (id) => (/right/i.test(id) ? 1 : 0);
let edit = { mode: null }, lastLabel = 'STOP';
const touchT = {}, wasInside = [new Set(), new Set()];
const clock = new THREE.Clock();
let fps = 0, fpsN = 0, fpsT = performance.now();

// fingertip inside a solid block → that block sounds (like tapping the prism)
function touchBlocks(slots, now) {
  slots.forEach((s, si) => {
    const inside = new Set();
    if (s.present && s.world) {
      const [x, y, z] = s.world[8], c = cellOf(x, z), lvl = Math.floor(y / C);
      if (inGrid(c.cx, c.cy) && lvl >= 0) {
        const col = G.cols[c.cy * GN + c.cx], hollow = col.tun && lvl === col.h - 1;
        if (lvl < col.h && !hollow) {
          const key = col.id + ':' + lvl; inside.add(key);
          if (!wasInside[si].has(key) && now - (touchT[key] || 0) > CONFIG.edit.touchCooldownMs) {
            touchT[key] = now;
            const n = { x: c.cx, y: c.cy, f: lvl + 1, k: 't', col: col.id };
            ping(n, 0.8); glow[col.id] = 1; world.sparks(x / C + GN / 2, z / C + GN / 2, y / C, (col.id * 29 + lvl * 14) % 360, 8);
          }
        }
      }
    }
    wasInside[si] = inside;
  });
}

ren.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(clock.getDelta(), 0.1), presenting = ren.xr.isPresenting;
  if (presenting && !vr.placed && ++vr.frames > 30) { vr.placed = true; resetWalk(); }
  for (const k in glow) glow[k] = Math.max(0, glow[k] - dt * 0.55);

  if (mode === 'orbit' && !presenting) {
    th += (tg.th - th) * 0.12; ph += (tg.ph - ph) * 0.12; rad += (tg.rad - rad) * 0.12;
    const t = world.target;
    cam.position.set(t.x + rad * Math.sin(ph) * Math.sin(th), t.y + rad * Math.cos(ph), t.z + rad * Math.sin(ph) * Math.cos(th)); cam.lookAt(t);
  }

  // 1. hands (Quest joints or webcam) — same gesture rules as the previous projects
  const source = presenting ? 'xr' : 'webcam';
  let raw = [];
  if (presenting) raw = xrInput.read();
  else if (window.__fakeRaw && mode === 'walk') raw = window.__fakeRaw();
  else if (webcam.running && mode === 'walk') raw = webcam.process(now).map((s) => ({ id: s.id, gesture: s.gesture, world: webcamToWorld(s.image, cam) }));
  const slots = [{ present: false, world: null }, { present: false, world: null }], actions = [], seen = new Set();
  for (const r of raw) {
    const key = source + ':' + r.id, st = stateFor(key, source); seen.add(key);
    const action = st.update(r.gesture, now, dt); actions.push(action);
    if (r.world) slots[slotOf(r.id)] = { present: true, world: r.world, action, fist: st.fist };
  }
  for (const [key, st] of states) if (!seen.has(key)) st.update(null, now, dt);

  // 2. walk / turn, then walls, steps and tunnels of the tower
  if (mode === 'walk' || presenting) {
    const hand = combineActions(actions), kb = desktop.command();
    locomotion.update(dt, { forward: hand.forward || kb.forward, turn: hand.turn || kb.turn, speedMultiplier: hand.forward || hand.turn ? 1 : kb.speedMultiplier });
    cam.getWorldPosition(head);
    collide(prevHead, head, now);
    rig.updateMatrixWorld(true); cam.getWorldPosition(prevHead);
    const target = ws.F * C;                       // climb one block ≈ 0.6 s, drop a little faster
    floorY = target > floorY ? Math.min(target, floorY + dt * C * 1.7) : Math.max(target, floorY - dt * 9);
    locomotion.verticalOffset = floorY + (presenting && !vr.hasFloor ? CONFIG.eyeHeight : 0);
    rig.position.y = locomotion.verticalOffset;
    lastLabel = hand.label;
    if (walker.tv && ws.inT && now - lastEnter > 2500 && !locomotion.moving) tunnelEnd(walker);
    touchBlocks(slots, now);
  }

  // 3. edit the tower with the hands while standing on it (thumb + middle pinch)
  const grabs = slots.filter((s) => s.present && s.action === ACTIONS.GRAB).map((s) => {
    const a = s.world[4], b = s.world[12]; return new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  });
  editLine.visible = false;
  const tower = onTower();
  if (tower && grabs.length === 2) {
    const d = Math.hypot(grabs[0].x - grabs[1].x, grabs[0].z - grabs[1].z);
    if (edit.mode !== 'op') edit = { mode: 'op', d0: Math.max(0.05, d), op0: +opEl.value };
    opEl.value = Math.round(clamp(edit.op0 * d / edit.d0, 8, 60));
    editLine.geometry.setFromPoints(grabs); editLine.visible = true; world.setHighlight(null);
    lastLabel = `ŞEFFAFLIK %${opEl.value}`;
  } else if (tower && grabs.length === 1) {
    if (edit.mode !== 'h') { const t = frontCell(); edit = t ? { mode: 'h', ...t, y0: grabs[0].y, h0: H[t.cy][t.cx], p0: grabs[0].clone() } : { mode: 'none' }; }
    if (edit.mode === 'h') {
      setHeight(edit.cx, edit.cy, edit.h0 + Math.round((grabs[0].y - edit.y0) / CONFIG.edit.metresPerBlock));
      world.setHighlight(edit.cx, edit.cy, H[edit.cy][edit.cx]);
      editLine.geometry.setFromPoints([edit.p0, grabs[0]]); editLine.visible = true;
      lastLabel = `YÜKSEKLİK ${H[edit.cy][edit.cx]} blok`;
    } else lastLabel = 'Önüne bak: düzenlenecek sütun yok';
  } else {
    if (grabs.length && !tower) lastLabel = 'Düzenlemek için kuleye çık';
    edit = { mode: null };
    if (mode === 'walk' || presenting) { const t = tower ? frontCell() : null; if (t) world.setHighlight(t.cx, t.cy, H[t.cy][t.cx]); else world.setHighlight(null); }
  }
  if (dirty && now - lastRebuild > CONFIG.edit.rebuildMs) { dirty = false; lastRebuild = now; rebuild(); }

  // 4. players, figures, effects
  game.update(now, POSE);
  game.PL.forEach((p, i) => figs[i].update(p, hueOf(G.N[p.anim ? p.anim.to : p.n])));
  world.frame(now, dt, glow, +opEl.value / 100);
  handsView.update(slots);
  if (!presenting && webcam.running) { webcam.draw(Object.fromEntries(raw.map((r, i) => [r.id, actions[i]]))); $('cam-gesture').textContent = lastLabel; }

  // 5. status
  fpsN++; if (now - fpsT >= 1000) { fps = Math.round(fpsN * 1000 / (now - fpsT)); fpsN = 0; fpsT = now; }
  const where = !inGrid(ws.cx, ws.cy) ? 'zeminde' : ws.inT ? `tünelde · seviye ${ws.F}` : ws.F ? `kulede · seviye ${ws.F}` : 'kule içi boşlukta';
  $('where').textContent = mode === 'walk' || presenting ? `${where} · ${lastLabel} · ${fps} fps` : `${fps} fps`;
  if (presenting) {
    const nh = slots.filter((s) => s.present).length;
    let l3 = tower ? 'Orta parmak pinch: 1 el yukarı/aşağı = sütun · 2 el = şeffaflık' : 'Kuleye yürü: başparmak + işaret · basamaklarla çık';
    if (!nh && now - vr.startedAt > 4000) l3 = xrInput.controllerCount ? 'Kumandaları bırak, ellerini kullan' : 'El yok: Quest ayarlarından el takibini aç';
    vrPanel.update(now, lastLabel, `${where} · şeffaflık %${opEl.value}`, l3);
  }
  ren.render(scene, cam);
});

message('Hazır. Kule görünümünde bloğa tıkla; Yürü modunda kulenin üstünde dolaş; Quest 3’te VR’a gir.');
window.__kule = { H, get G() { return G; }, rig, cam, locomotion, game, setMode, setHeight, rebuild, get ws() { return ws; }, get floorY() { return floorY; }, frontCell, resetWalk,
  placeAt(cx, cy, F, yawDeg) { // test hook: stand on a block, facing yawDeg (0 = -z)
    resetWalk(); ws = { cx, cy, F, inT: false, ax: null }; floorY = F * C; locomotion.verticalOffset = floorY;
    const t = locomotion.start; locomotion.start = { x: (cx + 0.5 - GN / 2) * C, z: (cy + 0.5 - GN / 2) * C }; locomotion.startYaw = yawDeg * Math.PI / 180;
    locomotion.reset(); locomotion.start = t; locomotion.startYaw = CONFIG.startYawDeg * Math.PI / 180;
    rig.updateMatrixWorld(true); cam.getWorldPosition(prevHead);
  } };
