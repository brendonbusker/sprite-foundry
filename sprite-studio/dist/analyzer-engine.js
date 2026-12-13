// Pure Sprite Analyzer engine: grid detection, pixel snapping, config & project validation.
import { clamp, createCanvas } from "./shared/dom.js";

export const num = (v, fallback = 0) => (Number.isFinite(+v) ? +v : fallback);
export const span = (n) => Array.from({ length: n }, (_, i) => i);
export const sorted = (a) => [...new Set(a)].sort((x, y) => x - y);

export function canvas(w, h) {
  return createCanvas(w, h);
}

export function ctx(c) {
  const x = c.getContext("2d", { willReadFrequently: true });
  x.imageSmoothingEnabled = false;
  return x;
}

export function frameCount(s) {
  return s.count ?? s.grid.cols * s.grid.rows;
}

function cellRect(s, i) {
  const { cols, rows, mx, my, gx, gy } = s.grid,
    col = i % cols,
    row = Math.floor(i / cols);
  const w = s.image.width - 2 * mx - (cols - 1) * gx,
    h = s.image.height - 2 * my - (rows - 1) * gy;
  const left = Math.floor((col * w) / cols),
    top = Math.floor((row * h) / rows);
  return {
    x: mx + left + col * gx,
    y: my + top + row * gy,
    w: Math.floor(((col + 1) * w) / cols) - left,
    h: Math.floor(((row + 1) * h) / rows) - top,
  };
}

// Repacked sheets retain each frame's native rectangle within its grid cell.
export function frameRect(s, i) {
  const cell = cellRect(s, i);
  return s.frameSizes?.[i] ? { ...cell, ...s.frameSizes[i] } : cell;
}

export function layout(image, cols, rows, extras = {}) {
  cols = clamp(Math.round(cols) || 1, 1, Math.min(256, image.width));
  rows = clamp(Math.round(rows) || 1, 1, Math.min(256, image.height));
  const mx = clamp(
      Math.floor(num(extras.mx)),
      0,
      Math.floor((image.width - cols) / 2),
    ),
    my = clamp(
      Math.floor(num(extras.my)),
      0,
      Math.floor((image.height - rows) / 2),
    );
  return {
    cols,
    rows,
    mx,
    my,
    gx: clamp(
      Math.floor(num(extras.gx)),
      0,
      Math.floor((image.width - 2 * mx - cols) / Math.max(1, cols - 1)),
    ),
    gy: clamp(
      Math.floor(num(extras.gy)),
      0,
      Math.floor((image.height - 2 * my - rows) / Math.max(1, rows - 1)),
    ),
  };
}

function silhouette(img) {
  const { width: w, height: h, data: p } = img,
    cols = new Uint32Array(w),
    rows = new Uint32Array(h);
  const corners = [0, w - 1, (h - 1) * w, w * h - 1].map((i) =>
    Array.from(p.slice(i * 4, i * 4 + 4)),
  );
  const bg = corners[0],
    similar = (i, c) =>
      Math.abs(p[i] - c[0]) +
        Math.abs(p[i + 1] - c[1]) +
        Math.abs(p[i + 2] - c[2]) <
      22;
  const opaqueBg = corners.every(
    (c) => c[3] > 245 && c.slice(0, 3).every((n, i) => Math.abs(n - bg[i]) < 6),
  );
  function visible(i) {
    return p[i + 3] > 12 && !(opaqueBg && similar(i, bg));
  }
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4)
      if (visible(i)) {
        cols[x]++;
        rows[y]++;
      }
  return { cols, rows, visible };
}

