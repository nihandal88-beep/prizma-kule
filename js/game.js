// The two players, routing, emotes, pair dance and the sound engine — ported from the original Prizma Kule.
import { GN, route, findNode, remapNode } from './tower.js';

// ---------- sound: every column its own pitch, every level its own timbre ----------
const PENT = [0, 2, 4, 7, 9], NN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], WV = ['sine', 'triangle', 'square', 'sawtooth'];
const semi = (n) => 12 * Math.floor((n.col % 15) / 5) + PENT[n.col % 5] + (n.k === 'i' ? 7 : 0);
export const freq = (n) => 130.81 * Math.pow(2, semi(n) / 12);
export const noteName = (n) => { const s = semi(n); return NN[s % 12] + (3 + Math.floor(s / 12)); };
export const waveOf = (n) => (n.k === 'i' ? 'sine' : WV[Math.floor(n.col / 15) % 4]);
export const hueOf = (n) => (n.col * 29 + (n.f - 1) * 14) % 360;

let AC, out;
export function ac() {
  if (!AC) {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    out = AC.createGain(); out.gain.value = 0.55;
    const d = AC.createDelay(), fb = AC.createGain(), dl = AC.createGain();
    d.delayTime.value = 0.27; fb.gain.value = 0.32; dl.gain.value = 0.35;
    d.connect(fb); fb.connect(d); d.connect(dl); dl.connect(AC.destination);
    out.connect(AC.destination); out.connect(d);
  }
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
export function ping(n, vel = 1) {
  const c = ac(), t = c.currentTime, fr = freq(n);
  const o = c.createOscillator(), o2 = c.createOscillator(), gn = c.createGain(), g2 = c.createGain(), fl = c.createBiquadFilter();
  o.type = waveOf(n); o.frequency.value = fr;
  o2.type = 'sine'; o2.frequency.value = fr * (n.k === 'i' ? 3 : 2); g2.gain.value = 0.25;
  fl.type = 'lowpass'; fl.frequency.value = 700 + n.f * 450 + n.x * 120;
  gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(0.3 * vel, t + 0.012); gn.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
  o.connect(fl); o2.connect(g2); g2.connect(fl); fl.connect(gn); gn.connect(out);
  o.start(t); o2.start(t); o.stop(t + 1.2); o2.stop(t + 1.2);
}
export function whoosh() {
  const c = ac(), t = c.currentTime, o = c.createOscillator(), gn = c.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(260, t); o.frequency.exponentialRampToValueAtTime(720, t + 0.2);
  gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(0.07, t + 0.05); gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  o.connect(gn); gn.connect(out); o.start(t); o.stop(t + 0.3);
}
// tunnel voice: one continuous tone that glides from block to block
export function tunnelVoice(p, a, b, ms) {
  const c = ac(), t = c.currentTime, f0 = freq(a), f1 = freq(b);
  if (!p.tv) {
    const o = c.createOscillator(), o2 = c.createOscillator(), gn = c.createGain(), g2 = c.createGain(), fl = c.createBiquadFilter();
    o.type = 'triangle'; o2.type = 'sine'; fl.type = 'lowpass'; fl.frequency.value = 1100; g2.gain.value = 0.3;
    o.frequency.setValueAtTime(f0, t); o2.frequency.setValueAtTime(f0 * 2, t);
    gn.gain.setValueAtTime(0.0001, t); gn.gain.linearRampToValueAtTime(0.16, t + 0.18);
    o.connect(fl); o2.connect(g2); g2.connect(fl); fl.connect(gn); gn.connect(out); o.start(t); o2.start(t);
    p.tv = { o, o2, gn };
  }
  [p.tv.o, p.tv.o2].forEach((o, i) => { o.frequency.cancelScheduledValues(t); o.frequency.setValueAtTime(o.frequency.value, t); o.frequency.exponentialRampToValueAtTime(f1 * (i ? 2 : 1), t + ms / 1000); });
}
export function tunnelEnd(p) {
  const v = p.tv; if (!v) return; p.tv = null; const t = ac().currentTime;
  v.gn.gain.cancelScheduledValues(t); v.gn.gain.setValueAtTime(Math.max(v.gn.gain.value, 0.0001), t); v.gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
  v.o.stop(t + 0.5); v.o2.stop(t + 0.5);
}

// ---------- players ----------
const DUR = { walk: 520, tunnel: 650, jump: 640, stairs: 950, ladder: 1150 };
export const TR = { walk: 'yürüyüş', tunnel: 'tünelde süzülüş', jump: 'zıplama', stairs: 'merdiven', ladder: 'tırmanma' };

// fx: { glow (col → 0..1), arrive(n) for rings + sparks, sparks(gx,gy,lvl,hue,k), status(text) }
export function createGame(getG, fx) {
  const G = () => getG();
  const mk = (name, color, x, y) => ({ name, color, n: findNode(G(), x, y, 't'), anim: null, path: [], emote: null, yaw: Math.PI, cur: { x: 0, y: 0, z: 0, gz: 0 }, pose: null, tv: null, tvT: 0 });
  const PL = [mk('1', '#ffd84c', 3, 5), mk('2', '#ff4fa3', 3, 1)];
  const S = { act: 0, pair: 0, beat: 0, bi: 0 };

  function glowAround(n, centre = 1) {
    const { glow } = fx; glow[n.col] = Math.max(glow[n.col] || 0, centre);
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { const x = n.x + dx, y = n.y + dy; if (x >= 0 && y >= 0 && x < GN && y < GN) glow[y * GN + x] = Math.max(glow[y * GN + x] || 0, 0.45); });
  }
  function faceTo(p, dx, dy) { if (dx || dy) p.yaw = Math.atan2(dx, dy); }

  function startEdge(p, now) {
    const to = p.path.shift(), a = G().N[p.n], b = G().N[to], ty = G().adj[p.n][to];
    if (!ty) { p.path = []; return; }
    const dist = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    faceTo(p, b.x - a.x, b.y - a.y);
    p.anim = { from: p.n, to, ty, t0: now, dur: DUR[ty] * (dist > 1 ? 1.25 : 1) }; p.emote = null; p.tvT = 0;
    if (ty === 'jump') whoosh();
    if (ty === 'tunnel') tunnelVoice(p, a, b, p.anim.dur);
    else if (p.tv) tunnelEnd(p);
    fx.status('Oyuncu ' + p.name + ' → ' + TR[ty]);
  }
  function posAt(an, t) {
    const a = G().N[an.from], b = G().N[an.to];
    let m = t, z = a.f + (b.f - a.f) * t, arc = 0;
    if (an.ty === 'jump') arc = Math.sin(Math.PI * t) * (0.8 + 0.35 * Math.max(b.f - a.f, 0) + (Math.abs(b.x - a.x) + Math.abs(b.y - a.y) > 1 ? 0.4 : 0));
    if (an.ty === 'stairs') { const s = t * 4; z = a.f + (b.f - a.f) * ((Math.floor(s) + Math.min(1, (s % 1) * 2.2)) / 4); }
    if (an.ty === 'ladder') { m = t < 0.15 ? t / 0.15 * 0.4 : t > 0.85 ? 0.4 + (t - 0.85) / 0.15 * 0.6 : 0.4; z = a.f + (b.f - a.f) * Math.min(1, Math.max(0, (t - 0.15) / 0.7)); }
    return { x: a.x + (b.x - a.x) * m + 0.5, y: a.y + (b.y - a.y) * m + 0.5, z: z + arc, gz: z };
  }
  function arrive(p, j) {
    const n = G().N[j]; p.n = j; glowAround(n);
    if (p.tv) { if (n.k === 't') tunnelEnd(p); } else if (n.k === 't') ping(n);
    fx.arrive(n);
    fx.status(`Oyuncu ${p.name}: ${noteName(n)} · ${waveOf(n)} · seviye ${n.f}${n.k === 'i' ? ' · blok içi' : ''}`);
  }
  function goto(p, j) {
    ac(); S.pair = 0;
    const from = p.anim ? p.anim.to : p.n;
    if (j === from && !p.anim) { arrive(p, j); return; }
    const r = route(G(), from, j);
    if (!r) { fx.status('Buraya geçit yok'); return; }
    p.path = r;
  }
  function nudge(p, dx, dy) {
    ac(); S.pair = 0; const src = p.anim ? p.anim.to : p.n, a = G().N[src];
    for (const b in G().adj[src]) { const t = G().N[b]; if ((t.x - a.x === 0 || t.y - a.y === 0) && Math.sign(t.x - a.x) === dx && Math.sign(t.y - a.y) === dy) { p.path = [+b]; return; } }
    fx.status('O yönde geçit yok');
  }
  function emote(p, n) {
    ac(); if (p.anim || p.path.length) return; S.pair = 0;
    if (n === 'hop') { p.anim = { from: p.n, to: p.n, ty: 'jump', t0: performance.now(), dur: 650 }; whoosh(); return; }
    p.emote = { n, t0: performance.now(), dur: n === 'sit' ? 1e12 : 2600 };
  }
  function dance() { ac(); PL.forEach((p) => { if (!p.anim) p.path = []; p.emote = null; }); S.pair = 1; }
  function planPair() {
    const [a, b] = PL; S.pair = 2;
    if (G().adj[a.n][b.n] || G().adj[b.n][a.n]) return;
    let best = null;
    for (const j in G().adj[a.n]) { const r = route(G(), b.n, +j); if (r && (!best || r.length < best.length)) best = r; }
    if (best) b.path = best;
  }

  // POSE is supplied by figures.js (kept separate from the logic so it can be tested without a browser)
  function update(now, POSE) {
    PL.forEach((p) => {
      if (p.anim && (now - p.anim.t0) / p.anim.dur >= 1) { const j = p.anim.to; p.anim = null; arrive(p, j); }
      if (!p.anim && p.path.length) startEdge(p, now);
      if (p.anim) {
        const an = p.anim, t = Math.min(1, (now - an.t0) / an.dur);
        p.cur = posAt(an, t);
        const ph = now / 1000 * (an.ty === 'stairs' ? 9 : an.ty === 'ladder' ? 7 : 11);
        if (POSE) p.pose = an.ty === 'jump' ? POSE.jump(t) : an.ty === 'ladder' ? POSE.climb(ph) : POSE.walk(ph);
      } else {
        const a = G().N[p.n]; p.cur = { x: a.x + 0.5, y: a.y + 0.5, z: a.f, gz: a.f };
        if (p.emote && now - p.emote.t0 > p.emote.dur) p.emote = null;
        if (POSE) p.pose = p.emote ? POSE[p.emote.n]((now - p.emote.t0) / 1000 + (p.emote.off || 0)) : POSE.idle(now / 1000);
        if (p.tv) { if (!p.tvT) p.tvT = now; else if (now - p.tvT > 900) { tunnelEnd(p); p.tvT = 0; } }
      }
    });
    const busy = PL.some((p) => p.anim || p.path.length);
    if (S.pair === 1 && !busy) planPair();
    else if (S.pair === 2 && !busy) {
      PL.forEach((p, i) => { const o = PL[1 - i]; faceTo(p, o.cur.x - p.cur.x, o.cur.y - p.cur.y); p.emote = { n: 'dance', t0: now, dur: 5200, off: i ? 0.3927 : 0 }; });
      S.pair = 3; S.beat = now;
    } else if (S.pair === 3) {
      if (!PL[0].emote) S.pair = 0;
      else if (now - S.beat > 420) {
        S.beat = now; const p = PL[S.bi++ % 2], n = G().N[p.n]; ping(n); fx.glow[n.col] = 1;
        fx.sparks((PL[0].cur.x + PL[1].cur.x) / 2, (PL[0].cur.y + PL[1].cur.y) / 2, Math.max(PL[0].cur.z, PL[1].cur.z) + 1, hueOf(n), 5);
      }
    }
  }

  // after the tower changed shape (hand editing): keep each player on the same block
  function remap(oldG) {
    PL.forEach((p) => { p.n = remapNode(oldG, G(), p.anim ? p.anim.to : p.n); p.anim = null; p.path = []; if (p.tv) tunnelEnd(p); });
    S.pair = 0;
  }

  PL.forEach((p) => { fx.glow[G().N[p.n].col] = 1; });
  return { PL, S, goto, nudge, emote, dance, update, remap, glowAround };
}
