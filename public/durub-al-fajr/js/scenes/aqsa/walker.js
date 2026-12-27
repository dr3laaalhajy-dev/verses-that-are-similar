// Draws the man who feeds the pigeons (stroll.js says where he is), the seeds he throws, and on phones
// the soft spot under him that stands in for a shadow. One draw call each.
import { GLTFLoader, IS_MOBILE_GLTF, evaluateAnimationPose, instantiateGLB } from "../../gltf-loader.js";
import { Vector3 } from "../../three.js";
import { stoneStep } from "../stone.js";
import { lit, moving, shade } from "./pigeon.js";
import { groundHeight } from "./plan.js";
import { stroll } from "./stroll.js";
import { voice } from "./voice.js";

/** Phones get a model with a third of the triangles and a quarter of the picture. */
export const modelFor = (phone) => `/durub-al-fajr/assets/models/walker${phone ? "-mobile" : ""}.glb`;
const SEEN = 120; // metres
const HANDFUL = 20; // seeds in one throw
const SEEDS = HANDFUL * 3; // on the ground at the same time
const SEED = 0.018;
const ROOM = 0.55; // metres from his middle that the visitor cannot enter
const ease = (v) => v * v * (3 - 2 * v);

/** How loud his step is from so many metres away; 0.74 is the visitor's own (game.js). */
export const loudness = (metres) => (metres > 32 ? 0 : 0.7 / (1 + (metres / 4.5) ** 2));

/** The seeds: tiny pyramids. Written anew only while some of them fall or are eaten. */
function seeds(uniforms) {
  const faces = Array.from({ length: SEEDS }, (_, k) => [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4].map((i) => i + k * 5)).flat();
  const drawn = moving(SEEDS * 5, faces, lit(uniforms));
  const all = Array.from({ length: SEEDS }, () => ({ age: Infinity, life: 0 }));
  let next = 0;
  for (let i = 0; i < SEEDS * 5; i++) {
    drawn.normal.set(i % 5 === 4 ? [0, 1, 0] : [[-0.6, 0.8, 0], [0, 0.8, 0.6], [0.6, 0.8, 0], [0, 0.8, -0.6]][i % 5], i * 3);
    drawn.tint.set([[0.72, 0.52, 0.22], [0.62, 0.4, 0.15], [0.8, 0.66, 0.36]][Math.floor(i / 5) % 3], i * 3);
  }
  drawn.mesh.visible = false;
  return {
    mesh: drawn.mesh,
    all,
    /** hand: where they leave it. man: x, z, yaw. */
    scatter(hand, man) {
      for (let i = 0; i < HANDFUL; i++) {
        // They fan out as they fly: wider the further they go.
        const far = 1.3 + 1.3 * Math.random();
        const side = -0.1 + (Math.random() + Math.random() - 1) * 0.55 * far;
        const [sin, cos] = [Math.sin(man.yaw), Math.cos(man.yaw)];
        const [x, z] = [man.x + sin * far + cos * side, man.z + cos * far - sin * side];
        Object.assign(all[next], { from: [hand.x, hand.y, hand.z], to: [x, groundHeight(x, z) + 0.004, z], age: -0.14 * Math.random(), fall: 0.5 + 0.1 * far + 0.08 * Math.random(), life: 22 + 6 * Math.random(), x, z, lies: false, taken: false });
        next = (next + 1) % SEEDS;
      }
    },
    update(dt) {
      let busy = false;
      let left = false;
      all.forEach((seed, k) => {
        if (seed.age === Infinity) return;
        const was = seed.age;
        seed.age += dt;
        if (seed.age > seed.life || seed.eaten) Object.assign(seed, { age: Infinity, lies: false, eaten: false });
        else left = true;
        if (was > seed.fall && seed.age < Infinity) return void (seed.lies = true);
        busy = true;
        const t = Math.max(0, Math.min(1, seed.age / seed.fall));
        const size = seed.age < 0 || seed.age === Infinity ? 0 : SEED;
        const at = seed.from.map((v, i) => v + (seed.to[i] - v) * (i === 1 ? t * t : t));
        at[1] += 0.9 * t * (1 - t); // up from the hand first, then down
        [[-1, 0, 0], [0, 0, 1], [1, 0, 0], [0, 0, -1], [0, 1.2, 0]].forEach((p, i) => drawn.position.set(p.map((v, j) => at[j] + v * size), (k * 5 + i) * 3));
      });
      drawn.mesh.visible = left;
      if (busy) for (const name of ["position", "normal", "tint"]) drawn.geometry.attributes[name].needsUpdate = true;
    },
  };
}

/** The spot under him: darkest at his feet. */
function underfoot() {
  const drawn = moving(4, [0, 1, 2, 0, 2, 3], shade());
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], k) => {
    drawn.position.set([a * 0.5, 0.03, b * 0.5], k * 3);
    drawn.tint.set([a, b, 0.5], k * 3);
  });
  drawn.mesh.renderOrder = 11;
  return drawn.mesh;
}

