// The Dome of the Rock and al-Aqsa scene. Loaded only when the scene is opened.
import { buildDomeOfTheChain } from "./aqsa/dome-of-the-chain.js";
import { buildDomeOfTheRock } from "./aqsa/dome-of-the-rock.js";
import { buildCourtyard } from "./aqsa/courtyard.js";
import { buildQibliMosque } from "./aqsa/qibli-mosque.js";
import { buildGates } from "./aqsa/gates.js";
import { buildMinarets } from "./aqsa/minarets.js";
import { buildTrees } from "./aqsa/trees.js";
import { buildSurroundings } from "./aqsa/surroundings.js";
import { materials } from "./aqsa/materials.js";
import { compoundBuilder } from "./aqsa/shapes.js";

export { groundHeight } from "./aqsa/plan.js";
export { nearestDoors } from "./aqsa/doors.js";
export { addBirds } from "./aqsa/birds.js";
export { sceneSounds } from "./aqsa/sounds.js";
export { indoorsAt, surfaceAt } from "./aqsa/surfaces.js";

export function buildAqsa({ Builder, material, kinds, tree, door }) {
  const scene = new (compoundBuilder(Builder))();
  scene.door = door;
  const m = materials(material, kinds);
  buildCourtyard(scene, m);
  scene.near("always:rock", () => {
    buildDomeOfTheRock(scene, m);
    buildDomeOfTheChain(scene, m);
  });
  scene.near("always:qibli", () => buildQibliMosque(scene, m));
  buildMinarets(scene, m);
  buildGates(scene, m);
  buildTrees(scene, m, tree);
  buildSurroundings(scene, m);
  return scene;
}
