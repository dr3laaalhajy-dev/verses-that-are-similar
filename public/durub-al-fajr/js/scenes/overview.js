// The view from above, moved like a map: slide over the compound, come closer or go back, turn, and
// look flatter or steeper. The visitor stays where they were; only the camera is lifted.
//   touch: the walking stick slides (further out: faster), and a finger on the right half of the
//   screen turns and tilts meanwhile; two fingers beside the stick zoom; + and - zoom
//   computer: WASD or arrows slide (Shift: faster), the mouse turns and tilts, or slides with its
//   button down, the wheel (or + and -) zooms
import { MINARETS } from "./aqsa/minarets.js";
import { WALLS, insidePolygon } from "./aqsa/plan.js";
import { DEAD, haste } from "./pace.js";
import { QIBLI, ROCK } from "./settings.js";

const RAD = Math.PI / 180;
/** It opens on the whole compound from the south-west. distance: from the camera to the point it looks at. */
export const START = { east: 25, north: -35, distance: Math.hypot(375, 265), bearing: 205 * RAD, tilt: Math.atan2(265, 375) };
export const LIMITS = { east: [-160, 200], north: [-260, 255], distance: [35, 620], tilt: [22 * RAD, 82 * RAD] };
const STREET = { id: "street", shade: 0 };
const svg = (paths) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICON = {
  up: svg('<path d="M3 9l6-3 6 3 6-3v12l-6 3-6-3-6 3z"/><path d="M9 6v12M15 9v12"/>'),
  down: svg('<circle cx="12" cy="5" r="2.2"/><path d="M12 7.5v6M8 10l4-1.5 4 1.5M9 20l3-6.5 3 6.5"/>'),
  closer: svg('<path d="M12 5v14M5 12h14"/>'),
  farther: svg('<path d="M5 12h14"/>'),
};
const LABEL = { up: "المنظر العلوي", down: "العودة إلى الأرض", closer: "تقريب", farther: "إبعاد" };
const HELP = {
  touch: "العصا: للتنقّل · يمين الشاشة: للدوران ولفوق وتحت · إصبعان: للتقريب",
  mouse: "W A S D للتنقّل · عجلة الفأرة للتقريب · حرّك الفأرة للتدوير",
};

const clamp = (v, [low, high]) => Math.max(low, Math.min(high, v));

// The camera never goes into a building: how high it must stay over each place. The figures are the
// tops of what is built there, with a little air.
const TALL = [
  { east: ROCK.east, north: ROCK.north, radius: 29, top: 45 },
  ...[14, 40, 66].map((depth) => ({ east: QIBLI.east + Math.sin(QIBLI.bearing * RAD) * depth, north: QIBLI.north + Math.cos(QIBLI.bearing * RAD) * depth, radius: 33, top: 42 })),
  ...MINARETS.map(({ at, height }) => ({ east: at[0], north: at[1], radius: 6, top: height + 8 })),
];
export const OUTLINE = WALLS.flatMap(({ path }) => path.slice(0, -1));
const [OPEN, TOWN, EDGE] = [20, 46, 24]; // over the courtyard, over the town, and the width of a slope between two heights
const ease = (t) => {
  const u = clamp(t, [0, 1]);
  return u * u * (3 - 2 * u);
};
export function fromWalls(east, north) {
  let best = Infinity;
  for (let i = 0; i < OUTLINE.length; i++) {
    const [[ax, ay], [bx, by]] = [OUTLINE[i], OUTLINE[(i + 1) % OUTLINE.length]];
    const [dx, dy] = [bx - ax, by - ay];
    const t = clamp(((east - ax) * dx + (north - ay) * dy) / (dx * dx + dy * dy), [0, 1]);
    best = Math.min(best, Math.hypot(east - ax - dx * t, north - ay - dy * t));
  }
  return best;
}
export function lowest(east, north) {
  let height = insidePolygon(OUTLINE, east, north) ? OPEN + (TOWN - OPEN) * ease(1 - fromWalls(east, north) / EDGE) : TOWN;
  for (const { east: x, north: y, radius, top } of TALL) {
    height = Math.max(height, OPEN + (top - OPEN) * ease(1 - (Math.hypot(east - x, north - y) - radius) / EDGE));
  }
  return height;
}

/** Where the camera stands for a view, and where it looks. */
export function overviewPose(view = START) {
  const flat = Math.cos(view.tilt) * view.distance;
  const east = view.east + Math.sin(view.bearing) * flat;
  const north = view.north + Math.cos(view.bearing) * flat;
  const y = Math.max(Math.sin(view.tilt) * view.distance, lowest(east, north));
  return { x: east, y, z: -north, yaw: Math.PI - view.bearing, pitch: -Math.atan2(y, flat) };
}

let goal = { ...START }; // where the hands have brought the view
let shown = { ...START }; // the view on the screen, following it softly
let last = 0;
const mouse = { down: false };

