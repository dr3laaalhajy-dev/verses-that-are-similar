// The Dome of the Rock and al-Aqsa scene. For now only the stone ground of the compound: the
// platform, buildings, walls and trees are added in the next stages.
// Pieces this large have no chunk of their own: the engine keeps them loaded at every distance,
// as it does with the city's ground, so the floor never disappears on a phone.
const TILE_X = 80;
const TILE_Z = 104;
const HALF_WIDTH = 160;
const HALF_LENGTH = 260;

export function buildAqsa({ Builder, material, kinds }) {
  const scene = new Builder();
  const stone = material(5, 0xd9cdb4, 2.58, 0.8, 0, kinds.paving);
  for (let x = -HALF_WIDTH + TILE_X / 2; x < HALF_WIDTH; x += TILE_X) {
    for (let z = -HALF_LENGTH + TILE_Z / 2; z < HALF_LENGTH; z += TILE_Z) {
      scene.box(x, -0.1, z, TILE_X, 0.2, TILE_Z, stone);
    }
  }
  return scene;
}
