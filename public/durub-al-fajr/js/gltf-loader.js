import {
  Object3D,
  Group,
  Mesh,
  BufferGeometry,
  BufferAttribute,
  Float32BufferAttribute,
  Vector3,
  Matrix4,
  ii as Quaternion,
  DataTexture,
  LinearFilter
} from "./three.js";

const RGBAFormat = 1023;
const UnsignedByteType = 1009;
const FloatType = 1015;
const GLB_MAGIC = 0x46546C67;
const GLB_CHUNK_JSON = 0x4E4F534A;
const GLB_CHUNK_BIN = 0x004E4942;

const TYPE_COMPONENTS = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT2: 4,
  MAT3: 9,
  MAT4: 16
};

const _offsetMatrix = new Matrix4();
const _identityMatrix = new Matrix4();
const _v0 = new Vector3();
const _v1 = new Vector3();
const _q0 = new Quaternion();
const _q1 = new Quaternion();

export const IS_MOBILE_GLTF =
  typeof window !== "undefined" &&
  Boolean(
    window.matchMedia?.("(pointer: coarse)")?.matches ||
    "ontouchstart" in window ||
    (navigator.maxTouchPoints || 0) > 0 ||
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
  );
let _scratchCanvas = null;

export class Bone extends Object3D {
  constructor() {
    super();
    this.isBone = true;
    this.type = "Bone";
  }
}

export class Skeleton {
  constructor(bones = [], boneInverses = []) {
    this.bones = bones.slice(0);
    this.boneInverses = boneInverses.slice(0);
    this.boneMatrices = null;
    this.boneTexture = null;
    this.frame = -1;
    if (this.boneInverses.length === 0) {
      this.calculateInverses();
    }
  }

  calculateInverses() {
    this.boneInverses.length = 0;
    for (let i = 0; i < this.bones.length; i++) {
      const inverse = new Matrix4();
      if (this.bones[i]) {
        inverse.copy(this.bones[i].matrixWorld).invert();
      }
      this.boneInverses.push(inverse);
    }
  }

  computeBoneTexture() {
    let size = Math.sqrt(this.bones.length * 4);
    size = Math.ceil(size / 4) * 4;
    size = Math.max(size, 4);
    const boneMatrices = new Float32Array(size * size * 4);
    if (this.boneMatrices) {
      boneMatrices.set(this.boneMatrices.subarray(0, Math.min(this.boneMatrices.length, boneMatrices.length)));
    }
    const boneTexture = new DataTexture(boneMatrices, size, size, RGBAFormat, FloatType);
    boneTexture.needsUpdate = true;
    this.boneMatrices = boneMatrices;
    this.boneTexture = boneTexture;
    return this;
  }

  update() {
    const bones = this.bones;
    const boneInverses = this.boneInverses;
    let boneMatrices = this.boneMatrices;
    if (boneMatrices === null) {
      this.computeBoneTexture();
      boneMatrices = this.boneMatrices;
    }
    for (let i = 0; i < bones.length; i++) {
      const matrix = bones[i] ? bones[i].matrixWorld : _identityMatrix;
      _offsetMatrix.multiplyMatrices(matrix, boneInverses[i]);
      _offsetMatrix.toArray(boneMatrices, i * 16);
    }
    if (this.boneTexture !== null) {
      this.boneTexture.needsUpdate = true;
    }
  }

  dispose() {
    if (this.boneTexture !== null) {
      this.boneTexture.dispose();
      this.boneTexture = null;
    }
  }
}

export class SkinnedMesh extends Mesh {
  constructor(geometry, material) {
    super(geometry, material);
    this.isSkinnedMesh = true;
    this.type = "SkinnedMesh";
    this.bindMode = "attached";
    this.bindMatrix = new Matrix4();
    this.bindMatrixInverse = new Matrix4();
    this.skeleton = undefined;
  }

  bind(skeleton, bindMatrix) {
    this.skeleton = skeleton;
    if (bindMatrix === undefined) {
      this.updateMatrixWorld(true);
      this.skeleton.calculateInverses();
      bindMatrix = this.matrixWorld;
    }
    this.bindMatrix.copy(bindMatrix);
    this.bindMatrixInverse.copy(bindMatrix).invert();
  }