function limit() {
  for (const key of Object.keys(LIMITS)) goal[key] = clamp(goal[key], LIMITS[key]);
}
/** Moves the view over the ground, in metres as the viewer sees them. */
export function slide(right, forward) {
  const [sin, cos] = [Math.sin(goal.bearing), Math.cos(goal.bearing)];
  goal.east += -cos * right - sin * forward;
  goal.north += sin * right - cos * forward;
  limit();
}
/** Less than 1 comes closer. */
export function zoom(factor) {
  goal.distance *= factor;
  limit();
}
export function turn(bearing, tilt) {
  goal.bearing += bearing;
  goal.tilt += tilt;
  limit();
}
/** Drags the ground with the mouse button down, by pixels. */
function drag(dx, dy, camera) {
  const metres = (2 * goal.distance * Math.tan(((camera?.fov ?? 60) * RAD) / 2)) / (globalThis.innerHeight || 720);
  slide(-dx * metres, (dy * metres) / Math.max(0.5, Math.sin(goal.tilt)));
}
const TURN = 0.006; // a finger across half of a phone's screen: about a third of a circle
const TILT = 0.004; // from the flattest view to the steepest: about two thirds of its height

// Fingers on the screen, but for the one on the stick: where each is, where it was in the last frame,
// and the half it came down on, which is kept until it is lifted.
const fingers = new Map();
let eye = null; // the camera, once the view has opened
export function fingersMoved() {
  const list = [...fingers.values()];
  if (list.length === 1) {
    const [f] = list;
    if (f.turns) turn((f.x - f.px) * TURN, (f.y - f.py) * TILT);
  } else if (list.length > 1) {
    const [a, b] = list;
    const was = [b.px - a.px, b.py - a.py];
    const is = [b.x - a.x, b.y - a.y];
    const [before, after] = [Math.hypot(...was), Math.hypot(...is)];
    const [up, down] = [a.y - a.py, b.y - b.py];
    if (up * down > 0 && Math.abs(up + down) / 2 > Math.abs(after - before)) turn(0, ((up + down) / 2) * 0.005);
    else if (before > 20 && after > 20) zoom(before / after);
  }
  for (const f of list) [f.px, f.py] = [f.x, f.y];
}
export const finger = {
  down: (id, x, y) => fingers.set(id, { x, y, px: x, py: y, turns: x >= (globalThis.innerWidth || 760) / 2 }),
  move: (id, x, y) => fingers.has(id) && Object.assign(fingers.get(id), { x, y }),
  up(id) {
    if (!fingers.has(id)) return;
    fingersMoved(); // a quick flick may end before the next frame
    fingers.delete(id);
  },
};
const FASTER = 2.2; // with Shift, or the stick pulled all the way
let pressed = 0; // the + or - button being held: -1 closer, 1 farther

function keys(player, dt) {
  const down = (...codes) => (codes.some((code) => player.held.has(code)) ? 1 : 0);
  const right = down("KeyD", "ArrowRight") - down("KeyA", "ArrowLeft");
  const forward = down("KeyW", "ArrowUp") - down("KeyS", "ArrowDown");
  const pace = (goal.distance * 0.45 + 10) * dt; // further away: over more ground
  if (right || forward) {
    const step = pace * (player.shiftHeld ? FASTER : 1) / Math.hypot(right, forward);
    slide(right * step, forward * step);
  }
  // The engine writes the stick's push: 1 at its rim, more when the finger is pulled beyond it.
  const push = Math.hypot(player.joyX, player.joyY);
  if (push > DEAD) {
    const step = pace * (push < 1 ? push : 1 + (FASTER - 1) * haste(push)) / push;
    slide(player.joyX * step, player.joyY * step);
  }
  globalThis.document?.querySelector("#joy-ring")?.style.setProperty("--run", haste(push));
  const back = pressed + down("Minus", "NumpadSubtract") - down("Equal", "NumpadAdd");
  if (back) zoom(Math.exp(back * dt * 1.3));
}

let from = null; // the way the visitor looked before going up; null on the ground
let near = 0;
let wanted = false;
let moved = false; // sent back to the start meanwhile: keep that pose
const buttons = [];

export const isAbove = () => wanted;
export function setOverview(on) {
  wanted = on;
  fingers.clear();
  pressed = 0;
  mouse.down = false;
  globalThis.document?.documentElement.classList.toggle("from-above", on);
  for (const button of buttons) {
    const icon = on ? ICON.down : ICON.up;
    button.innerHTML = button.dataset.words ? `<span class="tile blue">${icon}</span><span class="words">${on ? LABEL.down : LABEL.up}</span>` : icon;
    button.setAttribute("aria-label", on ? LABEL.down : LABEL.up);
    button.setAttribute("aria-pressed", String(on));
  }
}

