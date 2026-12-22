// The four minarets.
//
// From sources: heights and plans from Al Jazeera's encyclopedia ("The minarets of al-Aqsa", after the
// Atlas of the Landmarks of al-Aqsa): Ghawanima 38.5 m, Bab al-Silsila 35 m, Bab al-Asbat 28.5 m,
// Fakhriyya 23.5 m. English Wikipedia has the same 38.5 and 35 m; Madain Project gives 23 m for the
// Fakhriyya. Three are square; Bab al-Asbat is the only cylindrical one. The Silsila and
// Fakhriyya stand where OpenStreetMap marks them.
//
// ESTIMATED: the exact place of the Ghawanima (north-west corner) and Asbat (northern wall, between
// the gates of al-Asbat and Hitta), the width of the shafts, and the height of each stage.
import { terrain } from "./plan.js";
import { archPanel, column, facing, panel, turned } from "./shapes.js";
import { finial } from "./dome-of-the-rock.js";

export const MINARETS = [
  { id: "ghawanima", at: [-145.5, 217.5], height: 38.5, bearing: 173 },
  { id: "silsila", at: [-104.4, -68], height: 35, bearing: 80 },
  { id: "asbat", at: [85, 242.8], height: 28.5, bearing: 174 },
  { id: "fakhriyya", at: [-57.4, -233.7], height: 23.5, bearing: 350 },
];

/** Four faces of a square stage, with tall blind arches and a cornice. */
function stage(s, m, half, from, to, arches, material = m.honey) {
  const height = to - from;
  for (let k = 0; k < 4; k++) {
    s.at(0, 0, 0, (k * Math.PI) / 2, () => {
      panel(s, -half, half, from, to, half, material);
      for (let i = 0; i < arches; i++) {
        const w = (half * 2) / arches;
        const x = -half + w * (i + 0.5);
        const r = w * 0.27;
        archPanel(s, x, r, from + height * 0.22, to - height * 0.2 - r, r, half + 0.03, m.light, { segments: 8 });
        archPanel(s, x, r * 0.62, from + height * 0.3, to - height * 0.22 - r, r * 0.62, half + 0.05, m.glass, { segments: 8 });
      }
    });
  }
  s.box(0, to, 0, half * 2 + 0.35, 0.28, half * 2 + 0.35, m.light);
}

/** The gallery of the muezzin: stepped corbels, a floor, a parapet, and posts under a canopy. */
function gallery(s, m, half, y, { sides = 4, canopy = null } = {}) {
  const spread = 0.95;
  if (sides === 4) {
    for (let i = 0; i < 4; i++) {
      const w = (half + ((i + 1) / 4) * spread) * 2;
      s.box(0, y - 1.05 + i * 0.28, 0, w, 0.28, w, i % 2 ? m.light : m.honey);
    }
    const w = half + spread;
    for (let k = 0; k < 4; k++) s.at(0, 0, 0, (k * Math.PI) / 2, () => s.box(0, y + 0.55, w - 0.08, w * 2, 1, 0.14, m.light));
    if (canopy) {
      for (const x of [-1, 1]) for (const z of [-1, 1]) column(s, x * (w - 0.18), z * (w - 0.18), y + 1, 2, 0.1, m.marble, m.light, 6);
      s.box(0, y + 3.1, 0, w * 2 + 0.7, 0.16, w * 2 + 0.7, canopy);
    }
  } else {
    turned(s, 0, 0, 0, [[y - 1.1, half], [y - 0.8, half + 0.25], [y - 0.75, half + 0.4], [y - 0.4, half + 0.65], [y - 0.35, half + 0.8], [y, half + spread], [y + 1, half + spread], [y + 1, half + spread - 0.14], [y + 0.05, half + spread - 0.14], [y + 0.05, 0.1]], m.light, 24);
  }
}

