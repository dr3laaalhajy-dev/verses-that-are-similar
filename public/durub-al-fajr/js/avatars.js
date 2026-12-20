import {
  Group,
  Mesh,
  BufferGeometry,
  BufferAttribute,
  Float32BufferAttribute,
  Vector3,
  Euler,
  ii as Quaternion,
  MeshBasicMaterial,
  DoubleSide
} from "./three.js";
import { GLTFLoader, instantiateGLB, evaluateAnimationPose } from "./gltf-loader.js";

const QURAN_STAND_PATH = "/durub-al-fajr/assets/models/quran_stand.glb";
const QURAN_BOOK_PATH = "/durub-al-fajr/assets/models/quran_book.glb";

const MODEL_PATHS = {
  sheikh: "/durub-al-fajr/assets/models/sheikh.glb",
  sheikh2: "/durub-al-fajr/assets/models/sheikh2.glb",
  student_adult: "/durub-al-fajr/assets/models/student.glb",
  student_adult2: "/durub-al-fajr/assets/models/student3.glb",
  student_boy: "/durub-al-fajr/assets/models/student2.glb",
  child3: "/durub-al-fajr/assets/models/child3.glb",
  child_small: "/durub-al-fajr/assets/models/child_small.glb"
};

const STUDENT_PERSONAS = {
  // Halaqah 1 (seed 11 -> sheikh.glb + 12, 13, 14 — all unique!)
  12: { modelKey: "student_adult2", scale: 1.60, variant: { tileU: 0.0, tileV: 0.0, clothRgb: [1, 1, 1], headRgb: [1, 1, 1], headStyle: 0 } }, // Adult w/ brown beard, baked Red Shemagh & Slate-Blue thobe
  13: { modelKey: "student_boy",    scale: 1.34, variant: { tileU: 0.0, tileV: 0.0, clothRgb: [0.98, 0.98, 0.99], headRgb: [1, 1, 1], headStyle: 0 } }, // Youth w/ White/Blue embroidered taqiyah & Crisp White thobe
  14: { modelKey: "student_adult",  scale: 1.58, variant: { tileU: 0.0, tileV: 0.5, clothRgb: [0.92, 0.85, 0.74], headRgb: [0.99, 0.99, 0.98], headStyle: 0 } }, // Adult w/ black beard, Sand-Beige thobe, White ghutra
  // Halaqah 2 (seed 29 -> sheikh2.glb + 30, 31 — all unique, zero duplicates across circles!)
  30: { modelKey: "child3",         scale: 1.32, variant: { tileU: 0.0, tileV: 0.0, clothRgb: [1, 1, 1], headRgb: [1, 1, 1], headStyle: 0 } }, // Youth w/ White/Green taqiyah & Emerald-Green thobe
  31: { modelKey: "child_small",    scale: 1.40, variant: { tileU: 0.0, tileV: 0.0, clothRgb: [1, 1, 1], headRgb: [1, 1, 1], headStyle: 0 } }, // Small child w/ Red embroidered taqiyah & Gold-Beige thobe (rig root is 0.82, so ~1.15 m tall)
  // Player avatar (seed 7)
  7:  { modelKey: "student_adult",  scale: 1.60, variant: { tileU: 0.0, tileV: 0.0, clothRgb: [0.89, 0.94, 0.87], headRgb: [0.99, 0.99, 0.98], headStyle: 0 } }  // Player, Sage-Cream thobe, White ghutra
};

const THOBE_PALETTE = [0xf7f4ec, 0xeee8d9, 0xe6edf3, 0xeae1cc, 0xe3e9ef, 0xf2eee3];
const SKIN_PALETTE = [0xd6a682, 0xc7926f, 0xdfb18d, 0xbe8764, 0xd09e7a];
const HAIR_PALETTE = [0x1c1512, 0x2a1f19, 0x15110f, 0x36271e];

const gltfLoader = new GLTFLoader();
let preloadPromise = null;

const IS_MOBILE_AVATAR =
  typeof window !== "undefined" &&
  Boolean(
    window.matchMedia?.("(pointer: coarse)")?.matches ||
    "ontouchstart" in window ||
    (navigator.maxTouchPoints || 0) > 0 ||
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
  );

const _tmpQ = new Quaternion();
const _deltaQ = new Quaternion();
const _invParentQ = new Quaternion();
const _parentWorldQ = new Quaternion();
const _boneWorldQ = new Quaternion();
const _invRootQ = new Quaternion();
const _tmpE = new Euler();
const _axis = new Vector3();
const _vAnkle = new Vector3();

