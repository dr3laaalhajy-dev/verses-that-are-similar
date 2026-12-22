// The Dome of the Rock and al-Aqsa scene. Loaded only when the scene is opened.
import { buildCourtyard } from "./aqsa/courtyard.js";
import { materials } from "./aqsa/materials.js";
import { compoundBuilder } from "./aqsa/shapes.js";

export { groundHeight } from "./aqsa/plan.js";

export function buildAqsa({ Builder, material, kinds }) {
  const scene = new (compoundBuilder(Builder))();
  const m = materials(material, kinds);
  buildCourtyard(scene, m);
  return scene;
}