/** A bulbous dome on its drum, up to the full height. */
function cap(s, material, m, radius, from, to) {
  const h = to - from;
  turned(s, 0, from, 0, [[0, radius * 0.92], [h * 0.12, radius * 1.04], [h * 0.26, radius * 1.02], [h * 0.42, radius * 0.8], [h * 0.55, radius * 0.45], [h * 0.66, radius * 0.12]], material, 16, true);
  finial(s, m.gilt, from + h * 0.64, to);
}

const BUILD = {
  ghawanima(s, m, H) {
    stage(s, m, 3, -0.5, 7, 2);
    stage(s, m, 2.75, 7, 13, 2);
    stage(s, m, 2.35, 13, 19.5, 2);
    stage(s, m, 2.35, 19.5, 25.6, 1);
    gallery(s, m, 2.35, 26.8, { canopy: m.timber });
    turned(s, 0, 0, 0, [[26.8, 1.75], [32.4, 1.75], [32.5, 2], [32.8, 2], [32.8, 1.4]], m.honey, 8);
    turned(s, 0, 0, 0, [[32.8, 1.4], [34.6, 1.4], [34.7, 1.55], [34.9, 1.55]], m.light, 16);
    cap(s, m.lead, m, 1.45, 34.9, H);
    return 3;
  },
  silsila(s, m, H) {
    stage(s, m, 2.7, -0.5, 9.5, 1);
    stage(s, m, 2.45, 9.5, 16, 2);
    stage(s, m, 2.45, 16, 22.4, 1);
    gallery(s, m, 2.45, 23.6, { canopy: m.lead });
    turned(s, 0, 0, 0, [[23.6, 1.7], [28.6, 1.7], [28.7, 1.95], [29, 1.95], [29, 1.45]], m.honey, 8);
    turned(s, 0, 0, 0, [[29, 1.45], [30.7, 1.45], [30.8, 1.6], [31, 1.6]], m.light, 16);
    cap(s, m.lead, m, 1.5, 31, H);
    return 2.7;
  },
  asbat(s, m, H) {
    stage(s, m, 2.4, -0.5, 7, 1);
    // From the square base to the round shaft.
    turned(s, 0, 0, 0, [[7, 2.35], [8.6, 1.75]], m.light, 8);
    turned(s, 0, 0, 0, [[8.6, 1.75], [14, 1.68]], m.honey, 20);
    turned(s, 0, 0, 0, [[14, 1.68], [14.05, 1.86], [14.3, 1.86], [14.35, 1.66]], m.light, 20);
    turned(s, 0, 0, 0, [[14.35, 1.66], [18.8, 1.6]], m.honey, 20);
    gallery(s, m, 1.6, 19.8, { sides: 20 });
    turned(s, 0, 0, 0, [[19.8, 1.2], [24.2, 1.12], [24.3, 1.35], [24.6, 1.35]], m.honey, 16);
    for (let k = 0; k < 8; k++) {
      s.at(0, 0, 0, (k * Math.PI) / 4, () => s.rotate(0, 23.2, 1.12, Math.PI / 2, 0, 0, () => s.cyl(0, 0, 0, 0.2, 0.08, m.glass, 10)));
    }
    cap(s, m.lead, m, 1.25, 24.6, H);
    return 2.4;
  },
  fakhriyya(s, m, H) {
    stage(s, m, 2.1, -0.5, 7.6, 0);
    stage(s, m, 1.9, 7.6, 12, 1);
    stage(s, m, 1.9, 12, 15.4, 2);
    gallery(s, m, 1.9, 16.5);
    stage(s, m, 1.25, 16.5, 20, 1);
    turned(s, 0, 0, 0, [[20, 1.2], [20.5, 1.2]], m.light, 16);
    cap(s, m.lead, m, 1.25, 20.5, H);
    return 2.1;
  },
};

export function buildMinarets(s, m) {
  for (const { id, at, height, bearing } of MINARETS) {
    s.at(at[0], terrain(at[0], -at[1]), -at[1], facing(bearing), () => {
      const half = BUILD[id](s, m, height);
      s.rect(0, 0, half * 2, half * 2, -1, 9);
    });
  }
}