  updateMatrixWorld(force) {
    super.updateMatrixWorld(force);
    if (this.bindMode === "attached") {
      this.bindMatrixInverse.copy(this.matrixWorld).invert();
    } else if (this.bindMode === "detached") {
      this.bindMatrixInverse.copy(this.bindMatrix).invert();
    }
  }
}

function linearToSrgbByte(v) {
  const c = Math.max(0, Math.min(1, v));
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}

function hexToRgbBytes(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function readComponent(dv, offset, componentType) {
  switch (componentType) {
    case 5120: return dv.getInt8(offset);
    case 5121: return dv.getUint8(offset);
    case 5122: return dv.getInt16(offset, true);
    case 5123: return dv.getUint16(offset, true);
    case 5125: return dv.getUint32(offset, true);
    case 5126: return dv.getFloat32(offset, true);
    default: throw new Error("Unsupported GLTF componentType: " + componentType);
  }
}

function componentByteSize(componentType) {
  switch (componentType) {
    case 5120:
    case 5121: return 1;
    case 5122:
    case 5123: return 2;
    case 5125:
    case 5126: return 4;
    default: return 4;
  }
}

function normalizeComponent(val, componentType) {
  switch (componentType) {
    case 5120: return Math.max(val / 127, -1);
    case 5121: return val / 255;
    case 5122: return Math.max(val / 32767, -1);
    case 5123: return val / 65535;
    default: return val;
  }
}

function readAccessor(gltf, binBuffer, accessorIdx) {
  const acc = gltf.accessors[accessorIdx];
  const compCount = TYPE_COMPONENTS[acc.type];
  const compBytes = componentByteSize(acc.componentType);
  const bv = gltf.bufferViews[acc.bufferView || 0];
  const baseOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const stride = bv.byteStride || (compCount * compBytes);
  const total = acc.count * compCount;
  const out = new Float32Array(total);
  const dv = new DataView(binBuffer);

  for (let i = 0; i < acc.count; i++) {
    const elemStart = baseOffset + i * stride;
    for (let c = 0; c < compCount; c++) {
      let val = readComponent(dv, elemStart + c * compBytes, acc.componentType);
      if (acc.normalized) val = normalizeComponent(val, acc.componentType);
      out[i * compCount + c] = val;
    }
  }
  return out;
}

export function parseGLBTemplate(arrayBuffer) {
  const dv = new DataView(arrayBuffer);
  if (dv.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error("Invalid GLB magic header");
  }
  const version = dv.getUint32(4, true);
  if (version !== 2) {
    throw new Error("Unsupported GLB version: " + version);
  }

  let offset = 12;
  let gltf = null;
  let binBuffer = null;
  while (offset + 8 <= arrayBuffer.byteLength) {
    const chunkLen = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    const chunkStart = offset + 8;
    if (chunkType === GLB_CHUNK_JSON) {
      const jsonStr = new TextDecoder("utf-8").decode(new Uint8Array(arrayBuffer, chunkStart, chunkLen));
      gltf = JSON.parse(jsonStr);
    } else if (chunkType === GLB_CHUNK_BIN) {
      binBuffer = arrayBuffer.slice(chunkStart, chunkStart + chunkLen);
    }
    offset = chunkStart + chunkLen;
  }
  if (!gltf || !binBuffer) {
    throw new Error("GLB missing JSON or BIN chunk");
  }

  // Extract mesh primitives cleanly so we can instantiate low-draw-call SkinnedMeshes
  const meshes = (gltf.meshes || []).map((m) => {
    const primitives = (m.primitives || []).map((p) => {
      const matDef = p.material != null && gltf.materials ? gltf.materials[p.material] : null;
      const matName = matDef?.name || "Default";
      const pbr = matDef?.pbrMetallicRoughness || {};
      const factor = pbr.baseColorFactor || [0.85, 0.85, 0.85, 1];
      const texIdx = pbr.baseColorTexture?.index != null ? pbr.baseColorTexture.index : null;
      const rough = pbr.roughnessFactor !== undefined ? pbr.roughnessFactor : 0.82;
      const metal = pbr.metallicFactor !== undefined ? pbr.metallicFactor : 0.04;
      const pos = readAccessor(gltf, binBuffer, p.attributes.POSITION);
      const vCount = pos.length / 3;
      const norm = p.attributes.NORMAL != null ? readAccessor(gltf, binBuffer, p.attributes.NORMAL) : new Float32Array(vCount * 3);
      const uv = p.attributes.TEXCOORD_0 != null ? readAccessor(gltf, binBuffer, p.attributes.TEXCOORD_0) : new Float32Array(vCount * 2);
      const regions = p.attributes._REGION != null ? readAccessor(gltf, binBuffer, p.attributes._REGION) : null;
      const joints = p.attributes.JOINTS_0 != null ? readAccessor(gltf, binBuffer, p.attributes.JOINTS_0) : null;
      let weights = p.attributes.WEIGHTS_0 != null ? readAccessor(gltf, binBuffer, p.attributes.WEIGHTS_0) : null;
      if (weights) {
        for (let i = 0; i < vCount; i++) {
          const base = i * 4;
          const s = weights[base] + weights[base + 1] + weights[base + 2] + weights[base + 3];
          if (s > 1e-6) {
            const inv = 1 / s;
            weights[base] *= inv;
            weights[base + 1] *= inv;
            weights[base + 2] *= inv;
            weights[base + 3] *= inv;
          } else {
            weights[base] = 1;
          }
        }
      }
      const rawIdx = p.indices != null ? readAccessor(gltf, binBuffer, p.indices) : null;
      let indices;
      if (rawIdx) {
        indices = new Uint32Array(rawIdx.length);
        for (let i = 0; i < rawIdx.length; i++) indices[i] = rawIdx[i];
      } else {
        indices = new Uint32Array(vCount);
        for (let i = 0; i < vCount; i++) indices[i] = i;
      }
      return {
        matName,
        texIdx,
        baseRgb: texIdx != null ? [255, 255, 255] : [
          linearToSrgbByte(factor[0]),
          linearToSrgbByte(factor[1]),
          linearToSrgbByte(factor[2])
        ],
        roughByte: Math.max(0, Math.min(255, Math.round(rough * 255))),
        metalByte: Math.max(0, Math.min(255, Math.round(metal * 255))),
        vCount,
        pos,
        norm,
        uv,
        regions,
        joints,
        weights,
        indices
      };
    });
    return { name: m.name || "", primitives };
  });

  const skins = (gltf.skins || []).map((s) => ({
    name: s.name || "",
    joints: s.joints || [],
    inverseBindMatrices: s.inverseBindMatrices != null ? readAccessor(gltf, binBuffer, s.inverseBindMatrices) : null
  }));

  const animations = {};
  for (const anim of gltf.animations || []) {
    const channels = [];
    let duration = 0;
    for (const ch of anim.channels || []) {
      const smp = anim.samplers?.[ch.sampler];
      if (!smp || ch.target?.node == null) continue;
      const times = readAccessor(gltf, binBuffer, smp.input);
      const values = readAccessor(gltf, binBuffer, smp.output);
      const maxT = times.length ? times[times.length - 1] : 0;
      if (maxT > duration) duration = maxT;
      channels.push({
        nodeIndex: ch.target.node,
        path: ch.target.path,
        interpolation: smp.interpolation || "LINEAR",
        times,
        values
      });
    }
    if (anim.name) {
      animations[anim.name] = { name: anim.name, duration, channels };
    }
  }

  const imageDescriptors = (gltf.images || []).map((im) => {
    if (im.bufferView == null) return null;
    const bv = gltf.bufferViews[im.bufferView];
    const start = bv.byteOffset || 0;
    return {
      mimeType: im.mimeType || "image/png",
      bytes: binBuffer.slice(start, start + bv.byteLength)
    };
  });

  const textureRefs = (gltf.textures || []).map((t) => ({
    source: t.source ?? 0
  }));

  return {
    sceneIndex: gltf.scene || 0,
    scenes: gltf.scenes || [],
    nodes: gltf.nodes || [],
    meshes,
    skins,
    animations,
    imageDescriptors,
    textureRefs,
    textures: []
  };
}

async function decodeTemplateTextures(template) {
  if (!template.textureRefs?.length || !template.imageDescriptors?.length) return;
  const maxTexW = IS_MOBILE_GLTF ? 512 : 1024;
  const maxTexH = IS_MOBILE_GLTF ? 256 : 512;
  const decodedImgs = [];
  for (const desc of template.imageDescriptors) {
    if (!desc) {
      decodedImgs.push(null);
      continue;
    }
    const blob = new Blob([desc.bytes], { type: desc.mimeType });
    let bmp;
    try {
      bmp = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    } catch {
      bmp = await createImageBitmap(blob);
    }
    const scale = Math.min(1, maxTexW / Math.max(1, bmp.width), maxTexH / Math.max(1, bmp.height));
    const tw = Math.max(1, Math.round(bmp.width * scale));
    const th = Math.max(1, Math.round(bmp.height * scale));
    const c = _scratchCanvas || (_scratchCanvas = document.createElement("canvas"));
    c.width = tw;
    c.height = th;
    const ctx = c.getContext("2d", { willReadFrequently: true }) || c.getContext("2d");
    ctx.drawImage(bmp, 0, 0, tw, th);
    bmp.close?.();
    const imgData = ctx.getImageData(0, 0, tw, th);
    ctx.clearRect(0, 0, tw, th);
    c.width = c.height = 1;
    const pixels = new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength);
    const dt = new DataTexture(pixels, tw, th, RGBAFormat, UnsignedByteType);
    dt.flipY = false;
    dt.minFilter = LinearFilter;
    dt.magFilter = LinearFilter;
    dt.generateMipmaps = false;
    dt.needsUpdate = true;
    decodedImgs.push(dt);
  }
  template.textures = template.textureRefs.map((ref) => decodedImgs[ref.source] || null);
  template.imageDescriptors = null; // Free raw encoded bytes once decoded into DataTextures
}

