// Pixel data always travels through the pipeline as a sequence of RGBA canvases.
import { createStore } from "./shared/idb.js";
import { backdropNames, paintBackdrop } from "./shared/backdrops.js";
import { clamp, canvasBlob, downloadBlob } from "./shared/dom.js";
export { canvasBlob, downloadBlob };
const MAX_FRAME_PIXELS = 32 * 1024 * 1024;
const MAX_SEQUENCE_PIXELS = 96 * 1024 * 1024;
const MAX_FRAMES = 1200;
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
const ctx = (canvas) => canvas.getContext("2d", { willReadFrequently: true });
const finite = (value, fallback) =>
  value !== "" && Number.isFinite(Number(value)) ? Number(value) : fallback;
const whole = (value, fallback) => Math.round(finite(value, fallback));

function checkDimensions(w, h) {
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w < 1 ||
    h < 1 ||
    w > 16384 ||
    h > 16384 ||
    w * h > MAX_FRAME_PIXELS
  )
    throw new Error(
      "This canvas is too large. Reduce its dimensions or change the sheet layout.",
    );
}
function checkSequence(count, pixels) {
  if (count > MAX_FRAMES || pixels > MAX_SEQUENCE_PIXELS)
    throw new Error(
      "This sequence is too large for the browser. Use fewer frames, a shorter clip, or a smaller working size.",
    );
}
export function newCanvas(w, h) {
  checkDimensions(w, h);
  const result = document.createElement("canvas");
  result.width = w;
  result.height = h;
  return result;
}
function scaledSize(w, h, maxSide) {
  const ratio = maxSide > 0 ? Math.min(1, maxSide / Math.max(w, h)) : 1;
  return [
    Math.max(1, Math.round(w * ratio)),
    Math.max(1, Math.round(h * ratio)),
  ];
}
function copySurface(image, w = image.width, h = image.height) {
  const result = newCanvas(w, h);
  const g = ctx(result);
  g.imageSmoothingEnabled = false;
  g.drawImage(image, 0, 0, w, h);
  return result;
}
async function decodeStill(file, maxSide = 0) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return copySurface(
      image,
      ...scaledSize(image.naturalWidth, image.naturalHeight, maxSide),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function splitSheet(
  image,
  {
    columns = 1,
    rows = 1,
    margin = 0,
    spacing = 0,
    frameCount,
    maxSide = 0,
  } = {},
) {
  const cols = whole(columns, 1),
    lines = whole(rows, 1),
    edge = whole(margin, 0),
    gap = whole(spacing, 0);
  const w = Math.floor((image.width - 2 * edge - (cols - 1) * gap) / cols);
  const h = Math.floor((image.height - 2 * edge - (lines - 1) * gap) / lines);
  if (cols < 1 || lines < 1 || edge < 0 || gap < 0 || w < 1 || h < 1)
    throw new Error("The grid must fit within the source image.");
  const count = clamp(whole(frameCount, cols * lines), 1, cols * lines);
  const [dw, dh] = scaledSize(w, h, maxSide);
  checkSequence(count, count * dw * dh);
  return Array.from({ length: count }, (_, i) => {
    const frame = newCanvas(dw, dh),
      g = ctx(frame);
    g.imageSmoothingEnabled = false;
    g.drawImage(
      image,
      edge + (i % cols) * (w + gap),
      edge + Math.floor(i / cols) * (h + gap),
      w,
      h,
      0,
      0,
      dw,
      dh,
    );
    return frame;
  });
}
function waitForMedia(video, event, signal) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(event, ok);
      video.removeEventListener("error", fail);
      signal?.removeEventListener("abort", abort);
    };
    const ok = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(
        new Error(
          "This browser could not decode the video. Try MP4 (H.264) or WebM.",
        ),
      );
    };
    const abort = () => {
      cleanup();
      reject(new DOMException("Cancelled", "AbortError"));
    };
    const timer = setTimeout(fail, 30000);
    video.addEventListener(event, ok, { once: true });
    video.addEventListener("error", fail, { once: true });
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}
// Start is inclusive and end is exclusive for both preview and extraction.
export function videoSamplingGrid(duration, options = {}) {
  if (!Number.isFinite(duration) || duration <= 0) return null;
  const start = Math.max(0, finite(options.start, 0));
  const end = Math.min(duration, finite(options.end, duration));
  if (end <= start) return null;
  const step = clamp(whole(options.step, 1), 1, 1000);
  const fps = clamp(finite(options.fps, 12), 0.1, 120);
  const fixedCount = options.sampling === "count";
  const count = fixedCount
    ? Math.max(1, whole(options.targetFrames, 8))
    : Math.max(1, Math.ceil(((end - start) * fps) / step - 1e-7));
  const interval = fixedCount ? (end - start) / count : step / fps;
  const timeAt = (index) =>
    Math.max(start, Math.min(end - 0.000001, start + index * interval));
  return { start, end, count, interval, timeAt };
}
async function videoFrames(file, options) {
  const { onProgress, signal } = options;
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const url = URL.createObjectURL(file);
  try {
    const ready = waitForMedia(video, "loadeddata", signal);
    video.src = url;
    await ready;
    // Some MediaRecorder WebM files omit a duration header. Seeking to the end
    // lets the browser determine the actual duration from the stream.
    if (!Number.isFinite(video.duration)) {
      const endSeek = waitForMedia(video, "seeked", signal);
      video.currentTime = 1e9;
      await endSeek;
    }
    if (!Number.isFinite(video.duration) || video.duration <= 0)
      throw new Error(
        "The clip has no readable duration. Re-export it as MP4 or WebM.",
      );
    const grid = videoSamplingGrid(video.duration, options);
    if (!grid)
      throw new Error(
        "Choose an end time after the start and within the clip.",
      );
    const { start, end, count, interval } = grid;
    options.onClipInfo?.({ start, end, count, fps: 1 / interval });
    const [w, h] = scaledSize(
      video.videoWidth,
      video.videoHeight,
      Number(options.maxSide ?? 512),
    );
    checkSequence(count, count * w * h);
    const frames = [];
    for (let i = 0; i < count; i++) {
      signal?.throwIfAborted();
      const time = grid.timeAt(i);
      if (Math.abs(video.currentTime - time) > 0.000001 || video.seeking) {
        const seek = waitForMedia(video, "seeked", signal);
        video.currentTime = Math.max(0, time);
        await seek;
      }
      frames.push(copySurface(video, w, h));
      onProgress?.(i + 1, count);
    }
    return frames;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
async function gifFrames(file, options) {
  const { GifReader } = await import("./vendor/omggif.js");
  const reader = new GifReader(new Uint8Array(await file.arrayBuffer()));
  const { width, height } = reader;
  const count = reader.numFrames();
  if (!count) throw new Error("The GIF has no frames.");
  checkDimensions(width, height);
  const [w, h] = scaledSize(width, height, options.maxSide || 0);
  const step = Math.max(1, whole(options.step, 1));
  checkSequence(Math.ceil(count / step), Math.ceil(count / step) * w * h);
  const pixels = new Uint8ClampedArray(width * height * 4),
    surface = newCanvas(width, height),
    g = ctx(surface),
    frames = [];
  let duration = 0;
  for (let i = 0; i < count; i++) {
    options.signal?.throwIfAborted();
    const info = reader.frameInfo(i);
    // Browsers display GIFs with zero or one centisecond of delay for 100 ms.
    duration += (info.delay < 2 ? 10 : info.delay) / 100;
    const previous = info.disposal === 3 ? pixels.slice() : null;
    reader.decodeAndBlitFrameRGBA(i, pixels);
    if (i % step === 0) {
      g.putImageData(new ImageData(pixels, width, height), 0, 0);
      frames.push(copySurface(surface, w, h));
    }
    if (info.disposal === 2) {
      for (let y = info.y; y < info.y + info.height; y++)
        pixels.fill(
          0,
          (y * width + info.x) * 4,
          (y * width + info.x + info.width) * 4,
        );
    } else if (previous) pixels.set(previous);
    options.onProgress?.(i + 1, count);
    if (i % 8 === 0) await pause();
  }
  if (count > 1)
    options.onClipInfo?.({
      start: 0,
      end: duration,
      count: frames.length,
      fps: frames.length / duration,
    });
  return frames;
}
async function animatedImage(file, options, type) {
  if (
    typeof ImageDecoder === "undefined" ||
    !(await ImageDecoder.isTypeSupported(type))
  )
    return null;
  let decoder;
  try {
    decoder = new ImageDecoder({ data: await file.arrayBuffer(), type });
    await decoder.tracks.ready;
  } catch {
    decoder?.close();
    return null;
  }
  try {
    const count = decoder.tracks.selectedTrack?.frameCount || 0;
    if (count < 2) return null;
    const step = Math.max(1, whole(options.step, 1));
    const frames = [];
    let startTime = 0,
      duration = 0;
    for (let i = 0; i < count; i++) {
      const keep = i % step === 0;
      if (!keep && i !== count - 1) continue;
      options.signal?.throwIfAborted();
      const { image } = await decoder.decode({ frameIndex: i });
      try {
        if (i === 0) startTime = image.timestamp;
        if (i === count - 1 && image.duration > 0)
          duration = (image.timestamp + image.duration - startTime) / 1e6;
        if (keep) {
          const [w, h] = scaledSize(
            image.displayWidth,
            image.displayHeight,
            options.maxSide || 0,
          );
          checkSequence(
            Math.ceil(count / step),
            Math.ceil(count / step) * w * h,
          );
          frames.push(copySurface(image, w, h));
        }
      } finally {
        image.close();
      }
      options.onProgress?.(Math.min(count, i + step), count);
    }
    if (duration > 0)
      options.onClipInfo?.({
        start: 0,
        end: duration,
        count: frames.length,
        fps: frames.length / duration,
      });
    return frames;
  } finally {
    decoder.close();
  }
}
export function isVideo(file) {
  return (
    file.type.startsWith("video/") ||
    /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name || "")
  );
}
export async function importFiles(files, options = {}) {
  const sources = Array.from(files).sort((a, b) =>
    (a.name || "").localeCompare(b.name || "", undefined, { numeric: true }),
  );
  if (!sources.length)
    throw new Error("Choose an image, sprite sheet, or video.");
  const frames = [];
  let totalPixels = 0;
  for (let n = 0; n < sources.length; n++) {
    options.signal?.throwIfAborted();
    const file = sources[n];
    let next;
    if (isVideo(file)) next = await videoFrames(file, options);
    else if (options.mode === "sheet")
      next = splitSheet(await decodeStill(file), options);
    else if (file.type === "image/gif" || /\.gif$/i.test(file.name || ""))
      next = await gifFrames(file, options);
    else {
      const name = file.name || "";
      const type =
        file.type ||
        (/\.webp$/i.test(name)
          ? "image/webp"
          : /\.(png|apng)$/i.test(name)
            ? "image/png"
            : "");
      if (
        (type === "image/webp" ||
          type === "image/png" ||
          type === "image/apng") &&
        options.animated !== false
      )
        next = await animatedImage(
          file,
          options,
          type === "image/apng" ? "image/png" : type,
        );
      if (!next) next = [await decodeStill(file, options.maxSide || 0)];
    }
    totalPixels += next.reduce((sum, f) => sum + f.width * f.height, 0);
    checkSequence(frames.length + next.length, totalPixels);
    frames.push(...next);
    options.onProgress?.(n + 1, sources.length);
  }
  if (!options.deduplicate || frames.length < 2) return frames;
  const kept = [],
    sample = newCanvas(48, 48),
    context = ctx(sample);
  let previous;
  for (const f of frames) {
    options.signal?.throwIfAborted();
    context.clearRect(0, 0, 48, 48);
    context.imageSmoothingEnabled = true;
    context.drawImage(f, 0, 0, 48, 48);
    const current = context.getImageData(0, 0, 48, 48).data;
    let same = !!previous;
    // Compare foreground coverage and premultiplied colors. Ignore colors
    // hidden by alpha, but keep small visible changes in a pixel sprite.
    if (previous) {
      let total = 0,
        occupied = 0;
      for (let p = 0; p < current.length; p += 4) {
        const a = current[p + 3],
          b = previous[p + 3];
        if (a === 0 && b === 0) continue;
        occupied++;
        total += Math.abs(a - b);
        for (let c = 0; c < 3; c++)
          total += Math.abs(current[p + c] * a - previous[p + c] * b) / 255;
      }
      same =
        occupied === 0 ||
        total / (occupied * 4) <= finite(options.duplicateTolerance, 1);
    }
    if (!same) {
      kept.push(f);
      previous = current;
    }
  }
  return kept;
}

export function alphaBounds(frame, threshold = 1) {
  const { width: w, height: h } = frame;
  const data = ctx(frame).getImageData(0, 0, w, h).data;
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1;
  for (let p = 3; p < data.length; p += 4)
    if (data[p] >= threshold) {
      const i = (p - 3) / 4,
        x = i % w,
        y = Math.floor(i / w);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
export function borderColor(data, w, h) {
  const colors = new Map();
  const add = (x, y) => {
    const i = (y * w + x) * 4;
    if (data[i + 3] < 128) return;
    const key =
      (data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4);
    const tally = colors.get(key) || [0, 0, 0, 0];
    for (let c = 0; c < 3; c++) tally[c] += data[i + c];
    tally[3]++;
    colors.set(key, tally);
  };
  for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 160))) {
    add(x, 0);
    add(x, h - 1);
  }
  for (let y = 1; y < h - 1; y += Math.max(1, Math.floor(h / 160))) {
    add(0, y);
    add(w - 1, y);
  }
  let best = null;
  for (const tally of colors.values())
    if (!best || best[3] < tally[3]) best = tally;
  return best && best.slice(0, 3).map((v) => Math.round(v / best[3]));
}
const edgeDirections = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

