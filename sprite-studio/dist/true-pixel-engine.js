import { newCanvas, processFrames, alphaBounds, borderColor } from "./pipeline.js";
import { quantize } from "./vendor/gifenc.js";

const colors = (s) =>
  s
    .trim()
    .split(/\s+/)
    .map((hex) =>
      hex
        .replace("#", "")
        .match(/../g)
        .map((byte) => parseInt(byte, 16)),
    );
export const presets = {
  "PICO-8": colors(
    "000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8 ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa",
  ),
  "Sweetie-16": colors(
    "1a1c2c 5d275d b13e53 ef7d57 ffcd75 a7f070 38b764 257179 29366f 3b5dc9 41a6f6 73eff7 f4f4f4 94b0c2 566c86 333c57",
  ),
  "Endesga 32": colors(
    "be4a2f d77643 ead4aa e4a672 b86f50 733e39 3e2731 a22633 e43b44 f77622 feae34 fee761 63c74d 3e8948 265c42 193c3e 124e89 0099db 2ce8f5 ffffff c0cbdc 8b9bb4 5a6988 3a4466 262b44 181425 ff0044 68386c b55088 f6757a e8b796 c28569",
  ),
  "Neon 5": colors("19152e 58437e ce4e86 4fddce fff1cb"),
  // SLSO8 by Luis Miguel Maldonado: https://lospec.com/palette-list/slso8
  SLSO8: colors("0d2b45 203c56 544e68 8d697a d08159 ffaa5e ffd4a3 ffecd6"),
  "Game Boy": colors("0f380f 306230 8bac0f 9bbc0f"),
  CGA: colors(
    "000000 0000aa 00aa00 00aaaa aa0000 aa00aa aa5500 aaaaaa 555555 5555ff 55ff55 55ffff ff5555 ff55ff ffff55 ffffff",
  ),
  NES: colors(
    "000000 626262 001fb2 2404c8 5200b2 730076 800024 730b00 522800 244400 005700 005c00 005324 003c76 ababab 0d57ff 4b30ff 8a13ff bc08d6 d21269 c72e00 9d5400 607b00 209800 00a300 009942 007db4 ffffff 53aeff 9085ff d365ff ff57ff ff5dcf ff7757 fa9e00 bdc700 7ae700 43f611 26ef7e 2cd5f6 4e4e4e b6e1ff ced1ff e9c3ff ffbaff ffbdf4 ffc6c3 ffd59a e9e681 cef481 b6fb9a a9fac3 a9f0f4 b8b8b8",
  ),
  Grayscale: Array.from({ length: 8 }, (_, i) =>
    Array(3).fill(Math.round((i * 255) / 7)),
  ),
  "1-bit": [
    [0, 0, 0],
    [255, 255, 255],
  ],
};
export const maxGapFillArea = 10;
export const pixelDefaults = {
  width: 64,
  height: 64,
  lock: true,
  fit: "animation",
  sampling: "area",
  cap: 512,
  palette: "Auto extract",
  colors: 16,
  gbaEntries: 16,
  shared: true,
  dither: "none",
  intensity: 65,
  edge: false,
  edgeStrength: 65,
  outline: false,
  outlineThreshold: 35,
  outlineOpacity: 70,
  outlineColor: "#161523",
  contrast: 0,
  brightness: 0,
  hardAlpha: true,
  alphaCutoff: 128,
  gapFillMaxArea: 0,
  background: "keep",
  removedColors: [],
  key: "#00ff00",
  tolerance: 20,
  prekey: true,
  despill: true,
  passes: 2,
  temporal: true,
  stability: 55,
  auto: true,
  scale: 4,
  fps: 12,
  loop: true,
  align: "center",
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pixels = (frame) =>
  frame
    .getContext("2d", { willReadFrequently: true })
    .getImageData(0, 0, frame.width, frame.height);
const paint = (frame, image) => {
  frame.getContext("2d").putImageData(image, 0, 0);
  return frame;
};
const rgb = (hex) => colors(hex)[0];
const yieldUI = () => new Promise((ok) => setTimeout(ok, 0));
function modeResize(src, w, h, limit) {
  const cap = clamp(Number(limit) || 512, 256, 1024),
    ratio = Math.min(1, cap / Math.max(src.width, src.height));
  let input = src;
  if (ratio < 1) {
    input = newCanvas(
      Math.max(1, Math.round(src.width * ratio)),
      Math.max(1, Math.round(src.height * ratio)),
    );
    input.getContext("2d").drawImage(src, 0, 0, input.width, input.height);
  }
  const { data, width: sw, height: sh } = pixels(input),
    out = newCanvas(w, h),
    dest = out.getContext("2d").createImageData(w, h);
  // Count color bins per target cell. Unlike a box average this preserves the
  // prevailing edge or flat color, including transparent background pixels.
  const counts = new Uint16Array(4097),
    touched = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const left = Math.floor((x * sw) / w),
        top = Math.floor((y * sh) / h),
        right = Math.min(
          sw,
          Math.max(left + 1, Math.floor(((x + 1) * sw) / w)),
        ),
        bottom = Math.min(
          sh,
          Math.max(top + 1, Math.floor(((y + 1) * sh) / h)),
        );
      let best = 0,
        at = 0,
        high = 0;
      const stride = Math.max(
        1,
        Math.ceil(Math.max(right - left, bottom - top) / 40),
      );
      for (let yy = top; yy < bottom; yy += stride)
        for (let xx = left; xx < right; xx += stride) {
          const i = (yy * sw + xx) * 4,
            k =
              data[i + 3] < 96
                ? 4096
                : ((data[i] >> 4) << 8) |
                  ((data[i + 1] >> 4) << 4) |
                  (data[i + 2] >> 4);
          if (!counts[k]) touched.push(k);
          const n = ++counts[k];
          if (n > high) {
            best = k;
            at = i;
            high = n;
          }
        }
      if (best !== 4096)
        dest.data.set(data.subarray(at, at + 4), (y * w + x) * 4);
      for (const k of touched) counts[k] = 0;
      touched.length = 0;
    }
  return paint(out, dest);
}
function resize(src, s) {
  const w = clamp(Math.round(s.width), 1, 512),
    h = clamp(Math.round(s.height), 1, 512),
    stretch = s.fit === "stretch";
  const ratio = Math.min(w / src.width, h / src.height),
    rw = stretch ? w : Math.max(1, Math.round(src.width * ratio)),
    rh = stretch ? h : Math.max(1, Math.round(src.height * ratio));
  const c = newCanvas(w, h),
    g = c.getContext("2d", { willReadFrequently: true });
  g.imageSmoothingEnabled = s.sampling === "area";
  g.imageSmoothingQuality = "high";
  const x = Math.floor((w - rw) / 2),
    y = s.align === "feet" ? h - rh : Math.floor((h - rh) / 2);
  if (s.sampling === "mode") g.drawImage(modeResize(src, rw, rh, s.cap), x, y);
  else g.drawImage(src, x, y, rw, rh);
  return {
    canvas: c,
    placement: { x, y, w: rw, h: rh },
    // The longer stretch axis sets a common preview scale while retaining
    // square target pixels and the aspect ratio of the unmodified source.
    scale: stretch ? Math.max(w / src.width, h / src.height) : ratio,
  };
}
const fullRect = (canvas) => ({
  x: 0,
  y: 0,
  w: canvas.width,
  h: canvas.height,
});
const emptyRect = () => ({ x: 0, y: 0, w: 1, h: 1 });
function crop(src, b) {
  if (!b) return newCanvas(1, 1);
  const out = newCanvas(b.w, b.h);
  out.getContext("2d").drawImage(src, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  return out;
}
async function cutout(src, s, signal) {
  if (s.background === "keep") return src;
  const [f] = await processFrames([src], {
    background: s.background,
    keyColor: s.key,
    tolerance: s.tolerance,
    feather: 4,
    despill: s.despill,
    signal,
  });
  if (s.despill && s.passes > 0 && s.background !== "neural") {
    const im = pixels(f),
      d = im.data,
      w = f.width,
      h = f.height;
    let key = rgb(s.key);
    if (s.background === "green") key = [0, 255, 0];
    else if (s.background === "blue") key = [0, 0, 255];
    else if (s.background === "auto") {
      const srcIm = pixels(src);
      const detected = borderColor(srcIm.data, srcIm.width, srcIm.height);
      if (!detected) return f;
      key = detected;
    }
    const primary = key.indexOf(Math.max(...key)),
      second = (primary + 1) % 3,
      third = (primary + 2) % 3;
    // A distance field lets edge cleanup reach N pixels from clear regions
    // without repeatedly traversing large source images.
    const distance = new Uint8Array(w * h);
    distance.fill(255);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const n = y * w + x;
        distance[n] =
          d[n * 4 + 3] < 96
            ? 0
            : Math.min(
                x ? distance[n - 1] + 1 : 1,
                y ? distance[n - w] + 1 : 1,
                255,
              );
      }
    for (let y = h - 1; y >= 0; y--)
      for (let x = w - 1; x >= 0; x--) {
        const n = y * w + x;
        distance[n] = Math.min(
          distance[n],
          x < w - 1 ? distance[n + 1] + 1 : 1,
          y < h - 1 ? distance[n + w] + 1 : 1,
        );
        const p = n * 4;
        if (distance[n] && distance[n] <= s.passes && d[p + 3]) {
          const other = Math.max(d[p + second], d[p + third]),
            excess = d[p + primary] - other;
          if (excess > 0 && Math.max(...key) - Math.min(...key) > 35)
            d[p + primary] -=
              excess * (1 - distance[n] / (Number(s.passes) + 1));
        }
      }
    paint(f, im);
  }
  return f;
}
async function prepareSource(frame, s, { signal, preparedSourceCache: cache }) {
  if (s.background === "keep" || (!s.prekey && s.background !== "neural"))
    return frame;
  if (cache?.frame !== frame) return cutout(frame, s, signal);
  // Resolution changes can share the selected frame's full-size matte.
  // The same in-flight job may serve a draft and the subsequent full conversion.
  const key = [s.background, s.key, s.tolerance, s.despill, s.passes].join("|");
  let entry = cache.entry;
  if (entry?.source !== frame || entry.key !== key) {
    entry = { source: frame, key, task: cutout(frame, s) };
    cache.entry = entry;
  }
  let prepared;
  try {
    prepared = await entry.task;
  } catch (error) {
    if (entry === cache.entry) delete cache.entry;
    throw error;
  }
  signal?.throwIfAborted();
  return prepared;
}
function enhance(im, s) {
  if (!s.edge && !s.outline) return im;
  const d = im.data,
    w = im.width,
    h = im.height;
  const original = d.slice(),
    k = Number(s.edgeStrength) / 100,
    ink = rgb(s.outlineColor),
    edge = s.edge,
    outline = s.outline,
    threshold = s.outlineThreshold * 2.55,
    opacity = s.outlineOpacity / 100,
    stride = 4 * w;
  for (let y = 0; y < h; y++) {
    const row = y * stride;
    for (let x = 0; x < w; x++) {
      const i = row + x * 4;
      if (d[i + 3] === 0) continue;
      const r0 = original[i],
        g0 = original[i + 1],
        b0 = original[i + 2];
      let diff = 0,
        mr = 0,
        mg = 0,
        mb = 0,
        count = 0;
      for (let dir = 0; dir < 4; dir++) {
        const j =
          dir === 0
            ? x
              ? i - 4
              : -1
            : dir === 1
              ? x < w - 1
                ? i + 4
                : -1
              : dir === 2
                ? y
                  ? i - stride
                  : -1
                : y < h - 1
                  ? i + stride
                  : -1;
        if (j < 0 || original[j + 3] < 48) {
          diff = 255;
          continue;
        }
        count++;
        const nr = original[j],
          ng = original[j + 1],
          nb = original[j + 2];
        mr += nr;
        mg += ng;
        mb += nb;
        const dr = nr > r0 ? nr - r0 : r0 - nr;
        const dg = ng > g0 ? ng - g0 : g0 - ng;
        const db = nb > b0 ? nb - b0 : b0 - nb;
        if (dr > diff) diff = dr;
        if (dg > diff) diff = dg;
        if (db > diff) diff = db;
      }
      let vr = r0,
        vg = g0,
        vb = b0;
      if (edge && count) {
        const inv = 1 / count;
        vr += (vr - mr * inv) * k;
        vg += (vg - mg * inv) * k;
        vb += (vb - mb * inv) * k;
      }
      if (outline && diff > threshold) {
        vr += (ink[0] - vr) * opacity;
        vg += (ink[1] - vg) * opacity;
        vb += (ink[2] - vb) * opacity;
      }
      d[i] = vr;
      d[i + 1] = vg;
      d[i + 2] = vb;
    }
  }
  return im;
}
function adjustTone(im, s) {
  if (!Number(s.contrast) && !Number(s.brightness)) return im;
  const gain = (Number(s.contrast) + 100) / (100 - Number(s.contrast) * 0.7),
    bias = Number(s.brightness) * 1.5;
  const tone = Uint8ClampedArray.from({ length: 256 }, (_, v) =>
    Math.round((v - 128) * gain + 128 + bias),
  );
  const data = im.data;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    data[i] = tone[data[i]];
    data[i + 1] = tone[data[i + 1]];
    data[i + 2] = tone[data[i + 2]];
  }
  return im;
}
const rgb555Channel = Uint8Array.from({ length: 256 }, (_, value) =>
  Math.round((Math.round((value * 31) / 255) * 255) / 31),
);
const colorKey = (r, g, b) => (r << 16) | (g << 8) | b;
export function paletteColorLimit(s) {
  // Entry zero in an SNES or GBA sprite palette is transparent.
  if (s.palette === "SNES") return 15;
  if (s.palette === "GBA") return Number(s.gbaEntries) === 256 ? 255 : 15;
  return presets[s.palette]?.length ?? clamp(Math.round(s.colors), 2, 256);
}
function paletteFrom(images, s) {
  const rgb555 = s.palette === "SNES" || s.palette === "GBA";
  const limit = paletteColorLimit(s);
  const exact = new Map();
  let visible = 0;
  for (const { data } of images) {
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      visible++;
      if (exact.size > limit) continue;
      const r = rgb555 ? rgb555Channel[data[i]] : data[i],
        g = rgb555 ? rgb555Channel[data[i + 1]] : data[i + 1],
        b = rgb555 ? rgb555Channel[data[i + 2]] : data[i + 2];
      const key = colorKey(r, g, b);
      if (!exact.has(key)) exact.set(key, [r, g, b]);
    }
  }
  if (exact.size <= limit) return [...exact.values()];
  const stride = Math.ceil(visible / 42000);
  const sample = new Uint8Array(Math.ceil(visible / stride) * 4);
  // A fixed offset may only see one color in stripes or dither patterns.
  // Choose one visible pixel per block with a repeatable, varying offset.
  let seed = 0x6d2b79f5;
  function sampleIndex(start) {
    if (stride === 1) return start;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const length = Math.min(stride, visible - start);
    return start + Math.floor((seed / 0x100000000) * length);
  }
  let visibleIndex = 0,
    written = 0,
    next = sampleIndex(0);
  for (const im of images) {
    const d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      if (visibleIndex++ !== next) continue;
      sample[written++] = d[i];
      sample[written++] = d[i + 1];
      sample[written++] = d[i + 2];
      sample[written++] = 255;
      if (written < sample.length) next = sampleIndex((written / 4) * stride);
    }
  }
  const reduced = quantize(sample, limit, {
    format: "rgb565",
  }).map((c) => c.slice(0, 3));
  if (!rgb555) return reduced;
  exact.clear();
  for (const c of reduced) {
    const rgb = c.map((byte) => rgb555Channel[byte]);
    exact.set(colorKey(...rgb), rgb);
  }
  return [...exact.values()];
}
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const linearSRGB = Float64Array.from({ length: 256 }, (_, byte) => {
  const s = byte / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});
