// The view from above: the whole compound from the south-west, looking north-east. The visitor stays
// where they were; only the camera is lifted, and dragging turns it around the compound.
const VIEW = { bearing: 205, distance: 375, height: 265, east: 25, north: -35 };
const TURN = 1.1; // how far a drag may turn the view to either side, in radians
const STREET = { id: "street", shade: 0 };
const ICON = {
  up: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l6-3 6 3 6-3v12l-6 3-6-3-6 3z"/><path d="M9 6v12M15 9v12"/></svg>',
  down: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5" r="2.2"/><path d="M12 7.5v6M8 10l4-1.5 4 1.5M9 20l3-6.5 3 6.5"/></svg>',
};
const LABEL = { up: "المنظر العلوي", down: "العودة إلى الأرض" };

/** Where the camera stands for a turn of the view, and where it looks. */
export function overviewPose(turn = 0) {
  const a = (VIEW.bearing * Math.PI) / 180 + turn;
  return {
    x: VIEW.east + Math.sin(a) * VIEW.distance,
    y: VIEW.height,
    z: -VIEW.north - Math.cos(a) * VIEW.distance,
    yaw: Math.PI - a,
    pitch: -Math.atan2(VIEW.height, VIEW.distance),
  };
}

let from = null; // the way the visitor looked before going up; null on the ground
let near = 0;
let wanted = false;
let moved = false; // sent back to the start meanwhile: keep that pose
const buttons = [];

export function setOverview(on) {
  wanted = on;
  for (const button of buttons) {
    button.innerHTML = on ? ICON.down : ICON.up;
    button.setAttribute("aria-label", on ? LABEL.down : LABEL.up);
    button.setAttribute("aria-pressed", String(on));
    if (button.dataset.words) button.append(` ${on ? LABEL.down : LABEL.up}`);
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
      delete player.hint;
      player.camera(camera);
    }
    return undefined;
  }
  if (!from) {
    from = { yaw: player.yaw, pitch: player.pitch };
    player.hint = () => null; // no door can be opened from up here
    near = camera.near;
    camera.near = 4; // sharper depth: thin layers a few hundred metres away do not flicker
    camera.updateProjectionMatrix();
  }
  // The visitor stands still meanwhile.
  player.held.clear();
  Object.assign(player, { joyX: 0, joyY: 0, jumped: false, pitch: from.pitch });
  const turn = Math.max(-TURN, Math.min(TURN, player.yaw - from.yaw));
  player.yaw = from.yaw + turn;
  const pose = overviewPose(-turn);
  camera.position.set(pose.x, pose.y, pose.z);
  camera.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
  camera.updateMatrixWorld();
  return STREET;
}

/** One button beside the touch controls, one in the pause menu, and the V key. */
export function addOverviewButtons() {
  const add = (place, className, words) => {
    if (!place) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    if (words) button.dataset.words = "1";
    button.style.cssText = "display:inline-flex;align-items:center;justify-content:center;gap:8px";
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
  add(document.querySelector("#pause .pause-actions"), "primary", true);
  const help = document.querySelector("#pause .help .look");
  help?.insertAdjacentHTML("beforebegin", `<span><kbd>V</kbd> ${LABEL.up}</span>`);
  addEventListener("keydown", (e) => {
    if (e.code === "KeyV" && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && document.querySelector("#pause")?.hidden) setOverview(!wanted);
  });
  document.querySelector("#reset")?.addEventListener("click", () => {
    moved = Boolean(from);
    setOverview(false);
  });
  setOverview(false);
}