function removeScreenSpill(image, screen, dominant, allowed) {
  const { data, width: w, height: h } = image;
  const c1 = (dominant + 1) % 3,
    c2 = (dominant + 2) % 3;
  const fixes = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!data[i + 3]) continue;
      const primary = data[i + dominant];
      const other = Math.max(data[i + c1], data[i + c2]);
      if (
        primary < other * 0.8 ||
        primary - Math.min(data[i + c1], data[i + c2]) < 10
      )
        continue;
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2];
      let bestScore = Infinity,
        bestMix = 0,
        bestBias = 0;
      for (const [dx, dy] of edgeDirections) {
        // Look across the boundary, from transparency towards the foreground.
        let edgeDistance = 0;
        for (let n = 1; n <= 2; n++) {
          const nx = x - dx * n,
            ny = y - dy * n;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) break;
          const p = ny * w + nx;
          if (!data[p * 4 + 3]) {
            if (!allowed || allowed[p]) edgeDistance = n;
            break;
          }
        }
        if (!edgeDistance) continue;
        for (let n = 1; n <= 3; n++) {
          const nx = x + dx * n,
            ny = y + dy * n;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) break;
          const j = (ny * w + nx) * 4;
          if (!data[j + 3]) break;
          if (data[j + 3] < 224) continue;
          // A contaminated pixel is a mixture of the screen and a nearby
          // foreground color. Fit all three channels before removing that mix.
          const nr = data[j],
            ng = data[j + 1],
            nb = data[j + 2];
          const kr = screen[0] - nr,
            kg = screen[1] - ng,
            kb = screen[2] - nb;
          const dr = r - nr,
            dg = g - ng,
            db = b - nb;
          const meanKey = (kr + kg + kb) / 3;
          const meanDelta = (dr + dg + db) / 3;
          const ur = kr - meanKey,
            ug = kg - meanKey,
            ub = kb - meanKey;
          const length = ur * ur + ug * ug + ub * ub;
          if (!length) continue;
          const mix = clamp((dr * ur + dg * ug + db * ub) / length, 0, 0.7);
          // JPEG and video subsample chroma independently of luma. Allow a
          // small common-channel offset while fitting the chromatic fringe.
          const bias = clamp(meanDelta - mix * meanKey, -35, 35);
          const er = dr - kr * mix - bias,
            eg = dg - kg * mix - bias,
            eb = db - kb * mix - bias;
          const score =
            er * er +
            eg * eg +
            eb * eb +
            0.1 * bias * bias +
            100 * mix * mix +
            n +
            25 * (edgeDistance - 1);
          if (score < bestScore) {
            bestScore = score;
            bestMix = mix;
            bestBias = bias;
          }
        }
      }
      if (bestMix < 0.04 || bestScore > 160) continue;
      const unmix = (value, key) =>
        clamp(
          Math.round((value - bestMix * key - bestBias) / (1 - bestMix)),
          0,
          255,
        );
      fixes.push(
        i,
        (unmix(r, screen[0]) << 16) |
          (unmix(g, screen[1]) << 8) |
          unmix(b, screen[2]),
      );
    }
  }
  // Apply after estimating every edge so corrected pixels cannot bias their neighbors.
  for (let n = 0; n < fixes.length; n += 2) {
    const i = fixes[n],
      color = fixes[n + 1];
    data[i] = color >> 16;
    data[i + 1] = (color >> 8) & 255;
    data[i + 2] = color & 255;
  }
}