const labCurve = (t) =>
  t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116;
const cos26 = Math.cos((26 * Math.PI) / 180),
  sin26 = Math.sin((26 * Math.PI) / 180);

// Match in DIN99b perceptual space (Cui et al., doi:10.1002/col.10066).
// Comparing gamma-encoded RGB weighted toward green often turns tans and blues gray.
function perceptualColor([red, green, blue]) {
  const r = linearSRGB[red],
    g = linearSRGB[green],
    b = linearSRGB[blue];
  const x = labCurve((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047),
    y = labCurve(0.2126729 * r + 0.7151522 * g + 0.072175 * b),
    z = labCurve((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  const lightness = 116 * y - 16,
    aStar = 500 * (x - y),
    bStar = 200 * (y - z);
  const e = cos26 * aStar + sin26 * bStar,
    f = 0.83 * (cos26 * bStar - sin26 * aStar);
  const chroma = Math.hypot(e, f);
  const scale = chroma ? (23 * Math.log1p(0.075 * chroma)) / chroma : 0;
  // The final common rotation of e and f leaves pairwise distances unchanged.
  return [303.67 * Math.log1p(0.0039 * lightness), scale * e, scale * f];
}

function makePaletteMatcher(palette) {
  const coords = palette.map(perceptualColor);
  const len = palette.length;
  const lArr = new Float64Array(len),
    aArr = new Float64Array(len),
    bArr = new Float64Array(len);
  for (let c = 0; c < len; c++) {
    lArr[c] = coords[c][0];
    aArr[c] = coords[c][1];
    bArr[c] = coords[c][2];
  }
  return { lArr, aArr, bArr, len, cache: new Map() };
}

function remap(im, palette, s, matcher = makePaletteMatcher(palette)) {
  const d = im.data,
    w = im.width,
    h = im.height,
    size = w * h;
  const diffusion = s.dither === "floyd",
    ordered = s.dither === "ordered",
    error = diffusion ? new Float32Array(size * 3) : null;
  const { lArr, aArr, bArr, len, cache } = matcher,
    intensity = s.intensity / 100,
    diffScale = intensity / 16;
  const query = [0, 0, 0];
  for (let y = 0, p = 0; y < h; y++) {
    const bayerRow = (y & 3) * 4;
    for (let x = 0; x < w; x++, p++) {
      const i = p * 4;
      if (!d[i + 3]) continue;
      let vr, vg, vb;
      if (diffusion) {
        const ep = p * 3;
        vr = Math.round(clamp(d[i] + error[ep], 0, 255));
        vg = Math.round(clamp(d[i + 1] + error[ep + 1], 0, 255));
        vb = Math.round(clamp(d[i + 2] + error[ep + 2], 0, 255));
      } else if (ordered) {
        const offset = (bayer[bayerRow + (x & 3)] - 7.5) * 4 * intensity;
        vr = Math.round(clamp(d[i] + offset, 0, 255));
        vg = Math.round(clamp(d[i + 1] + offset, 0, 255));
        vb = Math.round(clamp(d[i + 2] + offset, 0, 255));
      } else {
        vr = d[i];
        vg = d[i + 1];
        vb = d[i + 2];
      }
      const key = (vr << 16) | (vg << 8) | vb;
      let index = cache.get(key);
      if (index === undefined) {
        query[0] = vr;
        query[1] = vg;
        query[2] = vb;
        const [lightness, a, b] = perceptualColor(query);
        let best = Infinity;
        for (let c = 0; c < len; c++) {
          const dl = lightness - lArr[c],
            da = a - aArr[c],
            db = b - bArr[c],
            dist = dl * dl + da * da + db * db;
          if (dist < best) {
            index = c;
            best = dist;
          }
        }
        cache.set(key, index);
      }
      const chosen = palette[index];
      if (diffusion) {
        const er = (vr - chosen[0]) * diffScale,
          eg = (vg - chosen[1]) * diffScale,
          eb = (vb - chosen[2]) * diffScale;
        if (x + 1 < w && d[i + 7]) {
          const e1 = (p + 1) * 3;
          error[e1] += er * 7;
          error[e1 + 1] += eg * 7;
          error[e1 + 2] += eb * 7;
        }
        if (y + 1 < h) {
          const below = p + w;
          if (x > 0 && d[(below - 1) * 4 + 3]) {
            const e2 = (below - 1) * 3;
            error[e2] += er * 3;
            error[e2 + 1] += eg * 3;
            error[e2 + 2] += eb * 3;
          }
          if (d[below * 4 + 3]) {
            const e3 = below * 3;
            error[e3] += er * 5;
            error[e3 + 1] += eg * 5;
            error[e3 + 2] += eb * 5;
          }
          if (x + 1 < w && d[(below + 1) * 4 + 3]) {
            const e4 = (below + 1) * 3;
            error[e4] += er;
            error[e4 + 1] += eg;
            error[e4 + 2] += eb;
          }
        }
      }
      d[i] = chosen[0];
      d[i + 1] = chosen[1];
      d[i + 2] = chosen[2];
    }
  }
}
function stabilize(images, s, palettes, shared) {
  if (!s.temporal || images.length < 3 || Number(s.stability) <= 0) return;
  // Replace an isolated one-frame color excursion when its temporal neighbors
  // agree. Never propagate a foreground pixel onto transparent background.
  const copy = images.map((im) => im.data.slice()),
    threshold = 3.1 * Number(s.stability);
  for (let n = 0; n < images.length; n++) {
    if (!s.loop && (n === 0 || n === images.length - 1)) continue;
    const allowed = shared
      ? null
      : new Set(palettes[n].map((rgb) => colorKey(...rgb)));
    const prev = copy[(n + copy.length - 1) % copy.length],
      next = copy[(n + 1) % copy.length],
      out = images[n].data;
    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] < 128 || prev[i + 3] < 128 || next[i + 3] < 128) continue;
      if (
        prev[i] === next[i] &&
        prev[i + 1] === next[i + 1] &&
        prev[i + 2] === next[i + 2] &&
        (!allowed ||
          allowed.has(colorKey(prev[i], prev[i + 1], prev[i + 2]))) &&
        Math.abs(out[i] - prev[i]) +
          Math.abs(out[i + 1] - prev[i + 1]) +
          Math.abs(out[i + 2] - prev[i + 2]) <
          threshold
      )
        out.set(prev.subarray(i, i + 3), i);
    }
  }
}
// The bounded search stops as soon as a gap is too large, reaches the edge,
// or meets a translucent pixel. Diagonal openings count as part of the gap.
function enclosedGap(image, start, limit, neighbors) {
  const { data, width, height } = image;
  const gap = new Set([start]);
  for (const p of gap) {
    const x = p % width;
    if (x === 0 || x === width - 1 || p < width || p >= width * (height - 1))
      return null;
    for (const [step] of neighbors) {
      const next = p + step;
      const alpha = data[4 * next + 3];
      if (alpha === 255) continue;
      if (alpha !== 0) return null;
      gap.add(next);
      if (gap.size > limit) return null;
    }
  }
  return gap;
}