function buildMergedGeometry(meshData, options = {}) {
  const skipSet = new Set(options.skipMaterials || []);
  const matOverrides = options.materialColors || {};
  const prims = meshData.primitives.filter((p) => !skipSet.has(p.matName));

  let totalVerts = 0;
  let totalIdx = 0;
  for (const p of prims) {
    totalVerts += p.vCount;
    totalIdx += p.indices.length;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const flex = new Float32Array(totalVerts);
  const tint = new Uint8Array(totalVerts * 3);
  const surface = new Uint8Array(totalVerts * 4);
  const hasSkin = prims.some((p) => p.joints && p.weights);
  const skinIndex = hasSkin ? new Float32Array(totalVerts * 4) : null;
  const skinWeight = hasSkin ? new Float32Array(totalVerts * 4) : null;
  const indexArr = new Uint32Array(totalIdx);

  const matRanges = {};
  let vCursor = 0;
  let iCursor = 0;

  for (const p of prims) {
    const startVert = vCursor;
    pos.set(p.pos, vCursor * 3);
    norm.set(p.norm, vCursor * 3);
    uv.set(p.uv, vCursor * 2);
    if (hasSkin) {
      if (p.joints && p.weights) {
        skinIndex.set(p.joints, vCursor * 4);
        skinWeight.set(p.weights, vCursor * 4);
      } else {
        for (let k = 0; k < p.vCount; k++) {
          skinWeight[(vCursor + k) * 4] = 1;
        }
      }
    }

    const overrideHex = matOverrides[p.matName];
    const rgb = typeof overrideHex === "number" ? hexToRgbBytes(overrideHex) : p.baseRgb;
    const roughByte = options.roughByte ?? Math.max(195, p.roughByte);
    const metalByte = options.metalByte ?? Math.min(20, p.metalByte);
    const texId = options.texId ?? 13;

    for (let k = 0; k < p.vCount; k++) {
      const i3 = (vCursor + k) * 3;
      const i4 = (vCursor + k) * 4;
      tint[i3] = rgb[0];
      tint[i3 + 1] = rgb[1];
      tint[i3 + 2] = rgb[2];
      surface[i4] = texId;
      surface[i4 + 1] = roughByte;
      surface[i4 + 2] = metalByte;
      surface[i4 + 3] = p.regions ? p.regions[k] : 0;
    }

    for (let k = 0; k < p.indices.length; k++) {
      indexArr[iCursor + k] = p.indices[k] + vCursor;
    }

    if (!matRanges[p.matName]) matRanges[p.matName] = [];
    matRanges[p.matName].push({ start: startVert, count: p.vCount });
    vCursor += p.vCount;
    iCursor += p.indices.length;
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new Float32BufferAttribute(norm, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geo.setAttribute("flex", new Float32BufferAttribute(flex, 1));
  geo.setAttribute("tint", new BufferAttribute(tint, 3, true));
  geo.setAttribute("surface", new BufferAttribute(surface, 4, false));
  if (hasSkin) {
    geo.setAttribute("skinIndex", new Float32BufferAttribute(skinIndex, 4));
    geo.setAttribute("skinWeight", new Float32BufferAttribute(skinWeight, 4));
  }
  geo.setIndex(new BufferAttribute(indexArr, 1));
  geo.computeBoundingSphere();
  if (geo.boundingSphere) {
    // Expand slightly so seated/arm-raised animations do not pop during frustum culling.
    geo.boundingSphere.radius = Math.max(geo.boundingSphere.radius * 1.35, 3.2);
  }
  geo.userData.matRanges = matRanges;
  geo.userData.triCount = totalIdx / 3;
  return geo;
}

export function instantiateGLB(template, options = {}) {
  const { material, createMaterial } = options;
  const jointNodeSet = new Set();
  for (const s of template.skins) {
    for (const j of s.joints) jointNodeSet.add(j);
  }

  const nodeObjects = new Array(template.nodes.length);
  const restTransforms = new Array(template.nodes.length);
  const bonesByName = {};
  const meshes = [];
  const skeletons = [];
  const ownedMaterials = [];

  for (let i = 0; i < template.nodes.length; i++) {
    const def = template.nodes[i];
    let obj;
    if (def.mesh != null) {
      const meshData = template.meshes[def.mesh];
      const geo = buildMergedGeometry(meshData, options);
      const firstTexIdx = meshData.primitives.find((p) => p.texIdx != null)?.texIdx;
      const primTex = firstTexIdx != null ? template.textures?.[firstTexIdx] || null : null;
      let meshMat = material;
      if (primTex && typeof createMaterial === "function") {
        meshMat = createMaterial(primTex);
        if (meshMat && meshMat !== material) ownedMaterials.push(meshMat);
      }
      if (def.skin != null) {
        obj = new SkinnedMesh(geo, meshMat);
      } else {
        obj = new Mesh(geo, meshMat);
      }
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = true;
      meshes.push({ obj, meshDefIndex: def.mesh, skinIndex: def.skin });
    } else if (jointNodeSet.has(i)) {
      obj = new Bone();
    } else {
      obj = new Group();
    }
    obj.name = def.name || "";

    const t = def.translation || [0, 0, 0];
    const r = def.rotation || [0, 0, 0, 1];
    const s = def.scale || [1, 1, 1];
    obj.position.set(t[0], t[1], t[2]);
    obj.quaternion.set(r[0], r[1], r[2], r[3]);
    obj.scale.set(s[0], s[1], s[2]);

    nodeObjects[i] = obj;
    restTransforms[i] = {
      t: new Vector3(t[0], t[1], t[2]),
      r: new Quaternion(r[0], r[1], r[2], r[3]),
      s: new Vector3(s[0], s[1], s[2])
    };
    if (obj.name) bonesByName[obj.name] = obj;
  }

  for (let i = 0; i < template.nodes.length; i++) {
    const def = template.nodes[i];
    const parent = nodeObjects[i];
    for (const cIdx of def.children || []) {
      if (nodeObjects[cIdx]) parent.add(nodeObjects[cIdx]);
    }
  }

  const root = new Group();
  const sceneDef = template.scenes[template.sceneIndex] || { nodes: [] };
  for (const rIdx of sceneDef.nodes || []) {
    if (nodeObjects[rIdx]) root.add(nodeObjects[rIdx]);
  }
  root.updateMatrixWorld(true);

  for (const item of meshes) {
    if (item.skinIndex != null) {
      const skinDef = template.skins[item.skinIndex];
      const bones = skinDef.joints.map((jIdx) => nodeObjects[jIdx]);
      const inverses = [];
      if (skinDef.inverseBindMatrices) {
        const raw = skinDef.inverseBindMatrices;
        for (let i = 0; i < bones.length; i++) {
          inverses.push(new Matrix4().fromArray(raw, i * 16));
        }
      }
      const skeleton = new Skeleton(bones, inverses);
      skeleton.computeBoneTexture();
      item.obj.bind(skeleton, item.obj.matrixWorld);
      skeletons.push(skeleton);
    }
  }

  return {
    root,
    nodeObjects,
    restTransforms,
    bonesByName,
    meshes: meshes.map((m) => m.obj),
    skeletons,
    ownedMaterials,
    animations: template.animations
  };
}

function findKeyframeInterval(times, t) {
  const n = times.length;
  if (n <= 1 || t <= times[0]) return [0, 0, 0];
  if (t >= times[n - 1]) return [n - 1, n - 1, 0];
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  const span = times[hi] - times[lo];
  const alpha = span > 1e-6 ? (t - times[lo]) / span : 0;
  return [lo, hi, alpha];
}

export function evaluateAnimationPose(instance, clipName, clipTime, blend = 1.0) {
  const clip = instance.animations[clipName];
  if (!clip) return;
  const nodes = instance.nodeObjects;
  const t = clip.duration > 1e-6 ? ((clipTime % clip.duration) + clip.duration) % clip.duration : 0;
  const k = Math.max(0, Math.min(1, blend));

  for (let i = 0; i < clip.channels.length; i++) {
    const ch = clip.channels[i];
    const obj = nodes[ch.nodeIndex];
    if (!obj) continue;
    const [k0, k1, alpha] = findKeyframeInterval(ch.times, t);
    const vals = ch.values;
    if (ch.path === "rotation") {
      _q0.set(vals[k0 * 4], vals[k0 * 4 + 1], vals[k0 * 4 + 2], vals[k0 * 4 + 3]).normalize();
      if (k1 !== k0 && ch.interpolation !== "STEP") {
        _q1.set(vals[k1 * 4], vals[k1 * 4 + 1], vals[k1 * 4 + 2], vals[k1 * 4 + 3]).normalize();
        _q0.slerp(_q1, alpha);
      }
      if (k >= 0.999) obj.quaternion.copy(_q0);
      else obj.quaternion.slerp(_q0, k);
    } else if (ch.path === "translation") {
      _v0.set(vals[k0 * 3], vals[k0 * 3 + 1], vals[k0 * 3 + 2]);
      if (k1 !== k0 && ch.interpolation !== "STEP") {
        _v1.set(vals[k1 * 3], vals[k1 * 3 + 1], vals[k1 * 3 + 2]);
        _v0.lerp(_v1, alpha);
      }
      if (k >= 0.999) obj.position.copy(_v0);
      else obj.position.lerp(_v0, k);
    } else if (ch.path === "scale") {
      _v0.set(vals[k0 * 3], vals[k0 * 3 + 1], vals[k0 * 3 + 2]);
      if (k1 !== k0 && ch.interpolation !== "STEP") {
        _v1.set(vals[k1 * 3], vals[k1 * 3 + 1], vals[k1 * 3 + 2]);
        _v0.lerp(_v1, alpha);
      }
      if (k >= 0.999) obj.scale.copy(_v0);
      else obj.scale.lerp(_v0, k);
    }
  }
}

export class GLTFLoader {
  constructor() {
    this._cache = new Map();
    this._serialTail = Promise.resolve();
  }

  async loadTemplate(url) {
    if (this._cache.has(url)) {
      return this._cache.get(url);
    }
    const loadOne = async () => {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Failed to fetch GLB model ${url}: ${res.status}`);
      }
      const buf = await res.arrayBuffer();
      const template = parseGLBTemplate(buf);
      await decodeTemplateTextures(template);
      if (IS_MOBILE_GLTF) {
        await new Promise((r) => setTimeout(r, 16));
      }
      return template;
    };
    const promise = IS_MOBILE_GLTF
      ? (this._serialTail = this._serialTail.then(loadOne, loadOne))
      : loadOne();
    this._cache.set(url, promise);
    try {
      return await promise;
    } catch (err) {
      this._cache.delete(url);
      throw err;
    }
  }

  releaseUnused(keepUrls = new Set()) {
    for (const [url, promise] of [...this._cache.entries()]) {
      if (keepUrls.has(url)) continue;
      this._cache.delete(url);
      Promise.resolve(promise).then((tpl) => {
        for (const tex of tpl?.textures || []) tex?.dispose?.();
        if (tpl) tpl.textures = [];
      }).catch(() => {});
    }
  }

  async loadAvatar(url, options = {}) {
    const template = await this.loadTemplate(url);
    return instantiateGLB(template, options);
  }
}
