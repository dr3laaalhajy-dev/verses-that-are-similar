// The courtyard, its walls, the raised platform, and the eight staircases with their arcades.
import { ARCADE_HEIGHT, PLATFORM, PLATFORM_HEIGHT, STAIRS, WALLS, terrain } from "./plan.js";
import { archWall, column, face, facing, panel, voussoirs } from "./shapes.js";

const RISER = 0.165;
const PARAPET = 0.55;
const WALL_THICKNESS = 1.8;

/** Works in the axes of one straight piece: x along it, z across. */
function along(s, [ax, ay], [bx, by], build) {
  const length = Math.hypot(bx - ax, by - ay);
  s.at((ax + bx) / 2, 0, -(ay + by) / 2, Math.atan2(by - ay, bx - ax), () => build(length));
}

function ground(s, m) {
  const [x0, x1, z0, z1] = [-230, 270, -330, 330];
  s.grid(4, 44, (u, v) => {
    const x = x0 + (x1 - x0) * u;
    const z = z0 + (z1 - z0) * v;
    return { p: [x, terrain(x, z), z], uv: [x / m.paving.su, -z / m.paving.sv] };
  }, m.paving);
}

function walls(s, m) {
  for (const { height, path } of WALLS) {
    for (let i = 1; i < path.length; i++) {
      along(s, path[i - 1], path[i], (length) => {
        const half = length / 2 + WALL_THICKNESS / 2;
        const z = WALL_THICKNESS / 2;
        for (const side of [z, -z]) panel(s, -half, half, -0.5, height, side, m.rampart);
        for (const x of [-half, half]) face(s, [[x, -0.5, -z], [x, -0.5, z], [x, height, z], [x, height, -z]], m.rampart);
        s.box(0, height + 0.06, 0, half * 2, 0.12, WALL_THICKNESS + 0.16, m.coping);
        const count = Math.max(1, Math.round((half * 2) / 2.2));
        for (let k = 0; k < count; k++) {
          s.box(-half + ((k + 0.5) * half * 2) / count, height + 0.62, z - 0.3, 1.25, 1, 0.5, m.rampart);
        }
        s.rect(0, 0, half * 2, WALL_THICKNESS, -1, height + 1);
      });
    }
  }
}

/** True where the way down the stairs crosses the platform's edge. */
const onStairs = (east, north) =>
  STAIRS.some((stair) => {
    const [u, v] = stair.local(east, north);
    return Math.abs(v) < stair.width / 2 - 0.4 && u > -stair.head - 2 && u < stair.foot;
  });

function platform(s, m) {
  // extrude() draws in x and y with its depth along z; laid down, y becomes north.
  s.rotate(0, 0, 0, -Math.PI / 2, 0, 0, () => s.extrude(PLATFORM, PLATFORM_HEIGHT - 0.1, 0.2, m.slabs));
  for (let i = 0; i < PLATFORM.length; i++) {
    const a = PLATFORM[i];
    const b = PLATFORM[(i + 1) % PLATFORM.length];
    along(s, a, b, (length) => panel(s, -length / 2, length / 2, -0.5, PLATFORM_HEIGHT, 0, m.retaining));
    // A low parapet, open where stairs arrive.
    const parts = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1])));
    const point = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    let start = null;
    for (let k = 0; k <= parts; k++) {
      const open = k === parts || onStairs(...point((k + 0.5) / parts));
      if (!open && start === null) start = k;
      if (open && start !== null) {
        along(s, point(start / parts), point(k / parts), (length) => {
          s.box(0, PLATFORM_HEIGHT + PARAPET / 2, 0, length + 0.3, PARAPET, 0.36, m.coping);
          s.rect(0, 0, length + 0.3, 0.4, -1, PLATFORM_HEIGHT + 0.9);
        });
        start = null;
      }
    }
  }
}