// The middle of a larger hole can have no adjacent artwork. Only original
// opaque perimeter pixels at the shortest distance get a vote for that cell.
function nearestBoundaryOffsets(cell, gap, width, neighbors) {
  const closest = new Set();
  let distance = Infinity;
  const x = cell % width, y = Math.floor(cell / width);
  for (const member of gap) {
    for (const [step] of neighbors) {
      const p = member + step;
      if (gap.has(p)) continue;
      const dx = p % width - x, dy = Math.floor(p / width) - y;
      const squared = dx * dx + dy * dy;
      if (squared < distance) {
        closest.clear();
        distance = squared;
      }
      if (squared === distance) closest.add(p - cell);
    }
  }
  return Array.from(closest, (offset) => [offset, 1]);
}

export function fillTinyGaps(image, maxArea, offsets) {
  const limit = Math.min(maxGapFillArea, Math.trunc(maxArea));
  if (!(limit > 0)) return 0;
  const { data, width, height } = image;
  const neighbors = [
    [-width, 2], [-1, 2], [1, 2], [width, 2],
    [-width - 1, 1], [-width + 1, 1], [width - 1, 1], [width + 1, 1],
  ];
  let filled = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      // An enclosed hole has a left border. Skip transparent background runs.
      if (data[4 * p + 3] || data[4 * (p - 1) + 3] !== 255) continue;
      const gap = enclosedGap(image, p, limit, neighbors);
      if (!gap) continue;
      for (const cell of gap) {
        const votes = new Map();
        const candidates =
          gap.size > neighbors.length && neighbors.every(([step]) => gap.has(cell + step))
            ? nearestBoundaryOffsets(cell, gap, width, neighbors)
            : neighbors;
        let bestScore = 0, donor;
        for (const [step, weight] of candidates) {
          const neighbor = cell + step;
          // Vote with original swatches, even while filling a multi-pixel gap.
          if (gap.has(neighbor)) continue;
          const i = 4 * neighbor;
          const color = colorKey(data[i], data[i + 1], data[i + 2]);
          const score = (votes.get(color) || 0) + weight;
          votes.set(color, score);
          if (score > bestScore) {
            bestScore = score;
            donor = i;
          }
        }
        data.set(data.subarray(donor, donor + 4), 4 * cell);
        offsets?.push(cell);
      }
      filled += gap.size;
    }
  }
  return filled;
}

