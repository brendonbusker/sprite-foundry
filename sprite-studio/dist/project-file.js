// A short header precedes a UTF-8 manifest and length-delimited pixel and media blobs.
// Media stays binary, and an original video can be sliced directly from the file.
import { zlibSync, unzlibSync } from "./vendor/fflate.js";

const magic = new TextEncoder().encode("SPRITEFOUNDRY\n");
const headerSize = magic.length + 8;
const maxManifest = 64 * 1024 * 1024;
const maxPixels = 384 * 1024 * 1024;
// Some canvas engines round translucent RGB differently. Keep the original
// asset when a restored canvas has such rounding and has not since been edited.
const roundedCanvases = new WeakMap();
const invalid = () => Error("This project is incomplete or damaged.");
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n >>> 0;
});

function updateCRC(crc, bytes) {
  for (let i = 0; i < bytes.length; i++)
    crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return crc;
}

async function checksum(blob, signal) {
  let crc = -1;
  const blockSize = 4 * 1024 * 1024;
  for (let offset = 0; offset < blob.size; offset += blockSize) {
    signal?.throwIfAborted();
    const part = blob.slice(offset, offset + blockSize);
    crc = updateCRC(crc, new Uint8Array(await part.arrayBuffer()));
  }
  return ~crc >>> 0;
}

function checkPixels(asset, total) {
  const { width, height } = asset;
  if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 32768))
    throw invalid();
  total += width * height;
  if (total > maxPixels)
    throw Error(
      "This project contains more decoded image data than the studio can open at once.",
    );
  return total;
}

export async function encodeProject(workspace, { signal, onProgress } = {}) {
  const ids = new Map(),
    originals = [];
  // Freeze the metadata and register shared canvases before the first await.
  const state = JSON.parse(
    JSON.stringify(workspace, (key, value) => {
      if (!(value instanceof HTMLCanvasElement) && !(value instanceof Blob))
        return value;
      if (!ids.has(value)) {
        ids.set(value, originals.length);
        originals.push(value);
      }
      return { $asset: ids.get(value) };
    }),
  );
  const assets = [],
    parts = [];
  let pixels = 0;
  for (const item of originals) {
    signal?.throwIfAborted();
    onProgress?.(parts.length + 1, originals.length);
    let blob, info, crc32;
    if (item instanceof HTMLCanvasElement) {
      info = { kind: "rgba-deflate", width: item.width, height: item.height };
      pixels = checkPixels(info, pixels);
      // Native PNG round trips can change translucent RGB values in some
      // browser engines, which can change an entire adaptive palette.
      const { data } = item
        .getContext("2d")
        .getImageData(0, 0, item.width, item.height);
      const saved = roundedCanvases.get(item);
      if (
        saved &&
        saved.width === item.width &&
        saved.height === item.height &&
        updateCRC(-1, data) === saved.readbackCRC
      ) {
        blob = saved.blob;
        crc32 = saved.crc32;
      } else if (typeof CompressionStream === "function") {
        const stream = new Blob([data])
          .stream()
          .pipeThrough(new CompressionStream("deflate"), { signal });
        try {
          blob = await new Response(stream).blob();
        } catch (error) {
          // Response.blob() may surface an aborted stream as a network error.
          signal?.throwIfAborted();
          throw error;
        }
      } else {
        blob = new Blob([zlibSync(new Uint8Array(data.buffer))]);
      }
    } else {
      blob = item;
      info = {
        kind: "file",
        name: item.name || "source-video",
        type: item.type,
        lastModified: item.lastModified ?? 0,
      };
    }
    assets.push({
      ...info,
      bytes: blob.size,
      crc32: crc32 ?? (await checksum(blob, signal)),
    });
    parts.push(blob);
  }
  const manifest = new TextEncoder().encode(
    JSON.stringify({ version: 1, state, assets }),
  );
  if (manifest.length > maxManifest)
    throw Error("The project settings exceed the supported size.");
  const header = new Uint8Array(headerSize),
    view = new DataView(header.buffer);
  header.set(magic);
  view.setUint32(magic.length, manifest.length);
  view.setUint32(magic.length + 4, ~updateCRC(-1, manifest) >>> 0);
  signal?.throwIfAborted();
  return new Blob([header, manifest, ...parts], {
    type: "application/octet-stream",
  });
}

