// Puts the pigeons into the scene: moves them every frame and draws those that can be seen.
import { flocks, BIRDS, FLOCKS } from "./flock.js";
import { pigeons } from "./pigeon.js";
import { groundHeight } from "./plan.js";

const SEEN = 110; // metres; a pigeon further away is smaller than a dot

export function addBirds() {
  const flock = flocks();
  let drawn = null;
  return {
    flock,
    /** view: the engine's renderer. self: the pigeon the visitor has become, if any. */
    update(dt, visitor, view, self = null) {
      if (!drawn) {
        drawn = pigeons(FLOCKS * BIRDS + 1, view.uniforms);
        view.scene.add(...drawn.meshes);
      }
      flock.update(Math.min(dt, 0.1), visitor, !self);
      const eye = view.camera.position;
      drawn.begin();
      if (self) drawn.draw({ ...self, ground: groundHeight(self.x, self.z) });
      for (const bird of flock.birds) {
        if (Math.hypot(bird.x - eye.x, bird.y - eye.y, bird.z - eye.z) < SEEN) drawn.draw({ ...bird, ground: groundHeight(bird.x, bird.z) });
      }
      drawn.end();
    },
  };
}