function hexToRgbBytes(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function buildPartGeometry(boxes, materialParams = {}) {
  const { texId = 13, rough = 0.85, metal = 0.04 } = materialParams;
  const pos = [];
  const norm = [];
  const uv = [];
  const tint = [];
  const surf = [];
  const flex = [];
  const idx = [];
  let vc = 0;

  const rByte = Math.round(rough * 255);
  const mByte = Math.round(metal * 255);
  const rx = new Euler();
  const qx = new Quaternion();
  const v = new Vector3();
  const n = new Vector3();

  for (const part of boxes) {
    if (part.type === "cyl") {
      const {
        cx = 0, cy = 0, cz = 0,
        rTop = 0.1, rBot = 0.1, h = 0.2,
        segs = 14, color = 0xf8f6f0, tiltX = 0, tiltZ = 0
      } = part;
      const rgb = hexToRgbBytes(color);
      rx.set(tiltX, 0, tiltZ, "XYZ");
      qx.setFromEuler(rx);

      const topStart = vc;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        for (let row = 0; row <= 1; row++) {
          const r = row === 0 ? rBot : rTop;
          const y = row === 0 ? -h * 0.5 : h * 0.5;
          v.set(ca * r, y, sa * r).applyQuaternion(qx);
          n.set(ca, 0, sa).applyQuaternion(qx).normalize();
          pos.push(cx + v.x, cy + v.y, cz + v.z);
          norm.push(n.x, n.y, n.z);
          uv.push(i / segs, row);
          tint.push(rgb[0], rgb[1], rgb[2]);
          surf.push(texId, rByte, mByte, 0);
          flex.push(0);
          vc++;
        }
      }
      for (let i = 0; i < segs; i++) {
        const b0 = topStart + i * 2;
        const t0 = b0 + 1;
        const b1 = b0 + 2;
        const t1 = b0 + 3;
        idx.push(b0, b1, t0, t0, b1, t1);
      }

      for (const isTop of [false, true]) {
        const y = isTop ? h * 0.5 : -h * 0.5;
        const r = isTop ? rTop : rBot;
        const cIdx = vc;
        v.set(0, y, 0).applyQuaternion(qx);
        n.set(0, isTop ? 1 : -1, 0).applyQuaternion(qx);
        pos.push(cx + v.x, cy + v.y, cz + v.z);
        norm.push(n.x, n.y, n.z);
        uv.push(0.5, 0.5);
        tint.push(rgb[0], rgb[1], rgb[2]);
        surf.push(texId, rByte, mByte, 0);
        flex.push(0);
        vc++;

        const ringStart = vc;
        for (let i = 0; i <= segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          v.set(Math.cos(a) * r, y, Math.sin(a) * r).applyQuaternion(qx);
          pos.push(cx + v.x, cy + v.y, cz + v.z);
          norm.push(n.x, n.y, n.z);
          uv.push(0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a));
          tint.push(rgb[0], rgb[1], rgb[2]);
          surf.push(texId, rByte, mByte, 0);
          flex.push(0);
          vc++;
        }
        for (let i = 0; i < segs; i++) {
          if (isTop) idx.push(cIdx, ringStart + i + 1, ringStart + i);
          else idx.push(cIdx, ringStart + i, ringStart + i + 1);
        }
      }
    } else if (part.type === "box") {
      const { cx = 0, cy = 0, cz = 0, w = 0.1, h = 0.1, d = 0.1, color = 0xf8f6f0, tiltX = 0, tiltZ = 0 } = part;
      const rgb = hexToRgbBytes(color);
      rx.set(tiltX, 0, tiltZ, "XYZ");
      qx.setFromEuler(rx);
      const hw = w * 0.5, hh = h * 0.5, hd = d * 0.5;
      const faces = [
        [[0, 0, 1], [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]]],
        [[0, 0, -1], [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]]],
        [[1, 0, 0], [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]]],
        [[-1, 0, 0], [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]]],
        [[0, 1, 0], [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]]],
        [[0, -1, 0], [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]]]
      ];
      for (const [fn, pts] of faces) {
        const base = vc;
        n.set(fn[0], fn[1], fn[2]).applyQuaternion(qx).normalize();
        const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
        for (let k = 0; k < 4; k++) {
          v.set(pts[k][0], pts[k][1], pts[k][2]).applyQuaternion(qx);
          pos.push(cx + v.x, cy + v.y, cz + v.z);
          norm.push(n.x, n.y, n.z);
          uv.push(uvs[k][0], uvs[k][1]);
          tint.push(rgb[0], rgb[1], rgb[2]);
          surf.push(texId, rByte, mByte, 0);
          flex.push(0);
          vc++;
        }
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new Float32BufferAttribute(norm, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geo.setAttribute("flex", new Float32BufferAttribute(flex, 1));
  geo.setAttribute("tint", new BufferAttribute(new Uint8Array(tint), 3, true));
  geo.setAttribute("surface", new BufferAttribute(new Uint8Array(surf), 4, false));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

function createHeadwearGeometry(headwear, role, bishtColor) {
  // Snugly fitted in Head-bone local space (crown top ~ 0.592, center (0.002, 0.43, 0.082))
  const parts = [];
  if (headwear === "turban" || role === "sheikh") {
    const capColor = 0xfaf7ef;
    parts.push(
      { type: "cyl", cx: 0.002, cy: 0.435, cz: 0.075, rTop: 0.305, rBot: 0.322, h: 0.20, segs: 16, color: 0xf4efe2, tiltX: -0.05 },
      { type: "cyl", cx: 0.002, cy: 0.505, cz: 0.075, rTop: 0.29, rBot: 0.34, h: 0.16, segs: 16, color: capColor, tiltX: -0.03 },
      { type: "cyl", cx: 0.002, cy: 0.585, cz: 0.07, rTop: 0.19, rBot: 0.29, h: 0.095, segs: 14, color: capColor },
      { type: "cyl", cx: 0.002, cy: 0.47, cz: 0.078, rTop: 0.346, rBot: 0.342, h: 0.055, segs: 16, color: 0xd4ad52, tiltX: 0.04 }
    );
  } else if (headwear === "ghutra") {
    parts.push(
      { type: "cyl", cx: 0.002, cy: 0.49, cz: 0.072, rTop: 0.275, rBot: 0.318, h: 0.18, segs: 14, color: 0xf8f6f0, tiltX: -0.04 },
      { type: "cyl", cx: 0.002, cy: 0.515, cz: 0.072, rTop: 0.33, rBot: 0.33, h: 0.055, segs: 16, color: 0x161412, tiltX: -0.04 },
      { type: "box", cx: 0.002, cy: 0.23, cz: -0.195, w: 0.55, h: 0.54, d: 0.085, color: 0xf6f3ea, tiltX: 0.11 },
      { type: "box", cx: -0.27, cy: 0.29, cz: 0.015, w: 0.075, h: 0.42, d: 0.33, color: 0xf3efe4, tiltZ: 0.07 },
      { type: "box", cx: 0.27, cy: 0.29, cz: 0.015, w: 0.075, h: 0.42, d: 0.33, color: 0xf3efe4, tiltZ: -0.07 }
    );
  } else {
    parts.push(
      { type: "cyl", cx: 0.002, cy: 0.49, cz: 0.078, rTop: 0.295, rBot: 0.322, h: 0.16, segs: 16, color: 0xf8f6f0, tiltX: -0.04 },
      { type: "cyl", cx: 0.002, cy: 0.575, cz: 0.075, rTop: 0.18, rBot: 0.295, h: 0.07, segs: 14, color: 0xfbfaf5, tiltX: -0.03 }
    );
  }

  if (role === "sheikh" && typeof bishtColor === "number") {
    parts.push({ type: "box", cx: -0.24, cy: 0.30, cz: -0.05, w: 0.065, h: 0.36, d: 0.15, color: 0xf3efe2, tiltZ: 0.08 });
  }
  return buildPartGeometry(parts, { rough: 0.88, metal: 0.03 });
}

function createBishtCollarGeometry(bishtColor = 0x3b2618) {
  return buildPartGeometry([
    { type: "box", cx: 0.0, cy: 0.62, cz: 0.14, w: 0.30, h: 0.44, d: 0.22, color: 0xf8f6f0 },
    { type: "box", cx: 0.16, cy: 0.55, cz: 0.19, w: 0.065, h: 0.60, d: 0.11, color: 0xd8b25c },
    { type: "box", cx: -0.16, cy: 0.55, cz: 0.19, w: 0.065, h: 0.60, d: 0.11, color: 0xd8b25c },
    { type: "box", cx: 0.0, cy: 0.86, cz: -0.03, w: 0.52, h: 0.11, d: 0.40, color: bishtColor }
  ], { rough: 0.72, metal: 0.18 });
}

function pickVariantConfig(options = {}) {
  const role = options.role || "student";
  const seed = Math.abs(Math.floor(options.seed || 1));
  const headwear = options.headwear || (role === "sheikh" ? "turban" : seed % 3 === 1 ? "ghutra" : "taqiyah");

  if (role === "sheikh") {
    return {
      role,
      headwear,
      bishtColor: options.bishtColor ?? 0x3b2618,
      modelKey: seed === 29 ? "sheikh2" : "sheikh",
      scale: 1.72,
      variant: { tileU: 0, tileV: 0, clothRgb: [1, 1, 1], headRgb: [1, 1, 1], headStyle: 0 },
      skipMaterials: [],
      materialColors: {}
    };
  }

  const preset = STUDENT_PERSONAS[seed];
  if (preset) {
    return {
      role,
      headwear,
      modelKey: preset.modelKey,
      scale: preset.scale,
      variant: preset.variant,
      skipMaterials: [],
      materialColors: {}
    };
  }

  const isBoy = seed % 2 === 1;
  const adultKey = seed % 4 === 2 ? "student_adult2" : "student_adult";
  const boyKeys = ["student_boy", "child3", "child_small"];
  const boyKey = boyKeys[seed % boyKeys.length];
  const tileIdx = seed % 4;
  const tileU = (tileIdx % 2) * 0.25;
  const tileV = tileIdx >= 2 ? 0.5 : 0.0;
  const cloths = [[0.99,0.98,0.95],[0.82,0.89,0.95],[0.93,0.86,0.75],[0.89,0.93,0.87],[0.87,0.89,0.92]];
  const keepOwnTex = isBoy ? boyKey !== "student_boy" : adultKey === "student_adult2";
  return {
    role,
    headwear,
    modelKey: isBoy ? boyKey : adultKey,
    scale: boyKey === "child_small" && isBoy ? 1.40 : (isBoy ? 1.33 : 1.60),
    variant: {
      tileU,
      tileV,
      clothRgb: keepOwnTex ? [1, 1, 1] : cloths[seed % cloths.length],
      headRgb: keepOwnTex ? [1, 1, 1] : [0.99, 0.98, 0.96],
      headStyle: !isBoy && adultKey === "student_adult" && seed % 3 === 0 ? 1 : 0
    },
    skipMaterials: [],
    materialColors: {}
  };
}

const SITTING_UV_SETS = {
  sheikh: {
    thobe: { u: 0.2834, v: 0.2838, reg: 0 },
    bisht: { u: 0.3038, v: 0.7629, reg: 0 },
    skin:  { u: 0.4792, v: 0.1600, reg: 0 },
    sandal:{ u: 0.4223, v: 0.5817, reg: 0 }
  },
  adult: {
    thobe: { u: 0.1134, v: 0.7914, reg: 2 },
    skin:  { u: 0.4749, v: 0.9655, reg: 0 },
    sandal:{ u: 0.3330, v: 0.6039, reg: 0 }
  },
  boy: {
    thobe: { u: 0.2811, v: 0.2426, reg: 2 },
    skin:  { u: 0.1952, v: 0.5515, reg: 0 },
    sandal:{ u: 0.2673, v: 0.5489, reg: 0 }
  }
};

function createCrossLeggedSittingGeometry(config, isBoyRig) {
  const isSheikh = config.role === "sheikh";
  const uvSet = isSheikh ? SITTING_UV_SETS.sheikh : (isBoyRig ? SITTING_UV_SETS.boy : SITTING_UV_SETS.adult);
  const rByte = Math.round(0.86 * 255);
  const mByte = Math.round(0.04 * 255);

  const pos = [];
  const norm = [];
  const uv = [];
  const tint = [];
  const surf = [];
  const flex = [];
  const idx = [];
  let vc = 0;

  const p0 = new Vector3();
  const p1 = new Vector3();
  const dir = new Vector3();
  const up = new Vector3(0, 1, 0);
  const sideA = new Vector3();
  const sideB = new Vector3();
  const tmpP = new Vector3();
  const tmpN = new Vector3();

  function pushVert(px, py, pz, nx, ny, nz, uVal, vVal, reg, shade = 1.0) {
    pos.push(px, py, pz);
    norm.push(nx, ny, nz);
    uv.push(uVal, vVal);
    const tb = Math.max(0, Math.min(255, Math.round(shade * 255)));
    tint.push(tb, tb, tb);
    surf.push(0, rByte, mByte, reg);
    flex.push(0);
    return vc++;
  }

  function addTube(ax, ay, az, bx, by, bz, rA, rB, uvSpec, { segs = 12, rings = 4, squashY = 0.88, shadeTop = 1.0, shadeBot = 0.82 } = {}) {
    p0.set(ax, ay, az);
    p1.set(bx, by, bz);
    dir.subVectors(p1, p0);
    if (dir.lengthSq() < 1e-8) return;
    dir.normalize();
    if (Math.abs(dir.y) > 0.92) sideA.set(1, 0, 0);
    else sideA.crossVectors(dir, up).normalize();
    sideB.crossVectors(sideA, dir).normalize();

    const startV = vc;
    for (let ring = 0; ring <= rings; ring++) {
      const t = ring / rings;
      const r = rA + (rB - rA) * t;
      tmpP.lerpVectors(p0, p1, t);
      for (let s = 0; s <= segs; s++) {
        const ang = (s / segs) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const rx = sideA.x * ca + sideB.x * sa;
        const ry = (sideA.y * ca + sideB.y * sa) * squashY;
        const rz = sideA.z * ca + sideB.z * sa;
        tmpN.set(rx, ry, rz).normalize();
        const shade = shadeBot + (shadeTop - shadeBot) * (0.5 + 0.5 * tmpN.y);
        pushVert(
          tmpP.x + rx * r,
          Math.max(0.002, tmpP.y + ry * r),
          tmpP.z + rz * r,
          tmpN.x, tmpN.y, tmpN.z,
          uvSpec.u, uvSpec.v, uvSpec.reg, shade
        );
      }
    }
    const stride = segs + 1;
    for (let ring = 0; ring < rings; ring++) {
      for (let s = 0; s < segs; s++) {
        const a = startV + ring * stride + s;
        const b = a + stride;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }

  function addDome(cx, cy, cz, rx, ry, rz, uvSpec, { segs = 12, rings = 7, shadeTop = 1.0, shadeBot = 0.80, spread = 0 } = {}) {
    const startV = vc;
    for (let r = 0; r <= rings; r++) {
      const phi = (r / rings) * Math.PI;
      const cp = Math.cos(phi);
      let sp = Math.sin(phi);
      // spread: keep the lower half wide so cloth settles on the carpet instead of curving up like a ball
      if (spread && cp < 0 && r < rings) sp += (1 - sp) * spread;
      for (let s = 0; s <= segs; s++) {
        const th = (s / segs) * Math.PI * 2;
        const nx = sp * Math.cos(th), ny = cp, nz = sp * Math.sin(th);
        tmpN.set(nx / (rx || 1), ny / (ry || 1), nz / (rz || 1)).normalize();
        const shade = shadeBot + (shadeTop - shadeBot) * (0.5 + 0.5 * tmpN.y);
        pushVert(
          cx + nx * rx,
          Math.max(0.002, cy + ny * ry),
          cz + nz * rz,
          tmpN.x, tmpN.y, tmpN.z,
          uvSpec.u, uvSpec.v, uvSpec.reg, shade
        );
      }
    }
    const stride = segs + 1;
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = startV + r * stride + s;
        const b = a + stride;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }

  // One continuous cloth tube per leg (hip -> knee -> shin -> hem). The torso robe flares over the hip
  // end, so there is no separate pelvis block to cut through the fabric.
  function addLeg(side, pts, cuts) {
    const segs = IS_MOBILE_AVATAR ? 8 : 12;
    const rings = IS_MOBILE_AVATAR ? 10 : 17;
    const n = pts.length - 1;
    const centers = [], radii = [], us = [];
    for (let r = 0; r <= rings; r++) {
      const u = (r / rings) * n;
      const k = Math.min(n - 1, Math.floor(u)), f = u - k;
      const a = pts[Math.max(0, k - 1)], b = pts[k], c = pts[k + 1], d = pts[Math.min(n, k + 2)];
      const cr = (q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * f + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * f * f + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * f * f * f);
      centers.push(new Vector3(side * cr(0), cr(1), cr(2)));
      radii.push(b[3] + (c[3] - b[3]) * f);
      us.push(u);
    }
    const grid = [], folds = [];
    for (let r = 0; r <= rings; r++) {
      dir.subVectors(centers[Math.min(rings, r + 1)], centers[Math.max(0, r - 1)]).normalize();
      sideA.crossVectors(dir, up).normalize();
      sideB.crossVectors(sideA, dir).normalize();
      // Creases gather around the knee (control point 2) and fade toward hip and hem.
      const gather = Math.exp(-Math.pow((us[r] - 2.1) / 0.95, 2));
      for (let s = 0; s <= segs; s++) {
        const ang = (s / segs) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const fold = Math.sin(ang * 2 + r * 2.1 + side) * (0.25 + 0.75 * gather);
        const rad = radii[r] * (1 + 0.085 * fold);
        const y = centers[r].y + (sideA.y * ca + sideB.y * sa) * rad * 0.88;
        grid.push(centers[r].x + (sideA.x * ca + sideB.x * sa) * rad, Math.max(0.002, y), centers[r].z + (sideA.z * ca + sideB.z * sa) * rad);
        folds.push(fold);
      }
    }
    const stride = segs + 1;
    const at = (v, r, s) => v.fromArray(grid, (r * stride + ((s + segs) % segs)) * 3);
    let prev = null;
    let band = 0;
    const emitRing = (r, uvSpec) => {
      const start = vc;
      for (let s = 0; s <= segs; s++) {
        at(p0, Math.min(rings, r + 1), s).sub(at(p1, Math.max(0, r - 1), s));
        at(tmpP, r, s + 1).sub(at(p1, r, s - 1));
        tmpN.crossVectors(p0, tmpP).normalize();
        at(tmpP, r, s);
        if (tmpN.dot(p1.subVectors(tmpP, centers[r])) < 0) tmpN.negate();
        const shade = 0.80 + 0.17 * (0.5 + 0.5 * tmpN.y) + 0.07 * folds[r * stride + s];
        pushVert(tmpP.x, tmpP.y, tmpP.z, tmpN.x, tmpN.y, tmpN.z, uvSpec.u, uvSpec.v, uvSpec.reg, shade);
      }
      return start;
    };
    for (let r = 0; r <= rings; r++) {
      const cur = emitRing(r, cuts[band][1]);
      if (prev !== null) {
        for (let s = 0; s < segs; s++) {
          const a = prev + s, b = cur + s;
          idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
      prev = cur;
      if (band < cuts.length - 1 && us[r] >= cuts[band][0]) {
        band++;
        prev = emitRing(r, cuts[band][1]); // hard colour edge on a clean ring
      }
    }
  }

  const k = isSheikh ? 1.10 : (isBoyRig ? 0.90 : 1.0);
  // Points: [x, y, z, radius] for hip, mid-thigh, knee, mid-shin, calf, hem. Right shin crosses in front.
  const under = [
    [0.055, 0.070, 0.010, 0.066], [0.148, 0.066, 0.080, 0.058], [0.232, 0.066, 0.146, 0.066],
    [0.140, 0.046, 0.196, 0.051], [0.020, 0.042, 0.186, 0.046], [-0.086, 0.038, 0.170, 0.040], [-0.092, 0.038, 0.170, 0.012]
  ];
  const over = [
    [0.055, 0.070, 0.010, 0.066], [0.148, 0.066, 0.080, 0.058], [0.232, 0.066, 0.146, 0.066],
    [0.146, 0.052, 0.212, 0.052], [0.026, 0.054, 0.250, 0.048], [-0.080, 0.046, 0.250, 0.041], [-0.086, 0.046, 0.250, 0.012]
  ];
  const fit = (pts) => pts.map(([x, y, z, r]) => [x * k, y, z * k, r * (isBoyRig ? 0.92 : 1)]);
  const cuts = isSheikh ? [[2.6, uvSet.bisht], [99, uvSet.thobe]] : [[99, uvSet.thobe]];
  addLeg(1, fit(under), cuts);
  addLeg(-1, fit(over), cuts);

  // Cloth resting between the thighs
  addDome(0, 0.030, 0.120 * k, 0.130 * k, 0.046, 0.092 * k, uvSet.thobe, { segs: IS_MOBILE_AVATAR ? 8 : 12, rings: IS_MOBILE_AVATAR ? 4 : 7, shadeTop: 0.92, shadeBot: 0.80, spread: 0.6 });

  // Ankles & brown sandals tucked under the opposite knee
  const foot = (x, y, z, s, dz) => {
    addTube(x - s * 0.012, y, z, x + s * 0.034, y - 0.008, z + dz * 0.5, 0.026, 0.023, uvSet.skin, { segs: 6, rings: 1, squashY: 0.84 });
    addDome(x + s * 0.052, 0.026, z + dz, 0.044, 0.024, 0.030, uvSet.sandal, { segs: 8, rings: 4, shadeTop: 1.0, shadeBot: 0.82, spread: 0.5 });
  };
  foot(-0.088 * k, 0.038, 0.170 * k, -1, 0.010);
  foot(0.082 * k, 0.046, 0.250 * k, 1, 0.006);

  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new Float32BufferAttribute(norm, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geo.setAttribute("flex", new Float32BufferAttribute(flex, 1));
  geo.setAttribute("tint", new BufferAttribute(new Uint8Array(tint), 3, true));
  geo.setAttribute("surface", new BufferAttribute(new Uint8Array(surf), 4, false));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

function attachGLBToAvatar(avatar, template, config, options = {}) {
  if (avatar.userData.disposed || avatar.userData.glbInstance) return;
  const mat = options.material || new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide });
  const createMaterial = options.createMaterial
    ? (tex) => {
        // Front faces only: the models carry an inverted inner lining that showed through the cloth
        // as dark patches when both sides were drawn. Also cheaper to rasterise.
        const m = options.createMaterial(tex, config.variant);
        m.side = 0; // FrontSide
        return m;
      }
    : (tex) => new MeshBasicMaterial({ map: tex, side: DoubleSide });

  const inst = instantiateGLB(template, {
    material: mat,
    createMaterial,
    skipMaterials: config.skipMaterials,
    materialColors: config.materialColors,
    roughByte: Math.round(0.84 * 255),
    metalByte: Math.round(0.05 * 255)
  });

  const isCustomRig = Boolean(inst.bonesByName.LowerRobe);
  const modelScale = isCustomRig ? (config.scale || 1.70) : (config.role === "sheikh" ? 0.365 : 0.355);
  inst.root.scale.setScalar(modelScale);
  if (IS_MOBILE_AVATAR) {
    for (const m of inst.meshes || []) m.castShadow = false;
  }
  avatar.add(inst.root);

  const accessoryMeshes = [];
  let sittingMesh = null;
  if (isCustomRig) {
    const legMat = inst.meshes?.[0]?.material || mat;
    const isBoyRig = Boolean(inst.bonesByName.BoyRoot);
    const sitGeo = createCrossLeggedSittingGeometry(config, isBoyRig);
    sittingMesh = new Mesh(sitGeo, legMat);
    sittingMesh.name = "CrossLeggedSittingBase";
    sittingMesh.castShadow = !IS_MOBILE_AVATAR;
    sittingMesh.receiveShadow = true;
    sittingMesh.frustumCulled = true;
    sittingMesh.visible = false;
    // child_small carries a 0.82 scale on its rig root; the seat must shrink with the body.
    sittingMesh.scale.setScalar((inst.bonesByName.BoyRoot || inst.bonesByName.Root)?.scale.x || 1);
    inst.root.add(sittingMesh);
    accessoryMeshes.push(sittingMesh);
  } else {
    const headBone = inst.bonesByName.Head;
    if (headBone) {
      const hwGeo = createHeadwearGeometry(config.headwear, config.role, config.bishtColor);
      const hwMesh = new Mesh(hwGeo, mat);
      hwMesh.name = "IslamicHeadwear";
      hwMesh.castShadow = true;
      hwMesh.receiveShadow = true;
      hwMesh.frustumCulled = true;
      headBone.add(hwMesh);
      accessoryMeshes.push(hwMesh);
    }

    if (config.role === "sheikh" && inst.bonesByName.Torso) {
      const bishtGeo = createBishtCollarGeometry(config.bishtColor);
      const bishtMesh = new Mesh(bishtGeo, mat);
      bishtMesh.name = "SheikhBishtTrim";
      bishtMesh.castShadow = true;
      bishtMesh.receiveShadow = true;
      bishtMesh.frustumCulled = true;
      inst.bonesByName.Torso.add(bishtMesh);
      accessoryMeshes.push(bishtMesh);
    }
  }

  avatar.userData.glbInstance = inst;
  avatar.userData.sittingMesh = sittingMesh;
  avatar.userData.accessoryMeshes = accessoryMeshes;
  const tris = inst.meshes.reduce((acc, m) => acc + (m.geometry?.userData?.triCount || 0), 0);
  avatar.userData.triCount = tris;
  avatar.userData.triangleCount = tris;
  avatar.userData.loaded = true;

  const initialPose = avatar.userData.pose || (config.role === "sheikh" ? "sitting_speak" : "sitting_listen");
  avatar.userData.poseTime = config.seed ? (config.seed * 0.71) % 3.5 : 0;
  updateAvatarAnimation(avatar, initialPose, avatar.userData.poseTime, 1.0);
}

export async function preloadIslamicAvatars() {
  if (IS_MOBILE_AVATAR) return Promise.resolve({});
  if (!preloadPromise) {
    preloadPromise = Promise.all([
      gltfLoader.loadTemplate(MODEL_PATHS.sheikh),
      gltfLoader.loadTemplate(MODEL_PATHS.sheikh2),
      gltfLoader.loadTemplate(MODEL_PATHS.student_adult),
      gltfLoader.loadTemplate(MODEL_PATHS.student_adult2),
      gltfLoader.loadTemplate(MODEL_PATHS.student_boy),
      gltfLoader.loadTemplate(MODEL_PATHS.child3),
      gltfLoader.loadTemplate(MODEL_PATHS.child_small)
    ]).then(([sheikh, sheikh2, student_adult, student_adult2, student_boy, child3, child_small]) => ({
      sheikh,
      sheikh2,
      student_adult,
      student_adult2,
      student_boy,
      child3,
      child_small
    })).catch((err) => {
      preloadPromise = null;
      throw err;
    });
  }
  return preloadPromise;
}

export function createIslamicAvatar(options = {}) {
  const config = pickVariantConfig(options);
  const avatar = new Group();
  avatar.name = `IslamicAvatar_${config.role}`;
  avatar.userData = {
    role: config.role,
    headwear: config.headwear,
    pose: options.pose || (config.role === "sheikh" ? "sitting_speak" : "sitting_listen"),
    state: options.pose || (config.role === "sheikh" ? "sitting_speak" : "sitting_listen"),
    poseTime: 0,
    seed: options.seed || 0,
    modelPath: MODEL_PATHS[config.modelKey],
    loaded: false,
    disposed: false,
    glbInstance: null,
    accessoryMeshes: [],
    triCount: 0,
    triangleCount: 0
  };

  const url = MODEL_PATHS[config.modelKey];
  gltfLoader.loadTemplate(url).then((template) => {
    attachGLBToAvatar(avatar, template, config, options);
  }).catch((err) => {
    console.error("[avatars] Failed to load GLB avatar:", url, err);
  });

  return avatar;
}

export function createQuranStand(options = {}) {
  const stand = new Group();
  stand.name = "QuranStandProp";
  stand.userData = {
    modelPath: QURAN_STAND_PATH,
    extraModelPaths: [QURAN_BOOK_PATH],
    loaded: false,
    disposed: false,
    glbInstance: null,
    extraGlbInstances: [],
    accessoryMeshes: [],
    triCount: 0
  };

  const scale = options.scale ?? 0.92;
  const mat = options.material || new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide });
  const createMaterial = options.createMaterial
    ? (tex) => options.createMaterial(tex, { tileU: 0, tileV: 0, clothRgb: [1, 1, 1], headRgb: [1, 1, 1], headStyle: 0 })
    : (tex) => new MeshBasicMaterial({ map: tex, side: DoubleSide });

  const attachStaticPart = (template, isStand) => {
    if (stand.userData.disposed) return;
    const inst = instantiateGLB(template, {
      material: mat,
      createMaterial,
      roughByte: Math.round((isStand ? 0.74 : 0.84) * 255),
      metalByte: Math.round(0.05 * 255)
    });
    inst.root.scale.setScalar(scale);
    for (const m of inst.meshes || []) {
      m.castShadow = !IS_MOBILE_AVATAR;
      m.receiveShadow = true;
      m.frustumCulled = true;
    }
    stand.add(inst.root);
    if (isStand) stand.userData.glbInstance = inst;
    else stand.userData.extraGlbInstances.push(inst);
    stand.userData.triCount += (inst.meshes || []).reduce((s, m) => s + (m.geometry?.userData?.triCount || 0), 0);
    if (stand.userData.glbInstance && stand.userData.extraGlbInstances.length > 0) {
      stand.userData.loaded = true;
    }
  };

  gltfLoader.loadTemplate(QURAN_STAND_PATH).then((tpl) => attachStaticPart(tpl, true)).catch((err) => {
    console.error("[avatars] Failed to load quran_stand GLB:", err);
  });
  gltfLoader.loadTemplate(QURAN_BOOK_PATH).then((tpl) => attachStaticPart(tpl, false)).catch((err) => {
    console.error("[avatars] Failed to load quran_book GLB:", err);
  });

  return stand;
}

export function releaseUnusedAvatarModels(activeUrls = new Set()) {
  gltfLoader.releaseUnused(activeUrls);
}

/**
 * Rotates a bone cleanly around a character-root axis (char +X=left, +Y=up, +Z=forward),
 * eliminating guesswork around baked Blender bone roll angles.
 */
function rotateBoneCharSpace(root, bone, ax, ay, az, angleRad) {
  if (!bone || !bone.parent || Math.abs(angleRad) < 1e-5) return;
  bone.parent.updateMatrixWorld(true);
  root.getWorldQuaternion(_invRootQ).invert();
  bone.parent.getWorldQuaternion(_parentWorldQ).premultiply(_invRootQ);
  bone.getWorldQuaternion(_boneWorldQ).premultiply(_invRootQ);

  _axis.set(ax, ay, az).normalize();
  _deltaQ.setFromAxisAngle(_axis, angleRad);
  _boneWorldQ.premultiply(_deltaQ);
  _invParentQ.copy(_parentWorldQ).invert();
  bone.quaternion.multiplyQuaternions(_invParentQ, _boneWorldQ);
}

function coupleFootToLowerLeg(root, lowerLeg, foot, rotX, rotY) {
  if (!lowerLeg || !foot || !foot.parent) return;
  root.updateMatrixWorld(true);
  _vAnkle.set(0, 1.18, 0).applyMatrix4(lowerLeg.matrixWorld);
  foot.parent.worldToLocal(_vAnkle);
  foot.position.copy(_vAnkle);
  rotateBoneCharSpace(root, foot, 1, 0, 0, rotX * 0.9);
  rotateBoneCharSpace(root, foot, 0, 1, 0, rotY);
}

function addLocalEulerOffset(bone, rx, ry, rz, blend = 0.85) {
  if (!bone) return;
  _tmpE.set(rx, ry, rz, "YXZ");
  _tmpQ.setFromEuler(_tmpE);
  _tmpQ.premultiply(bone.quaternion);
  if (blend >= 0.999) bone.quaternion.copy(_tmpQ);
  else bone.quaternion.slerp(_tmpQ, blend);
}

function resetPose(inst) {
  const objs = inst.nodeObjects;
  const rest = inst.restTransforms;
  if (!objs || !rest) return;
  for (let i = 0; i < objs.length; i++) {
    const o = objs[i];
    const r = rest[i];
    if (!o || !r) continue;
    o.position.copy(r.t);
    o.quaternion.copy(r.r);
    o.scale.copy(r.s);
  }
}

// Seated pose = [torsoPitch, headPitch, headYaw, headRoll, chestLift, right arm x6, left arm x6].
// Arm = [inward drop, shoulder pitch, elbow pitch, forearm inward yaw, wrist pitch, wrist roll], radians.
const SEAT_BODY_N = 5;
const SEAT_ARM_N = 6;
const SEAT_N = SEAT_BODY_N + SEAT_ARM_N * 2;
const SEAT_ARMS = {
  sheikh: { knee: [0.05, 0.02, -0.80, 0.70, -0.50, -0.25], talk: [0.49, -0.71, -1.09, 0.12, 0.23, 0.0], salam: [0.81, -0.74, -1.41, 0.82, 0.03, 0.0] },
  adult: { knee: [0.24, -0.01, -0.89, 0.66, -0.97, -0.41], talk: [0.36, -0.36, -1.15, 0.34, 0.0, 0.0], salam: [0.80, -0.84, -1.42, 1.11, 0.22, 0.0] },
  boy: { knee: [-0.12, 0.21, -1.16, 0.05, -0.25, -0.98], talk: [-0.05, -0.36, -1.15, 0.34, 0.0, 0.0], salam: [0.16, -0.63, -1.61, 0.79, 0.0, 0.0] }
};
// LowerRobe scale while seated (x, y, z); y = bone height above the floor / robe length.
const SEAT_FLARE = {
  sheikh: [1.12, 0.150, 1.18],
  adult: [1.30, 0.160, 1.35],
  boy: [1.20, 0.200, 1.40]
};
const SEAT_FADE = 0.45;
// Salam: hand rises to the chest, rests there, then returns (seconds).
const SALAM_IN = 0.75, SALAM_HOLD = 0.95, SALAM_OUT = 0.9;

function ease01(x) {
  const t = Math.max(0, Math.min(1, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function writeSeatedBase(out, rig, state, phase, voice = 0) {
  const arms = SEAT_ARMS[rig];
  const breath = Math.sin(phase * 1.45);
  let talk = 0;
  if (state === "sitting_speak") {
    // Talks in phrases: the hand gestures for a few seconds, then settles back on the knee.
    talk = ease01(0.5 + 0.9 * (Math.sin(phase * 0.62) + 0.4 * Math.sin(phase * 0.27 + 1.1)));
    // While his voice is heard the hand keeps gesturing, with small nods on top.
    talk += (0.78 + 0.22 * Math.sin(phase * 1.7) - talk) * voice;
    out[0] = 0.030 + 0.010 * breath + 0.016 * talk;
    out[1] = 0.085 - 0.080 * talk + 0.028 * talk * Math.sin(phase * 2.1) + voice * (0.03 + 0.035 * Math.sin(phase * 4.3));
    out[2] = 0.15 * Math.sin(phase * 0.41) + 0.05 * Math.sin(phase * 0.93 + 0.6);
    out[3] = 0.022 * Math.sin(phase * 0.57 + 0.9);
  } else {
    // Listeners nod now and then instead of bobbing constantly.
    const nod = Math.max(0, Math.sin(phase * 0.47));
    out[0] = 0.034 + 0.009 * breath;
    out[1] = 0.030 + 0.050 * nod * nod * nod * (0.5 - 0.5 * Math.cos(phase * 3.1));
    out[2] = 0.055 * Math.sin(phase * 0.36) + 0.02 * Math.sin(phase * 0.83 + 1.7);
    out[3] = 0.020 * Math.sin(phase * 0.44 + 2.2);
  }
  out[4] = 0.0022 * breath;
  const beat = Math.sin(phase * 2.3);
  for (let i = 0; i < SEAT_ARM_N; i++) {
    out[SEAT_BODY_N + i] = arms.knee[i] + (arms.talk[i] - arms.knee[i]) * talk;
    out[SEAT_BODY_N + SEAT_ARM_N + i] = arms.knee[i];
  }
  out[SEAT_BODY_N + 1] += talk * 0.05 * beat;
  out[SEAT_BODY_N + 2] += talk * 0.12 * beat;
  out[SEAT_BODY_N + 3] += talk * 0.10 * Math.sin(phase * 1.15 + 0.5);
}

function seatedPose(avatar, rig, state, time, phase) {
  const ud = avatar.userData;
  const a = ud.seatAnim || (ud.seatAnim = {
    cur: new Float32Array(SEAT_N), from: new Float32Array(SEAT_N),
    base: null, voice: 0, changedAt: -1e9, salamAt: -1e9, saluting: false, last: -1e9
  });
  const gap = time - a.last;
  if (gap < 0 || gap > 1) {
    // First frame: start clean. After a pause: ease out of the pose that was on screen.
    if (a.last > 0 && a.base) {
      a.from.set(a.cur);
      a.changedAt = time;
    } else {
      a.base = null;
    }
    a.salamAt = -1e9;
    a.saluting = false;
  }
  const greeting = state === "greeting_seated";
  if (greeting && !a.saluting) a.salamAt = time;
  a.saluting = greeting;

  const base = greeting ? (ud.role === "sheikh" ? "sitting_speak" : "sitting_listen") : state;
  if (a.base !== base) {
    a.from.set(a.cur);
    a.changedAt = a.base === null ? -1e9 : time;
    a.base = base;
  }
  const cur = a.cur;
  const step = Math.max(0, Math.min(0.1, gap)) / 0.4;
  a.voice = Math.max(0, Math.min(1, a.voice + (ud.speaking ? step : -step)));
  writeSeatedBase(cur, rig, base, phase, ease01(a.voice));
  const fade = ease01((time - a.changedAt) / SEAT_FADE);
  if (fade < 1) for (let i = 0; i < SEAT_N; i++) cur[i] = a.from[i] + (cur[i] - a.from[i]) * fade;

  // The salam plays to the end on its own clock even if the state moves on.
  const st = time - a.salamAt;
  if (st >= 0 && st < SALAM_IN + SALAM_HOLD + SALAM_OUT) {
    const w = ease01(st / SALAM_IN) * (1 - ease01((st - SALAM_IN - SALAM_HOLD) / SALAM_OUT));
    // The nod trails the hand slightly and lifts before the hand drops.
    const n = ease01((st - 0.25) / 0.8) * (1 - ease01((st - SALAM_IN - SALAM_HOLD * 0.7) / 0.8));
    cur[0] += (0.075 - cur[0]) * n;
    cur[1] += (0.20 - cur[1]) * n;
    cur[2] *= 1 - w;
    cur[3] *= 1 - w;
    const salam = SEAT_ARMS[rig].salam;
    for (let i = 0; i < SEAT_ARM_N; i++) cur[SEAT_BODY_N + i] += (salam[i] - cur[SEAT_BODY_N + i]) * w;
  }
  a.last = time;
  return cur;
}

function updateCustomRigAnimation(avatar, inst, state, time) {
  const seed = avatar.userData.seed || 0;
  const phase = time + seed * 0.73;
  const b = inst.bonesByName;
  const root = inst.root;
  const isBoyRig = Boolean(b.BoyRoot);
  // I-pose boy arms hang down already (~0 deg), A-pose adult/sheikh arms drop inward ~0.44 rad
  const standDropZ = isBoyRig ? -0.04 : 0.46;

  resetPose(inst);
  inst.root.position.set(0, 0, 0);

  const isSeated =
    state === "sitting_listen" ||
    state === "sitting_speak" ||
    state === "greeting_seated" ||
    state === "sit_down";

  if (avatar.userData.sittingMesh) {
    avatar.userData.sittingMesh.visible = isSeated;
  }

  if (isSeated) {
    const rig = isBoyRig ? "boy" : (avatar.userData.role === "sheikh" ? "sheikh" : "adult");
    const p = seatedPose(avatar, rig, state, time, phase);
    if (b.Body) b.Body.position.set(0, isBoyRig ? 0.100 : 0.085, -0.004);
    if (b.Torso) b.Torso.position.y += p[4];
    if (b.LowerRobe) {
      // Settle the skirt into a low flare that reaches the carpet: one unbroken cloth from waist to floor.
      const f = SEAT_FLARE[rig];
      b.LowerRobe.position.set(0, -0.02, 0.0);
      b.LowerRobe.scale.set(f[0], f[1], f[2]);
    }
    root.updateMatrixWorld(true);
    rotateBoneCharSpace(root, b.Torso, 1, 0, 0, p[0]);
    rotateBoneCharSpace(root, b.Head, 1, 0, 0, p[1]);
    rotateBoneCharSpace(root, b.Head, 0, 1, 0, p[2]);
    rotateBoneCharSpace(root, b.Head, 0, 0, 1, p[3]);
    // Arms are authored for the right side (char -X) and mirrored for the left.
    for (let side = 0; side < 2; side++) {
      const s = side ? 1 : -1;
      const k = side ? ".L" : ".R";
      const o = SEAT_BODY_N + side * SEAT_ARM_N;
      rotateBoneCharSpace(root, b["UpperArm" + k], 0, 0, 1, -s * p[o]);
      rotateBoneCharSpace(root, b["UpperArm" + k], 1, 0, 0, p[o + 1]);
      rotateBoneCharSpace(root, b["LowerArm" + k], 1, 0, 0, p[o + 2]);
      rotateBoneCharSpace(root, b["LowerArm" + k], 0, 1, 0, -s * p[o + 3]);
      rotateBoneCharSpace(root, b["Palm" + k], 0, 0, 1, -s * p[o + 5]);
      rotateBoneCharSpace(root, b["Palm" + k], 1, 0, 0, p[o + 4]);
    }
  } else if (state === "walking") {
    const stride = Math.sin(time * 7.5);
    inst.root.position.set(0, Math.abs(stride) * 0.02, 0);
    root.updateMatrixWorld(true);
    rotateBoneCharSpace(root, b["UpperArm.L"], 0, 0, 1, -standDropZ);
    rotateBoneCharSpace(root, b["UpperArm.R"], 0, 0, 1, standDropZ);
    rotateBoneCharSpace(root, b["UpperArm.L"], 1, 0, 0, 0.24 * stride);
    rotateBoneCharSpace(root, b["UpperArm.R"], 1, 0, 0, -0.24 * stride);
    rotateBoneCharSpace(root, b["LowerArm.L"], 1, 0, 0, -0.28 - 0.12 * Math.max(0, -stride));
    rotateBoneCharSpace(root, b["LowerArm.R"], 1, 0, 0, -0.28 - 0.12 * Math.max(0, stride));
    if (b.LowerRobe) rotateBoneCharSpace(root, b.LowerRobe, 1, 0, 0, 0.04 * Math.sin(time * 15));
  } else {
    root.updateMatrixWorld(true);
    rotateBoneCharSpace(root, b["UpperArm.L"], 0, 0, 1, -standDropZ);
    rotateBoneCharSpace(root, b["LowerArm.L"], 1, 0, 0, -0.22);
    if (state === "greeting") {
      const wave = Math.sin(phase * 4.4);
      rotateBoneCharSpace(root, b.Torso, 1, 0, 0, 0.09);
      rotateBoneCharSpace(root, b.Head, 1, 0, 0, 0.12);
      rotateBoneCharSpace(root, b["UpperArm.R"], 0, 0, 1, isBoyRig ? -0.04 : 0.42);
      rotateBoneCharSpace(root, b["UpperArm.R"], 1, 0, 0, -0.26);
      rotateBoneCharSpace(root, b["LowerArm.R"], 1, 0, 0, -1.92 - 0.12 * wave);
      rotateBoneCharSpace(root, b["LowerArm.R"], 0, 1, 0, 0.72);
    } else {
      rotateBoneCharSpace(root, b["UpperArm.R"], 0, 0, 1, standDropZ);
      rotateBoneCharSpace(root, b["LowerArm.R"], 1, 0, 0, -0.22);
      rotateBoneCharSpace(root, b.Head, 1, 0, 0, 0.02 * Math.sin(phase * 1.3));
      rotateBoneCharSpace(root, b.Head, 0, 1, 0, 0.04 * Math.sin(phase * 0.5));
    }
  }
  avatar.updateMatrixWorld(true);
}

export function updateAvatarAnimation(avatar, state, time = 0, blend = 0.2) {
  if (!avatar || avatar.userData?.disposed) return;
  avatar.userData.pose = state;
  avatar.userData.state = state;
  avatar.userData.poseTime = time;

  const inst = avatar.userData.glbInstance;
  if (!inst) return;

  if (inst.bonesByName.LowerRobe) {
    updateCustomRigAnimation(avatar, inst, state, time);
    return;
  }

  const seed = avatar.userData.seed || 0;
  const phase = time + seed * 0.73;
  const b = inst.bonesByName;
  const root = inst.root;

  const isSeated =
    state === "sitting_listen" ||
    state === "sitting_speak" ||
    state === "greeting_seated" ||
    state === "sit_down";

  if (isSeated) {
    // Always evaluate at blend=1.0 first so bone transforms reset deterministically each frame
    evaluateAnimationPose(inst, "Man_Sitting", 2.2, 1.0);

    if (b.Body) {
      b.Body.position.set(0, 0.34, 0.06);
    }
    inst.root.position.set(0, 0.0, 0.02);

    root.updateMatrixWorld(true);
    // Open thighs slightly outward and down onto carpet
    rotateBoneCharSpace(root, b["UpperLeg.L"], 1, 0, 0, 0.12);
    rotateBoneCharSpace(root, b["UpperLeg.L"], 0, 1, 0, 0.52);
    rotateBoneCharSpace(root, b["UpperLeg.R"], 1, 0, 0, 0.12);
    rotateBoneCharSpace(root, b["UpperLeg.R"], 0, 1, 0, -0.52);

    // Fold shins inward across front on carpet + couple IK Foot bones to ankles
    rotateBoneCharSpace(root, b["LowerLeg.L"], 1, 0, 0, 1.42);
    rotateBoneCharSpace(root, b["LowerLeg.L"], 0, 1, 0, 1.15);
    rotateBoneCharSpace(root, b["LowerLeg.R"], 1, 0, 0, 1.42);
    rotateBoneCharSpace(root, b["LowerLeg.R"], 0, 1, 0, -1.15);

    coupleFootToLowerLeg(root, b["LowerLeg.L"], b["Foot.L"], 1.42, 1.15);
    coupleFootToLowerLeg(root, b["LowerLeg.R"], b["Foot.R"], 1.42, -1.15);

    // Left arm rests calmly toward left thigh/knee
    rotateBoneCharSpace(root, b["UpperArm.L"], 1, 0, 0, -0.24);
    rotateBoneCharSpace(root, b["UpperArm.L"], 0, 0, 1, -0.10);
    rotateBoneCharSpace(root, b["LowerArm.L"], 1, 0, 0, -0.45);
    rotateBoneCharSpace(root, b["LowerArm.L"], 0, 1, 0, -0.22);

    if (state === "sitting_speak") {
      const swayY = 0.15 * Math.sin(phase * 0.65);
      const nodX = 0.045 * Math.sin(phase * 2.1);
      rotateBoneCharSpace(root, b.Torso, 1, 0, 0, 0.04 + 0.025 * Math.sin(phase * 1.4));
      rotateBoneCharSpace(root, b.Head, 1, 0, 0, nodX);
      rotateBoneCharSpace(root, b.Head, 0, 1, 0, swayY);

      const g = 0.5 + 0.5 * Math.sin(phase * 2.2);
      rotateBoneCharSpace(root, b["UpperArm.R"], 1, 0, 0, -0.32 - 0.10 * g);
      rotateBoneCharSpace(root, b["UpperArm.R"], 0, 0, 1, 0.12);
      rotateBoneCharSpace(root, b["LowerArm.R"], 1, 0, 0, -0.82 - 0.24 * g);
      rotateBoneCharSpace(root, b["LowerArm.R"], 0, 1, 0, 0.26);
    } else if (state === "greeting_seated") {
      // Respectful Islamic Salaam: slight forward bow + right hand over heart/chest
      const bow = 0.16 + 0.04 * Math.sin(phase * 4.2);
      rotateBoneCharSpace(root, b.Torso, 1, 0, 0, bow * 0.55);
      rotateBoneCharSpace(root, b.Head, 1, 0, 0, bow * 0.85);
      rotateBoneCharSpace(root, b["UpperArm.R"], 1, 0, 0, -0.22);
      rotateBoneCharSpace(root, b["UpperArm.R"], 0, 0, 1, 0.08);
      rotateBoneCharSpace(root, b["LowerArm.R"], 1, 0, 0, -1.95 - 0.12 * Math.sin(phase * 4.5));
      rotateBoneCharSpace(root, b["LowerArm.R"], 0, 1, 0, 0.65);
    } else {
      // Attentive student listening pose: hands calmly resting on lap, gentle breath & nods
      const listenNod = 0.05 + 0.035 * Math.sin(phase * 1.6);
      const sway = 0.07 * Math.sin(phase * 0.72);
      rotateBoneCharSpace(root, b.Torso, 1, 0, 0, 0.04 + 0.015 * Math.sin(phase * 1.4));
      rotateBoneCharSpace(root, b.Head, 1, 0, 0, listenNod);
      rotateBoneCharSpace(root, b.Head, 0, 1, 0, sway);
      rotateBoneCharSpace(root, b["UpperArm.R"], 1, 0, 0, -0.24);
      rotateBoneCharSpace(root, b["UpperArm.R"], 0, 0, 1, 0.10);
      rotateBoneCharSpace(root, b["LowerArm.R"], 1, 0, 0, -0.45);
      rotateBoneCharSpace(root, b["LowerArm.R"], 0, 1, 0, 0.22);
    }
  } else if (state === "walking") {
    evaluateAnimationPose(inst, "Man_Walk", time * 1.15, 1.0);
    inst.root.position.set(0, 0, 0);
  } else if (state === "greeting") {
    evaluateAnimationPose(inst, "Man_Idle", time * 0.85, 1.0);
    inst.root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    const wave = Math.sin(phase * 4.4);
    rotateBoneCharSpace(root, b.Torso, 1, 0, 0, 0.10);
    rotateBoneCharSpace(root, b.Head, 1, 0, 0, 0.14);
    rotateBoneCharSpace(root, b["UpperArm.R"], 1, 0, 0, -0.24);
    rotateBoneCharSpace(root, b["UpperArm.R"], 0, 0, 1, 0.08);
    rotateBoneCharSpace(root, b["LowerArm.R"], 1, 0, 0, -1.95 - 0.12 * wave);
    rotateBoneCharSpace(root, b["LowerArm.R"], 0, 1, 0, 0.65);
  } else {
    evaluateAnimationPose(inst, "Man_Idle", phase * 0.8, 1.0);
    inst.root.position.set(0, 0, 0);
    addLocalEulerOffset(b.Head, 0.02 * Math.sin(phase * 1.3), 0.04 * Math.sin(phase * 0.5), 0, 1.0);
  }

  avatar.updateMatrixWorld(true);
}

export function disposeAvatar(avatar) {
  if (!avatar) return;
  avatar.userData.disposed = true;
  const instances = [avatar.userData.glbInstance, ...(avatar.userData.extraGlbInstances || [])].filter(Boolean);
  for (const inst of instances) {
    for (const skel of inst.skeletons || []) {
      skel.dispose();
    }
    for (const m of inst.meshes || []) {
      m.geometry?.dispose();
    }
    for (const mat of inst.ownedMaterials || []) {
      mat.dispose?.();
    }
  }
  avatar.userData.glbInstance = null;
  avatar.userData.extraGlbInstances = [];
  for (const acc of avatar.userData.accessoryMeshes || []) {
    acc.geometry?.dispose();
  }
  avatar.userData.accessoryMeshes = [];
}