/** Called by the engine every frame. Returns the place whose light applies, or nothing. */
export function overview(camera, player) {
  if (!wanted) {
    if (from) {
      if (!moved) Object.assign(player, from);
      moved = false;
      camera.near = near;
      camera.updateProjectionMatrix();
      from = null;
      for (const key of ["hint", "update", "look"]) delete player[key];
      player.clear?.();
      player.camera(camera);
    }
    return undefined;
  }
  if (!from) {
    from = { yaw: player.yaw, pitch: player.pitch };
    // The visitor stands still meanwhile, opens no door, and the mouse moves the view instead.
    player.hint = () => null;
    player.update = () => {};
    player.look = (dx, dy) => (mouse.down ? drag(dx, dy, camera) : turn(dx * 0.003, dy * 0.002));
    player.clear?.();
    goal = { ...START };
    shown = { ...START };
    last = performance.now();
    near = camera.near;
  }
  player.jumped = false;
  const now = performance.now();
  const dt = clamp((now - last) / 1000, [0, 0.1]);
  last = now;
  eye = camera;
  fingersMoved();
  keys(player, dt);
  const follow = 1 - Math.exp(-dt * 14);
  for (const key of Object.keys(goal)) shown[key] += (goal[key] - shown[key]) * follow;
  // Sharper depth from afar: thin layers a few hundred metres away do not flicker.
  const nearest = clamp(shown.distance / 110, [0.5, 4]);
  if (Math.abs(nearest - camera.near) > 0.01) {
    camera.near = nearest;
    camera.updateProjectionMatrix();
  }
  const pose = overviewPose(shown);
  camera.position.set(pose.x, pose.y, pose.z);
  camera.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
  camera.updateMatrixWorld();
  return STREET;
}

/** The layer that takes the fingers while the view is from above, its two buttons, and the mouse. */
function addMapControls() {
  const touch = document.querySelector("#touch-controls");
  if (touch) {
    const layer = document.createElement("div");
    layer.id = "above-zone";
    layer.setAttribute("aria-hidden", "true");
    layer.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      finger.down(e.pointerId, e.clientX, e.clientY);
      try {
        layer.setPointerCapture(e.pointerId);
      } catch {}
    });
    layer.addEventListener("pointermove", (e) => finger.move(e.pointerId, e.clientX, e.clientY));
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) layer.addEventListener(end, (e) => finger.up(e.pointerId));
    const row = document.createElement("div");
    row.id = "above-zoom";
    for (const [name, way] of [["closer", -1], ["farther", 1]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "touch-btn";
      button.innerHTML = ICON[name];
      button.setAttribute("aria-label", LABEL[name]);
      button.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        pressed = way;
        zoom(way < 0 ? 0.88 : 1.14); // a short tap is seen too
      });
      for (const end of ["pointerup", "pointercancel", "pointerleave"]) button.addEventListener(end, () => (pressed = 0));
      row.append(button);
    }
    touch.append(layer, row);
  }
  const help = document.createElement("div");
  help.id = "above-help";
  for (const [kind, words] of Object.entries(HELP)) {
    const line = document.createElement("span");
    line.className = kind;
    line.textContent = words;
    help.append(line);
  }
  document.querySelector("#game")?.append(help);
  addEventListener("mousedown", (e) => (mouse.down = e.button === 0));
  addEventListener("mouseup", () => (mouse.down = false));
  // Where the browser does not hand the mouse over to the scene, dragging still slides the view.
  addEventListener("mousemove", (e) => {
    if (wanted && eye && mouse.down && !document.pointerLockElement && e.target?.id === "city") drag(e.movementX, e.movementY, eye);
  });
  addEventListener("wheel", (e) => {
    if (!wanted || !document.querySelector("#pause")?.hidden) return;
    e.preventDefault();
    const pixels = e.deltaY * (e.deltaMode === 1 ? 20 : 1);
    zoom(Math.exp(clamp(pixels, [-150, 150]) * 0.0018));
  }, { passive: false });
}

/** One button beside the touch controls, one in the pause menu, and the V key. */
export function addOverviewButtons() {
  const add = (place, className, words) => {
    if (!place) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    if (words) button.dataset.words = "1";
    button.addEventListener("click", () => {
      setOverview(!wanted);
      if (words) document.querySelector("#resume")?.click();
    });
    buttons.push(button);
    place.prepend(button);
  };
  const top = document.querySelector("#touch-top");
  add(top, "touch-pill", false);
  if (top && buttons[0]) top.append(buttons[0]);
  add(document.querySelector("#pause .pause-actions"), "row", true);
  const help = document.querySelector("#pause .help .look");
  help?.insertAdjacentHTML("beforebegin", `<span><kbd>V</kbd> ${LABEL.up}</span>`);
  addEventListener("keydown", (e) => {
    if (e.code === "KeyV" && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && document.querySelector("#pause")?.hidden) setOverview(!wanted);
  });
  document.querySelector("#reset")?.addEventListener("click", () => {
    moved = Boolean(from);
    setOverview(false);
  });
  addMapControls();
  setOverview(false);
}