function matte(image, options) {
  const { data, width: w, height: h } = image;
  const mode = options.background || "keep";
  const chroma = mode === "green" || mode === "blue";
  const rgb =
    mode === "auto"
      ? borderColor(data, w, h)
      : (options.keyColor || "#00ff00")
          .match(/[0-9a-f]{2}/gi)
          ?.map((c) => parseInt(c, 16));
  const keying =
    chroma || ((mode === "auto" || mode === "color") && rgb?.length === 3);
  const tolerance = clamp(finite(options.tolerance, 12), 0, 100) * 2.55;
  const feather = clamp(finite(options.feather, 5), 0, 100) * 2.55;
  const clip = clamp(whole(options.alphaThreshold, 0), 0, 255);
  const dominant = chroma
    ? mode === "green"
      ? 1
      : 2
    : keying
      ? rgb.indexOf(Math.max(...rgb))
      : 0;
  const distanceAt = (i) => {
    if (chroma) {
      // A shadowed screen retains its chromaticity. Normalizing the dominant
      // channel makes exposure changes less likely to leave opaque patches.
      const screen = data[i + dominant],
        others = Math.max(
          data[i + ((dominant + 1) % 3)],
          data[i + ((dominant + 2) % 3)],
        );
      return screen <= 4 || screen <= others
        ? 255
        : Math.max(0, ((others / screen - 0.67) * 255) / 0.33);
    }
    return (
      Math.hypot(data[i] - rgb[0], data[i + 1] - rgb[1], data[i + 2] - rgb[2]) /
      Math.sqrt(3)
    );
  };
  let allowed = null;
  if (keying && options.connected) {
    const eligible = new Uint8Array(w * h);
    for (let p = 0; p < eligible.length; p++) {
      const i = p * 4;
      eligible[p] = data[i + 3] === 0 || distanceAt(i) <= tolerance + feather;
    }
    allowed = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0,
      tail = 0;
    const enter = (p) => {
      if (eligible[p] && !allowed[p]) {
        allowed[p] = 1;
        queue[tail++] = p;
      }
    };
    for (let x = 0; x < w; x++) {
      enter(x);
      enter((h - 1) * w + x);
    }
    for (let y = 1; y < h - 1; y++) {
      enter(y * w);
      enter(y * w + w - 1);
    }
    while (head < tail) {
      const p = queue[head++],
        x = p % w;
      if (x > 0) enter(p - 1);
      if (x < w - 1) enter(p + 1);
      if (p >= w) enter(p - w);
      if (p + w < w * h) enter(p + w);
    }
  }
  for (let i = 0; i < data.length; i += 4) {
    if (keying && (!allowed || allowed[i / 4])) {
      const distance = distanceAt(i);
      const keep =
        distance <= tolerance
          ? 0
          : feather > 0
            ? clamp((distance - tolerance) / feather, 0, 1)
            : 1;
      data[i + 3] *= keep;
      if (keep > 0 && keep < 1 && options.despill) {
        const other = Math.max(
          data[i + ((dominant + 1) % 3)],
          data[i + ((dominant + 2) % 3)],
        );
        data[i + dominant] -=
          Math.max(0, data[i + dominant] - other) * (1 - keep);
      }
    }
    if (data[i + 3] <= clip) data[i + 3] = 0;
  }
  if (keying && options.despill) {
    const screen = chroma ? (dominant === 1 ? [0, 255, 0] : [0, 0, 255]) : rgb;
    const secondary = Math.max(screen[(dominant + 1) % 3], screen[(dominant + 2) % 3]);
    if (dominant !== 0 && screen[dominant] - secondary > 48)
      removeScreenSpill(image, screen, dominant, allowed);
  }
  const shrink = clamp(whole(options.erode, 0), 0, 3);
  for (let pass = 0; pass < shrink; pass++) {
    const alpha = new Uint8Array(w * h);
    for (let p = 0; p < alpha.length; p++) alpha[p] = data[p * 4 + 3];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        data[p * 4 + 3] =
          x === 0 || y === 0 || x === w - 1 || y === h - 1
            ? 0
            : Math.min(
                alpha[p],
                alpha[p - 1],
                alpha[p + 1],
                alpha[p - w],
                alpha[p + w],
              );
      }
  }
}
let neuralSession;
async function getNeuralSession() {
  if (!neuralSession)
    neuralSession = (async () => {
      const ort = await import("./vendor/ort.wasm.min.mjs");
      ort.env.wasm.wasmPaths = new URL("./vendor/", import.meta.url).href;
      ort.env.wasm.numThreads = 1;
      const session = await ort.InferenceSession.create(
        new URL("./vendor/u2netp.onnx", import.meta.url).href,
        { executionProviders: ["wasm"] },
      );
      return { ort, session };
    })().catch((error) => {
      neuralSession = null;
      throw error;
    });
  return neuralSession;
}
async function neuralMatte(frame) {
  const { ort, session } = await getNeuralSession();
  const side = 320,
    size = side * side,
    surface = newCanvas(side, side),
    graphics = ctx(surface);
  graphics.drawImage(frame, 0, 0, side, side);
  const rgba = graphics.getImageData(0, 0, side, side);
  const data = new Float32Array(3 * size),
    means = [0.485, 0.456, 0.406],
    deviations = [0.229, 0.224, 0.225];
  let peak = 1;
  for (let i = 0; i < rgba.data.length; i += 4)
    peak = Math.max(peak, rgba.data[i], rgba.data[i + 1], rgba.data[i + 2]);
  for (let i = 0; i < size; i++)
    for (let c = 0; c < 3; c++)
      data[c * size + i] =
        (rgba.data[i * 4 + c] / peak - means[c]) / deviations[c];
  const tensor = new ort.Tensor("float32", data, [1, 3, side, side]);
  const outputs = await session.run({ [session.inputNames[0]]: tensor }, [
    session.outputNames[0],
  ]);
  try {
    const mask = outputs[session.outputNames[0]].data;
    let min = Infinity,
      max = -Infinity;
    for (const value of mask) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    for (let i = 0; i < size; i++)
      rgba.data[i * 4 + 3] = Math.round(
        (255 * (mask[i] - min)) / Math.max(1e-6, max - min),
      );
    graphics.putImageData(rgba, 0, 0);
    const g = ctx(frame);
    g.save();
    g.globalCompositeOperation = "destination-in";
    g.imageSmoothingEnabled = true;
    g.drawImage(surface, 0, 0, frame.width, frame.height);
    g.restore();
  } finally {
    tensor.dispose();
    Object.values(outputs).forEach((v) => v.dispose());
  }
}
export async function processFrames(frames, options = {}) {
  if (!frames.length) throw new Error("Import a frame first.");
  const work = [],
    bounds = [];
  const gifenc =
    options.paletteSize > 1 ? await import("./vendor/gifenc.js") : null;
  for (let i = 0; i < frames.length; i++) {
    options.signal?.throwIfAborted();
    const f = copySurface(frames[i]),
      g = ctx(f);
    if (options.background === "neural") await neuralMatte(f);
    if (
      (options.background && options.background !== "keep") ||
      options.alphaThreshold ||
      options.erode
    ) {
      const pixels = g.getImageData(0, 0, f.width, f.height);
      matte(pixels, options);
      g.putImageData(pixels, 0, 0);
    }
    if (gifenc) {
      const { quantize, applyPalette } = gifenc;
      const im = g.getImageData(0, 0, f.width, f.height);
      const palette = quantize(
        im.data,
        clamp(whole(options.paletteSize, 32), 2, 256),
        { format: "rgba4444" },
      );
      const indices = applyPalette(im.data, palette, "rgba4444");
      for (let p = 0; p < indices.length; p++)
        for (let c = 0; c < 3; c++) im.data[p * 4 + c] = palette[indices[p]][c];
      g.putImageData(im, 0, 0);
    }
    bounds.push(
      options.align && options.align !== "preserve" ? alphaBounds(f) : null,
    );
    work.push(f);
    options.onProgress?.(i + 1, frames.length);
    if (i % 3 === 0) await pause();
  }
  const fullW = Math.max(...work.map((f) => f.width)),
    fullH = Math.max(...work.map((f) => f.height));
  const align = options.align || "preserve";
  const visible = bounds.filter(Boolean);
  let union;
  if (align === "trim" && visible.length) {
    const x = Math.min(...visible.map((b) => b.x)),
      y = Math.min(...visible.map((b) => b.y));
    union = {
      x,
      y,
      w: Math.max(...visible.map((b) => b.x + b.w)) - x,
      h: Math.max(...visible.map((b) => b.y + b.h)) - y,
    };
  }
  const contentW =
    union?.w || (visible.length ? Math.max(...visible.map((b) => b.w)) : fullW);
  const contentH =
    union?.h || (visible.length ? Math.max(...visible.map((b) => b.h)) : fullH);
  const pad = Math.max(0, whole(options.padding, 0));
  const width = whole(options.width, contentW + pad * 2),
    height = whole(options.height, contentH + pad * 2);
  if (width <= 2 * pad || height <= 2 * pad)
    throw new Error("Use less padding or a larger frame size.");
  checkDimensions(width, height);
  checkSequence(work.length, width * height * work.length);
  const ratio =
    (Math.min((width - 2 * pad) / contentW, (height - 2 * pad) / contentH) *
      clamp(finite(options.scale, 100), 1, 1000)) /
    100;
  return work.map((f, i) => {
    const frame = newCanvas(width, height),
      g = ctx(frame);
    if (!bounds[i] && align !== "preserve") return frame;
    const b = union || bounds[i] || { x: 0, y: 0, w: f.width, h: f.height };
    const dw = Math.max(1, Math.round(b.w * ratio)),
      dh = Math.max(1, Math.round(b.h * ratio));
    const x = Math.round((width - dw) / 2) + whole(options.offsetX, 0);
    const y =
      (align === "feet" ? height - pad - dh : Math.round((height - dh) / 2)) +
      whole(options.offsetY, 0);
    g.imageSmoothingEnabled = !!options.smooth;
    g.translate(x + (options.flipX ? dw : 0), y + (options.flipY ? dh : 0));
    g.scale(options.flipX ? -1 : 1, options.flipY ? -1 : 1);
    g.drawImage(f, b.x, b.y, b.w, b.h, 0, 0, dw, dh);
    return frame;
  });
}
export function safeName(name = "sprite") {
  return (
    String(name || "sprite")
      .trim()
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
      .replace(/^\.+|\.+$/g, "")
      .slice(0, 120) || "sprite"
  );
}
export function packSheet(frames, options = {}) {
  if (!frames.length) throw new Error("Select at least one frame.");
  const name = safeName(options.name),
    columns = clamp(
      whole(options.columns, Math.ceil(Math.sqrt(frames.length))),
      1,
      frames.length,
    );
  const rows = Math.max(
    whole(options.rows, 1),
    Math.ceil(frames.length / columns),
  );
  const pad = clamp(whole(options.padding, 0), 0, 512),
    factor = clamp(whole(options.exportScale, 1), 1, 16);
  const width = Math.max(...frames.map((f) => f.width)),
    height = Math.max(...frames.map((f) => f.height));
  const cellW = (width + pad * 2) * factor,
    cellH = (height + pad * 2) * factor;
  const draw = options.draw !== false;
  const sheetW = cellW * columns,
    sheetH = cellH * rows;
  const canvas = draw ? newCanvas(sheetW, sheetH) : null,
    g = canvas ? ctx(canvas) : null;
  if (g) g.imageSmoothingEnabled = false;
  const fps = clamp(finite(options.fps, 12), 0.1, 120);
  const entries = frames.map((f, i) => {
    const x = (i % columns) * cellW + pad * factor,
      y = Math.floor(i / columns) * cellH + pad * factor;
    if (g)
      g.drawImage(
        f,
        x + Math.floor((width - f.width) / 2) * factor,
        y + Math.floor((height - f.height) / 2) * factor,
        f.width * factor,
        f.height * factor,
      );
    return {
      filename: name + "-" + String(i + 1).padStart(3, "0") + ".png",
      frame: { x, y, w: width * factor, h: height * factor },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: width * factor, h: height * factor },
      sourceSize: { w: width * factor, h: height * factor },
      duration:
        Math.round(((i + 1) * 1000) / fps) - Math.round((i * 1000) / fps),
    };
  });
  const manifest = {
    frames: entries,
    meta: {
      app: "Pixel Art Studio",
      image: name + ".png",
      format: "RGBA8888",
      size: { w: sheetW, h: sheetH },
      scale: String(factor),
      frameTags: [
        { name, from: 0, to: entries.length - 1, direction: "forward" },
      ],
      columns,
      rows,
      fps,
      padding: pad * factor,
      loop: options.loop !== false,
    },
  };
  return { canvas, manifest };
}
async function uniformFrame(f, w, h, factor) {
  const surface = newCanvas(w * factor, h * factor),
    g = ctx(surface);
  g.imageSmoothingEnabled = false;
  g.drawImage(
    f,
    Math.floor((w - f.width) / 2) * factor,
    Math.floor((h - f.height) / 2) * factor,
    f.width * factor,
    f.height * factor,
  );
  return surface;
}

