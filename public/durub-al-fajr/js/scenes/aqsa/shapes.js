// Shapes shared by the buildings of the compound, on top of the engine's Builder.

const RAD = Math.PI / 180;

/** Heading that turns a piece's own +z towards a compass bearing. */
export const facing = (bearing) => Math.PI - bearing * RAD;

const passOf = (kind) => ([8, 9, 17].includes(kind) ? 2 : kind === 6 || kind === 10 ? 1 : 0);

/**
 * The engine cuts a scene into 16 m chunks and shows a far chunk as plain boxes. That would turn
 * the domes into blocks, so here each landmark has its own simplified model instead:
 *   - group "always" (ground, walls) is one mesh, drawn at every distance, and so is each group
 *     "always:name" (the outer shell of a landmark, a quarter of the trees), which is skipped
 *     while it is out of the camera's view;
 *   - any other group is the close detail of one landmark, streamed in and out as a single chunk
 *     by the engine's own distances for each quality tier.
 */
export const compoundBuilder = (Builder) =>
  class extends Builder {
    group = "always";
    /** Where a group of close detail is measured from, [x, z]; without it, from its middle. */
    entrances = new Map();

    batch(matrix, point, material) {
      // The leaf of a door is its own mesh, as in the city.
      if (this.movable) return super.batch(matrix, point, material);
      const pass = passOf(material.kind);
      const key = this.group.startsWith("always") ? `horizon|${pass}|${this.group}` : `${this.group}|${this.lod}|${pass}`;
      let batch = this.batches.get(key);
      if (!batch) {
        const kept = this.batches;
        this.batches = new Map();
        batch = super.batch(matrix, point, material);
        this.batches = kept.set(key, batch);
      }
      return batch;
    }

    /** Builds one group: the close detail of a landmark, or its outer shell ("always:name"). */
    near(group, build) {
      const outer = this.group;
      this.group = group;
      build(this);
      this.group = outer;
    }

    finish(...args) {
      const result = super.finish(...args);
      this.hangDoors();
      for (const chunk of this.chunks.values()) {
        chunk.lodProxyPayload = null;
        for (const [group, [x, z]] of this.entrances) {
          if (chunk.byLod.flat().some((piece) => piece.name.startsWith(`${group}|`))) Object.assign(chunk, { cx: x, cz: z });
        }
      }
      return result;
    }

    /**
     * A leaf is drawn around its own hinge, so the engine files it at the origin. Here every door is
     * loaded from where it stands, and left out while it is far away.
     */
    hangDoors() {
      const leaves = [];
      for (const [key, chunk] of this.chunks) {
        const own = chunk.byLod[0].filter((piece) => piece.movable);
        if (!own.length) continue;
        leaves.push(...own);
        chunk.byLod[0] = chunk.byLod[0].filter((piece) => !piece.movable);
        if (!chunk.byLod.flat().length) this.chunks.delete(key);
      }
      for (const { id, center, wings } of this.doors) {
        this.chunks.set(`door|${id}`, {
          key: `door|${id}`, gx: 0, gz: 0, cx: center.x, cz: center.z,
          byLod: [leaves.filter((piece) => wings.includes(piece.movable)), [], [], []],
          mounted: [false, false, false, false], meshesByLod: [null, null, null, null], lodProxyPayload: null, lodProxy: null,
        });
      }
    }
  };

const same = (x, y, z) => [x, y, z];

/** A flat piece. The texture is laid along the two axes in which the piece is largest. */
export function face(s, points, material, map = same) {
  const [dx, dy, dz] = [0, 1, 2].map((axis) => {
    const values = points.map((p) => p[axis]);
    return Math.max(...values) - Math.min(...values);
  });
  const level = dy < dx && dy < dz;
  const across = !level && dx < dz;
  const uv = points.map(([x, y, z]) => [(across ? z : x) / material.su, (level ? -z : y) / material.sv]);
  s.poly(points.map((p) => map(...p)), material, null, uv);
}

/**
 * Level ground of any outline, holes included: cut into strips from west to east.
 * outlines: lists of [east, north]; height: a number or a function of [east, north].
 */
export function ground(s, outlines, height, material, step = Infinity) {
  const at = typeof height === "function" ? height : () => height;
  const edges = outlines.flatMap((points) => points.map((p, i) => [p, points[(i + 1) % points.length]]));
  const norths = [...new Set(outlines.flat().map((p) => p[1]))].sort((a, b) => a - b);
  for (let i = 1; i < norths.length; i++) {
    const parts = Math.max(1, Math.ceil((norths[i] - norths[i - 1]) / step));
    for (let k = 0; k < parts; k++) {
      const south = norths[i - 1] + ((norths[i] - norths[i - 1]) * k) / parts;
      const north = norths[i - 1] + ((norths[i] - norths[i - 1]) * (k + 1)) / parts;
      const middle = (south + north) / 2;
      const crossed = edges
        .filter(([a, b]) => a[1] > middle !== b[1] > middle)
        .map(([a, b]) => (n) => a[0] + ((b[0] - a[0]) * (n - a[1])) / (b[1] - a[1]))
        .sort((a, b) => a(middle) - b(middle));
      for (let c = 0; c + 1 < crossed.length; c += 2) {
        const [west, east] = [crossed[c], crossed[c + 1]];
        const corners = [[west(south), south], [east(south), south], [east(north), north], [west(north), north]];
        const points = corners.filter((p, j) => Math.abs(p[0] - corners[(j + 1) % 4][0]) > 0.01 || p[1] !== corners[(j + 1) % 4][1]);
        if (points.length > 2) s.poly(points.map(([e, n]) => [e, at(e, n), -n]), material, [0, 1, 0], points.map(([e, n]) => [e / material.su, n / material.sv]));
      }
    }
  }
}

