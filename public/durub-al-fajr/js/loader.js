// External asset loader with WebP resolution, off-thread .bin field decoding,
// and adaptive concurrency + mobile downsampling for mobile and desktop browsers.

function isMobileSafeMode() {
  try {
    return typeof sessionStorage !== "undefined" && sessionStorage.getItem("durub_mobile_safe") === "1";
  } catch {
    return false;
  }
}

export function durubAssetUrl(name) {
  if (name.startsWith("/maps/")) {
    const dir = isMobileEnv() && isMobileSafeMode() ? "assets/textures-mobile/" : "assets/textures/";
    return dir + name.slice(6).replace(/\.jpe?g$/i, ".webp");
  }
  if (name.startsWith("/audio/")) {
    return "assets/audio/" + name.slice(7);
  }
  if (name.endsWith(".bin")) {
    return "assets/data/" + name.replace(/^\/+/, "");
  }
  return name.replace(/^\/+/, "");
}

export function durubSky(name) {
  return durubAssetUrl(name);
}

function isMobileEnv() {
  return (
    typeof window !== "undefined" &&
    (window.matchMedia?.("(pointer: coarse)")?.matches ||
      /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent))
  );
}

export function durubOptimalConcurrency() {
  const cores = typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
  return isMobileEnv() ? 2 : Math.min(6, Math.max(3, cores));
}

async function decodeFieldMainThread(name, url, downsample = false) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Missing local asset " + name);
  const srcStream = res.body || (await res.blob()).stream();
  const stream = srcStream.pipeThrough(new DecompressionStream("gzip"));
  const raw = new Uint8Array(await new Response(stream).arrayBuffer());
  const [width, height, depth] = new Uint32Array(raw.buffer, 0, 3);
  const lamps = name === "/lamps.bin";
  const transfer = name === "/transfer.bin";
  const n = width * height * depth;
  const header = lamps ? 12 + 16 * depth : 12;
  if (raw.length !== header + n * (lamps ? 1 : 4)) {
    throw new Error("ملف الإضاءة غير مكتمل");
  }
  if (lamps) {
    for (let j = header; j < raw.length; j += width) {
      for (let i = j + 1; i < j + width; i++) raw[i] += raw[i - 1];
    }
    return raw.buffer;
  }
  const length = width * height;
  for (let j = header; j < raw.length; j += length) {
    for (let i = j + width; i < j + length; i++) raw[i] += raw[i - width];
  }
  if (downsample && (width & 1) === 0 && (height & 1) === 0) {
    const w2 = width >> 1;
    const h2 = height >> 1;
    const n2 = w2 * h2 * depth;
    const bytes = new Uint8Array(header + n2 * 4);
    new Uint32Array(bytes.buffer, 0, 3).set([w2, h2, depth]);
    let out = header;
    for (let z = 0; z < depth; z++) {
      const zOff = header + z * length;
      for (let y = 0; y < h2; y++) {
        const rowOff = zOff + (y << 1) * width;
        for (let x = 0; x < w2; x++) {
          const i = rowOff + (x << 1);
          const green = raw[i + n];
          const base = transfer ? green : 0;
          bytes[out++] = (raw[i] + base) & 255;
          bytes[out++] = green;
          bytes[out++] = (raw[i + 2 * n] + base) & 255;
          bytes[out++] = raw[i + 3 * n];
        }
      }
    }
    return bytes.buffer;
  }
  const bytes = new Uint8Array(raw.length);
  bytes.set(raw.subarray(0, header));
  for (let i = header, j = header; i < header + n; i++, j += 4) {
    const green = raw[i + n];
    const base = transfer ? green : 0;
    bytes[j] = raw[i] + base;
    bytes[j + 1] = green;
    bytes[j + 2] = raw[i + 2 * n] + base;
    bytes[j + 3] = raw[i + 3 * n];
  }
  return bytes.buffer;
}

let workerInstance = null;
let workerJobId = 0;
const workerCallbacks = new Map();

export function durubReleaseLoader() {
  if (workerInstance) {
    try {
      workerInstance.terminate();
    } catch {}
    workerInstance = null;
  }
  workerCallbacks.clear();
}

function decodeFieldInWorker(name, url, downsample = false) {
  if (typeof Worker === "undefined") return decodeFieldMainThread(name, url, downsample);
  try {
    if (!workerInstance) {
      workerInstance = new Worker(new URL("./field-worker.js", import.meta.url));
      workerInstance.onmessage = (e) => {
        const { id, buffer, error } = e.data;
        const cb = workerCallbacks.get(id);
        if (!cb) return;
        workerCallbacks.delete(id);
        if (error) cb.reject(new Error(error));
        else cb.resolve(buffer);
      };
      workerInstance.onerror = (err) => {
        for (const [, cb] of workerCallbacks) {
          cb.reject(new Error(err?.message || "Worker error"));
        }
        workerCallbacks.clear();
        workerInstance = null;
      };
    }
    return new Promise((resolve, reject) => {
      const id = ++workerJobId;
      workerCallbacks.set(id, { resolve, reject });
      const absoluteUrl = new URL(url, window.location.href).href;
      workerInstance.postMessage({ id, url: absoluteUrl, name, downsample });
    }).catch(() => decodeFieldMainThread(name, url, downsample));
  } catch {
    return decodeFieldMainThread(name, url, downsample);
  }
}

export async function durubResource(name) {
  const url = durubAssetUrl(name);
  if (name.endsWith(".bin")) {
    const devMem = typeof navigator !== "undefined" && navigator.deviceMemory ? navigator.deviceMemory : null;
    const isIOS = typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const lowMemMobile = isMobileEnv() && (isMobileSafeMode() || isIOS || (devMem !== null && devMem < 4));
    const downsample = lowMemMobile && (name === "/probes.bin" || name === "/transfer.bin");
    const buffer = await decodeFieldInWorker(name, url, downsample);
    return { ok: true, arrayBuffer: async () => buffer };
  }
  const res = await fetch(url);
  if (!res.ok) return { ok: false };
  return res;
}