/** flock: the pigeons (flock.js), which come to what he throws. */
export function addWalker(flock, { phone = IS_MOBILE_GLTF, loader = new GLTFLoader(), speech = voice() } = {}) {
  const life = stroll();
  const { man } = life;
  const hand = new Vector3();
  let body = null;
  let grain = null;
  let spot = null;
  let frame = 0;
  let asked = false;

  async function load(view) {
    const template = await loader.loadTemplate(modelFor(phone));
    const made = instantiateGLB(template, {
      material: view.standard,
      createMaterial(picture) {
        const material = view.createTexturedAvatarMat(picture);
        material.side = 0;
        return material;
      },
      roughByte: 217,
      metalByte: 8,
    });
    for (const mesh of made.meshes) mesh.castShadow = !phone;
    // Its shader is made ready beforehand, so that the walk does not stutter when he appears.
    await prepare(view, made.root);
    grain = seeds(view.uniforms);
    spot = underfoot();
    view.scene.add(made.root, grain.mesh, spot);
    body = made;
    pose();
  }

  async function prepare({ r, sceneTarget, camera, scene }, root) {
    if (!r?.compileAsync) return;
    const target = r.getRenderTarget();
    try {
      r.setRenderTarget(sceneTarget); // the same settings as when it is drawn
      const ready = r.compileAsync(root, camera, scene);
      r.setRenderTarget(target);
      await ready;
    } catch {
      r.setRenderTarget(target); // it is then made when he is first drawn
    }
  }

  function pose() {
    evaluateAnimationPose(body, "Idle", man.calm);
    if (man.walk > 0.01) evaluateAnimationPose(body, "Walk", man.step, man.walk);
    if (man.feed > 0) evaluateAnimationPose(body, "Feed", man.hand, ease(man.feed));
  }

  return {
    life,
    get body() {
      return body;
    },
    get seeds() {
      return grain;
    },
    /** alone: the visitor flies as a pigeon and is in nobody's way. */
    update(dt, visitor, view, alone = false, audio = null) {
      if (!asked) {
        asked = true;
        load(view).catch((error) => console.error("[aqsa] the man with the pigeons could not be loaded", error));
      }
      if (!body) return; // nothing happens around a man who cannot be seen
      const thrown = life.update(dt, alone ? null : visitor);
      flock.attend(man, life.feeding(), grain.all);
      // The visitor came too close and they flew off, or none ever came: he does not go on alone.
      if (man.doing === "feed" && (flock.fled() || (man.time > 3 && !flock.lives(life.feeding().spot)))) {
        if (flock.fled()) speech.birdsFled();
        life.giveUp();
      }
      // One walks around him, not through him. He himself keeps to open paving.
      const [dx, dz] = [visitor.x - man.x, visitor.z - man.z];
      const apart = Math.hypot(dx, dz);
      if (!alone && apart < ROOM && apart > 0.001 && Math.abs(visitor.y - man.y) < 1.6) {
        visitor.x = man.x + (dx / apart) * ROOM;
        visitor.z = man.z + (dz / apart) * ROOM;
      }
      const awaited = life.awaited();
      if (awaited !== null) flock.call(awaited, visitor);

      // The same recorded steps on stone as the visitor's, from where he is.
      const volume = man.footfall && audio?.ctx && !audio.paused ? man.footfall * loudness(Math.hypot(man.x - visitor.x, man.y - visitor.y, man.z - visitor.z)) : 0;
      if (volume) stoneStep(audio, audio.ctx.currentTime + 0.006, volume, audio.panTo(man.x, man.z));
      speech.update(dt, man, alone ? null : visitor, visitor, audio);

      const eye = view.camera.position;
      const far = Math.hypot(man.x - eye.x, man.y - eye.y, man.z - eye.z);
      body.root.visible = far < SEEN;
      spot.visible = body.root.visible && !view.uniforms.uQuality?.value;
      body.root.position.set(man.x, man.y, man.z);
      body.root.rotation.y = man.yaw;
      spot.position.set(man.x, man.y, man.z);
      // From afar every second or third picture of the movement is enough.
      frame++;
      if (thrown || (far < SEEN && frame % (far < 30 ? 1 : far < 60 ? 2 : 3) === 0)) pose();
      if (thrown) flock.thrown();
      if (thrown && far < 60) {
        body.root.updateMatrixWorld(true);
        // From the fingers, a little beyond the wrist.
        hand.set(-0.02, -0.13, 0.03).applyMatrix4(body.bonesByName["Hand.R"].matrixWorld);
        grain.scatter(hand, man);
      }
      grain.update(dt);
    },
  };
}
