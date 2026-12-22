// The Dome of the Rock and al-Aqsa scene. Loaded only when the scene is opened.
import { buildDomeOfTheChain } from "./aqsa/dome-of-the-chain.js";
import { buildDomeOfTheRock } from "./aqsa/dome-of-the-rock.js";
import { buildCourtyard } from "./aqsa/courtyard.js";
import { buildQibliMosque } from "./aqsa/qibli-mosque.js";
import { materials } from "./aqsa/materials.js";
import { compoundBuilder } from "./aqsa/shapes.js";

export { groundHeight } from "./aqsa/plan.js";

export function buildAqsa({ Builder, material, kinds }) {
  const scene = new (compoundBuilder(Builder))();
  const m = materials(material, kinds);
  buildCourtyard(scene, m);
  buildDomeOfTheRock(scene, m);
  buildDomeOfTheChain(scene, m);
  buildQibliMosque(scene, m);
  return scene;
}
