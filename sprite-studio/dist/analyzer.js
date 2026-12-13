import { zipSync, strToU8 } from "./vendor/fflate.js";
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const num = (v, fallback = 0) => (Number.isFinite(+v) ? +v : fallback);
const safe = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const slug = (v) =>
  (
    String(v)
      .trim()
      .replace(/[^\p{L}\p{N} ._-]+/gu, "-")
      .replace(/^\.+|[. ]+$/g, "") || "sprite"
  ).slice(0, 96);
const span = (n) => Array.from({ length: n }, (_, i) => i);
const sorted = (a) => [...new Set(a)].sort((x, y) => x - y);
function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
function ctx(c) {
  const x = c.getContext("2d", { willReadFrequently: true });
  x.imageSmoothingEnabled = false;
  return x;
}
function frameRect(s, i) {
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
function layout(image, cols, rows, extras = {}) {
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
function analyze(s, manual = null, all = false) {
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
  const n = s.grid.cols * s.grid.rows;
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
function makeSheet(image, name, grid) {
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
function rendered(s, i, w = 0, h = 0) {
  const r = frameRect(s, i),
    o = s.offsets[i] || { x: 0, y: 0 },
    c = canvas(w || r.w, h || r.h),
    x = ctx(c);
  x.scale(c.width / r.w, c.height / r.h);
  x.drawImage(s.image, r.x, r.y, r.w, r.h, o.x, o.y, r.w, r.h);
  return c;
}
function packedImages(frames, desiredCols = 0) {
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
  return { image: c, cols, rows, w, h };
}
function ensureArea(w, h) {
  if (!w || !h || w > 32767 || h > 32767 || w * h > 40000000)
    throw Error(
      "The sheet is too large for a browser canvas. Reduce the frame size or selection.",
    );
}
async function readImage(blob) {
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
function png(c) {
  return new Promise((ok, fail) =>
    c.toBlob(
      (b) => (b ? ok(b) : fail(Error("Could not encode this PNG."))),
      "image/png",
    ),
  );
}
function download(blob, name) {
  const a = document.createElement("a"),
    url = URL.createObjectURL(blob);
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const toJSON = (obj) => JSON.stringify(obj, null, 2);
const jsonBlob = (obj) => new Blob([toJSON(obj)], { type: "application/json" });
function config(s) {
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
function applyConfig(s, c) {
  analyze(s, c.grid, true);
  const n = s.grid.cols * s.grid.rows,
    valid = (i) => Number.isInteger(i) && i >= 0 && i < n;
  Object.assign(s, c, {
    grid: s.grid,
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
  const count = grid.cols * grid.rows;
  const s = makeSheet(image, projectText(c.name), grid);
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
          active.grid.cols * active.grid.rows - 1,
        )
      : 0,
    zoom,
    combatZoom: projectNumber(v.combatZoom ?? 1, 0.2, 12),
    previewPan: projectPoint(v.previewPan),
    combatPan: projectPoint(v.combatPan),
    scroll: projectPoint(v.scroll),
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
    leftWidth: projectNumber(v.leftWidth ?? 200, 150, 330),
    rightWidth: projectNumber(v.rightWidth ?? 278, 224, 420),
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

let db;
function database() {
  if (!db)
    db = new Promise((ok, fail) => {
      const r = indexedDB.open("sprite-studio-analyzer", 1);
      r.onupgradeneeded = () =>
        r.result.createObjectStore("sets", { keyPath: "name" });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
  return db;
}
async function storeAction(mode, op) {
  const d = await database();
  return new Promise((ok, fail) => {
    const t = d.transaction("sets", mode),
      r = op(t.objectStore("sets"));
    t.oncomplete = () => ok(r.result);
    t.onerror = () => fail(t.error);
    t.onabort = () => fail(t.error || Error("Storage unavailable."));
  });
}
function autoBlock(c) {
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
function pixelSnap(c, block, count) {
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
const icons = {
  upload: "M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  grid: "M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  play: "m7 4 13 8-13 8z",
  pause: "M7 4v16m10-16v16",
  folder: "M3 7V5h7l2 2h9v13H3z",
  save: "M4 3h13l4 4v14H3V3zm3 0v7h10V3M7 21v-7h10v7",
  cross: "M12 2v5m0 10v5M2 12h5m10 0h5m-3-7a8 8 0 1 0 .1 .1",
  box: "M3 3h4m4 0h3m4 0h3v4m0 4v3m0 4v3h-4m-4 0h-3m-3 0H3v-4m0-4v-3m0-3V3",
  game: "M7 7h10q3 0 4 5l1 5q0 4-3 3l-4-4H9l-4 4q-3 1-3-3l1-5q1-5 4-5zm0 3v5m-2-2.5h4m6-.5h1m2 2h1",
  layers: "m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5M3 16l9 5 9-5",
  download: "M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4",
  spark: "m12 2 2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z",
  sliders: "M4 6h5m5 0h6M4 12h10m5 0h1M4 18h2m5 0h9M9 3v6m5 0V3m0 6v6m-8 0v6",
  close: "m6 6 12 12M18 6 6 18",
  target: "M3 12h18m-9-9v18m7-9a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
  prev: "m14 6-6 6 6 6",
  next: "m9 6 6 6-6 6",
  file: "M5 2h9l5 5v15H5zM14 2v6h5",
  scan: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M4 12h16",
  plus: "M12 4v16M4 12h16",
  minus: "M4 12h16",
  chev: "m6 9 6 6 6-6",
  edit: "m4 17 12-12 3 3L7 20H4zm10-10 3 3",
};
const icon = (k) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[k] || ""}"/></svg>`;
const button = (action, label, k = "", cls = "") =>
  `<button type="button" class="an-btn ${cls}" data-a="${action}">${k ? icon(k) : ""}${label}</button>`;
const tiny = (action, label, k) =>
  `<button type="button" class="an-icon" title="${label}" aria-label="${label}" data-a="${action}">${icon(k)}</button>`;
const input = (label, key, value, type = "number", attrs = "") =>
  `<label class="an-field"><span>${label}</span><input type="${type}" data-v="${key}" value="${safe(value)}" ${attrs}></label>`;
const select = (label, key, value, options) =>
  `<label class="an-field"><span>${label}</span><select data-v="${key}">${options.map(([v, n]) => `<option value="${safe(v)}" ${String(v) === String(value) ? "selected" : ""}>${safe(n)}</option>`).join("")}</select></label>`;
const check = (key, label, on) =>
  `<label class="an-check"><input type="checkbox" data-v="${key}" ${on ? "checked" : ""}> ${label}</label>`;
const panelTitle = (k, title) => `<h3>${icon(k)}${title}</h3>`;
function archiveNames() {
  const reserved = new Set(["manifest.json", "integration.txt", "playback.js"]);
  return (name) => {
    const original = slug(name);
    let base = original,
      number = 2;
    const files = () =>
      [".png", ".json", ".hitboxes.json"].map((ext) =>
        (base + ext).toLowerCase(),
      );
    while (files().some((path) => reserved.has(path)))
      base = original + "-" + number++;
    files().forEach((path) => reserved.add(path));
    return base;
  };
}
function bundleConfig(s, base, draw = true) {
  const ids = sorted([
    ...s.selected,
    ...s.sections.flatMap((a) => a.frames),
    ...Object.keys(s.boxes).map(Number),
  ]);
  if (!ids.length) throw Error("Select at least one frame to export.");
  const native = frameRect(s, 0),
    w = s.ow || native.w,
    h = s.oh || native.h;
  const cols = Math.min(ids.length, s.grid.cols),
    rows = Math.ceil(ids.length / cols);
  ensureArea(w * cols, h * rows);
  const image = draw ? canvas(w * cols, h * rows) : null,
    x = draw ? ctx(image) : null,
    map = new Map(ids.map((id, i) => [id, i]));
  const hitboxes = [],
    frames = ids.map((id, i) => {
      const left = (i % cols) * w,
        top = Math.floor(i / cols) * h;
      if (draw) x.drawImage(rendered(s, id, w, h), left, top);
      const b = s.boxes[id],
        r = frameRect(s, id),
        offset = s.offsets[id] || { x: 0, y: 0 };
      if (b) {
        const x = Math.floor(((b.x + offset.x) * w) / r.w),
          y = Math.floor(((b.y + offset.y) * h) / r.h);
        hitboxes.push({
          ...b,
          frame: i,
          x,
          y,
          w: Math.ceil(((b.x + offset.x + b.w) * w) / r.w) - x,
          h: Math.ceil(((b.y + offset.y + b.h) * h) / r.h) - y,
        });
      }
      return { index: i, source: id, x: left, y: top, w, h };
    });
  const data = {
    name: s.name,
    image: base + ".png",
    columns: cols,
    rows,
    frameWidth: w,
    frameHeight: h,
    fps: s.fps,
    playback: s.mode,
    selected: s.selected.map((i) => map.get(i)),
    frames,
    sections: s.sections.map((a) => ({
      ...a,
      frames: a.frames.map((i) => map.get(i)),
    })),
    ...(hitboxes.length ? { hitboxes: base + ".hitboxes.json" } : {}),
  };
  return { image, data, hitboxes };
}
function integration(data) {
  return `Import the PNG sprite sheets and their matching JSON files. Treat frame indices as zero-based. Use each frame rectangle in atlas pixel coordinates and nearest-neighbor sampling. Play the selected sequence at its FPS. Each section specifies its frame order, FPS, reverse, ping-pong and loop settings. Attack rectangles use frame-local pixels from the top left and refer to the repacked frame index. Use the per-frame rectangle only while its frame is displayed.\n\n${toJSON(data)}`;
}
// This dependency-free browser player is shipped with exported atlases.
function playbackSource() {
  return `export async function loadSpriteAtlas(jsonURL) {
  const base = new URL(jsonURL, document.baseURI);
  const fetchJSON = async url => {
    const response = await fetch(url);
    if (!response.ok) throw Error("Cannot load " + url);
    return response.json();
  };
  const sheet = await fetchJSON(base);
  const image = new Image();
  image.src = new URL(sheet.image, base).href;
  await image.decode();
  const boxes = sheet.hitboxData || (sheet.hitboxes ? await fetchJSON(new URL(sheet.hitboxes, base)) : []);
  const hitboxes = new Map(boxes.map(box => [box.frame, box]));
  return {
    sheet, image,
    draw(ctx, elapsedSeconds, x, y, sectionName = null, scale = 1) {
      const section = sectionName && sheet.sections.find(s => s.name === sectionName);
      const sequence = [...(section ? section.frames : sheet.selected)];
      if (!sequence.length) return null;
      if (section ? section.reverse : sheet.playback === "reverse") sequence.reverse();
      if ((section ? section.pingpong : sheet.playback === "pingpong") && sequence.length > 2) {
        sequence.push(...sequence.slice(1, -1).reverse());
      }
      const step = Math.max(0, Math.floor(elapsedSeconds * (section ? section.fps : sheet.fps)));
      const loop = section ? section.loop : sheet.playback !== "once";
      const index = sequence[loop ? step % sequence.length : Math.min(step, sequence.length - 1)];
      const frame = sheet.frames[index];
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(image, frame.x, frame.y, frame.w, frame.h, x, y, frame.w * scale, frame.h * scale);
      return {frame: index, hitbox: hitboxes.get(index) || null};
    }
  };
}

export async function loadSpriteSet(manifestURL) {
  const url = new URL(manifestURL, document.baseURI);
  const response = await fetch(url);
  if (!response.ok) throw Error("Cannot load " + url);
  const manifest = await response.json();
  const result = [];
  for (const sheet of manifest.sheets) {
    const atlasName = sheet.image.replace(/\\.png$/i, ".json");
    result.push(await loadSpriteAtlas(new URL(atlasName, url)));
  }
  return result;
}
`;
}
export function mountAnalyzer(root, studio, { project = null } = {}) {
  root.classList.add("analyzer");
  const sheets = [],
    multi = new Set(),
    keys = new Set();
  let current = null,
    sectionId = null,
    tab = "animation",
    filesTab = "files",
    play = false,
    playAt = 0,
    playPos = 0,
    pressedTransport = null,
    raf = 0,
    sets = [],
    savedName = "",
    copyName = "",
    setNameLoading = 0,
    projectRevision = 0,
    pendingScroll = null,
    scrollPosition = { x: 0, y: 0 };
  let zoom = "fit",
    combatZoom = 1,
    alignmentAxis = "both",
    pan = null,
    painting = null,
    rectDrag = null,
    previewPan = { x: 0, y: 0 },
    combatPan = { x: 0, y: 0 },
    stagePos = 0.5,
    jumpAt = 0,
    face = 1,
    stageTop = 0.7;
  let block = 0,
    colors = 16,
    undoSnap = null,
    exportKind = "atlas",
    exportScope = "current",
    leftWidth = 200,
    rightWidth = 278,
    saveBusy = false;
  const $ = (q) => root.querySelector(q);
  const $v = (k) => root.querySelector('[data-v="' + k + '"]');
  const note = (m) => studio.notify?.(m);
  try {
    const p = JSON.parse(
      localStorage.getItem("sprite-analyzer-panels") || "{}",
    );
    leftWidth = clamp(p.left || leftWidth, 150, 330);
    rightWidth = clamp(p.right || rightWidth, 224, 420);
  } catch {}
  const defaultPanels = { leftWidth, rightWidth };
  function useSheet(s) {
    current = s;
    alignmentAxis = s?.autoAxis || "both";
    lastRange = s?.active ?? 0;
    pendingScroll = null;
    scrollPosition = { x: 0, y: 0 };
    lastCellClick = { i: -1, at: 0 };
    sectionId = null;
    play = false;
    playPos = 0;
    zoom = "fit";
    combatZoom = 1;
    previewPan = { x: 0, y: 0 };
    combatPan = { x: 0, y: 0 };
  }
  function collectClips(clips) {
    const incoming = [];
    for (const clip of clips) {
      const fs = clip.frames,
        title = clip.name || "Studio animation";
      if (!Array.isArray(fs) || !fs.length) continue;
      const existing = [
        ...sheets,
        ...incoming.map((entry) => entry.sheet),
      ].find(
        (sh) =>
          sh.studioName === title &&
          sh.studioFrames?.length === fs.length &&
          fs.every((f, i) => f === sh.studioFrames[i]),
      );
      let sheet = existing;
      if (!sheet) {
        const desired = clip.columns
            ? clamp(Math.round(clip.columns), 1, fs.length)
            : 0,
          p = packedImages(fs, desired);
        sheet = makeSheet(p.image, title, p);
        sheet.studioName = title;
        sheet.studioFrames = [...fs];
        sheet.selected = span(fs.length);
      }
      incoming.push({ sheet, fps: clip.fps, loop: clip.loop });
    }
    if (!incoming.length) return false;
    for (const { sheet, fps, loop } of incoming) {
      if (Number.isFinite(+fps) && +fps > 0) sheet.fps = clamp(+fps, 0.1, 120);
      if (typeof loop === "boolean") sheet.mode = loop ? "loop" : "once";
      if (!sheets.includes(sheet)) sheets.push(sheet);
    }
    useSheet(incoming[0].sheet);
    multi.clear();
    return true;
  }
  function fromStudio() {
    const meta = studio.getProjectState?.() || {};
    return collectClips([
      {
        frames: studio.getFrames() || [],
        name: studio.getName(),
        fps: studio.getFPS?.() || meta.fps,
        loop: meta.loop,
        columns: meta.columns,
      },
    ]);
  }
  async function upload(list) {
    const revision = projectRevision;
    let latest,
      count = 0;
    for (const f of list) {
      try {
        const image = await readImage(f);
        if (revision !== projectRevision) return;
        const s = makeSheet(image, f.name.replace(/\.[^.]+$/, ""));
        sheets.push(s);
        latest = s;
        count++;
      } catch (e) {
        if (revision !== projectRevision) return;
        note(f.name + " · " + e.message);
      }
    }
    if (latest) {
      useSheet(latest);
      multi.clear();
      filesTab = "files";
      render();
      note(count === 1 ? "Sheet imported." : count + " sheets imported.");
    }
  }
  function groups() {
    return multi.size
      ? sheets.filter((s) => multi.has(s.id) || s === current)
      : [current];
  }
  function sectionsFrames() {
    return sorted([
      ...current.selected,
      ...current.sections.flatMap((a) => a.frames),
    ]);
  }
  function combatFrameButtons() {
    return (
      sectionsFrames()
        .map((i) => `<button data-frame="${i}">F${i + 1}</button>`)
        .join("") || "Select frames in Animation to edit hitboxes."
    );
  }
  function section() {
    return current?.sections.find((s) => s.id === sectionId);
  }
  function sequence() {
    const sec = section(),
      s = current;
    if (!s) return [];
    let ids = sec ? [...sec.frames] : [...s.selected];
    if (sec?.reverse || (!sec && s.mode === "reverse")) ids.reverse();
    if ((sec?.pingpong || (!sec && s.mode === "pingpong")) && ids.length > 2)
      ids.push(...ids.slice(1, -1).reverse());
    return ids;
  }
  function updatePixelHandoff() {
    const button = $('[data-a="toPixel"]');
    if (!button) return;
    const ids = sequence();
    const total = current.grid.cols * current.grid.rows;
    const isSection = !!section();
    const hasChoice =
      ids.length > 0 &&
      (isSection || ids.length !== total || ids.some((id, i) => id !== i));
    button.querySelector("span").textContent = hasChoice
      ? isSection
        ? "Open section in True Pixel"
        : "Open selection in True Pixel"
      : "Open in True Pixel";
    button.title = hasChoice
      ? "Send " +
        ids.length +
        " frames in preview order with their alignment and timing"
      : "Send the whole sheet to True Pixel as animation frames";
    const whole = $('[data-a="toPixelAll"]');
    whole.hidden = !hasChoice;
    whole.textContent =
      "Open whole sheet (" +
      total +
      " " +
      (total === 1 ? "frame" : "frames") +
      ")";
  }
  function setPlay(on) {
    if (!current) return;
    const ids = sequence();
    play = !!on && ids.length > 0;
    if (play) {
      playPos = Math.max(0, sequencePosition(ids));
      const loop = section()?.loop ?? current.mode !== "once";
      if (!loop && playPos === ids.length - 1) playPos = 0;
      current.active = ids[playPos];
      playAt = performance.now();
      drawSheet();
      drawCombat();
    }
    refreshPreview();
    tickNeeded();
  }
  function sequencePosition(ids) {
    return ids[playPos] === current.active
      ? playPos
      : ids.indexOf(current.active);
  }
  function stepPreview(direction) {
    const ids = sequence();
    if (!ids.length) return;
    const position = sequencePosition(ids);
    playPos =
      position < 0
        ? direction < 0
          ? ids.length - 1
          : 0
        : (position + direction + ids.length) % ids.length;
    activeFrame(ids[playPos]);
  }
  function viewHeader() {
    return `<div class="an-heading"><div><h1>Sprite Analyzer</h1><p>Inspect sheets, tune animations, and map frame hitboxes.</p></div><div class="an-row">${button("studio", "Use studio frames", "layers")}${button("upload", "Import sheets", "upload", "an-primary")}</div></div>`;
  }
  function side() {
    const fileList = sheets
      .map(
        (
          s,
        ) => `<div class="an-file ${s === current ? "active" : ""} ${multi.has(s.id) ? "multi" : ""}">
      <button class="an-file-target" data-sheet="${s.id}" title="Select sheet. Double-click to rename"><span class="an-file-pic"><canvas data-thumb="${s.id}"></canvas></span><span><b>${safe(s.name)}</b><small>${s.image.width} × ${s.image.height}</small></span></button>
      <button class="an-x" data-remove="${s.id}" title="Remove sheet" aria-label="Remove ${safe(s.name)}">×</button></div>`,
      )
      .join("");
    return `<aside class="an-left an-card"><div class="an-tabs compact"><button data-files="files" aria-pressed="${filesTab === "files"}">${icon("folder")} Sheets</button><button data-files="sets" aria-pressed="${filesTab === "sets"}">${icon("layers")} Sets</button></div>
    ${
      filesTab === "files"
        ? `<div class="an-file-list">${fileList || '<p class="an-emptyline">No sheets loaded.</p>'}</div>
    ${sheets.length > 1 ? `<div class="an-links">${button("allfiles", "Select all")}${button("nonefiles", "Deselect")}${button("clearfiles", "Clear")}</div>` : ""}
    <button class="an-drop" data-a="upload">${icon("plus")}Add sheets</button>`
        : `<div class="an-sets">${sets.length ? sets.map((k) => `<div class="an-set-line"><button data-set="${safe(k)}">${icon("folder")}${safe(k)}</button><button class="an-x" data-delset="${safe(k)}" aria-label="Delete set">×</button></div>`).join("") : '<p class="an-emptyline">Your saved sprite sets appear here.</p>'}</div>`
    }
    ${sheets.length ? `<div class="an-side-actions">${button("save", "Save sprite set", "save")}${sets.length ? button("copysetup", "Copy saved setup", "layers") : ""}</div>` : ""}
    ${current ? `<section class="an-sub">${panelTitle("layers", "Sections")}${current.sections.map((a) => `<div class="an-sec ${sectionId === a.id ? "active" : ""}"><button data-section="${a.id}"><b>${safe(a.name)}</b><small>${a.frames.length} frames · ${a.fps} fps</small></button><button class="an-x" data-edsec="${a.id}" aria-label="Edit section">${icon("edit")}</button></div>`).join("") || '<p class="an-emptyline">Group selected frames into animation sections.</p>'}${button("section", "Add section", "plus")}</section>` : ""}
    <div class="an-resizer left" data-resize="left" title="Resize sheets panel"></div></aside>`;
  }
  function mainPane(s) {
    const tabs = [
      ["animation", "grid", "Animation"],
      ["combat", "box", "Hitboxes"],
      ["playground", "game", "Playground"],
    ];
    const r = frameRect(s, s.active);
    return `<div class="an-center"><div class="an-card an-main"><div class="an-tabs">${tabs.map(([v, k, n]) => `<button data-tab="${v}" aria-pressed="${tab === v}">${icon(k)} ${n}</button>`).join("")}</div>
    ${
      tab === "animation"
        ? `<div class="an-toolbar">${button("detect", "Auto-detect", "scan")}<div class="an-grid-inputs">${input("Cols", "cols", s.grid.cols, "number", 'min="1" max="256"')}${input("Rows", "rows", s.grid.rows, "number", 'min="1" max="256"')}${button("grid", "Apply")}</div>${tiny("gridopts", "Margins and spacing", "sliders")}</div>
    <div class="an-sheet-stage" tabindex="0" role="group" aria-label="Sprite sheet. Use the arrow keys to move between cells, and Space or Enter to select a frame."><canvas class="an-sheet-canvas" aria-label="Frame selection grid"></canvas></div>
    <div class="an-readout"><span data-selected></span><div class="an-row">${tiny("zoomout", "Zoom out", "minus")}<button data-a="fit" title="Fit sheet">Fit</button>${tiny("zoomin", "Zoom in", "plus")}<button data-a="width" title="Fit width">Width</button><button data-a="actual" title="Actual size">1:1</button></div></div>
    <div class="an-select-tools">${button("all", "Select all")}${button("none", "Clear selection")}${button("section", "Create section", "plus")}</div>`
        : tab === "combat"
          ? `<div class="an-toolbar"><b>Frame hitboxes</b><span class="an-filler"></span>${tiny("combatout", "Zoom out", "minus")}<button class="an-btn" data-a="combatfit">${Math.round(combatZoom * 100)}%</button>${tiny("combatin", "Zoom in", "plus")}</div>
    <div class="an-combat-stage" tabindex="0"><canvas class="an-combat-canvas" aria-label="Draw, move or resize a hitbox"></canvas></div>
    <div class="an-combat-strip">${combatFrameButtons()}</div>
    <p class="an-hint">Drag to draw a box. Drag inside to move it, or drag its corner to resize.</p>`
          : `<div class="an-toolbar"><b>Movement preview</b><span class="an-filler"></span>${button("stage-reset", "Reset position")}</div><div class="an-playground" tabindex="0" aria-label="Animation playground"><canvas></canvas></div>
    <div class="an-game-actions">${button("moveleft", "Left")}${button("jump", "Jump")}${button("moveright", "Right")}${button("exit-stage", "Close playground")}</div>
    <p class="an-hint">Focus the stage and use WASD or arrow keys to move. Press Space to jump.</p>`
    }
    </div>${tab === "animation" ? `<div class="an-card an-film"><div class="an-film-title">${panelTitle("layers", "Frame sequence")}<small>${r.w} × ${r.h} px per frame</small></div><div class="an-filmstrip"></div></div>` : ""}</div>`;
  }
  function preview(s) {
    return `<div class="an-pane-heading">${panelTitle("play", "Animation preview")}<span class="an-preview-actions">${button("previewreset", "Reset view", "", "an-reset-view")}${tiny("guide", "Toggle center guide", "cross")}</span></div>
    <div class="an-preview" tabindex="0" role="group" aria-label="Animation preview. Space plays or pauses. Left and right arrows step through frames." style="height:${s.previewSize}px"><canvas aria-label="Current frame preview. Drag to pan, scroll to zoom." title="Drag to pan · Scroll to zoom"></canvas></div>
    <div class="an-preview-bar">${tiny("prev", "Previous frame", "prev")}${tiny("play", "Play or pause", "play")}${tiny("next", "Next frame", "next")}<span data-frameinfo></span></div>
    <input data-v="scrub" class="an-scrub" type="range" aria-label="Scrub frames" min="0" max="${Math.max(0, sequence().length - 1)}" value="0">
    <div class="an-transfer"><button type="button" class="an-btn an-pixel-handoff" data-a="toPixel">${icon("grid")}<span>Open in True Pixel</span></button>${button("toPixelAll", "Open whole sheet", "", "an-whole-sheet")}</div>
    <div class="an-three">${input("FPS", "fps", s.fps, "number", 'min="0.1" max="120" step="any"')}${input("Start", "start", s.selected.length ? s.selected[0] + 1 : "", "number", 'min="1"')}${input("End", "end", s.selected.length ? s.selected.at(-1) + 1 : "", "number", 'min="1"')}</div>
    ${select("Playback", "mode", s.mode, [
      ["loop", "Loop"],
      ["once", "Play once"],
      ["pingpong", "Ping-pong"],
      ["reverse", "Reverse"],
    ])}`;
  }
  function hitboxInspector() {
    return `<section class="an-sub" data-hitbox-inspector>${panelTitle("box", "Hitbox inspector")}
      <div data-box-empty><p class="an-emptyline">Draw a rectangle or add a hitbox and enter its coordinates.</p>${button("addbox", "Add hitbox", "plus")}</div>
      <div data-box-fields hidden><div class="an-two">${["x", "y", "w", "h"].map((k) => input(k.toUpperCase(), "box-" + k, 0)).join("")}</div>
      ${input("Hit type", "box-type", "", "text")}${input("Damage", "box-damage", 0)}<div class="an-two">${input("Knockback X", "box-kx", 0)}${input("Knockback Y", "box-ky", 0)}</div>
      <div class="an-wrap">${button("copybox", "Copy to all")}${button("afterbox", "Copy to later frames")}${button("delbox", "Delete box")}</div></div>
      ${button("clearboxes", "Clear all boxes")}</section>`;
  }
  function syncHitboxInspector(force = false) {
    const panel = $("[data-hitbox-inspector]");
    if (!panel || (!force && panel.dataset.frame === String(current.active)))
      return;
    panel.dataset.frame = current.active;
    const b = current.boxes[current.active];
    $("[data-box-empty]").hidden = !!b;
    $("[data-box-fields]").hidden = !b;
    $('[data-a="addbox"]').disabled =
      !b && !sectionsFrames().includes(current.active);
    $('[data-a="clearboxes"]').hidden = !Object.keys(current.boxes).length;
    if (b) {
      for (const k of ["x", "y", "w", "h", "type", "damage", "kx", "ky"])
        $v("box-" + k).value = b[k];
    }
    for (const el of root.querySelectorAll(".an-combat-strip [data-frame]")) {
      const id = +el.dataset.frame;
      el.classList.toggle("active", current.active === id);
      el.setAttribute("aria-pressed", String(current.active === id));
      const label = "F" + (id + 1) + (current.boxes[id] ? " ▪" : "");
      if (el.textContent !== label) el.textContent = label;
    }
  }
  function inspector(s) {
    const r = frameRect(s, 0);
    return `<aside class="an-right an-card"><div class="an-resizer right" data-resize="right" title="Resize inspector"></div><div class="an-inside">${preview(s)}
    ${tab === "combat" ? hitboxInspector() : ""}
    <details class="an-fold"><summary>Alignment & preview</summary>${select(
      "Alignment axis",
      "axis",
      s.autoAxis || alignmentAxis,
      [
        ["both", "Both axes"],
        ["x", "Horizontal"],
        ["y", "Vertical"],
      ],
    )}
    <div class="an-wrap">${button("center", s.autoAxis ? "Clear auto-center" : "Auto-center", "target")}${button("resetoffs", "Reset offsets")}</div><span class="an-small" data-offset></span><div class="an-nudges">${[
      ["left", "←"],
      ["up", "↑"],
      ["down", "↓"],
      ["right", "→"],
      ["reset", "Reset"],
    ]
      .map(
        ([k, n]) =>
          `<button title="Nudge ${k}" data-nudge="${k}">${n}</button>`,
      )
      .join("")}</div>
    <div class="an-two">${select("Preview size", "previewSize", s.previewSize, [
      [140, "Small"],
      [190, "Medium"],
      [270, "Large"],
    ])}${select("Quality", "quality", s.quality, [
      ["hd", "HD"],
      ["fast", "Fast"],
    ])}</div></details>
    <details class="an-fold"><summary>Pixel Snap</summary><div class="an-two">${select(
      "Pixel size",
      "block",
      block,
      [
        [0, "Auto"],
        [1, "1 px"],
        [2, "2 px"],
        [3, "3 px"],
        [4, "4 px"],
        [8, "8 px"],
      ],
    )}${input("Palette colors", "colors", colors, "number", 'min="2" max="256"')}</div>${button("snap", "Convert to pixels", "spark")}${undoSnap?.id === s.id ? button("undosnap", "Undo conversion") : ""}</details>
    <section class="an-sub an-export">${panelTitle("download", "Export")}${input("File name", "name", s.name, "text")}<details class="an-fold"><summary>Frame size & format</summary><div class="an-two">${input("Width", "ow", s.ow || r.w, "number", 'min="1" max="8192"')}${input("Height", "oh", s.oh || r.h, "number", 'min="1" max="8192"')}</div>${check("linked", "Lock proportions", s.linked)}${button("native", "Reset to native size")}${select(
      "Include",
      "scope",
      exportScope,
      [
        ["current", "Current sheet"],
        ["all", "All open sheets"],
      ],
    )}${select("Format", "format", exportKind, [
      ["atlas", "Sheet + JSON (.zip)"],
      ["frames", "Individual PNGs (.zip)"],
      ["everything", "Everything (.zip)"],
      ["png", "Sheet PNG"],
      ["json", "Atlas JSON"],
    ])}</details>
    ${button("export", "Export assets", "download", "an-primary an-wide")}<div class="an-links">${button("prompt", "Copy integration prompt")}${button("code", "Copy playback code")}${button("toStudio", "Edit in Auto Sprite")}</div></section>
    </div></aside>`;
  }
  function openFolds() {
    return [...root.querySelectorAll("details[open] summary")].map(
      (el) => el.textContent,
    );
  }
  function render(open = openFolds()) {
    pendingScroll ??= { ...scrollPosition };
    root.style.setProperty("--an-left", leftWidth + "px");
    root.style.setProperty("--an-right", rightWidth + "px");
    root.innerHTML =
      viewHeader() +
      '<input type="file" data-input hidden multiple accept="image/*"><div class="an-layout">' +
      side() +
      (current
        ? mainPane(current) + inspector(current)
        : `<div class="an-card an-empty">${icon("scan")}<h2>Open a sprite sheet</h2><p>Drop an image here to detect its grid and preview its frames.</p>${button("upload", "Import sheets", "upload", "an-primary")}</div>`) +
      "</div>";
    root
      .querySelectorAll("details")
      .forEach(
        (d) =>
          (d.open = open.includes(d.querySelector("summary")?.textContent)),
      );
    root.querySelectorAll("[data-thumb]").forEach((el) => {
      const s = sheets.find((a) => a.id === el.dataset.thumb),
        r = frameRect(s, s.selected[0] || 0);
      el.width = 48;
      el.height = 48;
      const k = Math.min(48 / r.w, 48 / r.h);
      ctx(el).drawImage(
        s.image,
        r.x,
        r.y,
        r.w,
        r.h,
        (48 - r.w * k) / 2,
        (48 - r.h * k) / 2,
        r.w * k,
        r.h * k,
      );
    });
    if (current) {
      updatePixelHandoff();
      drawSheet();
      drawCombat();
      filmstrip();
      refreshPreview();
      stageDraw(performance.now());
    }
    requestAnimationFrame(() => {
      if (current) {
        drawSheet();
        drawCombat();
        refreshPreview();
      }
    });
    tickNeeded();
  }
  function drawSheet() {
    const c = $(".an-sheet-canvas"),
      s = current;
    if (!c || !s) return;
    const st = c.parentElement,
      available = Math.max(90, st.clientWidth - 38),
      ah = Math.max(150, st.clientHeight - 38);
    const fit = Math.min(available / s.image.width, ah / s.image.height),
      scale =
        zoom === "fit"
          ? fit
          : zoom === "width"
            ? available / s.image.width
            : zoom;
    const w = Math.max(1, s.image.width * scale),
      h = Math.max(1, s.image.height * scale);
    // Cap the overlay backing store while preserving the requested on-screen zoom.
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5, 4096 / w, 4096 / h),
      cw = Math.max(1, Math.round(w * dpr)),
      ch = Math.max(1, Math.round(h * dpr));
    if (c.width !== cw) c.width = cw;
    if (c.height !== ch) c.height = ch;
    c.style.width = w + "px";
    c.style.height = h + "px";
    c.dataset.scale = scale;
    if (pendingScroll && st.clientWidth) {
      st.scrollLeft = pendingScroll.x;
      st.scrollTop = pendingScroll.y;
      pendingScroll = null;
    }
    const x = ctx(c);
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, cw, ch);
    x.drawImage(s.image, 0, 0, cw, ch);
    x.setTransform(cw / s.image.width, 0, 0, ch / s.image.height, 0, 0);
    const selected = new Set(s.selected),
      n = s.grid.cols * s.grid.rows,
      tags = new Map();
    s.sections.forEach((sec) =>
      sec.frames.forEach((i) =>
        tags.set(i, [...(tags.get(i) || []), sec.name]),
      ),
    );
    for (let i = 0; i < n; i++) {
      const r = frameRect(s, i);
      x.lineWidth = 1 / scale;
      x.strokeStyle = selected.has(i) ? "#ac91ffa6" : "#c6c0e233";
      x.strokeRect(r.x, r.y, r.w, r.h);
      if (selected.has(i)) {
        x.fillStyle = "#9a77ff16";
        x.fillRect(r.x, r.y, r.w, r.h);
      }
      if (n < 700 && r.w * scale > 24 && r.h * scale > 19) {
        const fs = Math.min(11, r.h * scale * 0.19) / scale;
        x.font = "600 " + fs + "px monospace";
        x.textBaseline = "top";
        x.fillStyle = "#211b32e8";
        const label = String(i + 1);
        x.fillRect(
          r.x + 2 / scale,
          r.y + 2 / scale,
          (label.length * 7 + 6) / scale,
          fs + 4 / scale,
        );
        x.fillStyle = selected.has(i) ? "#e0d2ff" : "#b4acbd";
        x.fillText(label, r.x + 5 / scale, r.y + 4 / scale);
        if (tags.has(i) && r.w * scale > 45) {
          x.fillStyle = "#ffcb8a";
          x.fillText(
            tags.get(i).join("/").slice(0, 16),
            r.x + 4 / scale,
            r.y + r.h - fs - 3 / scale,
            r.w - 6 / scale,
          );
        }
      }
    }
    const a = frameRect(s, s.active);
    x.strokeStyle = "#d1bcff";
    x.lineWidth = 2 / scale;
    x.strokeRect(
      a.x + 1 / scale,
      a.y + 1 / scale,
      Math.max(0, a.w - 2 / scale),
      Math.max(0, a.h - 2 / scale),
    );
    x.setTransform(1, 0, 0, 1, 0, 0);
    $("[data-selected]").textContent =
      s.selected.length + " / " + n + " selected";
  }
  function filmstrip() {
    const f = $(".an-filmstrip"),
      s = current;
    if (!f || !s) return;
    const ids = sequence(),
      position = sequencePosition(ids),
      idx = Math.max(0, position),
      offset = Math.max(0, Math.min(idx - 12, ids.length - 64));
    f.replaceChildren();
    ids.slice(offset, offset + 64).forEach((i, j) => {
      const b = document.createElement("button");
      b.dataset.frame = i;
      b.dataset.position = offset + j;
      b.title = "Preview frame " + (i + 1);
      const active = offset + j === position;
      b.className = active ? "active" : "";
      b.setAttribute("aria-pressed", String(active));
      const c = canvas(40, 40),
        r = frameRect(s, i),
        scale = Math.min(38 / r.w, 38 / r.h);
      ctx(c).drawImage(
        rendered(s, i),
        (40 - r.w * scale) / 2,
        (40 - r.h * scale) / 2,
        r.w * scale,
        r.h * scale,
      );
      const l = document.createElement("span");
      l.textContent = String(i + 1).padStart(2, "0");
      b.append(c, l);
      f.append(b);
    });
    if (!ids.length)
      f.textContent = "Select frames on the sheet to preview a sequence.";
  }
  function paintSingle(
    c,
    s,
    i,
    displayWidth,
    displayHeight,
    k = 1,
    panX = 0,
    panY = 0,
    guide = false,
    box = false,
  ) {
    if (displayWidth <= 0 || displayHeight <= 0) return;
    const r = frameRect(s, i),
      dpr =
        s.quality === "fast" ? 0.7 : Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(displayWidth * dpr)),
      h = Math.max(1, Math.round(displayHeight * dpr));
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const x = ctx(c);
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, w, h);
    const scale = Math.max(
        0.001,
        Math.min((displayWidth * 0.85) / r.w, (displayHeight * 0.85) / r.h) * k,
      ),
      ox = (displayWidth - r.w * scale) / 2 + panX,
      oy = (displayHeight - r.h * scale) / 2 + panY;
    x.scale(dpr, dpr);
    const off = box ? { x: 0, y: 0 } : s.offsets[i] || { x: 0, y: 0 };
    x.save();
    x.beginPath();
    x.rect(ox, oy, r.w * scale, r.h * scale);
    x.clip();
    x.drawImage(
      s.image,
      r.x,
      r.y,
      r.w,
      r.h,
      ox + off.x * scale,
      oy + off.y * scale,
      r.w * scale,
      r.h * scale,
    );
    x.restore();
    if (guide) {
      x.strokeStyle = "#cab5fbb3";
      x.setLineDash([4, 3]);
      x.lineWidth = 1;
      x.beginPath();
      x.moveTo(ox + (r.w * scale) / 2, 0);
      x.lineTo(ox + (r.w * scale) / 2, displayHeight);
      x.moveTo(0, oy + (r.h * scale) / 2);
      x.lineTo(displayWidth, oy + (r.h * scale) / 2);
      x.stroke();
      x.setLineDash([]);
    }
    if (box) {
      x.strokeStyle = "#b698e55c";
      x.strokeRect(ox, oy, r.w * scale, r.h * scale);
      const b = s.boxes[i];
      if (b) {
        const bx = ox + b.x * scale,
          by = oy + b.y * scale,
          bw = b.w * scale,
          bh = b.h * scale;
        x.fillStyle = "#ff596e38";
        x.fillRect(bx, by, bw, bh);
        x.strokeStyle = "#ff7c8d";
        x.lineWidth = 2;
        x.strokeRect(bx, by, bw, bh);
        x.fillStyle = "#ffacb5";
        x.fillRect(bx + bw - 3, by + bh - 3, 6, 6);
      }
    }
    c._view = { ox, oy, scale };
    x.setTransform(1, 0, 0, 1, 0, 0);
  }
  function drawCombat() {
    const c = $(".an-combat-canvas");
    if (!c || !current) return;
    paintSingle(
      c,
      current,
      current.active,
      c.clientWidth,
      c.clientHeight,
      combatZoom,
      combatPan.x,
      combatPan.y,
      false,
      true,
    );
  }
  function refreshPreview() {
    const c = $(".an-preview canvas"),
      s = current;
    if (!c || !s) return;
    paintSingle(
      c,
      s,
      s.active,
      c.clientWidth,
      c.clientHeight,
      s.previewZoom,
      previewPan.x,
      previewPan.y,
      s.guide,
    );
    syncHitboxInspector();
    const ids = sequence(),
      pos = sequencePosition(ids);
    $("[data-frameinfo]").textContent =
      "Frame " + (s.active + 1) + " / " + s.grid.cols * s.grid.rows;
    $v("scrub").max = Math.max(0, ids.length - 1);
    $v("scrub").value = Math.max(0, pos);
    $v("scrub").disabled = !ids.length;
    const p = $('[data-a="play"]');
    p.disabled = !ids.length;
    $('[data-a="prev"]').disabled = !ids.length;
    $('[data-a="next"]').disabled = !ids.length;
    if (p.getAttribute("aria-pressed") !== String(play)) {
      // Keep the pointer's original target connected between press and release.
      p.querySelector("path").setAttribute("d", icons[play ? "pause" : "play"]);
      p.setAttribute("aria-pressed", String(play));
      p.title = play ? "Pause" : "Play";
      p.setAttribute("aria-label", p.title + " animation");
    }
    const o = s.offsets[s.active] || { x: 0, y: 0 };
    if ($("[data-offset]"))
      $("[data-offset]").textContent =
        "Frame offset · " + o.x + ", " + o.y + " px";
    const film = $(".an-filmstrip");
    if (
      pos >= 0 &&
      film?.firstElementChild &&
      (pos < +film.firstElementChild.dataset.position ||
        pos > +film.lastElementChild.dataset.position)
    )
      filmstrip();
    else
      film?.querySelectorAll("button").forEach((b) => {
        const active = +b.dataset.position === pos;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      });
  }
  function stageDraw(ts, dt = 0) {
    const c = $(".an-playground canvas"),
      s = current;
    if (!c || !s) return;
    const d = Math.min(2, window.devicePixelRatio || 1),
      w = c.clientWidth,
      h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * d)) c.width = Math.round(w * d);
    if (c.height !== Math.round(h * d)) c.height = Math.round(h * d);
    const x = ctx(c);
    x.setTransform(d, 0, 0, d, 0, 0);
    x.clearRect(0, 0, w, h);
    const dx =
        Number(keys.has("arrowright") || keys.has("d")) -
        Number(keys.has("arrowleft") || keys.has("a")),
      dy =
        Number(keys.has("arrowdown") || keys.has("s")) -
        Number(keys.has("arrowup") || keys.has("w"));
    stagePos = clamp(stagePos + dx * dt * 0.00045, 0.06, 0.94);
    stageTop = clamp(stageTop + dy * dt * 0.00035, 0.25, 0.89);
    if (dx) face = dx;
    x.strokeStyle = "#68607855";
    x.lineWidth = 1;
    for (let v = h * 0.42; v < h; v += 18) {
      x.beginPath();
      x.moveTo(0, v);
      x.lineTo(w, v);
      x.stroke();
    }
    for (let v = -w; v < 2 * w; v += 48) {
      x.beginPath();
      x.moveTo(w * 0.5 + (v - w * 0.5) * 0.3, h * 0.42);
      x.lineTo(v, h);
      x.stroke();
    }
    const ids = sequence();
    if (!ids.length) return;
    const f =
        ids[Math.floor((ts * (section()?.fps || s.fps)) / 1000) % ids.length],
      r = frameRect(s, f),
      sc = Math.min((w * 0.24) / r.w, (h * 0.33) / r.h);
    const fw = r.w * sc,
      fh = r.h * sc,
      ground = stageTop * h,
      t = clamp((ts - jumpAt) / 650, 0, 1),
      lift = jumpAt ? Math.sin(t * Math.PI) * h * 0.18 : 0;
    x.fillStyle = "#13121a87";
    x.beginPath();
    x.ellipse(
      stagePos * w,
      ground,
      fw * 0.32,
      Math.max(3, fh * 0.055),
      0,
      0,
      2 * Math.PI,
    );
    x.fill();
    x.save();
    x.translate(stagePos * w, ground - lift);
    x.scale(face, 1);
    x.drawImage(rendered(s, f), -fw / 2, -fh, fw, fh);
    x.restore();
  }
  let prevT = 0;
  function tickNeeded() {
    if (
      !raf &&
      !document.hidden &&
      (play || tab === "playground") &&
      root.isConnected &&
      root.getClientRects().length
    )
      raf = requestAnimationFrame(tick);
  }
  function tick(ts) {
    raf = 0;
    if (!root.isConnected || !root.getClientRects().length) {
      prevT = 0;
      return;
    }
    if (play && current) {
      const ids = sequence(),
        sec = section(),
        fps = sec?.fps || current.fps;
      if (!ids.length) play = false;
      else if (ts - playAt >= 1000 / fps) {
        const steps = Math.floor(((ts - playAt) * fps) / 1000);
        playAt += (steps * 1000) / fps;
        playPos += steps;
        if (
          playPos >= ids.length &&
          (sec ? !sec.loop : current.mode === "once")
        ) {
          playPos = ids.length - 1;
          play = false;
        } else playPos %= ids.length;
        current.active = ids[playPos];
        refreshPreview();
        drawSheet();
        drawCombat();
      }
    }
    if (tab === "playground")
      stageDraw(ts, prevT ? Math.min(ts - prevT, 80) : 0);
    prevT = ts;
    tickNeeded();
  }
  function activeFrame(i) {
    if (!current) return;
    current.active = clamp(i, 0, current.grid.cols * current.grid.rows - 1);
    play = false;
    refreshPreview();
    drawSheet();
    drawCombat();
  }
  function setSelection(ids, active) {
    const s = current;
    s.selected = sorted(ids);
    if (active !== undefined) s.active = active;
    sectionId = null;
    $(".an-sec.active")?.classList.remove("active");
    play = false;
    const strip = $(".an-combat-strip");
    if (strip) {
      strip.innerHTML = combatFrameButtons();
      syncHitboxInspector(true);
    }
    updatePixelHandoff();
    drawSheet();
    filmstrip();
    refreshPreview();
    if ($v("start"))
      $v("start").value = s.selected.length ? s.selected[0] + 1 : "";
    if ($v("end"))
      $v("end").value = s.selected.length ? s.selected.at(-1) + 1 : "";
  }
  function sheetCell(e) {
    const c = $(".an-sheet-canvas"),
      s = current,
      r = c.getBoundingClientRect(),
      x = ((e.clientX - r.left) / r.width) * s.image.width,
      y = ((e.clientY - r.top) / r.height) * s.image.height;
    if (x < 0 || y < 0 || x >= s.image.width || y >= s.image.height) return -1;
    const g = s.grid,
      width = s.image.width - 2 * g.mx + g.gx,
      height = s.image.height - 2 * g.my + g.gy;
    // Frame edges in frameRect are floored to whole source pixels.
    const col = Math.ceil(((Math.floor(x) - g.mx + 1) * g.cols) / width) - 1,
      row = Math.ceil(((Math.floor(y) - g.my + 1) * g.rows) / height) - 1;
    if (col < 0 || col >= g.cols || row < 0 || row >= g.rows) return -1;
    const i = col + row * g.cols,
      fr = frameRect(s, i);
    return x >= fr.x && y >= fr.y && x < fr.x + fr.w && y < fr.y + fr.h
      ? i
      : -1;
  }
  function combatPoint(e) {
    const c = $(".an-combat-canvas"),
      v = c?._view;
    if (!v) return null;
    const r = c.getBoundingClientRect(),
      f = frameRect(current, current.active);
    return {
      x: clamp(Math.round((e.clientX - r.left - v.ox) / v.scale), 0, f.w),
      y: clamp(Math.round((e.clientY - r.top - v.oy) / v.scale), 0, f.h),
    };
  }
  function zoomSheet(f, e) {
    const c = $(".an-sheet-canvas");
    if (!c) return;
    const st = c.parentElement,
      r = c.getBoundingClientRect(),
      v = st.getBoundingClientRect(),
      px = e?.clientX ?? v.left + v.width / 2,
      py = e?.clientY ?? v.top + v.height / 2,
      rx = (px - r.left) / r.width,
      ry = (py - r.top) / r.height;
    zoom = clamp(num(c.dataset.scale, 1) * f, 0.025, 64);
    drawSheet();
    const next = c.getBoundingClientRect();
    st.scrollLeft += next.left + rx * next.width - px;
    st.scrollTop += next.top + ry * next.height - py;
    rememberSheetScroll(st);
  }
  function rememberSheetScroll(stage) {
    if (stage?.clientWidth)
      scrollPosition = { x: stage.scrollLeft, y: stage.scrollTop };
  }
  async function exportAssets() {
    const group =
        exportScope === "all" || exportKind === "everything"
          ? sheets
          : [current],
      files = {},
      nextName = archiveNames(),
      manifest = [];
    for (const s of group) {
      if (
        (exportKind === "frames" && !s.selected.length) ||
        !(s.selected.length || s.sections.length || Object.keys(s.boxes).length)
      )
        continue;
      const base = nextName(s.name);
      if (exportKind !== "frames") {
        const { image, data, hitboxes } = bundleConfig(
          s,
          base,
          exportKind !== "json",
        );
        if (exportKind === "png" && group.length === 1) {
          download(await png(image), base + ".png");
          return;
        }
        if (exportKind === "json" && group.length === 1) {
          if (hitboxes.length) {
            delete data.hitboxes;
            data.hitboxData = hitboxes;
          }
          download(jsonBlob(data), base + ".json");
          return;
        }
        if (exportKind !== "json")
          files[base + ".png"] = new Uint8Array(
            await (await png(image)).arrayBuffer(),
          );
        if (exportKind !== "png") {
          files[base + ".json"] = strToU8(toJSON(data));
          manifest.push(data);
          if (hitboxes.length)
            files[base + ".hitboxes.json"] = strToU8(toJSON(hitboxes));
        }
      }
      if (exportKind === "frames" || exportKind === "everything") {
        for (const i of s.selected) {
          const c = rendered(
            s,
            i,
            s.ow || frameRect(s, 0).w,
            s.oh || frameRect(s, 0).h,
          );
          files[base + "/frame-" + String(i + 1).padStart(4, "0") + ".png"] =
            new Uint8Array(await (await png(c)).arrayBuffer());
        }
      }
    }
    if (!Object.keys(files).length)
      throw Error("Select at least one frame to export.");
    if (manifest.length) {
      files["manifest.json"] = strToU8(toJSON({ sheets: manifest }));
      files["integration.txt"] = strToU8(integration(manifest));
      files["playback.js"] = strToU8(playbackSource());
    }
    download(
      new Blob([zipSync(files, { level: 0 })], { type: "application/zip" }),
      slug(group.length === 1 ? current.name : savedName || "sprite-set") +
        "-" +
        exportKind +
        ".zip",
    );
  }
  async function copyText(str) {
    const revision = projectRevision;
    try {
      await navigator.clipboard.writeText(str);
      if (revision === projectRevision) note("Copied to clipboard.");
    } catch {
      if (revision !== projectRevision) return;
      modal(
        "Copy text",
        `<label class="an-field"><span>Integration data</span><textarea readonly rows="8">${safe(str)}</textarea></label>`,
        "Done",
        () => {},
      );
      $("dialog textarea")?.select();
    }
  }
  function modal(title, body, cta, handler) {
    root.querySelector("dialog")?.remove();
    const d = document.createElement("dialog");
    d.className = "an-dialog";
    d.innerHTML = `<form><div class="an-dialog-title"><h2>${title}</h2><button type="button" data-close aria-label="Close">×</button></div>${body}<div class="an-dialog-foot"><button class="an-btn" type="button" data-close>Cancel</button><button class="an-btn an-primary" type="submit">${cta}</button></div></form>`;
    root.append(d);
    d.querySelectorAll("[data-close]").forEach(
      (b) => (b.onclick = () => d.close()),
    );
    d.addEventListener("close", () => d.remove());
    d.addEventListener("click", (e) => {
      if (e.target === d) d.close();
    });
    d.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      if (d._busy) return;
      d._busy = true;
      try {
        await handler(d);
        if (d.isConnected) d.close();
      } catch (err) {
        note(err.message);
      } finally {
        d._busy = false;
      }
    };
    d.showModal();
    return d;
  }
  function sectionModal(existing = null) {
    if (!existing && !current.selected.length) {
      note("Select frames for this section.");
      return;
    }
    const role = existing?.role || "custom",
      sectionData = existing || {
        name: "",
        description: "",
        fps: current.fps,
        loop: true,
        pingpong: false,
        reverse: false,
      };
    const d = modal(
      existing ? "Edit section" : "Create section",
      select("Section role", "secrole", role, [
        ["custom", "Custom"],
        ["start", "Start"],
        ["middle", "Middle"],
        ["end", "End"],
      ]) +
        input(
          "Name",
          "secname",
          sectionData.name,
          "text",
          'placeholder="Animation name" maxlength="64"',
        ) +
        input("Description", "secdesc", sectionData.description, "text") +
        input(
          "Section FPS",
          "secfps",
          sectionData.fps,
          "number",
          'min="0.1" max="120" step="any"',
        ) +
        '<div class="an-wrap">' +
        check("secloop", "Loop", sectionData.loop) +
        check("secping", "Ping-pong", sectionData.pingpong) +
        check("secrev", "Reverse", sectionData.reverse) +
        "</div>" +
        (existing
          ? '<div class="an-wrap">' +
            button("copysec", "Copy JSON") +
            button("dlsec", "Download JSON") +
            button("delsec", "Delete section") +
            "</div>"
          : ""),
      existing ? "Save changes" : "Create section",
      () => {
        const role = $v("secrole").value,
          name =
            $v("secname").value.trim() ||
            (role === "custom"
              ? "Section " + (current.sections.length + 1)
              : role[0].toUpperCase() + role.slice(1));
        const id = existing?.id || crypto.randomUUID();
        let sec = {
          id,
          role,
          name,
          description: $v("secdesc").value.trim(),
          fps: clamp(+$v("secfps").value || current.fps, 0.1, 120),
          loop: $v("secloop").checked,
          pingpong: $v("secping").checked,
          reverse: $v("secrev").checked,
          frames: existing?.frames || [...current.selected],
        };
        current.sections = current.sections.filter(
          (a) => a.id !== id && (role === "custom" || a.role !== role),
        );
        current.sections.push(sec);
        sectionId = id;
        current.active = sequence()[0];
        d.close();
        render();
      },
    );
    d.dataset.section = existing?.id || "";
    $v("secrole").onchange = () => {
      if ($v("secrole").value !== "custom") {
        $v("secname").value = $v("secrole").selectedOptions[0].text;
        $v("secloop").checked = $v("secrole").value === "middle";
      }
    };
  }
  async function refreshSets() {
    try {
      sets = (await storeAction("readonly", (s) => s.getAllKeys())).sort(
        (a, b) => a.localeCompare(b),
      );
    } catch (e) {
      note("Could not load local sprite sets. " + e.message);
    }
  }
  async function saveSet(name) {
    if (saveBusy || !sheets.length) return;
    saveBusy = true;
    const revision = projectRevision;
    try {
      const activeSheet = sheets.indexOf(current),
        activeSection = sectionId;
      const collection = await Promise.all(
        sheets.map(async (s) => ({
          config: config(s),
          image: await png(s.image),
        })),
      );
      await storeAction("readwrite", (s) =>
        s.put({ name, collection, activeSheet, activeSection }),
      );
      if (revision !== projectRevision) return;
      savedName = name;
      await refreshSets();
      if (revision !== projectRevision) return;
      render();
      note("Sprite set saved in this browser.");
    } finally {
      if (revision === projectRevision) saveBusy = false;
    }
  }
  async function loadSet(name) {
    const ticket = ++setNameLoading,
      record = await storeAction("readonly", (s) => s.get(name));
    if (!record) throw Error("That set is no longer available.");
    const replacement = await Promise.all(
      record.collection.map(async (a) => {
        const s = makeSheet(
          await readImage(a.image),
          a.config.name,
          a.config.grid,
        );
        applyConfig(s, a.config);
        return s;
      }),
    );
    if (ticket !== setNameLoading) return;
    sheets.splice(0, sheets.length, ...replacement);
    savedName = name;
    multi.clear();
    useSheet(sheets[record.activeSheet] || sheets[0] || null);
    if (current?.sections.some((sec) => sec.id === record.activeSection))
      sectionId = record.activeSection;
    filesTab = "files";
    render();
    note("Loaded " + name + ".");
  }
  async function copySetup() {
    if (!current || !sets.length) return;
    const target = current,
      revision = projectRevision;
    let record = await storeAction("readonly", (s) =>
      s.get(copyName && sets.includes(copyName) ? copyName : sets[0]),
    );
    if (revision !== projectRevision) return;
    const options = (r) => r.collection.map((a, i) => [i, a.config.name]);
    const d = modal(
      "Copy saved setup",
      select(
        "Saved set",
        "fromset",
        record.name,
        sets.map((k) => [k, k]),
      ) + select("Source sheet", "fromsheet", 0, options(record)),
      "Apply setup",
      () => {
        const c = record.collection[+$v("fromsheet").value].config,
          g = target.grid,
          orig = target.original,
          newName = target.name;
        if (
          c.grid.cols !== g.cols &&
          c.grid.cols * c.grid.rows === g.cols * g.rows
        ) {
          const p = packedImages(
            span(g.cols * g.rows).map((i) => {
              const r = frameRect(target, i),
                f = canvas(r.w, r.h);
              ctx(f).drawImage(
                target.image,
                r.x,
                r.y,
                r.w,
                r.h,
                0,
                0,
                r.w,
                r.h,
              );
              return f;
            }),
            c.grid.cols,
          );
          target.image = p.image;
        }
        applyConfig(target, { ...c, name: newName, original: orig });
        copyName = record.name;
        useSheet(target);
        d.close();
        render();
        note("Applied saved frame, animation and hitbox settings.");
      },
    );
    $v("fromset").onchange = async (e) => {
      const name = e.target.value,
        sel = $v("fromsheet"),
        submit = d.querySelector("[type=submit]");
      submit.disabled = true;
      try {
        const next = await storeAction("readonly", (s) => s.get(name));
        if (d.isConnected && $v("fromset")?.value === name && next) {
          record = next;
          sel.innerHTML = options(record)
            .map(([i, v]) => `<option value="${i}">${safe(v)}</option>`)
            .join("");
        }
      } finally {
        if (d.isConnected && $v("fromset")?.value === name)
          submit.disabled = false;
      }
    };
  }
  function handleChange(e) {
    const el = e.target,
      key = el.dataset.v,
      s = current;
    if (el.matches("[data-input]")) {
      upload([...el.files]);
      el.value = "";
      return;
    }
    if (!key || !s || el.closest("dialog")) return;
    const value = el.value,
      r = frameRect(s, 0);
    if (key === "fps") {
      for (const sh of groups()) sh.fps = clamp(num(value, 10), 0.1, 120);
      el.value = s.fps;
    } else if (key === "mode") {
      s.mode = value;
      play = false;
      updatePixelHandoff();
      filmstrip();
      refreshPreview();
    } else if (key === "start" || key === "end") {
      for (const sh of groups()) {
        const n = sh.grid.cols * sh.grid.rows,
          a = clamp(Math.round(num($v("start").value, 1)) - 1, 0, n - 1),
          b = clamp(Math.round(num($v("end").value, n)) - 1, 0, n - 1);
        sh.selected = span(Math.abs(b - a) + 1).map((i) => Math.min(a, b) + i);
        sh.active = sh.selected[0];
      }
      setSelection(s.selected, s.active);
      drawCombat();
    } else if (key === "ow" || key === "oh") {
      s[key] = clamp(Math.round(num(value, 1)), 1, 8192);
      if (s.linked) {
        if (key === "ow") s.oh = clamp(Math.round((s.ow * r.h) / r.w), 1, 8192);
        else s.ow = clamp(Math.round((s.oh * r.w) / r.h), 1, 8192);
      }
      $v("ow").value = s.ow || r.w;
      $v("oh").value = s.oh || r.h;
    } else if (key === "name") {
      s.name = el.value = value.trim() || s.original;
      const label = $(".an-file.active .an-file-target b");
      if (label) label.textContent = s.name;
      const remove = $(".an-file.active [data-remove]");
      if (remove) remove.setAttribute("aria-label", "Remove " + s.name);
    } else if (key === "linked") s.linked = el.checked;
    else if (key === "axis") alignmentAxis = value;
    else if (key === "block") block = +value;
    else if (key === "colors") {
      colors = clamp(Math.round(num(value, 16)), 2, 256);
      el.value = colors;
    } else if (key === "scope") exportScope = value;
    else if (key === "format") exportKind = value;
    else if (key === "quality") {
      s.quality = value;
      drawCombat();
      refreshPreview();
    } else if (key === "previewSize") {
      s.previewSize = +value;
      $(".an-preview").style.height = s.previewSize + "px";
      refreshPreview();
    } else if (key === "scrub") {
      const id = sequence()[+value];
      if (id !== undefined) {
        playPos = +value;
        activeFrame(id);
      }
      return;
    } else if (key.startsWith("box-")) {
      const b = s.boxes[s.active];
      if (!b) return;
      const k = key.slice(4);
      b[k] =
        k === "type"
          ? value
          : ["x", "y", "w", "h"].includes(k)
            ? Math.round(num(value))
            : num(value);
      const f = frameRect(s, s.active);
      b.x = clamp(b.x, 0, f.w - 1);
      b.y = clamp(b.y, 0, f.h - 1);
      b.w = clamp(b.w, 1, f.w - b.x);
      b.h = clamp(b.h, 1, f.h - b.y);
      syncHitboxInspector(true);
      drawCombat();
    } else return;
  }
  async function action(a) {
    const s = current,
      n = s ? s.grid.cols * s.grid.rows : 0;
    switch (a) {
      case "upload":
        $("[data-input]").click();
        return;
      case "studio":
        if (fromStudio()) {
          filesTab = "files";
          render();
          note("Studio frames loaded.");
        } else note("Open frames in Auto Sprite first.");
        return;
      case "save":
        modal(
          "Save sprite set",
          input(
            "Set name",
            "setname",
            savedName || s?.name || "Sprite set",
            "text",
            'required maxlength="100"',
          ),
          "Save set",
          async (d) => {
            const name = $v("setname").value.trim();
            if (!name) throw Error("Enter a set name.");
            if (
              sets.includes(name) &&
              name !== savedName &&
              !confirm("Replace the existing set “" + name + "”?")
            )
              return;
            d.close();
            await saveSet(name);
          },
        );
        return;
      case "copysetup":
        await copySetup();
        return;
      case "allfiles":
        sheets.forEach((sh) => multi.add(sh.id));
        render();
        return;
      case "nonefiles":
        multi.clear();
        render();
        return;
      case "clearfiles":
        if (confirm("Clear all open sheets?")) {
          sheets.length = 0;
          multi.clear();
          savedName = "";
          useSheet(null);
          render();
        }
        return;
    }
    if (!s) return;
    switch (a) {
      case "detect":
      case "grid": {
        const g =
          a === "grid"
            ? { cols: +$v("cols").value, rows: +$v("rows").value }
            : null;
        const target = groups();
        if (
          target.some(
            (sh) =>
              sh.sections.length ||
              Object.keys(sh.boxes).length ||
              Object.keys(sh.offsets).length,
          ) &&
          !confirm(
            "Rebuild the grid and clear its sections, offsets and hitboxes?",
          )
        )
          return;
        for (const sh of target) analyze(sh, g, !!g);
        sectionId = null;
        play = false;
        render();
        note(
          a === "grid"
            ? "Grid updated."
            : "Detected " +
                s.grid.cols +
                " columns and " +
                s.grid.rows +
                " rows.",
        );
        break;
      }
      case "gridopts": {
        const g = s.grid;
        modal(
          "Grid layout",
          '<div class="an-two">' +
            Object.entries({
              cols: "Columns",
              rows: "Rows",
              mx: "Margin X",
              my: "Margin Y",
              gx: "Spacing X",
              gy: "Spacing Y",
            })
              .map(([k, v]) =>
                input(
                  v,
                  "grid-" + k,
                  g[k],
                  "number",
                  'min="' + (k === "cols" || k === "rows" ? 1 : 0) + '"',
                ),
              )
              .join("") +
            "</div>",
          "Apply grid",
          (d) => {
            const opts = Object.fromEntries(
              Object.keys(g).map((k) => [k, +$v("grid-" + k).value]),
            );
            if (
              (s.sections.length ||
                Object.keys(s.boxes).length ||
                Object.keys(s.offsets).length) &&
              !confirm(
                "Rebuild the grid and clear its sections, offsets and hitboxes?",
              )
            )
              return;
            for (const sh of groups()) analyze(sh, opts, true);
            sectionId = null;
            play = false;
            d.close();
            render();
          },
        );
        break;
      }
      case "all":
        setSelection(span(n), s.active);
        break;
      case "none":
        setSelection([], s.active);
        break;
      case "fit":
      case "width":
      case "actual":
        zoom = a === "actual" ? 1 : a;
        drawSheet();
        break;
      case "zoomin":
      case "zoomout":
        zoomSheet(a === "zoomin" ? 1.3 : 1 / 1.3);
        break;
      case "combatin":
      case "combatout":
      case "combatfit":
        combatZoom =
          a === "combatfit"
            ? 1
            : clamp(combatZoom * (a === "combatin" ? 1.25 : 0.8), 0.2, 12);
        if (a === "combatfit") combatPan = { x: 0, y: 0 };
        render();
        break;
      case "section":
        sectionModal();
        break;
      case "copysec":
      case "dlsec":
      case "delsec": {
        const d = $("dialog"),
          sec = s.sections.find((x) => x.id === d?.dataset.section);
        if (!sec) break;
        if (a === "copysec") await copyText(toJSON(sec));
        else if (a === "dlsec")
          download(jsonBlob(sec), slug(sec.name) + ".json");
        else {
          s.sections = s.sections.filter((v) => v !== sec);
          sectionId = null;
          play = false;
          d.close();
          render();
        }
        break;
      }
      case "guide":
        s.guide = !s.guide;
        refreshPreview();
        break;
      case "prev":
      case "next":
        stepPreview(a === "prev" ? -1 : 1);
        break;
      case "previewreset":
        s.previewZoom = 1;
        previewPan = { x: 0, y: 0 };
        refreshPreview();
        break;
      case "center": {
        if (s.autoAxis) {
          for (const i of s.selected) delete s.offsets[i];
          s.autoAxis = null;
        } else {
          const axis = $v("axis").value,
            i = s.selected.find((i) => s.bounds[i]),
            ref = s.bounds[i];
          if (!ref) {
            note("Select frames with visible pixels.");
            break;
          }
          for (const i of s.selected) {
            const b = s.bounds[i];
            if (!b) continue;
            s.offsets[i] = {
              x:
                axis === "y"
                  ? 0
                  : Math.round(ref.x + ref.w / 2 - b.x - b.w / 2),
              y: axis === "x" ? 0 : ref.y + ref.h - b.y - b.h,
            };
          }
          s.autoAxis = axis;
        }
        render();
        break;
      }
      case "resetoffs":
        s.offsets = {};
        s.autoAxis = null;
        render();
        break;
      case "snap": {
        const old = config(s),
          before = s.image,
          converted = pixelSnap(before, block, colors);
        s.image = converted.out;
        applyConfig(s, old);
        undoSnap = { id: s.id, image: before };
        render();
        note(
          "Converted to " +
            converted.colors +
            " colors on a " +
            converted.block +
            " px grid.",
        );
        break;
      }
      case "undosnap":
        if (undoSnap?.id === s.id) {
          const old = config(s);
          s.image = undoSnap.image;
          applyConfig(s, old);
          undoSnap = null;
          render();
        }
        break;
      case "native":
        s.ow = 0;
        s.oh = 0;
        render();
        break;
      case "addbox": {
        if (!sectionsFrames().includes(s.active)) break;
        const r = frameRect(s, s.active);
        const w = Math.max(1, Math.round(r.w / 2));
        const h = Math.max(1, Math.round(r.h / 2));
        s.boxes[s.active] = {
          x: Math.floor((r.w - w) / 2),
          y: Math.floor((r.h - h) / 2),
          w,
          h,
          type: "attack",
          damage: 1,
          kx: 0,
          ky: 0,
        };
        syncHitboxInspector(true);
        drawCombat();
        $v("box-x").focus();
        break;
      }
      case "copybox":
      case "afterbox": {
        const b = s.boxes[s.active];
        if (!b) break;
        for (const i of sectionsFrames()) {
          if (a === "afterbox" && i < s.active) continue;
          const r = frameRect(s, i);
          const x = Math.min(b.x, r.w - 1),
            y = Math.min(b.y, r.h - 1);
          s.boxes[i] = {
            ...b,
            x,
            y,
            w: Math.min(b.w, r.w - x),
            h: Math.min(b.h, r.h - y),
          };
        }
        render();
        break;
      }
      case "delbox":
        delete s.boxes[s.active];
        render();
        break;
      case "clearboxes":
        if (confirm("Clear every hitbox on this sheet?")) {
          s.boxes = {};
          render();
        }
        break;
      case "moveleft":
      case "moveright":
        face = a === "moveleft" ? -1 : 1;
        stagePos = clamp(stagePos + 0.07 * face, 0.06, 0.94);
        break;
      case "jump":
        jumpAt = performance.now();
        break;
      case "stage-reset":
        stageTop = 0.7;
        stagePos = 0.5;
        face = 1;
        jumpAt = 0;
        break;
      case "exit-stage":
        tab = "animation";
        keys.clear();
        render();
        break;
      case "export": {
        const b = $('[data-a="export"]');
        b.disabled = true;
        try {
          await exportAssets();
          note("Assets exported.");
        } finally {
          if (b.isConnected) b.disabled = false;
        }
        break;
      }
      case "code":
        await copyText(playbackSource());
        break;
      case "prompt": {
        const all = sheets.filter(
          (v) =>
            v.selected.length ||
            v.sections.length ||
            Object.keys(v.boxes).length,
        );
        if (!all.length)
          throw Error("Select frames for the integration prompt.");
        const nextName = archiveNames();
        await copyText(
          integration(
            all.map((sh) => bundleConfig(sh, nextName(sh.name), false).data),
          ),
        );
        break;
      }
      case "toPixelAll":
      case "toPixel":
      case "toStudio": {
        const selection = sequence();
        const whole =
          a === "toPixelAll" || (a === "toPixel" && !selection.length);
        const ids = whole ? span(s.grid.cols * s.grid.rows) : selection;
        if (!ids.length) throw Error("Select frames to edit.");
        const activeSection = whole ? null : section();
        const clip = {
          frames: ids.map((i) => rendered(s, i)),
          name: s.name,
          fps: activeSection?.fps ?? s.fps,
          loop: activeSection?.loop ?? s.mode !== "once",
        };
        if (a !== "toStudio") {
          await studio.openTruePixel(clip);
          break;
        }
        const revision = projectRevision;
        await studio.importFrames(clip.frames, clip.name);
        if (revision === projectRevision && studio.restoreProjectState)
          await studio.restoreProjectState({
            ...studio.getProjectState?.(),
            fps: clip.fps,
            loop: clip.loop,
          });
        break;
      }
    }
  }
  let lastFileClick = { id: null, at: 0 },
    lastCellClick = { i: -1, at: 0 },
    lastRange = 0,
    editPointer = null,
    resizeDrag = null;
  root.addEventListener("focusin", (e) => {
    if (play && e.target.closest("[data-hitbox-inspector]")) setPlay(false);
  });
  root.addEventListener("change", handleChange);
  root.addEventListener("input", (e) => {
    if (e.target.dataset.v === "scrub" && current) {
      const i = sequence()[+e.target.value];
      if (i !== undefined) {
        playPos = +e.target.value;
        current.active = i;
        play = false;
        drawSheet();
        drawCombat();
        refreshPreview();
      }
    }
  });
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    try {
      if (d.a === "play") {
        const pointerActivation =
          e.detail > 0 && pressedTransport?.button === b;
        setPlay(pointerActivation ? pressedTransport.start : !play);
        pressedTransport = null;
        return;
      }
      if (d.a) {
        await action(d.a);
        return;
      }
      if (d.sheet) {
        const s = sheets.find((sh) => sh.id === d.sheet),
          ts = performance.now();
        if (!s) return;
        if (
          lastFileClick.id === s.id &&
          ts - lastFileClick.at < 420 &&
          !e.ctrlKey &&
          !e.metaKey
        ) {
          lastFileClick.id = null;
          modal(
            "Rename sheet",
            input("Sheet name", "newname", s.name, "text", 'maxlength="100"'),
            "Rename",
            (dlg) => {
              s.name = $v("newname").value.trim() || s.original;
              dlg.close();
              render();
            },
          );
          return;
        }
        lastFileClick = { id: s.id, at: ts };
        if (e.ctrlKey || e.metaKey) {
          if (current) multi.add(current.id);
          if (multi.has(s.id) && s.id !== current?.id) multi.delete(s.id);
          else multi.add(s.id);
        } else multi.clear();
        useSheet(s);
        render();
        return;
      }
      if (d.remove) {
        const i = sheets.findIndex((v) => v.id === d.remove);
        if (i >= 0) {
          const [s] = sheets.splice(i, 1);
          multi.delete(s.id);
          if (current === s)
            useSheet(sheets[Math.min(i, sheets.length - 1)] || null);
          render();
        }
        return;
      }
      if (d.files) {
        filesTab = d.files;
        render();
        return;
      }
      if (d.set) {
        if (
          sheets.length &&
          savedName !== d.set &&
          !confirm("Open this set and replace the current sheets?")
        )
          return;
        await loadSet(d.set);
        return;
      }
      if (d.delset) {
        if (confirm("Delete the saved set “" + d.delset + "”?")) {
          await storeAction("readwrite", (s) => s.delete(d.delset));
          if (savedName === d.delset) savedName = "";
          await refreshSets();
          render();
        }
        return;
      }
      if (d.tab) {
        if (
          d.tab === "playground" &&
          !current?.selected.length &&
          !current?.sections.length
        ) {
          note("Select frames before entering the playground.");
          return;
        }
        tab = d.tab;
        keys.clear();
        play = false;
        if (tab === "combat") {
          const f = sectionsFrames();
          if (f.length && !f.includes(current.active)) current.active = f[0];
        }
        render();
        if (tab === "playground") $(".an-playground")?.focus();
        return;
      }
      if (d.section) {
        sectionId = sectionId === d.section ? null : d.section;
        current.active = sequence()[0] ?? current.active;
        play = false;
        render();
        return;
      }
      if (d.edsec) {
        sectionModal(current.sections.find((a) => a.id === d.edsec));
        return;
      }
      if (d.frame !== undefined) {
        if (d.position !== undefined) playPos = +d.position;
        activeFrame(+d.frame);
        return;
      }
      if (d.nudge) {
        const s = current,
          o = s.offsets[s.active] || { x: 0, y: 0 };
        if (d.nudge === "reset") delete s.offsets[s.active];
        else {
          o.x += d.nudge === "left" ? -1 : d.nudge === "right" ? 1 : 0;
          o.y += d.nudge === "up" ? -1 : d.nudge === "down" ? 1 : 0;
          s.offsets[s.active] = o;
        }
        refreshPreview();
        filmstrip();
        return;
      }
    } catch (err) {
      note(err.message || "The operation could not be completed.");
    }
  });
  root.addEventListener("contextmenu", (e) => {
    if (e.target.closest(".an-sheet-canvas")) {
      e.preventDefault();
      sectionModal();
    }
  });
  root.addEventListener("pointerdown", (e) => {
    if (pan || editPointer !== null || !e.isPrimary) return;
    if (!e.target.matches(".an-sheet-canvas") || e.button !== 0 || e.shiftKey)
      lastCellClick = { i: -1, at: 0 };
    if (play && e.target.closest("[data-hitbox-inspector]")) setPlay(false);
    const transport = e.target.closest('[data-a="play"]');
    pressedTransport =
      transport && e.button === 0 ? { button: transport, start: !play } : null;
    const handle = e.target.closest("[data-resize]");
    if (handle) {
      e.preventDefault();
      editPointer = e.pointerId;
      root.setPointerCapture(e.pointerId);
      resizeDrag = {
        side: handle.dataset.resize,
        start: e.clientX,
        width: handle.dataset.resize === "left" ? leftWidth : rightWidth,
      };
      return;
    }
    const c = e.target.closest("canvas");
    if (!c || !current) return;
    const preview = c.matches(".an-preview canvas");
    const alternatePan = e.button === 1 || (e.altKey && e.button === 0);
    if (
      (preview && (e.button === 0 || e.button === 1)) ||
      (alternatePan && c.matches(".an-sheet-canvas,.an-combat-canvas"))
    ) {
      e.preventDefault();
      root.setPointerCapture(e.pointerId);
      if (preview) c.parentElement.focus({ preventScroll: true });
      const camera = preview ? previewPan : combatPan;
      pan = {
        pointerId: e.pointerId,
        element: c,
        camera,
        clientX: e.clientX,
        clientY: e.clientY,
        x: camera.x,
        y: camera.y,
        left: c.parentElement.scrollLeft,
        top: c.parentElement.scrollTop,
      };
      root.classList.toggle("an-preview-panning", preview);
      return;
    }
    if (e.button !== 0) return;
    if (c.matches(".an-sheet-canvas")) {
      const i = sheetCell(e);
      if (i < 0) return;
      e.preventDefault();
      c.parentElement.focus({ preventScroll: true });
      editPointer = e.pointerId;
      root.setPointerCapture(e.pointerId);
      const s = current,
        items = new Set(s.selected),
        ts = performance.now();
      if (!e.shiftKey && lastCellClick.i === i && ts - lastCellClick.at < 340) {
        lastCellClick.i = -1;
        setSelection(
          s.selected.length === s.grid.cols * s.grid.rows
            ? []
            : span(s.grid.cols * s.grid.rows),
          i,
        );
        return;
      }
      if (!e.shiftKey) lastCellClick = { i, at: ts };
      if (e.shiftKey) {
        const anchor = clamp(lastRange, 0, s.grid.cols * s.grid.rows - 1),
          from = Math.min(anchor, i),
          to = Math.max(anchor, i);
        for (let j = from; j <= to; j++) items.add(j);
        setSelection([...items], i);
      } else {
        const add = !items.has(i);
        add ? items.add(i) : items.delete(i);
        painting = { add, last: i };
        setSelection([...items], i);
      }
      lastRange = i;
      return;
    }
    if (
      c.matches(".an-combat-canvas") &&
      sectionsFrames().includes(current.active)
    ) {
      const p = combatPoint(e);
      if (!p) return;
      e.preventDefault();
      editPointer = e.pointerId;
      root.setPointerCapture(e.pointerId);
      if (play) setPlay(false);
      c.parentElement.focus({ preventScroll: true });
      const b = current.boxes[current.active],
        v = c._view;
      const corner =
        b &&
        Math.abs(p.x - b.x - b.w) * v.scale <= 9 &&
        Math.abs(p.y - b.y - b.h) * v.scale <= 9;
      const inside =
        b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
      rectDrag = {
        start: p,
        box: b ? { ...b } : null,
        mode: corner ? "resize" : inside ? "move" : "draw",
        moved: false,
      };
    }
  });
  root.addEventListener("pointermove", (e) => {
    if (editPointer !== null && e.pointerId !== editPointer) return;
    if (resizeDrag) {
      const delta = e.clientX - resizeDrag.start;
      if (resizeDrag.side === "left")
        leftWidth = clamp(resizeDrag.width + delta, 150, 330);
      else rightWidth = clamp(resizeDrag.width - delta, 224, 420);
      root.style.setProperty("--an-left", leftWidth + "px");
      root.style.setProperty("--an-right", rightWidth + "px");
      drawSheet();
      drawCombat();
      refreshPreview();
      return;
    }
    if (pan) {
      if (e.pointerId !== pan.pointerId) return;
      const dx = e.clientX - pan.clientX,
        dy = e.clientY - pan.clientY;
      if (pan.element.matches(".an-sheet-canvas")) {
        pan.element.parentElement.scrollLeft = pan.left - dx;
        pan.element.parentElement.scrollTop = pan.top - dy;
        rememberSheetScroll(pan.element.parentElement);
      } else {
        // Canvas painting already applies the device-pixel ratio.
        // Keep camera offsets and pointer deltas in viewport CSS pixels.
        pan.camera.x = pan.x + dx;
        pan.camera.y = pan.y + dy;
        if (pan.element.matches(".an-preview canvas")) refreshPreview();
        else drawCombat();
      }
      return;
    }
    if (painting && current) {
      const i = sheetCell(e);
      if (i < 0 || i === painting.last) return;
      const items = new Set(current.selected);
      painting.add ? items.add(i) : items.delete(i);
      painting.last = i;
      setSelection([...items], i);
      return;
    }
    if (rectDrag && current) {
      const p = combatPoint(e);
      if (!p) return;
      const d = rectDrag,
        old = d.box || { type: "attack", damage: 1, kx: 0, ky: 0 },
        r = frameRect(current, current.active);
      if (!d.moved && p.x === d.start.x && p.y === d.start.y) return;
      d.moved = true;
      let b;
      if (d.mode === "move")
        b = {
          ...old,
          x: clamp(old.x + p.x - d.start.x, 0, r.w - old.w),
          y: clamp(old.y + p.y - d.start.y, 0, r.h - old.h),
        };
      else if (d.mode === "resize")
        b = {
          ...old,
          w: clamp(p.x - old.x, 1, r.w - old.x),
          h: clamp(p.y - old.y, 1, r.h - old.y),
        };
      else {
        const x = clamp(Math.min(p.x, d.start.x), 0, r.w - 1),
          y = clamp(Math.min(p.y, d.start.y), 0, r.h - 1);
        b = {
          ...old,
          x,
          y,
          w: clamp(Math.abs(p.x - d.start.x), 1, r.w - x),
          h: clamp(Math.abs(p.y - d.start.y), 1, r.h - y),
        };
      }
      current.boxes[current.active] = b;
      drawCombat();
    }
  });
  function releasePan(e) {
    if (!pan || e.pointerId !== pan.pointerId) return;
    pan = null;
    root.classList.remove("an-preview-panning");
    if (root.hasPointerCapture(e.pointerId))
      root.releasePointerCapture(e.pointerId);
  }
  function release(e) {
    if (pan && e.pointerId !== pan.pointerId) return;
    if (editPointer !== null && e.pointerId !== editPointer) return;
    editPointer = null;
    releasePan(e);
    if (resizeDrag) {
      try {
        localStorage.setItem(
          "sprite-analyzer-panels",
          JSON.stringify({ left: leftWidth, right: rightWidth }),
        );
      } catch {}
      resizeDrag = null;
    }
    painting = null;
    if (rectDrag) {
      const moved = rectDrag.moved;
      rectDrag = null;
      if (moved) render();
    }
  }
  root.addEventListener("pointerup", release);
  root.addEventListener("lostpointercapture", release);
  root.addEventListener("pointercancel", (e) => {
    if (e.isPrimary) pressedTransport = null;
    release(e);
  });
  root.addEventListener(
    "wheel",
    (e) => {
      const el = e.target;
      if (!current) return;
      if (el.closest(".an-sheet-stage")) {
        e.preventDefault();
        zoomSheet(e.deltaY < 0 ? 1.1 : 1 / 1.1, e);
      } else if (el.closest(".an-preview")) {
        e.preventDefault();
        current.previewZoom = clamp(
          current.previewZoom * (e.deltaY < 0 ? 1.13 : 1 / 1.13),
          0.12,
          15,
        );
        refreshPreview();
      } else if (el.closest(".an-combat-stage")) {
        e.preventDefault();
        combatZoom = clamp(
          combatZoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1),
          0.2,
          12,
        );
        drawCombat();
        const b = $('[data-a="combatfit"]');
        if (b) b.textContent = Math.round(combatZoom * 100) + "%";
      }
    },
    { passive: false },
  );
  root.addEventListener("keydown", (e) => {
    if (
      !current ||
      e.target.matches("input,select,textarea") ||
      e.target.closest("dialog")
    )
      return;
    const k = e.key.toLowerCase();
    if (
      e.target.closest(".an-preview") &&
      [" ", "arrowleft", "arrowright"].includes(k)
    ) {
      e.preventDefault();
      if (k !== " ") stepPreview(k === "arrowleft" ? -1 : 1);
      else if (!e.repeat) setPlay(!play);
      return;
    }
    if (tab === "combat" && (k === "delete" || k === "backspace")) {
      e.preventDefault();
      delete current.boxes[current.active];
      render();
    }
    if (
      e.target.closest(".an-playground") &&
      [
        "arrowleft",
        "arrowright",
        "arrowup",
        "arrowdown",
        "a",
        "s",
        "d",
        "w",
        " ",
      ].includes(k)
    ) {
      e.preventDefault();
      keys.add(k);
      if (k === " " && !e.repeat) jumpAt = performance.now();
    }
    if (e.target.closest(".an-sheet-stage")) {
      if (["arrowleft", "arrowright", "arrowup", "arrowdown"].includes(k)) {
        e.preventDefault();
        const d = {
          arrowleft: -1,
          arrowright: 1,
          arrowup: -current.grid.cols,
          arrowdown: current.grid.cols,
        };
        activeFrame(current.active + d[k]);
      }
      if (k === " " || k === "enter") {
        e.preventDefault();
        const a = new Set(current.selected);
        a.has(current.active)
          ? a.delete(current.active)
          : a.add(current.active);
        setSelection([...a], current.active);
      }
    }
  });
  root.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
  root.addEventListener("focusout", () => keys.clear());
  root.addEventListener("dragover", (e) => {
    if ([...e.dataTransfer.types].includes("Files")) {
      e.preventDefault();
      root.classList.add("an-drag");
    }
  });
  root.addEventListener("dragleave", (e) => {
    if (!root.contains(e.relatedTarget)) root.classList.remove("an-drag");
  });
  root.addEventListener("drop", (e) => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    root.classList.remove("an-drag");
    upload([...e.dataTransfer.files]);
  });
  root.addEventListener(
    "scroll",
    (e) => {
      if (e.target.matches?.(".an-sheet-stage")) rememberSheetScroll(e.target);
    },
    true,
  );
  function captureProject() {
    const stage = $(".an-sheet-stage");
    rememberSheetScroll(stage);
    const undoSheet = undoSnap
      ? sheets.findIndex((s) => s.id === undoSnap.id)
      : -1;
    return {
      version: 1,
      sheets: sheets.map((s) => ({
        image: s.image,
        config: config(s),
        ...(s.studioFrames
          ? { source: { name: s.studioName, frames: [...s.studioFrames] } }
          : {}),
      })),
      activeSheet: sheets.indexOf(current),
      activeSection: sectionId,
      multi: sheets.flatMap((s, i) => (multi.has(s.id) ? [i] : [])),
      undo: undoSheet >= 0 ? { sheet: undoSheet, image: undoSnap.image } : null,
      view: {
        tab,
        filesTab,
        playPos: current ? Math.max(0, sequencePosition(sequence())) : 0,
        lastRange,
        zoom,
        combatZoom,
        previewPan: { ...previewPan },
        combatPan: { ...combatPan },
        scroll: pendingScroll ? { ...pendingScroll } : { ...scrollPosition },
        stagePos,
        stageTop,
        face,
        block,
        colors,
        exportKind,
        exportScope,
        leftWidth,
        rightWidth,
        open: openFolds(),
        axis: $v("axis")?.value ?? alignmentAxis,
      },
    };
  }
  function restoreProject(prepared) {
    const state =
      prepared ??
      prepareAnalyzerProject({ version: 1, sheets: [], view: defaultPanels });
    const next = state.sheets.map((s) => ({
      ...s,
      ...config(s),
      ...(s.studioFrames ? { studioFrames: [...s.studioFrames] } : {}),
    }));
    projectRevision++;
    setNameLoading++;
    suspendPreview();
    const pointer = editPointer ?? pan?.pointerId;
    pan = painting = rectDrag = resizeDrag = editPointer = null;
    if (pointer != null && root.hasPointerCapture(pointer))
      root.releasePointerCapture(pointer);
    root.classList.remove("an-preview-panning", "an-drag");
    root.querySelector("dialog[open]")?.close();
    saveBusy = false;
    savedName = copyName = "";
    lastFileClick = { id: null, at: 0 };
    sheets.length = 0;
    for (const s of next) sheets.push(s);
    multi.clear();
    for (const i of state.multi) multi.add(sheets[i].id);
    useSheet(sheets[state.activeSheet] ?? null);
    sectionId = state.activeSection;
    undoSnap = state.undo && { ...state.undo };

    const v = state.view;
    ({
      tab,
      filesTab,
      lastRange,
      zoom,
      combatZoom,
      stagePos,
      stageTop,
      face,
      block,
      colors,
      exportKind,
      exportScope,
      leftWidth,
      rightWidth,
    } = v);
    previewPan = { ...v.previewPan };
    combatPan = { ...v.combatPan };
    pendingScroll = { ...v.scroll };
    scrollPosition = { ...v.scroll };
    alignmentAxis = v.axis;
    playPos = clamp(v.playPos, 0, Math.max(0, sequence().length - 1));
    jumpAt = 0;
    if (prepared == null) {
      try {
        fromStudio();
      } catch (err) {
        note(err.message);
      }
    }
    render(v.open);
  }
  const resizeObserver = new ResizeObserver(() => {
    if (current) {
      drawSheet();
      drawCombat();
      refreshPreview();
      tickNeeded();
    }
  });
  resizeObserver.observe(root);
  function suspendPreview() {
    play = false;
    pressedTransport = null;
    keys.clear();
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    prevT = 0;
    refreshPreview();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspendPreview();
    else tickNeeded();
  });
  document.addEventListener("freeze", suspendPreview);
  window.addEventListener("pagehide", suspendPreview);
  restoreProject(project);
  const initialRevision = projectRevision;
  refreshSets().then(() => {
    if (
      initialRevision === projectRevision &&
      (filesTab === "sets" || sets.length)
    )
      render();
  });
  return {
    captureProject,
    restoreProject,
    getName: () => current?.name ?? "",
    importStudio() {
      if (fromStudio()) {
        filesTab = "files";
        render();
      }
    },
    importClips(clips) {
      if (collectClips(clips)) {
        filesTab = "files";
        render();
      }
    },
    onHide: suspendPreview,
    refresh() {
      drawSheet();
      drawCombat();
      refreshPreview();
      tickNeeded();
    },
  };
}