function staircase(s, m, stair) {
  const { width, head, foot, bottom, run, heightAt } = stair;
  const steps = Math.round((PLATFORM_HEIGHT - bottom) / RISER);
  const half = width / 2;
  const riser = (PLATFORM_HEIGHT - bottom) / steps;
  s.box(0, PLATFORM_HEIGHT - 0.1, -0.5, width, 0.2, head * 2 + 1, m.slabs);
  for (let i = 0; i < steps; i++) {
    const z0 = head + (run * i) / steps;
    const z1 = head + (run * (i + 1)) / steps;
    const y = PLATFORM_HEIGHT - (i + 0.5) * riser;
    panel(s, -half, half, y, i ? y + riser : PLATFORM_HEIGHT, z0, m.riser);
    face(s, [[-half, y, z0], [half, y, z0], [half, y, z1], [-half, y, z1]], m.tread);
  }
  panel(s, -half, half, bottom, bottom + riser / 2, foot, m.riser);
  // The side walls follow the slope.
  for (const side of [-1, 1]) {
    const inner = side * half;
    const outer = side * (half + 0.45);
    const top = (z) => heightAt(z) + PARAPET;
    for (const x of [inner, outer]) face(s, [[x, bottom - 0.6, -head], [x, bottom - 0.6, foot], [x, top(foot), foot], [x, top(-head), head], [x, top(-head), -head]], m.retaining);
    face(s, [[inner, top(head), head], [outer, top(head), head], [outer, top(foot), foot], [inner, top(foot), foot]], m.coping);
    face(s, [[inner, top(head), -head], [outer, top(head), -head], [outer, top(head), head], [inner, top(head), head]], m.coping);
    panel(s, Math.min(inner, outer), Math.max(inner, outer), bottom - 0.6, top(foot), foot, m.retaining);
    const parts = 4;
    for (let i = 0; i < parts; i++) {
      const z = head + (run * (i + 0.5)) / parts;
      s.rect(side * (half + 0.225), z, 0.45, run / parts, -1, heightAt(z - run / parts / 2) + 0.9);
    }
    s.rect(side * (half + 0.225), 0, 0.45, head * 2, -1, PLATFORM_HEIGHT + 0.9);
  }
}

function arcade(s, m, { width, depth, arches }) {
  const y = PLATFORM_HEIGHT;
  const pier = 0.62; // half width of the end piers, inside the mapped width
  const support = 0.62; // width of wall standing on each column
  const span = (width - pier * 4 - support * (arches - 1)) / arches;
  const openings = Array.from({ length: arches }, (_, i) => {
    const a = -width / 2 + pier * 2 + i * (span + support);
    return { a, b: a + span };
  });
  const thick = Math.min(depth, 1.5) / 2 - 0.1;
  const rise = span / 2;
  const crown = y + ARCADE_HEIGHT - 1.05;
  const spring = crown - rise;
  s.at(0, 0, 0, 0, () => {
    archWall(s, {
      from: -width / 2, to: width / 2, openings, spring, rise, top: y + ARCADE_HEIGHT - 0.35,
      front: thick, back: -thick, material: m.ashlar, floor: y,
    });
    for (const x of [-width / 2, width / 2]) {
      face(s, [[x, y, -thick], [x, y, thick], [x, y + ARCADE_HEIGHT - 0.35, thick], [x, y + ARCADE_HEIGHT - 0.35, -thick]], m.ashlar);
    }
    for (const { a, b } of openings) {
      for (const z of [thick + 0.015, -thick - 0.015]) voussoirs(s, (a + b) / 2, span / 2, spring, rise, 0.42, z, m.light, m.rose);
    }
    s.box(0, y + ARCADE_HEIGHT - 0.27, 0, width + 0.3, 0.18, thick * 2 + 0.36, m.coping);
    s.box(0, y + ARCADE_HEIGHT - 0.09, 0, width + 0.1, 0.18, thick * 2 + 0.16, m.ashlar);
    for (let i = 1; i < arches; i++) {
      const x = openings[i].a - support / 2;
      column(s, x, 0, y, spring - y, 0.27, m.marble, m.light);
      s.circle(x, 0, 0.4, y - 1, y + 4);
    }
    for (const side of [-1, 1]) s.rect(side * (width / 2 - pier), 0, pier * 2, thick * 2, y - 1, y + 5);
  });
}

export function buildCourtyard(s, m) {
  ground(s, m);
  walls(s, m);
  platform(s, m);
  for (const stair of STAIRS) {
    s.at(stair.at[0], 0, -stair.at[1], facing(stair.out), () => {
      staircase(s, m, stair);
      arcade(s, m, stair);
    });
  }
}
