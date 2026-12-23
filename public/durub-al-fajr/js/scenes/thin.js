// Madinat Matin on phones: what is far away is drawn with fewer triangles. The carved stones, the lamps
// and the leaves of the city were made to be seen from a step away; from across a square they are smaller
// than a point of the screen, and still cost the phone their full price.
//   shapes: corners closer to each other than `cell` metres become one, so bevels and small rounds vanish
//   leaves: one of every few is kept, and grows to fill the place of the others

/** near: metres from the edge of a square of the city (16 m) up to which this level is not used. */
export const LEVELS = [
  { near: 3, cell: 0.04, keep: 3 },
  { near: 13, cell: 0.1, keep: 5 },
  { near: 26, cell: 0.18, keep: 8 },
];
const STAY = 2; // metres of slack, so that a step back and forth changes nothing
const WORTH = 900; // triangles; smaller pieces stay as they are

/** Metres from a point to a square of the city. */
export const fromSquare = (square, size, x, z) =>
  Math.hypot(Math.max(0, Math.abs(square.cx - x) - size / 2), Math.max(0, Math.abs(square.cz - z) - size / 2));

/** 0: as from nearby; higher: thinner. now: the level already drawn, if any. */
export function levelAt(distance, now) {
  let level = 0;
  LEVELS.forEach(({ near }, i) => {
    if (distance > near + (now === undefined ? 0 : now > i ? -STAY : STAY)) level = i + 1;
  });
  return level;
}

/** The same piece with only these triangles, and only the corners they use. at: new places of corners. */
function pack(p, triangles, at) {
  const place = new Int32Array(p.vc).fill(-1);
  let vc = 0;
  for (const v of triangles) if (place[v] < 0) place[v] = vc++;
  const out = { ...p, vc, posUvFlex: new Float32Array(vc * 6), normByte: new Int8Array(vc * 4), tintByte: new Uint8Array(vc * 4), surfByte: new Uint8Array(vc * 4) };
  const [pos, normal, tint, surf] = [out.posUvFlex, out.normByte, out.tintByte, out.surfByte];
  for (let v = 0; v < p.vc; v++) {
    const to = place[v];
    if (to < 0) continue;
    for (let k = 0; k < 6; k++) pos[to * 6 + k] = k < 3 && at ? at[v * 3 + k] : p.posUvFlex[v * 6 + k];
    for (let k = 0; k < 4; k++) {
      normal[to * 4 + k] = p.normByte[v * 4 + k];
      tint[to * 4 + k] = p.tintByte[v * 4 + k];
      surf[to * 4 + k] = p.surfByte[v * 4 + k];
    }
  }
  out.idxArr = (vc <= 65535 ? Uint16Array : Uint32Array).from(triangles, (v) => place[v]);
  return out;
}

/**
 * Corners in one cell become one, but never the two faces of a thin panel: only corners that look the
 * same way. They meet where one of them already is: moved outwards, a frame would hide what it holds.
 */
function weld(p, cell) {
  const { vc, posUvFlex: pos, normByte: normal } = p;
  const size = 1 << Math.ceil(Math.log2(vc * 2 + 2));
  const heads = new Int32Array(size).fill(-1);
  const group = new Int32Array(vc);
  const next = new Int32Array(vc);
  const cells = new Int32Array(vc * 3); // three numbers a group: its cell
  const sides = new Int8Array(vc * 3); // the way it looks: -1, 0 or 1
  const best = new Float32Array(vc * 3); // where it stays
  const side = (n) => (n > 38 ? 1 : n < -38 ? -1 : 0);
  let groups = 0;
  for (let v = 0; v < vc; v++) {
    const x = pos[v * 6], y = pos[v * 6 + 1], z = pos[v * 6 + 2];
    const i = Math.round(x / cell), j = Math.round(y / cell), k = Math.round(z / cell);
    const a = side(normal[v * 4]), b = side(normal[v * 4 + 1]), c = side(normal[v * 4 + 2]);
    const slot = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791)) & (size - 1);
    let g = heads[slot];
    for (; g >= 0; g = next[g]) {
      const s = g * 3;
      if (cells[s] === i && cells[s + 1] === j && cells[s + 2] === k && a * sides[s] >= 0 && b * sides[s + 1] >= 0 && c * sides[s + 2] >= 0) break;
    }
    if (g < 0) {
      g = groups++;
      next[g] = heads[slot];
      heads[slot] = g;
      cells.set([i, j, k], g * 3);
      best.set([x, y, z], g * 3);
    }
    group[v] = g;
    if (a) sides[g * 3] = a;
    if (b) sides[g * 3 + 1] = b;
    if (c) sides[g * 3 + 2] = c;
  }
  const kept = [];
  for (let t = 0; t < p.idxArr.length; t += 3) {
    const a = p.idxArr[t], b = p.idxArr[t + 1], c = p.idxArr[t + 2];
    if (group[a] !== group[b] && group[b] !== group[c] && group[a] !== group[c]) kept.push(a, b, c);
  }
  const at = new Float32Array(vc * 3);
  for (let v = 0; v < vc; v++) for (let axis = 0; axis < 3; axis++) at[v * 3 + axis] = best[group[v] * 3 + axis];
  return pack(p, kept, at);
}

