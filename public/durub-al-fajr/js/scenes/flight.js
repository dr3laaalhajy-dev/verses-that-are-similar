// The visitor becomes a pigeon: it flies over the compound, seen from just behind, and stays within its walls.
//   touch: the stick flies (further out: faster) towards where one looks, the right half looks around,
//   and two buttons go up and down
//   computer: WASD, the mouse, Shift: faster, Space: up, C: down, B: become a pigeon and walk again
// Walls, doors and floors are the engine's own: its step for a visitor is used, with the fall taken out.
import { groundHeight, insidePolygon } from "./aqsa/plan.js";
import { indoorsAt } from "./aqsa/surfaces.js";
import { closedTop, openTop } from "./aqsa/tops.js";
import { OUTLINE, fromWalls, isAbove, setOverview } from "./overview.js";

export const CEILING = 60; // metres above the courtyard
export const MARGIN = 5; // metres kept from the outer walls
const FALL = 10.8; // the engine's gravity
const [SLOW, FAST] = [7.5, 16]; // metres a second at the rim of the stick and at the end of its reach
const HOP = 1.5; // on the ground

const svg = (paths, size = 20) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const BIRD = '<path d="M2.5 9.5C6 7 9.5 8 12 13c2.5-5 6-6 9.5-3.5"/><path d="M10.5 14.5L12 13l1.5 1.5L12 17z"/>';
const WALKER = '<circle cx="12" cy="5" r="2.2"/><path d="M12 7.5v6M8 10l4-1.5 4 1.5M9 20l3-6.5 3 6.5"/>';
const LABEL = { fly: "حلّق كحمامة", walk: "العودة إلى المشي", up: "ارتفع", down: "انزل" };

const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
let wanted = false;
let bird = null; // the pigeon while it flies
let kept = false; // sent back to the start meanwhile: keep that pose
let button = 0; // up (1) or down (-1), held on the screen
const buttons = [];

export function setFlying(on) {
  if (on) setOverview(false);
  wanted = on;
  button = 0;
  globalThis.document?.documentElement.classList.toggle("flying", on);
  for (const it of buttons) {
    const icon = svg(on ? WALKER : BIRD);
    it.innerHTML = it.dataset.words ? `<span class="tile green">${icon}</span><span class="words">${on ? LABEL.walk : LABEL.fly}</span>` : icon;
    it.setAttribute("aria-label", on ? LABEL.walk : LABEL.fly);
    it.setAttribute("aria-pressed", String(on));
  }
}

/** Speed over the ground of one who flies, or null for one who walks (settings.js, pace). */
export function airspeed(push, stick, sprint, visitor) {
  if (!visitor || visitor !== bird?.player) return null;
  const pull = stick ? clamp((push - 1) / 1.5, 0, 1) : Number(sprint);
  let speed = SLOW * clamp(push, 0, 1) + (FAST - SLOW) * pull * (push > 0 ? 1 : 0);
  if (bird.landed && !bird.climbing) speed = Math.min(speed, HOP);
  bird.pushing = push > 0.1;
  return { speed: speed * (bird.landed ? 1 : Math.cos(visitor.pitch)), stride: 1e9, volume: 0, running: stick ? pull : 0 };
}

const allowed = (x, z, fromX, fromZ) => {
  if (!insidePolygon(OUTLINE, x, -z)) return false;
  const gap = fromWalls(x, -z);
  return gap >= MARGIN || gap >= fromWalls(fromX, -fromZ);
};