async function decodeCanvas(blob, { width, height, crc32 }, signal) {
  const image = new ImageData(width, height);
  if (typeof DecompressionStream === "function") {
    const reader = blob
      .stream()
      .pipeThrough(new DecompressionStream("deflate"), { signal })
      .getReader();
    let offset = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value.length > image.data.length - offset) throw invalid();
        image.data.set(value, offset);
        offset += value.length;
      }
      if (offset !== image.data.length) throw invalid();
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  } else {
    const bytes = unzlibSync(new Uint8Array(await blob.arrayBuffer()), {
      out: new Uint8Array(image.data.buffer),
    });
    if (bytes.length !== image.data.length) throw invalid();
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.putImageData(image, 0, 0);
  for (let i = 3; i < image.data.length; i += 4) {
    if (image.data[i] === 0 || image.data[i] === 255) continue;
    const readback = ctx.getImageData(0, 0, width, height).data;
    const rendered = new Uint32Array(readback.buffer);
    const original = new Uint32Array(image.data.buffer);
    if (rendered.some((value, i) => value !== original[i])) {
      roundedCanvases.set(canvas, {
        blob,
        crc32,
        width,
        height,
        readbackCRC: updateCRC(-1, readback),
      });
    }
    break;
  }
  return canvas;
}

export async function decodeProject(file, { signal, onProgress } = {}) {
  const bytes = new Uint8Array(await file.slice(0, headerSize).arrayBuffer());
  if (bytes.length !== headerSize || !magic.every((v, i) => bytes[i] === v))
    throw Error("Choose a Sprite Foundry .spritefoundry project.");
  const header = new DataView(bytes.buffer);
  const length = header.getUint32(magic.length);
  let offset = headerSize + length;
  if (!length || length > maxManifest || offset > file.size) throw invalid();
  const meta = new Uint8Array(
    await file.slice(headerSize, offset).arrayBuffer(),
  );
  if (~updateCRC(-1, meta) >>> 0 !== header.getUint32(magic.length + 4))
    throw invalid();
  const manifest = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(meta),
  );
  if (manifest?.version !== 1)
    throw Error("This project version is not supported by this studio.");
  if (!manifest.state || !Array.isArray(manifest.assets)) throw invalid();
  let pixels = 0;
  const blobs = manifest.assets.map((info) => {
    if (
      !info ||
      !Number.isSafeInteger(info.bytes) ||
      info.bytes < 0 ||
      !Number.isInteger(info.crc32) ||
      info.bytes > file.size - offset
    )
      throw invalid();
    if (info.kind === "rgba-deflate") pixels = checkPixels(info, pixels);
    else if (
      info.kind !== "file" ||
      typeof info.name !== "string" ||
      typeof info.type !== "string" ||
      !Number.isFinite(info.lastModified)
    )
      throw invalid();
    const start = offset;
    offset += info.bytes;
    return file.slice(
      start,
      offset,
      info.kind === "rgba-deflate" ? "application/octet-stream" : info.type,
    );
  });
  if (offset !== file.size) throw invalid();
  const assets = [];
  for (const [i, blob] of blobs.entries()) {
    signal?.throwIfAborted();
    onProgress?.(i + 1, blobs.length);
    const info = manifest.assets[i];
    if ((await checksum(blob, signal)) !== info.crc32) throw invalid();
    assets.push(
      info.kind === "rgba-deflate"
        ? await decodeCanvas(blob, info, signal)
        : new File([blob], info.name, {
            type: info.type,
            lastModified: info.lastModified,
          }),
    );
  }
  function restore(value) {
    if (value === null || typeof value !== "object") return value;
    if (Object.hasOwn(value, "$asset")) {
      if (
        !Number.isInteger(value.$asset) ||
        !assets[value.$asset] ||
        Object.keys(value).length !== 1
      )
        throw invalid();
      return assets[value.$asset];
    }
    for (const key of Object.keys(value)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype")
        throw invalid();
      value[key] = restore(value[key]);
    }
    return value;
  }
  signal?.throwIfAborted();
  return restore(manifest.state);
}