function exactGIFColors(data, limit = 256, keepIndices = true) {
  const colors = new Map(), palette = [];
  const index = keepIndices ? new Uint8Array(data.length / 4) : null;
  for (let p = 0; p < data.length / 4; p++) {
    const i = 4 * p;
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    let id = colors.get(key);
    if (id === undefined) {
      if (palette.length === limit) return null;
      id = palette.length;
      palette.push([data[i], data[i + 1], data[i + 2]]);
      colors.set(key, id);
    }
    if (index) index[p] = id;
  }
  return { palette, index };
}

function scaleGIFIndices(index, w, h, factor) {
  if (factor === 1) return index;
  const stride = w * factor, scaled = new Uint8Array(stride * h * factor);
  for (let y = 0; y < h; y++) {
    const row = y * factor * stride;
    for (let x = 0; x < w; x++) {
      const left = row + x * factor;
      scaled.fill(index[y * w + x], left, left + factor);
    }
    for (let j = 1; j < factor; j++) scaled.copyWithin(row + j * stride, row, row + stride);
  }
  return scaled;
}

async function gifWithBackdrop(frames, w, h, factor, options, codecs) {
  const backdrop = newCanvas(w, h), work = ctx(newCanvas(w, h));
  paintBackdrop(ctx(backdrop), options.gifBackdrop, { customColor: options.gifBackdropColor, dark: options.gifBackdropDark });
  const composite = (f) => {
    work.drawImage(backdrop, 0, 0);
    work.drawImage(f, Math.floor((w - f.width) / 2), Math.floor((h - f.height) / 2));
    return work.getImageData(0, 0, w, h).data;
  };
  // GIF has a per-frame color budget. Keep every color exactly when all frames
  // fit. If any overflows, use one palette across the clip to avoid shimmer.
  let overflow = false;
  const perFrame = Math.min(w * h, Math.max(1, Math.floor(262144 / frames.length)));
  const sample = new Uint8Array(perFrame * frames.length * 4);
  for (let i = 0; i < frames.length; i++) {
    options.signal?.throwIfAborted();
    const data = composite(frames[i]);
    if (!overflow) overflow = !exactGIFColors(data, 256, false);
    for (let j = 0; j < perFrame; j++) {
      const src = 4 * Math.floor((j + 0.5) * (w * h / perFrame));
      sample.set(data.subarray(src, src + 4), 4 * (i * perFrame + j));
    }
    if (i % 4 === 0) await pause();
  }
  let sharedPalette, colorIndices, bins;
  if (overflow) {
    // Reserve the exact matte swatch(es) for solids and checkerboards.
    const fixed = exactGIFColors(ctx(backdrop).getImageData(0, 0, w, h).data, 2, false)?.palette || [];
    sharedPalette = fixed.concat(codecs.quantize(sample, 256 - fixed.length, { format: "rgb565" }));
    colorIndices = new Map(sharedPalette.map(([r, g, b], i) => [(r << 16) | (g << 8) | b, i]));
    bins = new Int16Array(65536).fill(-1);
  }
  return (f) => {
    const data = composite(f);
    let indexed;
    if (sharedPalette) {
      const index = new Uint8Array(data.length / 4);
      for (let p = 0; p < index.length; p++) {
        const i = p * 4, r = data[i], g = data[i + 1], b = data[i + 2];
        const exact = colorIndices.get((r << 16) | (g << 8) | b);
        if (exact !== undefined) {
          index[p] = exact;
          continue;
        }
        // The fixed bin midpoint makes the match independent of frame order.
        const bin = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
        if (bins[bin] === -1)
          bins[bin] = codecs.nearestColorIndex(sharedPalette, [(r & 248) + 4, (g & 252) + 2, (b & 248) + 4]);
        index[p] = bins[bin];
      }
      indexed = { palette: sharedPalette, index };
    } else {
      indexed = exactGIFColors(data);
    }
    return { palette: indexed.palette, index: scaleGIFIndices(indexed.index, w, h, factor) };
  };
}