/** One step of the engine, in the air. */
function step(dt) {
  const { player } = bird;
  const held = (...codes) => codes.some((code) => player.held.has(code));
  const forward = Number(held("KeyW")) - Number(held("KeyS")) || clamp(player.joyY || 0, -1, 1);
  const lift = clamp(button + Number(held("Space")) - Number(held("KeyC")), -1, 1);
  const flat = Math.hypot(player.vx, player.vz);
  // It climbs and dives towards where one looks.
  let climb = lift * 5 + (bird.landed ? 0 : Math.tan(clamp(player.pitch, -1.1, 1.1)) * flat * forward);
  if (bird.takeOff > 0) climb = 3.4;
  bird.takeOff -= dt;
  bird.climbing = climb > 0.3 || (bird.landed && forward > 0.1 && player.pitch > 0.12);
  if (bird.climbing && climb < 1) climb = 2.4;
  climb = clamp(climb, -9, 8);
  if (bird.landed && !bird.climbing) climb = -1;
  if (player.y > CEILING - 2) climb = Math.min(climb, (CEILING - player.y) * 2);
  bird.climb += (climb - bird.climb) * (1 - Math.exp(-dt * 5));

  const { x, y, z } = player;
  player.onGround = false;
  player.jumped = false;
  player.vy = bird.climb + FALL * dt;
  bird.walk.call(player, dt);
  player.jumped = false;

  // The outer walls, and the closed buildings: along them if one side is free, or not at all.
  const free = (px, pz) => allowed(px, pz, x, z) && closedTop(px, -pz) < player.y + 0.7;
  if (!free(player.x, player.z)) {
    if (free(player.x, z)) player.z = z;
    else if (free(x, player.z)) player.x = x;
    else [player.x, player.z] = [x, z];
  }
  const open = openTop(player.x, -player.z);
  const roof = Math.max(closedTop(player.x, -player.z), y > open - 0.7 ? open : -Infinity);
  const onRoof = player.y <= roof + 0.02;
  if (onRoof) player.y = roof;
  bird.landed = (onRoof || player.onGround) && bird.climb < 0.3;
  if (bird.landed) bird.climb = Math.max(bird.climb, 0);
  player.visual = player.y;
  if (closedTop(player.x, -player.z) === -Infinity && !indoorsAt(player.x, player.z)) bird.safe = [player.x, player.z];
}

/** The body of the pigeon, moved softly after the flight. */
function pose(dt) {
  const { player, body } = bird;
  const soft = (rate) => 1 - Math.exp(-dt * rate);
  const speed = Math.hypot(player.vx, player.vz);
  body.y += (player.y - body.y) * soft(bird.landed ? 12 : 30);
  Object.assign(body, { x: player.x, z: player.z });
  const want = speed > 0.4 ? Math.atan2(-player.vx, -player.vz) : body.yaw;
  const off = Math.atan2(Math.sin(want - body.yaw), Math.cos(want - body.yaw));
  body.yaw += off * soft(7);
  body.roll += (bird.landed ? -body.roll : clamp(off * 1.2, -0.8, 0.8) - body.roll) * soft(5);
  body.pitch += ((bird.landed ? 0 : clamp(Math.atan2(bird.climb, Math.max(speed, 4)), -0.7, 0.6)) - body.pitch) * soft(5);
  body.spread += (Number(!bird.landed) - body.spread) * soft(9);
  const gliding = !bird.landed && speed > 5 && bird.climb < 0.5;
  bird.beat += dt * (bird.landed ? 9 * speed : bird.climb > 1 || speed < 3 ? 46 : 32);
  const flap = bird.landed ? 0 : gliding && Math.sin(bird.beat / 32) > -0.2 ? 0.16 : 0.12 + 0.8 * Math.sin(bird.beat);
  body.flap += (flap - body.flap) * soft(45);
  body.nod = bird.landed && speed > 0.3 ? 0.12 + 0.12 * Math.sin(bird.beat) : 0;
}

const BEHIND = 2.5;
/** Behind the pigeon and a little above it; nearer where a building or the ground is in the way. */
function follow(camera) {
  const { player, body } = bird;
  const pitch = clamp(player.pitch, -1.3, 0.9);
  const [flat, tall] = [Math.cos(pitch), Math.sin(pitch)];
  let at = null;
  for (const far of [1, 0.8, 0.6, 0.42, 0.28]) {
    const x = body.x + Math.sin(player.yaw) * flat * BEHIND * far;
    const z = body.z + Math.cos(player.yaw) * flat * BEHIND * far;
    const floor = groundHeight(x, z) + 0.2;
    const y = Math.max(body.y + 0.3 + 0.45 * far - tall * BEHIND * far, floor);
    at = [x, y, z];
    if (closedTop(x, -z) < y - 0.15 && y - body.y < 3.2) break;
  }
  camera.position.set(...at);
  camera.rotation.set(player.pitch, player.yaw, 0, "YXZ");
  camera.updateMatrixWorld();
}