const LARGE = 1.2; // metres: a frond rather than a leaf
/** Every leaf is a small fan of triangles of its own: one of `keep` stays and grows around its middle. */
function prune(p, keep) {
  const { idxArr, posUvFlex: pos } = p;
  const grow = Math.sqrt(keep) * 0.92;
  const at = new Float32Array(p.vc * 3);
  const kept = [];
  let leaf = 0;
  for (let t = 0; t < idxArr.length; leaf++) {
    const first = idxArr[t];
    let last = first;
    const from = t;
    do {
      last = Math.max(last, idxArr[t + 1], idxArr[t + 2]);
      t += 3;
    } while (t < idxArr.length && idxArr[t] >= first && idxArr[t] <= last);
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (let v = first; v <= last; v++) for (let axis = 0; axis < 3; axis++) {
      low[axis] = Math.min(low[axis], pos[v * 6 + axis]);
      high[axis] = Math.max(high[axis], pos[v * 6 + axis]);
    }
    const size = Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]);
    if (leaf % (size > LARGE ? Math.min(keep, 2) : keep)) continue;
    for (let i = from; i < t; i++) kept.push(idxArr[i]);
    const larger = Math.min(grow, 1 + 0.8 / size); // a whole frond does not reach into its neighbours
    for (let v = first; v <= last; v++) for (let axis = 0; axis < 3; axis++) {
      const middle = (low[axis] + high[axis]) / 2;
      at[v * 3 + axis] = middle + (pos[v * 6 + axis] - middle) * larger;
    }
  }
  return pack(p, kept, at);
}

/** From nearby every shape is whole; only trees have half of their leaves, each a little larger. */
export const lighter = (p) => (p.pass === 1 && p.vc && p.idxArr.length / 3 >= WORTH ? prune(p, 2) : p);

/** The levels of one piece, the finest first. */
export function levelsOf(p) {
  if (p.pass > 1 || !p.vc || p.idxArr.length / 3 < WORTH) return [p];
  const all = [p];
  for (const { cell, keep } of LEVELS) all.push(p.pass === 1 ? prune(p, keep) : weld(all.at(-1), cell));
  return all;
}

/** One great piece (the hills around the city) cut like a cake, so that what is behind one is not drawn. */
export function slices(p, count) {
  if (!p.vc || p.bc) return [p];
  const parts = Array.from({ length: count }, () => []);
  const at = (v, axis) => p.posUvFlex[v * 6 + axis];
  for (let t = 0; t < p.idxArr.length; t += 3) {
    const v = [p.idxArr[t], p.idxArr[t + 1], p.idxArr[t + 2]];
    const angle = Math.atan2(v.reduce((s, i) => s + at(i, 2), 0), v.reduce((s, i) => s + at(i, 0), 0));
    parts[Math.min(count - 1, Math.floor(((angle + Math.PI) / (2 * Math.PI)) * count))].push(...v);
  }
  return parts.filter((list) => list.length).map((list) => pack(p, list));
}

/** The rough boxes that stand for what is far, all in one drawing. Each square remembers its own part. */
export function joinBoxes(squares) {
  const list = squares.filter((square) => square.lodProxyPayload);
  if (!list.length) return null;
  const sum = (count) => list.reduce((s, { lodProxyPayload: p }) => s + count(p), 0);
  const vc = sum((p) => p.vc);
  const out = { ...list[0].lodProxyPayload, name: "lodProxy|all", vc, posUvFlex: new Float32Array(vc * 6), normByte: new Int8Array(vc * 4), tintByte: new Uint8Array(vc * 4), surfByte: new Uint8Array(vc * 4), idxArr: new Uint32Array(sum((p) => p.idxArr.length)) };
  let [base, start] = [0, 0];
  for (const square of list) {
    const p = square.lodProxyPayload;
    out.posUvFlex.set(p.posUvFlex, base * 6);
    for (const name of ["normByte", "tintByte", "surfByte"]) out[name].set(p[name], base * 4);
    square.boxes = p.idxArr.length ? Uint32Array.from(p.idxArr, (v) => v + base) : null;
    out.idxArr.set(square.boxes, start);
    base += p.vc;
    start += p.idxArr.length;
  }
  return out;
}

/** Draws the boxes of these squares only. Nothing is sent to the phone while they stay the same. */
export function showBoxes(mesh, squares) {
  const wanted = squares.map((square) => square.key).join();
  if (mesh.userData.shown === wanted) return;
  mesh.userData.shown = wanted;
  const { index } = mesh.geometry;
  let count = 0;
  for (const { boxes } of squares) {
    index.array.set(boxes, count);
    count += boxes.length;
  }
  index.needsUpdate = true;
  mesh.geometry.setDrawRange(0, count);
}