function transparentGIFColors(frame, codecs) {
  const { data } = ctx(frame).getImageData(0, 0, frame.width, frame.height);
  const palette = codecs.quantize(data, 256, { format: "rgba4444", oneBitAlpha: true });
  let transparentIndex = palette.findIndex((c) => c[3] === 0);
  // Restore-to-background must use the same transparent index on every frame.
  if (transparentIndex > 0) {
    [palette[0], palette[transparentIndex]] = [palette[transparentIndex], palette[0]];
    transparentIndex = 0;
  }
  return { palette, index: codecs.applyPalette(data, palette, "rgba4444"), transparentIndex };
}
export async function exportFrames(frames, options = {}) {
  if (!frames.length) throw new Error("Select at least one frame.");
  const name = safeName(options.name),
    format = options.format || "png";
  let blob, filename;
  if (["png", "sheet", "json", "bundle"].includes(format)) {
    const { canvas, manifest } = packSheet(frames, {
        ...options,
        draw: format !== "json",
      }),
      json = JSON.stringify(manifest, null, 2);
    if (format === "json") {
      blob = new Blob([json], { type: "application/json" });
      filename = name + ".json";
    } else if (format === "bundle") {
      const { zipSync, strToU8 } = await import("./vendor/fflate.js");
      const entries = {
        [name + ".png"]: new Uint8Array(
          await (await canvasBlob(canvas)).arrayBuffer(),
        ),
        [name + ".json"]: strToU8(json),
      };
      blob = new Blob([zipSync(entries, { level: 0 })], {
        type: "application/zip",
      });
      filename = name + "-atlas.zip";
    } else {
      blob = await canvasBlob(canvas);
      filename = name + ".png";
    }
  } else if (format === "zip" || format === "gif" || format === "frame") {
    const width = Math.max(...frames.map((f) => f.width)),
      height = Math.max(...frames.map((f) => f.height)),
      factor = clamp(whole(options.exportScale, 1), 1, 16);
    let gif, codecs, opaqueGIF;
    const archive = {};
    if (format === "gif") {
      checkDimensions(width * factor, height * factor);
      codecs = await import("./vendor/gifenc.js");
      gif = codecs.GIFEncoder();
      if (backdropNames.includes(options.gifBackdrop))
        opaqueGIF = await gifWithBackdrop(frames, width, height, factor, options, codecs);
    }
    for (let i = 0; i < frames.length; i++) {
      options.signal?.throwIfAborted();
      const frame = opaqueGIF ? frames[i] : await uniformFrame(frames[i], width, height, factor);
      if (format === "frame") {
        blob = await canvasBlob(frame);
        filename = name + "-frame.png";
        break;
      }
      if (format === "zip") {
        archive[name + "-" + String(i + 1).padStart(3, "0") + ".png"] =
          new Uint8Array(await (await canvasBlob(frame)).arrayBuffer());
      } else {
        const { palette, index, transparentIndex = -1 } = opaqueGIF
          ? opaqueGIF(frame)
          : transparentGIFColors(frame, codecs);
        // GIF stores centiseconds. Diff cumulative timestamps to avoid rounding
        // every interval in the same direction at fractional frame rates.
        const centiseconds = 100 / clamp(finite(options.fps, 12), 0.1, 100);
        const delay =
          10 *
          (Math.round((i + 1) * centiseconds) - Math.round(i * centiseconds));
        gif.writeFrame(index, width * factor, height * factor, {
          palette,
          transparent: transparentIndex >= 0,
          transparentIndex: Math.max(0, transparentIndex),
          dispose: 2,
          delay,
          repeat: options.loop === false ? -1 : 0,
        });
      }
      options.onProgress?.(i + 1, frames.length);
      if (i % 4 === 0) await pause();
    }
    if (format === "gif") {
      gif.finish();
      blob = new Blob([gif.bytesView()], { type: "image/gif" });
      filename = name + ".gif";
    }
    if (format === "zip") {
      const { zipSync } = await import("./vendor/fflate.js");
      blob = new Blob([zipSync(archive, { level: 0 })], {
        type: "application/zip",
      });
      filename = name + "-frames.zip";
    }
  } else throw new Error("Unknown export format.");
  if (options.download !== false) downloadBlob(blob, filename);
  return { blob, filename };
}
const libraryStore = createStore(
  "pixel-art-studio-library",
  2,
  (db) => {
    if (!db.objectStoreNames.contains("projects"))
      db.createObjectStore("projects", { keyPath: "id" });
    if (!db.objectStoreNames.contains("frames"))
      db.createObjectStore("frames");
    if (!db.objectStoreNames.contains("clips"))
      db.createObjectStore("clips");
  },
  "Close other Sprite Foundry tabs, then reopen the library.",
);
const projectDB = () => libraryStore.open();
function resultOf(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function complete(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () =>
      reject(tx.error || new Error("The browser could not save this project."));
  });
}
export async function prepareProject(
  frames,
  name,
  metadata = {},
  id = crypto.randomUUID(),
  sources = [],
  sourceClip = null,
) {
  if (!frames.length) throw new Error("Add at least one frame before saving.");
  const blobs = [];
  for (const f of frames) blobs.push(await canvasBlob(f));
  const positions = new Map(frames.map((frame, i) => [frame, i]));
  const sourceMap = [];
  for (const source of sources)
    sourceMap.push(
      positions.has(source) ? positions.get(source) : await canvasBlob(source),
    );
  const cover = copySurface(
    frames[0],
    ...scaledSize(frames[0].width, frames[0].height, 120),
  );
  const record = {
    id,
    name: safeName(name),
    thumbnail: await canvasBlob(cover),
    frameCount: frames.length,
    width: frames[0].width,
    height: frames[0].height,
    date: Date.now(),
    metadata,
    hasClip: !!sourceClip?.file,
  };
  return { record, output: blobs, sourceMap, sourceClip };
}
export async function storeProjects(projects) {
  const db = await projectDB(),
    tx = db.transaction(["projects", "frames", "clips"], "readwrite"),
    done = complete(tx);
  for (const { record, output, sourceMap, sourceClip } of projects) {
    tx.objectStore("projects").put(record);
    tx.objectStore("frames").put({ output, sourceMap }, record.id);
    if (sourceClip?.file) tx.objectStore("clips").put(sourceClip, record.id);
    else tx.objectStore("clips").delete(record.id);
  }
  await done;
}
export async function saveProject(
  frames,
  name,
  metadata = {},
  id = crypto.randomUUID(),
  sources = [],
  sourceClip = null,
) {
  const data = await prepareProject(
    frames,
    name,
    metadata,
    id,
    sources,
    sourceClip,
  );
  await storeProjects([data]);
  return data.record;
}
export async function getProjectClip(id) {
  const db = await projectDB();
  return resultOf(db.transaction("clips").objectStore("clips").get(id));
}
export async function listProjects() {
  const db = await projectDB(),
    tx = db.transaction("projects");
  const projects = await resultOf(tx.objectStore("projects").getAll());
  return projects.sort((a, b) => b.date - a.date);
}
export async function loadProject(
  id,
  { includeSources = true, includeClip = includeSources } = {},
) {
  const db = await projectDB(),
    tx = db.transaction(["projects", "frames"]);
  const [project, stored] = await Promise.all([
    resultOf(tx.objectStore("projects").get(id)),
    resultOf(tx.objectStore("frames").get(id)),
  ]);
  if (!project || !stored)
    throw new Error("This sprite has been removed from the library.");
  const blobs = Array.isArray(stored) ? stored : stored.output;
  const frames = [];
  for (const blob of blobs) frames.push(await decodeStill(blob));
  const sources = [];
  if (includeSources)
    for (const entry of stored.sourceMap || [])
      sources.push(
        typeof entry === "number" ? frames[entry] : await decodeStill(entry),
      );
  return {
    ...project,
    frames,
    sources,
    sourceClip:
      includeClip && project.hasClip ? await getProjectClip(id) : null,
  };
}
export async function renameProject(id, name) {
  const db = await projectDB(),
    tx = db.transaction("projects", "readwrite"),
    store = tx.objectStore("projects"),
    done = complete(tx);
  const project = await resultOf(store.get(id));
  if (!project) throw new Error("The sprite is unavailable.");
  project.name = safeName(name);
  project.metadata = { ...project.metadata, projectName: project.name };
  store.put(project);
  await done;
}
export async function deleteProject(id) {
  const db = await projectDB(),
    tx = db.transaction(["projects", "frames", "clips"], "readwrite"),
    done = complete(tx);
  tx.objectStore("projects").delete(id);
  tx.objectStore("frames").delete(id);
  tx.objectStore("clips").delete(id);
  await done;
}