function start(player) {
  bird = {
    player, walk: player.step, climb: 0, climbing: false, landed: false, takeOff: 0.9, beat: 0, safe: [player.x, player.z], audio: player.audio,
    body: { x: player.x, y: player.y, z: player.z, yaw: player.yaw, pitch: 0, roll: 0, spread: 0, flap: 0, nod: 0, size: 1.25, coat: [2.1, 1.95, 1.75] },
  };
  player.step = step;
  player.camera = follow;
  player.hint = () => null; // a pigeon opens no door
  player.audio = { foot() {}, door() {} };
}

function stop(player) {
  for (const key of ["step", "camera", "hint"]) delete player[key];
  const { audio, safe } = bird;
  bird = null;
  player.audio = audio;
  if (!kept) {
    const [x, z] = safe;
    player.setPose({ x, y: groundHeight(x, z), z, yaw: player.yaw, pitch: clamp(player.pitch, -0.4, 0.4) });
  }
  kept = false;
}

let shown = 0;
/** A short line at the top of the screen, where the engine writes its own. */
function say(words) {
  const line = globalThis.document?.querySelector("#notice");
  if (!line) return;
  line.textContent = words;
  line.style.opacity = 1;
  clearTimeout(shown);
  shown = setTimeout(() => (line.style.opacity = 0), 3500);
}

/** Called every frame, before the view from above. */
export function flight(camera, player) {
  if (wanted && isAbove()) setFlying(false);
  if (wanted && !bird) {
    if (indoorsAt(player.x, player.z)) {
      setFlying(false);
      say("اخرج إلى الساحة أولاً لتحلّق كحمامة");
      return;
    }
    // The view from above gives the visitor back in this same frame, after this call.
    if (Object.hasOwn(player, "update")) return;
    start(player);
    follow(camera);
  } else if (!wanted && bird) {
    stop(player);
    player.camera(camera);
  }
}
/** How fast the pigeon goes through the air, 0 to 1; 0 on the ground and for one who walks. */
export function rush() {
  if (!bird || bird.landed) return 0;
  const { vx, vz } = bird.player;
  return clamp(Math.hypot(vx, vz, bird.climb) / FAST, 0, 1);
}
/** Moves the pigeon the visitor has become; returns it to be drawn, or null. */
export function ownBird(dt) {
  if (!bird) return null;
  pose(Math.min(dt, 0.1));
  return bird.body;
}

export function addFlightButtons() {
  const add = (place, className, words) => {
    if (!place) return;
    const it = document.createElement("button");
    it.type = "button";
    it.className = className;
    if (words) it.dataset.words = "1";
    it.addEventListener("click", () => {
      setFlying(!wanted);
      if (words) document.querySelector("#resume")?.click();
    });
    buttons.push(it);
    place.append(it);
  };
  add(document.querySelector("#touch-top"), "touch-pill", false);
  const actions = document.querySelector("#pause .pause-actions");
  add(actions, "row", true);
  const above = actions?.querySelector(".row");
  if (above) above.after(buttons.at(-1));
  const pad = document.createElement("div");
  pad.id = "fly-buttons";
  for (const [name, way, path] of [["up", 1, "M12 19V5M6 11l6-6 6 6"], ["down", -1, "M12 5v14M6 13l6 6 6-6"]]) {
    const it = document.createElement("button");
    it.type = "button";
    it.className = `touch-btn${way > 0 ? " touch-jump" : ""}`;
    it.innerHTML = `${svg(`<path d="${path}"/>`, 22)}${LABEL[name]}`;
    it.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      button = way;
    });
    for (const end of ["pointerup", "pointercancel", "pointerleave"]) it.addEventListener(end, () => (button = 0));
    pad.append(it);
  }
  document.querySelector("#touch-controls")?.append(pad);
  document.querySelector("#pause .help .look")?.insertAdjacentHTML("beforebegin", `<span><kbd>B</kbd> ${LABEL.fly}</span>`);
  addEventListener("keydown", (e) => {
    if (e.code === "KeyB" && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && document.querySelector("#pause")?.hidden) setFlying(!wanted);
  });
  document.querySelector("#reset")?.addEventListener("click", () => {
    kept = Boolean(bird);
    setFlying(false);
  });
  setFlying(false);
}