function paintResult(frame, image, removed, hardAlpha, gapFillMaxArea, offsets) {
  if (removed.size) {
    // At partial opacity the browser's premultiplied canvas can round RGB.
    // Match what the eyedropper samples, keeping other pixels' original bytes.
    const sample = hardAlpha ? image.data : pixels(paint(frame, image)).data;
    for (let i = 0; i < sample.length; i += 4) {
      if (
        sample[i + 3] &&
        removed.has(colorKey(sample[i], sample[i + 1], sample[i + 2]))
      )
        image.data.fill(0, i, i + 4);
    }
  }
  const filled = fillTinyGaps(image, gapFillMaxArea, offsets);
  paint(frame, image);
  return filled;
}

// A repaired hole cannot change the sprite's bounds. Reuse the completed
// frame at its final crop, including temporal colors and exact color removals.
export function previewGapFill(frame, offsets, area) {
  const image = pixels(frame);
  for (const p of offsets) image.data.fill(0, 4 * p, 4 * p + 4);
  const filledPixels = fillTinyGaps(image, area);
  return { canvas: paint(newCanvas(frame.width, frame.height), image), filledPixels };
}

export async function convertPixels(frames, settings = {}, options = {}) {
  if (!frames.length) throw Error("Choose at least one frame to convert.");
  const s = { ...pixelDefaults, ...settings },
    images = [],
    canvases = [],
    geometry = [];
  const report = async (stage, i) => {
    options.signal?.throwIfAborted();
    options.onProgress?.(stage, i, frames.length);
    await yieldUI();
    options.signal?.throwIfAborted();
  };
  for (let i = 0; i < frames.length; i++) {
    await report("Preparing", i + 1);
    let f = await prepareSource(frames[i], s, options);
    let sourceRect = fullRect(f);
    if (s.fit === "stretch") {
      const bounds = alphaBounds(f);
      sourceRect = bounds || emptyRect();
      f = crop(f, bounds);
    }
    const resized = resize(f, s);
    let out = resized.canvas;
    geometry.push({
      source: sourceRect,
      placement: resized.placement,
      output: fullRect(out),
      scale: resized.scale,
    });
    if (!s.prekey && s.background !== "neural")
      out = await cutout(out, s, options.signal);
    // Adjust the input before choosing swatches so named presets stay on-palette.
    const im = adjustTone(enhance(pixels(out), s), s);
    // Pixels omitted from the exported sprite must not consume a palette slot
    // or carry a diffusion error into visible artwork.
    if (s.hardAlpha || s.palette === "SNES")
      for (let a = 3; a < im.data.length; a += 4)
        im.data[a] = im.data[a] && im.data[a] >= s.alphaCutoff ? 255 : 0;
    images.push(im);
    canvases.push(out);
  }
  // Changing dither intensity does not change the palette extracted from the
  // full sequence. Its selected-frame preview can reuse those exact swatches.
  const previewPalette =
    frames.length === 1 ? options.ditherPreviewPalette : null;
  const shared =
    previewPalette ||
    presets[s.palette] ||
    (s.shared ? options.previewFramePalettes?.[0] || paletteFrom(images, s) : null);
  const sharedMatcher = shared ? makePaletteMatcher(shared) : null;
  const palettes = [];
  for (let i = 0; i < images.length; i++) {
    await report("Coloring", i + 1);
    const palette = shared || options.previewFramePalettes?.[i] || paletteFrom([images[i]], s);
    palettes.push(palette);
    remap(images[i], palette, s, sharedMatcher || undefined);
  }
  stabilize(images, s, palettes, shared);
  options.signal?.throwIfAborted();
  const removed = new Set(
    (Array.isArray(s.removedColors) ? s.removedColors : [])
      .filter((hex) => typeof hex === "string" && /^#[0-9a-f]{6}$/i.test(hex))
      .map((hex) => Number.parseInt(hex.slice(1), 16)),
  );
  const filledPixels = [], gapOffsets = [];
  for (let i = 0; i < canvases.length; i++) {
    if (s.gapFillMaxArea > 0) await report("Filling gaps in", i + 1);
    const frame = canvases[i];
    const offsets = options.trackGapPixels ? [] : undefined;
    filledPixels.push(paintResult(
      frame, images[i], removed, s.hardAlpha || s.palette === "SNES", s.gapFillMaxArea, offsets,
    ));
    if (s.fit === "tight") {
      const bounds = alphaBounds(frame);
      geometry[i].output = bounds || emptyRect();
      canvases[i] = crop(frame, bounds);
    }
    if (offsets) {
      const { x, y, w } = geometry[i].output;
      gapOffsets.push(Uint32Array.from(offsets, (p) =>
        (Math.floor(p / frame.width) - y) * w + (p % frame.width) - x));
    }
  }
  return {
    frames: canvases,
    filledPixels,
    gapOffsets,
    geometry,
    palette: palettes[0],
    palettes,
  };
}