function detectAxis(proj) {
  const runs = [];
  let start = -1;
  for (let i = 0; i <= proj.length; i++) {
    if (proj[i] && start === -1) start = i;
    if (!proj[i] && start !== -1) {
      runs.push([start, i - 1]);
      start = -1;
    }
  }
  if (runs.length < 2) return 1;
  // Recover repeated cell boundaries from transparent gutters. Requiring content
  // in both neighboring cells avoids treating outer padding as extra frames.
  let best = 1,
    score = 0;
  const max = Math.min(256, Math.floor(proj.length / 2), runs.length * 2);
  for (let n = 2; n <= max; n++) {
    const step = proj.length / n;
    let complete = 0,
      inner = 0,
      cut = 0;
    for (let k = 0; k < n; k++) {
      const l = Math.floor(k * step),
        r = Math.floor((k + 1) * step);
      if (k && proj[l] && proj[l - 1]) cut++;
      let amount = 0;
      for (let i = l; i < r; i++) if (proj[i]) amount++;
      if (amount) complete++;
      if (amount && proj[Math.min(r - 1, Math.floor((l + r) / 2))]) inner++;
    }
    if (cut || complete < 2 || complete / n < 0.6) continue;
    const quality =
      (complete + inner * 0.4) / n +
      Math.log2(complete) * 0.16 -
      (n - complete) / n;
    if (quality > score) {
      best = n;
      score = quality;
    }
  }
  if (best === 1 && runs.length <= 256) {
    const centers = runs.map(([a, b]) => (a + b) / 2),
      deltas = centers.slice(1).map((c, i) => c - centers[i]),
      pitch = deltas.reduce((a, b) => a + b) / deltas.length;
    if (
      deltas.every((v) => Math.abs(v - pitch) < pitch * 0.18) &&
      Math.abs(proj.length / pitch - runs.length) < 0.45
    )
      best = runs.length;
  }
  return best;
}

export function analyze(s, manual = null, all = false) {
  const c = s.image,
    img = ctx(c).getImageData(0, 0, c.width, c.height),
    sig = silhouette(img);
  let cols, rows;
  if (manual) {
    cols = manual.cols;
    rows = manual.rows;
  } else {
    cols = detectAxis(sig.cols);
    rows = detectAxis(sig.rows);
    if (
      cols === 1 &&
      rows === 1 &&
      sig.cols.every(Boolean) &&
      sig.rows.every(Boolean)
    ) {
      if (c.width % c.height === 0) cols = c.width / c.height;
      else if (c.height % c.width === 0) rows = c.height / c.width;
    }
  }
  s.grid = layout(c, cols, rows, manual || {});
  const capacity = s.grid.cols * s.grid.rows;
  const n = Number.isInteger(manual?.count)
    ? clamp(manual.count, 1, capacity)
    : capacity;
  s.count = n;
  s.frameSizes = {};
  for (const [key, size] of Object.entries(manual?.frameSizes || {})) {
    const i = +key;
    if (!Number.isInteger(i) || i < 0 || i >= n) continue;
    const cell = cellRect(s, i);
    const w = clamp(size.w, 1, cell.w),
      h = clamp(size.h, 1, cell.h);
    if (w !== cell.w || h !== cell.h) s.frameSizes[i] = { w, h };
  }
  s.bounds = new Array(n);
  s.selected = [];
  for (let i = 0; i < n; i++) {
    const r = frameRect(s, i);
    let l = r.w,
      t = r.h,
      h = -1,
      b = -1;
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        if (sig.visible(4 * ((r.y + y) * c.width + r.x + x))) {
          l = Math.min(l, x);
          h = Math.max(h, x);
          t = Math.min(t, y);
          b = Math.max(b, y);
        }
      }
    s.bounds[i] = h >= 0 ? { x: l, y: t, w: h - l + 1, h: b - t + 1 } : null;
    if (all || h >= 0) s.selected.push(i);
  }
  s.sections = [];
  s.offsets = {};
  s.boxes = {};
  s.active = s.selected[0] ?? 0;
  s.autoAxis = null;
  s.ow = 0;
  s.oh = 0;
}

export function makeSheet(image, name, grid) {
  const s = {
    id: crypto.randomUUID(),
    name,
    original: name,
    image,
    fps: 10,
    linked: true,
    mode: "loop",
    quality: "hd",
    guide: false,
    previewZoom: 1,
    previewSize: 190,
  };
  analyze(s, grid, !!grid);
  return s;
}

export function rendered(s, i, w = 0, h = 0) {
  const r = frameRect(s, i),
    o = s.offsets[i] || { x: 0, y: 0 },
    c = canvas(w || r.w, h || r.h),
    x = ctx(c);
  x.scale(c.width / r.w, c.height / r.h);
  x.drawImage(s.image, r.x, r.y, r.w, r.h, o.x, o.y, r.w, r.h);
  return c;
}

