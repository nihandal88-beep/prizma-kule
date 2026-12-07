// Prizma Kule: grid, movement graph (ported 1:1 from the original) and walking rules for first person / VR.
// Grid coordinates: x → world +X, y → world +Z, level f → world +Y.  One block = C metres.
export const GN = 7, C = 2, HMAX = 6;
export const DEFAULT_H = [[3, 2, 1, 0, 1, 2, 3], [2, 2, 2, 2, 2, 2, 2], [1, 2, 2, 3, 2, 2, 1], [1, 3, 3, 4, 3, 3, 1], [1, 2, 2, 3, 2, 2, 1], [2, 2, 2, 2, 2, 2, 2], [3, 2, 1, 0, 1, 2, 3]];
export const TUN = { '3,2': 'x', '3,4': 'x', '2,3': 'y', '4,3': 'y', '1,3': 'y', '5,3': 'y' }; // hollow top block, walk-through axis
export const FLAG = { '3,3': 's', '0,0': 'l', '6,0': 's', '0,6': 's', '6,6': 'l' };          // s = stairs, l = ladder

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const copyH = (H) => H.map((r) => r.slice());
export const inGrid = (cx, cy) => cx >= 0 && cy >= 0 && cx < GN && cy < GN;
export const cellOf = (wx, wz) => ({ cx: Math.floor(wx / C + GN / 2), cy: Math.floor(wz / C + GN / 2) });
export const gridToWorld = (gx, gy, lvl = 0) => [(gx - GN / 2) * C, lvl * C, (gy - GN / 2) * C];

export function buildGraph(H) {
  const cols = [], N = [];
  for (let y = 0; y < GN; y++) for (let x = 0; x < GN; x++) {
    const k = x + ',' + y, h = H[y][x], id = y * GN + x, tun = h > 0 ? TUN[k] : undefined;
    cols.push({ x, y, h, id, tun, fl: FLAG[k] });
    if (h > 0) { N.push({ x, y, f: h, k: 't', col: id }); if (tun) N.push({ x, y, f: h - 1, k: 'i', ax: tun, col: id }); }
  }
  function edge(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, ad = Math.abs(dx) + Math.abs(dy);
    if (ad === 1) {
      const ax = dx ? 'x' : 'y';
      if ((a.k === 'i' && a.ax !== ax) || (b.k === 'i' && b.ax !== ax)) return null;
      const dz = b.f - a.f;
      if (a.k === 'i' || b.k === 'i') return dz === 0 ? 'tunnel' : null;
      if (dz === 0) return 'walk';
      if (Math.abs(dz) > 1) return null;
      const fl = cols[(dz > 0 ? b : a).col].fl;
      return fl === 'l' ? 'ladder' : fl === 's' ? 'stairs' : 'jump';
    }
    if (a.k === 't' && b.k === 't' && ((Math.abs(dx) === 2 && !dy) || (Math.abs(dy) === 2 && !dx)) && Math.abs(b.f - a.f) <= 1) {
      if (cols[(a.y + b.y) / 2 * GN + (a.x + b.x) / 2].h === 0) return 'jump';
    }
    return null;
  }
  const adj = N.map(() => ({}));
  N.forEach((a, i) => N.forEach((b, j) => { if (i !== j) { const t = edge(a, b); if (t) adj[i][j] = t; } }));
  return { H, cols, N, adj };
}

export function route(G, from, to) {
  const prev = { [from]: -1 }, q = [from];
  while (q.length) { const a = q.shift(); if (a === to) break; for (const b in G.adj[a]) { const j = +b; if (!(j in prev)) { prev[j] = a; q.push(j); } } }
  if (!(to in prev)) return null;
  const r = []; for (let c = to; c !== from; c = prev[c]) r.unshift(c); return r;
}

export const findNode = (G, x, y, k, f) => G.N.findIndex((n) => n.x === x && n.y === y && n.k === k && (f === undefined || n.f === f));

// A node from an old graph → the matching node in a new graph (same block, same kind), else the nearest one.
export function remapNode(oldG, G, idx) {
  const o = oldG.N[idx]; if (!o) return 0;
  let j = findNode(G, o.x, o.y, o.k); if (j >= 0) return j;
  j = findNode(G, o.x, o.y, 't'); if (j >= 0) return j;
  let best = 0, bd = 1e9;
  G.N.forEach((n, i) => { const d = Math.abs(n.x - o.x) + Math.abs(n.y - o.y) + Math.abs(n.f - o.f) * 0.5; if (d < bd) { bd = d; best = i; } });
  return best;
}

export function cellInfo(G, cx, cy) {
  if (!inGrid(cx, cy)) return { h: 0, tun: null };
  const c = G.cols[cy * GN + cx]; return { h: c.h, tun: c.tun || null };
}

// Walker state: { cx, cy, F (floor level), inT (inside a hollow block), ax (its axis) }.
// Moving into cell (cx,cy) along 'x' or 'y'. Returns the new state or null (wall).
export function canEnter(G, s, cx, cy, axis) {
  const { h, tun } = cellInfo(G, cx, cy);
  if (s.inT && s.ax !== axis) return null;                                   // tunnel side walls are closed
  if (tun && tun === axis && h - 1 === s.F) return { cx, cy, F: h - 1, inT: true, ax: tun }; // walk straight into the tunnel
  if (s.inT) return h <= s.F ? { cx, cy, F: h, inT: false, ax: null } : null; // tunnel roof: no climbing out
  if (h <= s.F + 1) return { cx, cy, F: h, inT: false, ax: null };            // walk, step/climb one block, or drop
  return null;                                                                // wall of 2+ blocks
}

export function startState(G, wx, wz) {
  const { cx, cy } = cellOf(wx, wz); return { cx, cy, F: cellInfo(G, cx, cy).h, inT: false, ax: null };
}
export function nodeOfState(G, s) {
  if (!inGrid(s.cx, s.cy)) return -1;
  return findNode(G, s.cx, s.cy, s.inT ? 'i' : 't', s.F);
}
