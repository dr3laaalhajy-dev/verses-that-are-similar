// Off-thread gzip decompression and byte-prediction decoding for .bin light fields
self.onmessage = async (event) => {
  const { id, url, name, downsample } = event.data;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Failed to fetch " + url + " (" + res.status + ")");
    const srcStream = res.body || (await res.blob()).stream();
    const stream = srcStream.pipeThrough(new DecompressionStream("gzip"));
    const raw = new Uint8Array(await new Response(stream).arrayBuffer());
    const [width, height, depth] = new Uint32Array(raw.buffer, 0, 3);
    const lamps = name === "/lamps.bin";
    const transfer = name === "/transfer.bin";
    const n = width * height * depth;
    const header = lamps ? 12 + 16 * depth : 12;
    if (raw.length !== header + n * (lamps ? 1 : 4)) {
      throw new Error("ملف الإضاءة غير مكتمل: " + name);
    }
    if (lamps) {
      for (let j = header; j < raw.length; j += width) {
        for (let i = j + 1; i < j + width; i++) {
          raw[i] = (raw[i] + raw[i - 1]) & 255;
        }
      }
      self.postMessage({ id, buffer: raw.buffer }, [raw.buffer]);
      return;
    }
    const length = width * height;
    for (let j = header; j < raw.length; j += length) {
      for (let i = j + width; i < j + length; i++) {
        raw[i] = (raw[i] + raw[i - width]) & 255;
      }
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
      self.postMessage({ id, buffer: bytes.buffer }, [bytes.buffer]);
      return;
    }

    const bytes = new Uint8Array(raw.length);
    bytes.set(raw.subarray(0, header));
    for (let i = header, j = header; i < header + n; i++, j += 4) {
      const green = raw[i + n];
      const base = transfer ? green : 0;
      bytes[j] = (raw[i] + base) & 255;
      bytes[j + 1] = green;
      bytes[j + 2] = (raw[i + 2 * n] + base) & 255;
      bytes[j + 3] = raw[i + 3 * n];
    }
    self.postMessage({ id, buffer: bytes.buffer }, [bytes.buffer]);
  } catch (err) {
    self.postMessage({ id, error: err?.message || String(err) });
  }
};