export function copyAnalyzerFrame(s, index) {
  if (!Number.isInteger(index) || index < 0 || index >= frameCount(s))
    throw Error("Choose a frame to copy.");
  const r = frameRect(s, index);
  const image = canvas(r.w, r.h);
  ctx(image).drawImage(s.image, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  return {
    image,
    bounds: structuredClone(s.bounds[index]),
    offset: structuredClone(s.offsets[index]),
    box: structuredClone(s.boxes[index]),
  };
}

// Build the replacement sheet before publishing it so a failed paste leaves the
// current image intact, and snapshots can still share their old canvas for undo.
export function insertAnalyzerFrame(s, after, clip, sectionId = null) {
  const count = frameCount(s);
  if (!clip?.image) throw Error("Copy a frame first.");
  ensureArea(clip.image.width, clip.image.height);
  if (!Number.isInteger(after) || after < 0 || after >= count)
    throw Error("Choose the frame to paste after.");

  const at = after + 1;
  const frames = span(count).map((i) => ({
    image: s.image,
    ...frameRect(s, i),
  }));
  frames.splice(at, 0, {
    image: clip.image,
    x: 0,
    y: 0,
    w: clip.image.width,
    h: clip.image.height,
  });
  const cols = Math.max(s.grid.cols, Math.ceil(frames.length / 256));
  if (cols > 256)
    throw Error("This sheet already has the maximum number of frames.");
  const rows = Math.ceil(frames.length / cols);
  const { mx, my, gx, gy } = s.grid;
  const w = frames.reduce((max, f) => Math.max(max, f.w), 0);
  const h = frames.reduce((max, f) => Math.max(max, f.h), 0);
  const width = 2 * mx + cols * w + (cols - 1) * gx;
  const height = 2 * my + rows * h + (rows - 1) * gy;
  ensureArea(width, height);
  const image = canvas(width, height),
    x = ctx(image);
  const frameSizes = {};
  frames.forEach((f, i) => {
    const left = mx + (i % cols) * (w + gx);
    const top = my + Math.floor(i / cols) * (h + gy);
    x.drawImage(f.image, f.x, f.y, f.w, f.h, left, top, f.w, f.h);
    if (f.w !== w || f.h !== h) frameSizes[i] = { w: f.w, h: f.h };
  });
  // Bounds are frame-local. Repacking copies unscaled pixels, so even a large
  // sheet only needs its canvas drawn, with no pixel readback or silhouette scan.
  const bounds = s.bounds.slice();
  bounds.splice(at, 0, structuredClone(clip.bounds));

  const shift = (i) => (i >= at ? i + 1 : i);
  const remapSettings = (settings, copied) => {
    const mapped = Object.fromEntries(
      Object.entries(settings).map(([i, v]) => [shift(+i), v]),
    );
    if (copied) mapped[at] = structuredClone(copied);
    return mapped;
  };
  const remapSequence = (sequence, includePaste) => {
    const mapped = sequence.map(shift);
    if (includePaste) {
      let position = sequence.lastIndexOf(after) + 1;
      if (!position) {
        position = sequence.findIndex((i) => i >= at);
        if (position < 0) position = sequence.length;
      }
      mapped.splice(position, 0, at);
    }
    return mapped;
  };
  Object.assign(s, {
    image,
    grid: { ...s.grid, cols, rows },
    count: frames.length,
    frameSizes,
    bounds,
    active: at,
    selected: remapSequence(s.selected, true),
    sections: s.sections.map((sec) => ({
      ...sec,
      frames: remapSequence(
        sec.frames,
        sec.id === sectionId && sec.frames.includes(after),
      ),
    })),
    offsets: remapSettings(s.offsets, clip.offset),
    boxes: remapSettings(s.boxes, clip.box),
  });
  return at;
}

export function ensureArea(w, h) {
  if (!w || !h || w > 32767 || h > 32767 || w * h > 40000000)
    throw Error(
      "The sheet is too large for a browser canvas. Reduce the frame size or selection.",
    );
}

export function packedImages(frames, desiredCols = 0) {
  if (!frames.length) throw Error("Select frames to create a sheet.");
  const w = Math.max(...frames.map((f) => f.width)),
    h = Math.max(...frames.map((f) => f.height));
  const cols =
    desiredCols ||
    Math.max(
      1,
      Math.min(frames.length, Math.ceil(Math.sqrt((frames.length * h) / w))),
    );
  const rows = Math.ceil(frames.length / cols);
  ensureArea(w * cols, h * rows);
  const c = canvas(w * cols, h * rows),
    x = ctx(c);
  frames.forEach((f, i) =>
    x.drawImage(
      f,
      (i % cols) * w + Math.floor((w - f.width) / 2),
      Math.floor(i / cols) * h + Math.floor((h - f.height) / 2),
    ),
  );
  return { image: c, cols, rows, w, h, count: frames.length };
}

export async function readImage(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    ensureArea(img.width, img.height);
    const c = canvas(img.width, img.height);
    ctx(c).drawImage(img, 0, 0);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function config(s) {
  const {
    name,
    original,
    grid,
    selected,
    active,
    autoAxis,
    sections,
    offsets,
    boxes,
    fps,
    linked,
    ow,
    oh,
    mode,
    guide,
    quality,
    previewZoom,
    previewSize,
  } = s;
  return structuredClone({
    name,
    original,
    grid,
    count: frameCount(s),
    ...(Object.keys(s.frameSizes).length ? { frameSizes: s.frameSizes } : {}),
    selected,
    active,
    autoAxis,
    sections,
    offsets,
    boxes,
    fps,
    linked,
    ow,
    oh,
    mode,
    guide,
    quality,
    previewZoom,
    previewSize,
  });
}

export function applyConfig(s, c) {
  analyze(s, { ...c.grid, count: c.count, frameSizes: c.frameSizes }, true);
  const n = frameCount(s),
    valid = (i) => Number.isInteger(i) && i >= 0 && i < n;
  Object.assign(s, c, {
    grid: s.grid,
    count: n,
    frameSizes: s.frameSizes,
    selected: c.selected.filter(valid),
    sections: c.sections
      .map((a) => ({ ...a, frames: a.frames.filter(valid) }))
      .filter((a) => a.frames.length),
    boxes: Object.fromEntries(
      Object.entries(c.boxes).filter(([i]) => valid(+i)),
    ),
    offsets: Object.fromEntries(
      Object.entries(c.offsets).filter(([i]) => valid(+i)),
    ),
    active: valid(c.active) ? c.active : 0,
  });
}

function projectCheck(ok, detail) {
  if (!ok) throw Error("Invalid Sprite Analyzer project. " + detail);
}
function projectNumber(v, low = -Infinity, high = Infinity, integer = false) {
  projectCheck(
    Number.isFinite(v) &&
      v >= low &&
      v <= high &&
      (!integer || Number.isSafeInteger(v)),
    "A numeric setting is outside its supported range.",
  );
  return v;
}
function projectOption(v, choices) {
  projectCheck(
    choices.includes(v),
    "An editor setting has an unsupported value.",
  );
  return v;
}
function projectRecord(v) {
  projectCheck(
    Object.prototype.toString.call(v) === "[object Object]",
    "Expected a settings object.",
  );
  return v;
}
function projectText(v) {
  projectCheck(typeof v === "string", "Expected a text field.");
  return v;
}
function projectImage(v) {
  const Canvas = v?.ownerDocument?.defaultView?.HTMLCanvasElement;
  projectCheck(Canvas && v instanceof Canvas, "A sheet image is missing.");
  ensureArea(v.width, v.height);
  return v;
}
function projectIndices(v, count) {
  projectCheck(Array.isArray(v), "Expected a list of frame or sheet indices.");
  return v.map((i) => projectNumber(i, 0, count - 1, true));
}
function projectPoint(p = {}) {
  projectRecord(p);
  return { x: projectNumber(p.x ?? 0), y: projectNumber(p.y ?? 0) };
}

// Older Studio handoffs stored their source frames but no logical grid length.
// Recover the original count only for an untouched, unused tail in that layout.
function recoverStudioFrameCount(s) {
  const { cols, rows, mx, my, gx, gy } = s.grid;
  const frames = s.studioFrames;
  const n = frames.length;
  if (
    n >= frameCount(s) ||
    Math.ceil(n / cols) !== rows ||
    mx ||
    my ||
    gx ||
    gy
  )
    return;
  const width = frames.reduce((m, f) => Math.max(m, f.width), 0);
  const height = frames.reduce((m, f) => Math.max(m, f.height), 0);
  if (s.image.width !== cols * width || s.image.height !== rows * height)
    return;
  if (
    s.active >= n ||
    s.selected.some((i) => i >= n) ||
    s.sections.some((sec) => sec.frames.some((i) => i >= n)) ||
    Object.keys(s.boxes).some((i) => +i >= n) ||
    Object.keys(s.offsets).some((i) => +i >= n)
  )
    return;
  const x = (n % cols) * width;
  const tail = ctx(s.image).getImageData(
    x,
    (rows - 1) * height,
    s.image.width - x,
    height,
  );
  for (let alpha = 3; alpha < tail.data.length; alpha += 4)
    if (tail.data[alpha]) return;
  s.count = n;
  s.bounds.length = n;
}

function prepareProjectSheet(entry) {
  const image = projectImage(entry?.image);
  const c = projectRecord(entry.config);
  const g = projectRecord(c.grid);
  const grid = layout(image, g.cols, g.rows, g);
  for (const k of Object.keys(grid))
    projectCheck(
      grid[k] === (g[k] ?? 0),
      "The sheet grid does not fit its image.",
    );
  const capacity = grid.cols * grid.rows;
  const count = projectNumber(c.count ?? capacity, 1, capacity, true);
  const frameSizes = {};
  for (const [key, size] of Object.entries(projectRecord(c.frameSizes ?? {}))) {
    const i = projectNumber(+key, 0, count - 1, true);
    projectCheck(
      String(i) === key,
      "A native frame size has an invalid index.",
    );
    projectRecord(size);
    const cell = cellRect({ grid, image }, i);
    frameSizes[i] = {
      w: projectNumber(size.w, 1, cell.w, true),
      h: projectNumber(size.h, 1, cell.h, true),
    };
  }
  const s = makeSheet(image, projectText(c.name), {
    ...grid,
    count,
    frameSizes,
  });
  s.original = projectText(c.original ?? s.name);
  s.active = projectNumber(c.active ?? 0, 0, count - 1, true);
  s.selected = [...new Set(projectIndices(c.selected, count))];
  s.fps = projectNumber(c.fps ?? s.fps, 0.1, 120);
  s.mode = projectOption(c.mode ?? s.mode, [
    "loop",
    "once",
    "pingpong",
    "reverse",
  ]);
  s.ow = projectNumber(c.ow ?? 0, 0, 8192, true);
  s.oh = projectNumber(c.oh ?? 0, 0, 8192, true);
  s.linked = projectOption(c.linked ?? true, [true, false]);
  s.autoAxis = projectOption(c.autoAxis ?? null, [null, "both", "x", "y"]);
  s.guide = projectOption(c.guide ?? false, [true, false]);
  s.quality = projectOption(c.quality ?? s.quality, ["hd", "fast"]);
  s.previewZoom = projectNumber(c.previewZoom ?? 1, 0.12, 15);
  s.previewSize = projectOption(c.previewSize ?? 190, [140, 190, 270]);

  projectCheck(Array.isArray(c.sections), "Expected animation sections.");
  const ids = new Set();
  s.sections = c.sections.map((sec) => {
    projectRecord(sec);
    const id = projectText(sec.id);
    projectCheck(
      /^[\w-]+$/.test(id) && !ids.has(id),
      "Animation section IDs must be distinct identifiers.",
    );
    ids.add(id);
    const frames = projectIndices(sec.frames, count);
    projectCheck(frames.length > 0, "An animation section has no frames.");
    return {
      id,
      name: projectText(sec.name),
      description: projectText(sec.description ?? ""),
      role: projectOption(sec.role ?? "custom", [
        "custom",
        "start",
        "middle",
        "end",
      ]),
      fps: projectNumber(sec.fps ?? s.fps, 0.1, 120),
      loop: projectOption(sec.loop ?? true, [true, false]),
      pingpong: projectOption(sec.pingpong ?? false, [true, false]),
      reverse: projectOption(sec.reverse ?? false, [true, false]),
      frames,
    };
  });
  for (const key of ["offsets", "boxes"]) {
    for (const [index, v] of Object.entries(projectRecord(c[key] ?? {}))) {
      projectCheck(
        String(+index) === index,
        "A frame setting has an invalid index.",
      );
      const i = projectNumber(+index, 0, count - 1, true);
      projectRecord(v);
      if (key === "offsets") {
        s.offsets[i] = projectPoint(v);
      } else {
        const r = frameRect(s, i);
        const x = projectNumber(v.x, 0, r.w - 1, true);
        const y = projectNumber(v.y, 0, r.h - 1, true);
        s.boxes[i] = {
          x,
          y,
          w: projectNumber(v.w, 1, r.w - x, true),
          h: projectNumber(v.h, 1, r.h - y, true),
          type: projectText(v.type ?? "attack"),
          damage: projectNumber(v.damage ?? 1),
          kx: projectNumber(v.kx ?? 0),
          ky: projectNumber(v.ky ?? 0),
        };
      }
    }
  }
  if (entry.source != null) {
    const link = projectRecord(entry.source);
    projectCheck(
      Array.isArray(link.frames) && link.frames.length > 0,
      "A linked source has no frames.",
    );
    s.studioName = projectText(link.name);
    s.studioFrames = link.frames.map(projectImage);
    if (c.count == null) recoverStudioFrameCount(s);
  }
  return s;
}

// Validate images and calculate silhouette bounds before replacing any live state.
export function prepareAnalyzerProject(raw) {
  if (raw == null) return null;
  projectRecord(raw);
  projectCheck(
    raw.version === 1 && Array.isArray(raw.sheets),
    "Unsupported workspace format.",
  );
  const sheets = raw.sheets.map(prepareProjectSheet);
  const activeSheet = sheets.length
    ? projectNumber(raw.activeSheet ?? 0, 0, sheets.length - 1, true)
    : -1;
  const active = sheets[activeSheet];
  const activeSection = raw.activeSection ?? null;
  projectCheck(
    activeSection === null ||
      active?.sections.some((sec) => sec.id === activeSection),
    "The active animation section is missing.",
  );
  const v = projectRecord(raw.view ?? {});
  projectCheck(Array.isArray(v.open ?? []), "Expected a list of open panels.");
  const zoom =
    typeof v.zoom === "number"
      ? projectNumber(v.zoom, 0.025, 64)
      : projectOption(v.zoom ?? "fit", ["fit", "width"]);
  const view = {
    tab: projectOption(v.tab ?? "animation", [
      "animation",
      "combat",
      "playground",
    ]),
    filesTab: projectOption(v.filesTab ?? "files", ["files", "sets"]),
    playPos: projectNumber(v.playPos ?? 0, 0, Infinity, true),
    lastRange: active
      ? clamp(
          projectNumber(v.lastRange ?? active.active, 0, Infinity, true),
          0,
          frameCount(active) - 1,
        )
      : 0,
    zoom,
    combatZoom: projectNumber(v.combatZoom ?? 1, 0.2, 12),
    previewPan: projectPoint(v.previewPan),
    combatPan: projectPoint(v.combatPan),
    scroll: projectPoint(v.scroll),
    scrollOrigin: projectPoint(v.scrollOrigin),
    stagePos: projectNumber(v.stagePos ?? 0.5, 0.06, 0.94),
    stageTop: projectNumber(v.stageTop ?? 0.7, 0.25, 0.89),
    face: projectOption(v.face ?? 1, [-1, 1]),
    block: projectOption(v.block ?? 0, [0, 1, 2, 3, 4, 8]),
    colors: projectNumber(v.colors ?? 16, 2, 256, true),
    exportKind: projectOption(v.exportKind ?? "atlas", [
      "atlas",
      "frames",
      "everything",
      "png",
      "json",
    ]),
    exportScope: projectOption(v.exportScope ?? "current", ["current", "all"]),
    leftWidth: projectNumber(v.leftWidth ?? 228, 150, 330),
    rightWidth: projectNumber(v.rightWidth ?? 286, 224, 420),
    open: (v.open ?? []).map(projectText),
    axis: projectOption(v.axis ?? active?.autoAxis ?? "both", [
      "both",
      "x",
      "y",
    ]),
  };
  let undo = null;
  if (raw.undo != null) {
    const id = projectNumber(raw.undo.sheet, 0, sheets.length - 1, true);
    const image = projectImage(raw.undo.image);
    projectCheck(
      image.width === sheets[id].image.width &&
        image.height === sheets[id].image.height,
      "The Pixel Snap undo image has the wrong size.",
    );
    undo = { id: sheets[id].id, image };
  }
  return {
    sheets,
    activeSheet,
    activeSection,
    multi: projectIndices(raw.multi ?? [], sheets.length),
    view,
    undo,
  };
}

export function autoBlock(c) {
  const { data } = ctx(c).getImageData(0, 0, c.width, c.height),
    votes = new Map();
  // Distances between repeated horizontal color transitions estimate the pixel pitch.
  for (let y = 0; y < c.height; y += Math.max(1, Math.floor(c.height / 32))) {
    let prev = 0;
    for (let x = 1; x < c.width; x++) {
      const i = 4 * (y * c.width + x);
      if (
        data[i + 3] &&
        Math.abs(data[i] - data[i - 4]) +
          Math.abs(data[i + 1] - data[i - 3]) +
          Math.abs(data[i + 2] - data[i - 2]) >
          32
      ) {
        const dx = x - prev;
        if (dx <= 32) votes.set(dx, (votes.get(dx) || 0) + 1);
        prev = x;
      }
    }
  }
  return clamp([...votes].sort((a, b) => b[1] - a[1])[0]?.[0] || 1, 1, 8);
}

export function pixelSnap(c, block, count) {
  block = block || autoBlock(c);
  const small = canvas(Math.ceil(c.width / block), Math.ceil(c.height / block)),
    sx = ctx(small);
  sx.imageSmoothingEnabled = true;
  sx.drawImage(c, 0, 0, small.width, small.height);
  const img = sx.getImageData(0, 0, small.width, small.height),
    p = img.data,
    hist = new Map();
  for (let i = 0; i < p.length; i += 4) {
    if (p[i + 3] < 16) {
      p[i + 3] = 0;
      continue;
    }
    const k = (p[i] >> 3) * 1024 + (p[i + 1] >> 3) * 32 + (p[i + 2] >> 3);
    let a = hist.get(k);
    if (!a) {
      a = [0, 0, 0, 0];
      hist.set(k, a);
    }
    for (let j = 0; j < 3; j++) a[j] += p[i + j];
    a[3]++;
  }
  let boxes = [
    [...hist.entries()].map(([key, a]) => ({
      key,
      c: a.slice(0, 3).map((v) => v / a[3]),
      n: a[3],
    })),
  ].filter((b) => b.length);
  function splitScore(box) {
    const lo = [255, 255, 255],
      hi = [0, 0, 0];
    let total = 0;
    for (const a of box) {
      total += a.n;
      for (let j = 0; j < 3; j++) {
        lo[j] = Math.min(lo[j], a.c[j]);
        hi[j] = Math.max(hi[j], a.c[j]);
      }
    }
    const ranges = hi.map((v, j) => v - lo[j]);
    const max = Math.max(...ranges);
    return { axis: ranges.indexOf(max), value: max * Math.sqrt(total), total };
  }
  while (boxes.length < count) {
    let bi = -1,
      pick = { value: 0 };
    boxes.forEach((b, i) => {
      if (b.length > 1) {
        const q = splitScore(b);
        if (q.value > pick.value) {
          bi = i;
          pick = q;
        }
      }
    });
    if (bi < 0) break;
    const b = boxes[bi].sort((a, z) => a.c[pick.axis] - z.c[pick.axis]);
    let j = 0,
      sum = 0;
    while (j < b.length - 1 && sum < pick.total / 2) sum += b[j++].n;
    boxes.splice(bi, 1, b.slice(0, j), b.slice(j));
  }
  const palette = new Map();
  for (const b of boxes) {
    const a = [0, 0, 0];
    let total = 0;
    for (const k of b) {
      total += k.n;
      for (let j = 0; j < 3; j++) a[j] += k.c[j] * k.n;
    }
    const color = a.map((v) => Math.round(v / total));
    for (const k of b) palette.set(k.key, color);
  }
  for (let i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue;
    const a = palette.get(
      (p[i] >> 3) * 1024 + (p[i + 1] >> 3) * 32 + (p[i + 2] >> 3),
    );
    for (let j = 0; j < 3; j++) p[i + j] = a[j];
  }
  sx.putImageData(img, 0, 0);
  const out = canvas(c.width, c.height);
  ctx(out).drawImage(small, 0, 0, small.width * block, small.height * block);
  return { out, block, colors: boxes.length };
}