/** An upright rectangle facing z. */
export const panel = (s, x0, x1, y0, y1, z, material, map) =>
  face(s, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], material, map);

/** Points of a two-centred arch from its left foot to its right foot. rise = half gives a round one. */
export function archCurve(centre, half, spring, rise, segments = 12) {
  const radius = (half * half + rise * rise) / (2 * half);
  const end = Math.acos((radius - half) / radius);
  const left = [];
  const steps = segments / 2;
  for (let i = 0; i <= steps; i++) {
    const a = (end * i) / steps;
    left.push([-half + radius - radius * Math.cos(a), spring + radius * Math.sin(a)]);
  }
  const right = left.slice(0, -1).reverse().map(([x, y]) => [-x, y]);
  return [...left, ...right].map(([x, y]) => [x + centre, y]);
}

/** A filled arch: a window, a niche or a blind arch. */
export function archPanel(s, centre, half, bottom, spring, rise, z, material, { segments = 12, map } = {}) {
  const curve = archCurve(centre, half, spring, rise, segments);
  for (let i = 1; i < curve.length; i++) {
    const [ax, ay] = curve[i - 1];
    const [bx, by] = curve[i];
    face(s, [[ax, bottom, z], [bx, bottom, z], [bx, by, z], [ax, ay, z]], material, map);
  }
}

/**
 * A wall pierced by arches. openings: [{ a, b }] along x. Between two openings less than a metre
 * apart the wall stands on a column (left to the caller); wider parts go down to the floor.
 */
export function archWall(s, { from, to, openings, spring, rise, top, front, back, material, soffit = material, segments = 12, map, floor = 0 }) {
  const solid = (a, b) => {
    if (b - a < 0.01) return;
    const onColumn = b - a < 1;
    const y = onColumn ? spring : floor;
    panel(s, a, b, y, top, front, material, map);
    panel(s, a, b, y, top, back, material, map);
    if (onColumn) face(s, [[a, y, back], [b, y, back], [b, y, front], [a, y, front]], material, map);
    else for (const x of [a, b]) face(s, [[x, y, back], [x, y, front], [x, spring, front], [x, spring, back]], material, map);
  };
  let at = from;
  for (const { a, b } of openings) {
    solid(at, a);
    const curve = archCurve((a + b) / 2, (b - a) / 2, spring, rise, segments);
    for (let i = 1; i < curve.length; i++) {
      const [ax, ay] = curve[i - 1];
      const [bx, by] = curve[i];
      for (const z of [front, back]) face(s, [[ax, ay, z], [bx, by, z], [bx, top, z], [ax, top, z]], material, map);
      face(s, [[ax, ay, back], [bx, by, back], [bx, by, front], [ax, ay, front]], soffit, map);
    }
    at = b;
  }
  solid(at, to);
}

/** Alternating dark and light stones around an arch (ablaq). */
export function voussoirs(s, centre, half, spring, rise, width, z, light, dark, { segments = 12, map } = {}) {
  const inner = archCurve(centre, half, spring, rise, segments);
  const outer = archCurve(centre, half + width, spring, rise + width, segments);
  for (let i = 1; i < inner.length; i++) {
    const at = ([x, y]) => [x, y, z];
    face(s, [at(inner[i - 1]), at(inner[i]), at(outer[i]), at(outer[i - 1])], i % 2 ? light : dark, map);
  }
}

/** A round shape. profile: [height, radius] pairs from the bottom up. */
export const turned = (s, x, y, z, profile, material, sides = 24, smooth = false) =>
  s.lathe(x, y, z, profile, material, sides, 0, Math.PI * 2, smooth);

/** A column with its base and capital. */
export function column(s, x, z, bottom, height, radius, shaft, trim, sides = 10) {
  turned(s, x, bottom, z, [[0, radius * 1.45], [0.16, radius * 1.45], [0.3, radius * 1.08]], trim, sides);
  turned(s, x, bottom, z, [[0.3, radius], [height - 0.55, radius * 0.9]], shaft, sides);
  turned(s, x, bottom, z, [[height - 0.55, radius * 0.98], [height - 0.3, radius * 1.2], [height - 0.12, radius * 1.55]], trim, sides);
  s.box(x, bottom + height - 0.06, z, radius * 3.1, 0.12, radius * 3.1, trim);
}

/** An eight-pointed star: two squares turned by 45 degrees. The only star used in the scene. */
export const STAR_POINTS = 8;
const STAR_WAIST = Math.cos(Math.PI / 4) / Math.cos(Math.PI / 8);
export function star(s, x, y, z, radius, material, map = same) {
  const corners = Array.from({ length: STAR_POINTS * 2 }, (_, i) => {
    const a = (i * Math.PI) / STAR_POINTS;
    const r = i % 2 ? radius * STAR_WAIST : radius;
    return map(x + r * Math.sin(a), y + r * Math.cos(a), z);
  });
  // The engine fans a polygon from its first corner, which would spoil a star: start at the middle.
  const middle = map(x, y, z);
  const points = [middle, ...corners, corners[0]];
  s.poly(points, material, null, points.map((_, i) => [i * 0.03, 0.2]));
}

/** Bends a wall drawn along x around a circle of this radius; z points outwards. */
export const around = (radius) => (x, y, z) => {
  const a = x / radius;
  return [Math.sin(a) * (radius + z), y, Math.cos(a) * (radius + z)];
};
