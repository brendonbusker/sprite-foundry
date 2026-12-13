import { icon, decorate } from "./icons.js";
import { canvas, copyFrame, makeAnimation } from "./animation.js";
import { readSession, saveSelection, saveSession } from "./session-store.js";
import { clamp, attachBackdropClose } from "./shared/dom.js";
const $ = (id) => document.getElementById(id),
  pad = (n) => String(n).padStart(2, "0");
decorate();
let state = {
  sourceId: 0,
  sourceClip: null,
  frames: [],
  sources: [],
  name: "Ember fox",
  sourceName: "ember-fox.png",
  fps: 8,
  loop: true,
  motion: "idle",
  frameIndex: 0,
  columns: 4,
  disabled: [],
  size: "128",
  outW: 128,
  outH: 128,
  isFox: true,
};
let undoStack = [],
  redoStack = [],
  view = "sprite",
  isPlaying = false,
  timer = 0,
  zoom = 2,
  grid = true,
  onionSkin = false,
  pan = { x: 0, y: 0 },
  sheetPan = { x: 0, y: 0 },
  sceneX = 0,
  dragStart = null,
  analyzer = null,
  truePixel = null,
  pendingAnalyzer = null,
  pendingPixel = null,
  projectName = "",
  nextSourceId = 0,
  navigation = 0,
  noticeTimer,
  savedTimer,
  revision = 0,
  selectionToken,
  currentTool = "auto",
  sheetCache = null,
  popover = null,
  ready = false;
const activeIndices = () =>
  state.frames.map((_, i) => i).filter((i) => !state.disabled.includes(i));
const activeFrames = () => activeIndices().map((i) => state.frames[i]);
function notify(message) {
  clearTimeout(noticeTimer);
  $("notice").textContent = String(message);
  $("notice").classList.add("visible");
  noticeTimer = setTimeout(() => {
    $("notice").classList.remove("visible");
    $("notice").textContent = "";
  }, 3700);
}
function safeRun(action) {
  return async (...args) => {
    try {
      await action(...args);
    } catch (e) {
      console.error(e);
      notify(e?.message || "The operation could not be completed.");
    }
  };
}
function bind(id, action) {
  $(id).addEventListener("click", safeRun(action));
}
function snapshot() {
  return {
    ...state,
    disabled: [...state.disabled],
    frames: [...state.frames],
    sources: [...state.sources],
  };
}
function history() {
  undoStack.push(snapshot());
  const budget = 64e6;
  let pixels = 0;
  const seen = new Set();
  let keep = 0;
  for (let i = undoStack.length - 1; i >= 0 && keep < 24; i--) {
    for (const f of [...undoStack[i].frames, ...undoStack[i].sources])
      if (!seen.has(f)) {
        seen.add(f);
        pixels += f.width * f.height;
      }
    if (pixels > budget && keep) break;
    keep++;
  }
  undoStack = undoStack.slice(-keep);
  redoStack = [];
}
function changed() {
  sheetCache = null;
  renderAll();
  scheduleSave();
}
function scheduleSave() {
  if (!ready) return;
  const ticket = ++revision;
  const token = (selectionToken = crypto
    .getRandomValues(new Uint32Array(4))
    .join("-"));
  clearTimeout(savedTimer);
  $("storage-status").textContent = "Saving workspace…";
  savedTimer = setTimeout(async () => {
    try {
      await saveSession(
        { ...snapshot(), selectionToken: token },
        () => ticket === revision,
      );
      if (ticket === revision)
        $("storage-status").textContent = "Saved on this device";
    } catch {
      if (ticket === revision)
        $("storage-status").textContent =
          "Session storage unavailable · export to keep your work";
    }
  }, 420);
}
function rememberSelection() {
  if (!ready) return;
  if (!selectionToken) {
    scheduleSave();
    return;
  }
  const token = selectionToken;
  saveSelection(token, state.frameIndex).catch(() => {
    if (token === selectionToken) scheduleSave();
  });
}
function travel(forward) {
  const from = forward ? redoStack : undoStack,
    to = forward ? undoStack : redoStack;
  if (!from.length) return;
  stop();
  to.push(snapshot());
  const previousSource = state.sourceId;
  state = from.pop();
  if (state.sourceId !== previousSource) {
    resetPan();
    zoom = defaultZoom();
  }
  changed();
}
function info() {
  return {
    fps: state.fps,
    isFox: state.isFox,
    loop: state.loop,
    disabled: [...state.disabled],
    columns: state.columns,
    frameIndex: state.frameIndex,
    projectName: state.name,
    motion: state.motion,
    size: state.size,
    outW: state.outW,
    outH: state.outH,
    sourceName: state.sourceName,
  };
}
function restoreMeta(obj = {}) {
  state.fps = clamp(Number(obj.fps) || state.fps, 0.1, 120);
  state.loop = obj.loop ?? state.loop;
  state.disabled = Array.isArray(obj.disabled)
    ? [...new Set(obj.disabled)].filter(
        (i) => Number.isInteger(i) && i >= 0 && i < state.frames.length,
      )
    : [];
  if (state.disabled.length === state.frames.length) state.disabled.pop();
  state.frameIndex = clamp(obj.frameIndex || 0, 0, state.frames.length - 1);
  state.columns = clamp(obj.columns || 4, 1, state.frames.length);
  state.name = obj.projectName || state.name;
  state.sourceName = obj.sourceName || state.sourceName;
  state.motion = obj.motion || state.motion;
  state.size = obj.size || state.size;
  state.outW = obj.outW || state.frames[0]?.width;
  state.outH = obj.outH || state.frames[0]?.height;
  changed();
}
function importFrames(frames, name = "Untitled sprite") {
  if (!Array.isArray(frames) || !frames.length)
    throw Error("This source contains no frames.");
  stop();
  history();
  state.sourceId = ++nextSourceId;
  state.sourceClip = null;
  state.frames = [...frames];
  state.sources = [...frames];
  state.isFox = false;
  state.name = String(name);
  state.sourceName = String(name);
  state.motion = "original";
  state.frameIndex = 0;
  state.disabled = [];
  state.outW = frames[0].width;
  state.outH = frames[0].height;
  state.size = "native";
  state.columns = Math.ceil(Math.sqrt(frames.length));
  resetPan();
  zoom = defaultZoom();
  if (currentTool !== "auto") location.hash = "auto-sprite";
  changed();
}
function defaultZoom() {
  const f = state.frames[0];
  if (!f) return 2;
  const stage = $("stage"),
    available = Math.min(
      256,
      Math.max(150, (stage.clientHeight || 330) - 65),
      Math.max(160, (stage.clientWidth || 600) - 70),
    );
  return available / Math.max(f.width, f.height);
}
function boundedZoom(value) {
  const fit = defaultZoom();
  return clamp(value, Math.min(0.02, fit), Math.max(32, fit));
}
// The offsets are CSS pixels in the preview. Canvas pixels stay in frame space.
export function captureCamera() {
  return {
    view,
    zoom,
    grid,
    pan: { ...pan },
    sheetPan: { ...sheetPan },
    sceneX,
  };
}
function resetPan(data = {}) {
  endPan();
  const offset = (v) =>
    Number.isFinite(v) && Number.isSafeInteger(Math.round(v)) ? v : 0;
  pan = { x: offset(data.pan?.x), y: offset(data.pan?.y) };
  sheetPan = { x: offset(data.sheetPan?.x), y: offset(data.sheetPan?.y) };
  sceneX = offset(data.sceneX);
}
export function restoreCamera(data) {
  const camera = data || {};
  view = ["sprite", "sheet", "scene"].includes(camera.view)
    ? camera.view
    : "sprite";
  zoom =
    Number.isFinite(camera.zoom) && camera.zoom > 0
      ? boundedZoom(camera.zoom)
      : defaultZoom();
  grid = typeof camera.grid === "boolean" ? camera.grid : true;
  resetPan(camera);
  draw();
}
async function processing(name, ...args) {
  const ticket = navigation;
  const ui = await import("./processing-ui.js");
  if (ticket === navigation) return ui[name](studio, ...args);
}
async function openGeneration(prompt = "", options = {}) {
  const ticket = navigation;
  const { openGeneration: open } = await import("./generation.js");
  if (ticket === navigation) return open(prompt, options, studio);
}

function captureWorkspace(name) {
  // Undo can cross an import in the current tab. A portable file contains
  // only the history of the animation the user is choosing to share.
  function record({ sourceId, selectionToken, ...data }) {
    return {
      ...data,
      frames: [...data.frames],
      sources: [...data.sources],
      disabled: [...data.disabled],
    };
  }
  const related = (stack) =>
    stack
      .slice(stack.findLastIndex((s) => s.sourceId !== state.sourceId) + 1)
      .map(record);
  return {
    name,
    tool: currentTool,
    auto: {
      current: record(state),
      undo: related(undoStack),
      redo: related(redoStack),
      camera: captureCamera(),
    },
    analyzer: analyzer
      ? analyzer.captureProject()
      : (pendingAnalyzer?.raw ?? null),
    pixel: truePixel ? truePixel.captureProject() : (pendingPixel?.raw ?? null),
  };
}
async function installWorkspace(project) {
  stop();
  analyzer?.onHide();
  truePixel?.onHide();
  clearTimeout(savedTimer);
  revision++;
  selectionToken = undefined;
  const sourceId = ++nextSourceId;
  const withId = (record) => ({ ...record, sourceId });
  state = withId(project.auto.current);
  undoStack = project.auto.undo.map(withId);
  redoStack = project.auto.redo.map(withId);
  sheetCache = null;
  renderAll();
  restoreCamera(project.auto.camera);
  pendingAnalyzer = analyzer ? null : project.analyzer;
  pendingPixel = truePixel ? null : project.pixel;
  if (analyzer) analyzer.restoreProject(project.analyzer?.prepared ?? null);
  if (truePixel) truePixel.restoreProject(project.pixel?.prepared ?? null);
  await switchTool(project.tool);
  projectName = project.name;
  scheduleSave();
}
async function projectFile() {
  const ticket = navigation;
  const { openProjectDialog } = await import("./project-workspace.js");
  if (!ready || ticket !== navigation) return;
  stop();
  const activeName =
    currentTool === "analyzer"
      ? analyzer?.getName?.()
      : currentTool === "pixel"
        ? truePixel?.getName?.()
        : state.name;
  openProjectDialog({
    dialog,
    defaultName: projectName || labelName(activeName || state.name),
    capture: captureWorkspace,
    install: installWorkspace,
    named: (name) => {
      projectName = name;
    },
    notify,
  });
}
const studio = {
  getSourceClip: () => state.sourceClip,
  setSourceClip: (file, options = {}) => {
    state.sourceClip = file ? { file, options } : null;
    scheduleSave();
  },
  sendFramesToAnalyzer: (frames, name, fps, loop = true) =>
    switchTool("analyzer", [{ name, frames, fps, loop }]),
  getFrames: activeFrames,
  getAllFrames: () => [...state.frames],
  getName: () => state.name,
  getFPS: () => state.fps,
  getCurrentIndex: () => state.frameIndex,
  getFrameIndex: () => Math.max(0, activeIndices().indexOf(state.frameIndex)),
  getSources: () => [...state.sources],
  restoreSources: (sources, isFox) => {
    if (sources?.length) {
      state.sources = [...sources];
      state.isFox = !!isFox;
      changed();
    }
  },
  getProjectState: info,
  restoreProjectState: restoreMeta,
  importFrames,
  notify,
  importFile: (file) => processing("openImportDialog", [file]),
  openGeneration,
  openAnalyzer: (clips) =>
    switchTool("analyzer", Array.isArray(clips) ? clips : true),
  openTruePixel: (clip) => switchTool("pixel", clip ?? true),
};
function labelName(name) {
  return (
    name
      .replace(/\.[a-z0-9]{2,5}$/i, "")
      .replace(/[_-]+/g, " ")
      .trim() || "Untitled sprite"
  );
}
function updateInputs() {
  $("motion").value = state.motion;
  $("fps").value = state.fps;
  $("frame-count").max = Math.max(120, state.frames.length);
  $("frame-count").value = state.frames.length;
  $("loop").checked = state.loop;
  $("size").value = state.size;
  if (state.size === "custom")
    $("size").selectedOptions[0].textContent =
      state.outW + " × " + state.outH + " px (custom)";
  $("source-filename").textContent = state.sourceName;
  $("source-filename").title = state.sourceName;
  const source = state.sources[0];
  if (source) {
    $("source-meta").textContent = source.width + " × " + source.height + " px";
    $("source-thumb").replaceChildren(copyFrame(source));
  }
  $("clip-name").textContent = labelName(state.name);
  $("undo").disabled = !undoStack.length;
  $("redo").disabled = !redoStack.length;
  $("crop-frame").disabled = !state.frames.length;
  const n = activeIndices().length;
  $("frame-badge").textContent = n + " " + (n === 1 ? "frame" : "frames");
  $("export").disabled = !n;
}
function renderTimeline() {
  const strip = $("frame-strip"),
    scroll = strip.scrollLeft;
  strip.replaceChildren();
  const items = document.createDocumentFragment();
  state.frames.forEach((f, i) => {
    const btn = document.createElement("button");
    btn.className = "frame-tile";
    btn.dataset.index = i;
    btn.draggable = true;
    btn.setAttribute(
      "aria-label",
      "Frame " + pad(i + 1) + (state.disabled.includes(i) ? ", excluded" : ""),
    );
    btn.title =
      "Frame " + (i + 1) + " · Drag to reorder, right-click for actions";
    if (state.disabled.includes(i)) btn.classList.add("excluded");
    const art = document.createElement("span");
    art.className = "tile-art";
    const t = canvas(72, 58),
      g = t.getContext("2d");
    g.imageSmoothingEnabled = false;
    const s = Math.min(t.width / f.width, t.height / f.height);
    g.drawImage(
      f,
      Math.round((t.width - s * f.width) / 2),
      Math.round((t.height - s * f.height) / 2),
      Math.round(s * f.width),
      Math.round(s * f.height),
    );
    art.append(t);
    const label = document.createElement("span");
    label.className = "frame-label";
    label.textContent = pad(i + 1);
    btn.append(art, label);
    items.append(btn);
  });
  const add = document.createElement("button");
  add.className = "add-frame-tile";
  add.title = "Add frames";
  add.setAttribute("aria-label", "Add frames");
  add.innerHTML = icon("plus", 19);
  add.onclick = () =>
    popup(add, [
      ["copy", "Duplicate current frame", duplicateFrame],
      [
        "upload",
        "Append from file",
        async () => {
          const { openImportDialog } = await import("./processing-ui.js");
          openImportDialog({
            ...studio,
            setSourceClip: () => {},
            restoreProjectState: () => {},
            importFrames: (frames) => {
              stopAndEdit();
              const first = state.frames.length;
              state.frames.push(...frames);
              state.frameIndex = first;
              commitFrames();
            },
          });
        },
      ],
      [
        "frame",
        "Insert blank frame",
        () => {
          stopAndEdit();
          const f = state.frames[state.frameIndex],
            at = state.frameIndex + 1;
          state.frames.splice(at, 0, canvas(f.width, f.height));
          state.disabled = state.disabled.map((i) => (i >= at ? i + 1 : i));
          state.frameIndex = at;
          commitFrames();
        },
      ],
    ]);
  items.append(add);
  strip.append(items);
  strip.scrollLeft = scroll;
}
function makeSheet() {
  if (sheetCache) return sheetCache;
  const list = activeFrames();
  if (!list.length) return null;
  const columns = Math.min(list.length, state.columns),
    rows = Math.ceil(list.length / columns),
    w = Math.max(...list.map((f) => f.width)),
    h = Math.max(...list.map((f) => f.height));
  // Keep preview allocation bounded even when users import long high-resolution clips.
  const scale = Math.min(1, 1600 / (columns * w), 1000 / (rows * h)),
    cw = Math.max(1, Math.floor(w * scale)),
    ch = Math.max(1, Math.floor(h * scale)),
    s = canvas(columns * cw, rows * ch),
    g = s.getContext("2d");
  g.imageSmoothingEnabled = false;
  list.forEach((f, i) =>
    g.drawImage(
      f,
      (i % columns) * cw + Math.floor((w - f.width) / 2) * (cw / w),
      Math.floor(i / columns) * ch + Math.floor((h - f.height) / 2) * (ch / h),
      f.width * (cw / w),
      f.height * (ch / h),
    ),
  );
  sheetCache = { image: s, w: columns * w, h: rows * h, columns, cw, ch };
  return sheetCache;
}
function draw() {
  const frame = state.frames[state.frameIndex];
  if (!frame) return;
  const art = $("preview-art"),
    stage = $("stage");
  const sheet = view === "sheet" ? makeSheet() : null,
    target = sheet?.image || frame;
  if (art.width !== target.width || art.height !== target.height) {
    art.width = target.width;
    art.height = target.height;
  }
  const g = art.getContext("2d");
  g.clearRect(0, 0, art.width, art.height);
  g.imageSmoothingEnabled = false;
  if (view === "sprite" && onionSkin) {
    const active = activeIndices();
    const pos = active.indexOf(state.frameIndex);
    if (active.length > 1) {
      const prevIdx =
        pos > 0
          ? active[pos - 1]
          : state.loop
            ? active.at(-1)
            : active.findLast((i) => i < state.frameIndex);
      if (prevIdx !== undefined && prevIdx !== state.frameIndex) {
        const prev = state.frames[prevIdx];
        g.save();
        g.globalAlpha = 0.28;
        g.drawImage(
          prev,
          Math.floor((art.width - prev.width) / 2),
          Math.floor((art.height - prev.height) / 2),
        );
        g.restore();
      }
    }
  }
  g.drawImage(target, 0, 0);
  if (sheet) {
    const activePos = activeIndices().indexOf(state.frameIndex);
    if (activePos >= 0) {
      const col = activePos % sheet.columns,
        row = Math.floor(activePos / sheet.columns);
      const sx = col * sheet.cw,
        sy = row * sheet.ch;
      g.save();
      g.fillStyle = "rgba(139, 108, 245, 0.14)";
      g.fillRect(sx, sy, sheet.cw, sheet.ch);
      g.strokeStyle = "#a78bfa";
      g.lineWidth = Math.max(1.5, Math.min(sheet.cw, sheet.ch) * 0.025);
      const inset = g.lineWidth / 2;
      g.strokeRect(
        sx + inset,
        sy + inset,
        Math.max(1, sheet.cw - g.lineWidth),
        Math.max(1, sheet.ch - g.lineWidth),
      );
      g.restore();
    }
  }
  const availW = Math.max(70, stage.clientWidth - 75),
    availH = Math.max(70, stage.clientHeight - (view === "scene" ? 95 : 58));
  let factor = zoom;
  if (view === "sheet")
    factor =
      Math.min(availW / target.width, availH / target.height) *
      (zoom / defaultZoom());
  if (view === "scene") factor *= 0.72;
  const scale = factor;
  art.style.width = Math.max(1, Math.round(target.width * scale)) + "px";
  art.style.height = Math.max(1, Math.round(target.height * scale)) + "px";
  paintPan();
  $("zoom-level").textContent = Math.round(scale * 100) + "%";
  $("zoom-level").setAttribute(
    "aria-label",
    $("zoom-level").textContent + ", reset zoom",
  );
  $("stage-size").textContent =
    (sheet?.w ?? frame.width) + " × " + (sheet?.h ?? frame.height) + " px";
  $("frame-tag").textContent =
    "FRAME " + pad(state.frameIndex + 1) + " / " + pad(state.frames.length);
  $("canvas-mode").textContent = {
    sprite: "SPRITE VIEW",
    sheet: "SHEET VIEW",
    scene: "SCENE VIEW",
  }[view];
  stage.classList.toggle("scene", view === "scene");
  stage.classList.toggle("grid-on", grid);
  $("grid").setAttribute("aria-pressed", String(grid));
  const onionBtn = $("onion");
  if (onionBtn) {
    onionBtn.setAttribute("aria-pressed", String(onionSkin));
    onionBtn.hidden = view !== "sprite";
  }
  $("pan-hint").textContent = view === "scene" ? "Drag to move" : "Drag to pan";
  [$("view-sprite"), $("view-sheet"), $("view-scene")].forEach((b, i) =>
    b.setAttribute(
      "aria-pressed",
      String(["sprite", "sheet", "scene"][i] === view),
    ),
  );
  const indices = activeIndices(),
    position = indices.indexOf(state.frameIndex);
  $("play-time").innerHTML =
    (Math.max(0, position) / state.fps).toFixed(2) +
    " <em>/ " +
    (indices.length / state.fps).toFixed(2) +
    " s</em>";
  const previous = $("frame-strip").querySelector(".selected");
  previous?.classList.remove("selected");
  previous?.setAttribute("aria-pressed", "false");
  const tile = $("frame-strip").children[state.frameIndex];
  tile?.classList.add("selected");
  tile?.setAttribute("aria-pressed", "true");
}
function renderAll() {
  updateInputs();
  renderTimeline();
  draw();
}
function stop() {
  clearTimeout(timer);
  if (isPlaying) rememberSelection();
  isPlaying = false;
  $("play").innerHTML = icon("play", 15);
  $("play").title = "Play animation (Space)";
  $("play").setAttribute("aria-label", "Play animation");
}
function selectFrame(index, scroll = false) {
  const previous = state.frameIndex;
  state.frameIndex = clamp(index, 0, state.frames.length - 1);
  if (!isPlaying && state.frameIndex !== previous) rememberSelection();
  draw();
  if (scroll) {
    const item = $("frame-strip").children[state.frameIndex],
      strip = $("frame-strip");
    if (item) {
      const r = item.getBoundingClientRect(),
        v = strip.getBoundingClientRect();
      if (r.left < v.left) strip.scrollLeft -= v.left - r.left + 9;
      if (r.right > v.right) strip.scrollLeft += r.right - v.right + 9;
    }
  }
}
function step(direction, wrap = true) {
  const a = activeIndices();
  const next =
    direction > 0
      ? (a.find((i) => i > state.frameIndex) ?? (wrap ? a[0] : undefined))
      : (a.findLast((i) => i < state.frameIndex) ??
        (wrap ? a.at(-1) : undefined));
  if (next === undefined) return false;
  selectFrame(next, true);
  return true;
}
function play() {
  if (isPlaying) {
    stop();
    return;
  }
  if (!state.frames.length) return;
  if (
    state.disabled.includes(state.frameIndex) ||
    (!state.loop && state.frameIndex === activeIndices().at(-1))
  )
    selectFrame(activeIndices()[0]);
  isPlaying = true;
  $("play").innerHTML = icon("pause", 15);
  $("play").title = "Pause animation (Space)";
  $("play").setAttribute("aria-label", "Pause animation");
  function tick() {
    if (!isPlaying) return;
    if (!step(1, state.loop)) {
      stop();
      return;
    }
    timer = setTimeout(tick, 1000 / state.fps);
  }
  timer = setTimeout(tick, 1000 / state.fps);
}
function applySettings(motion, count, size, width, height) {
  if (!count || !state.sources.length) return;
  const source = state.sources[0];
  if (
    count *
      Math.max(1, width || source.width) *
      Math.max(1, height || source.height) >
    64e6
  )
    throw Error("Choose fewer frames or smaller output dimensions.");
  stop();
  const next = makeAnimation(
    state.sources,
    motion,
    count,
    width,
    height,
    state.isFox,
  );
  history();
  if (next.length !== state.frames.length) {
    state.disabled = [];
    state.frameIndex = 0;
  }
  state.frames = next;
  state.motion = motion;
  state.size = size;
  state.outW = width || source.width;
  state.outH = height || source.height;
  zoom = defaultZoom();
  changed();
}
function settingsChanged() {
  const v = $("size").value;
  const s = v === "native" ? 0 : v === "custom" ? state.outW : Number(v),
    h = v === "custom" ? state.outH : s;
  const count = clamp(
    Math.round(Number($("frame-count").value) || state.frames.length),
    1,
    Math.max(120, state.frames.length),
  );
  applySettings($("motion").value, count, v, s, h);
}
function stopAndEdit() {
  stop();
  history();
}
function commitFrames() {
  state.frameIndex = clamp(state.frameIndex, 0, state.frames.length - 1);
  state.sources = [...state.frames];
  state.isFox = false;
  state.motion = "original";
  changed();
}
function disableFrame() {
  if (state.disabled.includes(state.frameIndex)) {
    stopAndEdit();
    state.disabled = state.disabled.filter((i) => i !== state.frameIndex);
  } else {
    if (activeIndices().length < 2) {
      notify("Keep at least one frame in the animation.");
      return;
    }
    stopAndEdit();
    state.disabled.push(state.frameIndex);
  }
  changed();
}
function duplicateFrame() {
  stopAndEdit();
  const i = state.frameIndex + 1;
  state.frames.splice(i, 0, state.frames[i - 1]);
  state.disabled = state.disabled.map((n) => (n >= i ? n + 1 : n));
  state.frameIndex = i;
  commitFrames();
}
function removeFrame() {
  if (state.frames.length < 2) {
    notify("Keep at least one frame in the animation.");
    return;
  }
  stopAndEdit();
  const i = state.frameIndex;
  state.frames.splice(i, 1);
  state.disabled = state.disabled
    .filter((n) => n !== i)
    .map((n) => (n > i ? n - 1 : n));
  if (state.disabled.length === state.frames.length) state.disabled.pop();
  commitFrames();
}
function reorder(from, to) {
  if (
    !Number.isInteger(from) ||
    from < 0 ||
    from >= state.frames.length ||
    from === to
  )
    return;
  stopAndEdit();
  const old = state.frames.map((f, i) => ({
    f,
    disabled: state.disabled.includes(i),
  }));
  old.splice(to, 0, old.splice(from, 1)[0]);
  state.frames = old.map((o) => o.f);
  state.disabled = old
    .map((o, i) => (o.disabled ? i : -1))
    .filter((i) => i >= 0);
  state.frameIndex = to;
  commitFrames();
}
function dialog(title, html, attach) {
  const d = document.createElement("dialog");
  d.className = "sf-dialog";
  d.setAttribute("aria-label", title);
  d.innerHTML =
    '<header><h2></h2><button class="icon-button" aria-label="Close">' +
    icon("close") +
    '</button></header><div class="sf-body">' +
    html +
    "</div>";
  d.querySelector("h2").textContent = title;
  d.querySelector("header button").onclick = () => d.close();
  d.addEventListener("close", () => d.remove());
  attachBackdropClose(d);
  document.body.append(d);
  attach?.(d);
  d.showModal();
  return d;
}
function editorDialog(title, fields, onApply) {
  const d = dialog(title, "<form></form>");
  const form = d.querySelector("form"),
    controls = [];
  fields.forEach(({ label, type = "number", value, min, max }) => {
    const l = document.createElement("label");
    l.textContent = label;
    const input = document.createElement("input");
    input.type = type;
    input.value = value;
    input.required = true;
    if (min != null) input.min = min;
    if (max != null) input.max = max;
    l.append(input);
    form.append(l);
    controls.push(input);
  });
  const buttons = document.createElement("div");
  buttons.className = "sf-buttons";
  buttons.innerHTML =
    '<button type="button" class="button">Cancel</button><button class="button primary">Apply</button>';
  buttons.firstChild.onclick = () => d.close();
  form.append(buttons);
  form.onsubmit = safeRun(async (e) => {
    e.preventDefault();
    await onApply(
      ...controls.map((c) =>
        c.type === "number" ? Number(c.value) : c.value.trim(),
      ),
    );
    d.close();
  });
  controls[0].focus();
  controls[0].select();
}
function popup(anchor, items) {
  closePopup();
  const p = document.createElement("div");
  popover = p;
  p.className = "sf-pop";
  p.setAttribute("role", "menu");
  items.forEach(([name, label, fn]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.innerHTML = icon(name, 16);
    b.append(document.createTextNode(label));
    b.onclick = safeRun(() => {
      closePopup();
      anchor.focus({ preventScroll: true });
      return fn();
    });
    p.append(b);
  });
  document.body.append(p);
  p.addEventListener("keydown", (event) => {
    const items = [...p.children];
    const at = items.indexOf(document.activeElement);
    if (event.key === "Tab" || event.key === "Escape") {
      closePopup();
      anchor.focus({ preventScroll: true });
      if (event.key === "Escape") event.preventDefault();
    } else {
      const next = {
        ArrowDown: (at + 1) % items.length,
        ArrowUp: (at - 1 + items.length) % items.length,
        Home: 0,
        End: items.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      items[next].focus();
    }
    event.stopPropagation();
  });
  const r = anchor.getBoundingClientRect();
  p.style.left =
    clamp(r.right - p.offsetWidth, 6, innerWidth - p.offsetWidth - 6) + "px";
  p.style.top =
    (r.bottom + 5 + p.offsetHeight < innerHeight
      ? r.bottom + 5
      : Math.max(5, r.top - p.offsetHeight - 5)) + "px";
  p.firstChild?.focus();
}
function closePopup() {
  popover?.remove();
  popover = null;
}
function attachSheet() {
  const d = dialog(
    "Attach keyed sheet",
    '<form><p>Attach a processed sheet to this animation and keep its source video and timing.</p><label>Transparent sheet<input type="file" accept="image/png,image/webp" required name="image"></label><div class="two-fields"><label>Columns<input type="number" min="1" max="1200" name="columns" required></label><label>Rows<input type="number" min="1" max="1200" name="rows" required></label></div><label>Frame count<input type="number" min="1" max="1200" name="count" required></label><div class="sf-buttons"><button class="button primary">Attach sheet</button></div></form>',
  );
  const form = d.querySelector("form"),
    v = form.elements;
  v.columns.value = state.columns;
  v.rows.value = Math.ceil(state.frames.length / state.columns);
  v.count.value = state.frames.length;
  form.onsubmit = safeRun(async (e) => {
    e.preventDefault();
    if (+v.count.value > +v.rows.value * +v.columns.value)
      throw Error("The frame count exceeds the grid size.");
    const file = v.image.files[0];
    const start = revision;
    const { importFiles } = await import("./pipeline.js");
    const frames = await importFiles([file], {
      mode: "sheet",
      columns: +v.columns.value,
      rows: +v.rows.value,
      frameCount: +v.count.value,
    });
    if (!d.open || start !== revision) return;
    stopAndEdit();
    state.frames = frames;
    state.disabled = state.disabled.filter((i) => i < frames.length);
    if (state.disabled.length === frames.length) state.disabled = [];
    state.columns = +v.columns.value;
    state.outW = frames[0].width;
    state.outH = frames[0].height;
    state.size = "native";
    commitFrames();
    d.close();
  });
}
async function cropFrames() {
  stop();
  const input = state.frames,
    index = state.frameIndex,
    version = revision;
  if (!input.length) return;
  const isCurrent = () =>
    currentTool === "auto" && input === state.frames && version === revision;
  const { openFrameCrop } = await import("./frame-crop.js");
  if (!isCurrent() || document.querySelector("dialog[data-auto-crop][open]"))
    return;
  const cropDialog = openFrameCrop({
    frames: input,
    index,
    onApply: ({ frames }) => {
      if (
        !cropDialog.open ||
        !isCurrent() ||
        frames.every((frame, i) => frame === input[i])
      )
        return;
      stopAndEdit();
      // Use the visible frame pixels, including prior motion and positioning.
      state.frames = frames;
      state.outW = frames[0].width;
      state.outH = frames[0].height;
      state.size = "native";
      commitFrames();
    },
  });
  cropDialog.dataset.autoCrop = "";
}
function frameActions(anchor) {
  popup(anchor, [
    [
      "frame",
      "Inspect all frames",
      async () => {
        stop();
        const { inspectFrames } = await import("./frame-inspection.js");
        inspectFrames(state.frames, state.frameIndex, state.name, (i) =>
          selectFrame(i, true),
        );
      },
    ],
    ["crop", "Crop frames…", cropFrames],
    [
      "adjust",
      "Position frame",
      () =>
        editorDialog(
          "Position this frame",
          [
            {
              label: "Horizontal offset (px)",
              value: 0,
              min: -4096,
              max: 4096,
            },
            { label: "Vertical offset (px)", value: 0, min: -4096, max: 4096 },
          ],
          (x, y) => {
            stopAndEdit();
            const old = state.frames[state.frameIndex],
              f = canvas(old.width, old.height);
            f.getContext("2d").drawImage(old, x, y);
            state.frames[state.frameIndex] = f;
            commitFrames();
          },
        ),
    ],
    ["copy", "Duplicate frame", duplicateFrame],
    [
      "clear",
      state.disabled.includes(state.frameIndex)
        ? "Include frame"
        : "Exclude frame",
      disableFrame,
    ],
    [
      "crop",
      "Set active frame range",
      () =>
        editorDialog(
          "Set active frame range",
          [
            {
              label: "First frame",
              value: 1,
              min: 1,
              max: state.frames.length,
            },
            {
              label: "Last frame",
              value: state.frames.length,
              min: 1,
              max: state.frames.length,
            },
          ],
          (a, b) => {
            if (a > b) throw Error("The last frame must follow the first.");
            stopAndEdit();
            state.disabled = state.frames
              .map((_, i) => i)
              .filter((i) => i < a - 1 || i > b - 1);
            state.frameIndex = a - 1;
            changed();
          },
        ),
    ],
    [
      "eye",
      "Include all frames",
      () => {
        stopAndEdit();
        state.disabled = [];
        changed();
      },
    ],
    [
      "download",
      "Download this PNG",
      async () => {
        const { canvasBlob, downloadBlob, safeName } = await import(
          "./pipeline.js"
        );
        downloadBlob(
          await canvasBlob(state.frames[state.frameIndex]),
          safeName(state.name) + "-" + pad(state.frameIndex + 1) + ".png",
        );
      },
    ],
    ["trash", "Delete frame", removeFrame],
  ]);
}
function help() {
  dialog(
    "Studio guide",
    "<p>Import your base image or a downloaded Google Flow clip. For video, choose the time range and sampling rate. Open Background &amp; processing to remove the background and align the frames, then export your sheet.</p><p>Sprite Analyzer opens the current animation. It also accepts existing sheets for frame detection, alignment and hitbox editing. True Pixel converts artwork and clips to a fixed pixel resolution and shared palette.</p><dl><dt>Play or pause</dt><dd><kbd>Space</kbd></dd><dt>Step through frames</dt><dd><kbd>←</kbd> <kbd>→</kbd></dd><dt>Zoom preview</dt><dd><kbd>Scroll</kbd></dd><dt>Recenter preview</dt><dd><kbd>Home</kbd></dd><dt>Toggle onion skin / grid</dt><dd><kbd>O</kbd> <kbd>G</kbd></dd><dt>Undo</dt><dd><kbd>Ctrl / ⌘ Z</kbd></dd><dt>Redo</dt><dd><kbd>Ctrl / ⌘ Shift Z</kbd></dd><dt>Frame actions</dt><dd><kbd>Right-click</kbd></dd><dt>Reorder frames</dt><dd><kbd>Drag</kbd></dd></dl>",
  );
}
const routes = {
  auto: {
    page: "auto-page",
    link: "auto-link",
    name: "Auto Sprite",
    hash: "#auto-sprite",
  },
  analyzer: {
    page: "analyzer-page",
    link: "analyzer-link",
    name: "Sprite Analyzer",
    hash: "#sprite-analyzer",
  },
  pixel: {
    page: "true-pixel-page",
    link: "pixel-link",
    name: "True Pixel",
    hash: "#true-pixel",
  },
};
const fromHash = () =>
  Object.keys(routes).find((key) => routes[key].hash === location.hash) ||
  "auto";
async function switchTool(tool, transfer = false) {
  const ticket = ++navigation;
  if (tool !== currentTool)
    document.querySelectorAll("dialog[open]").forEach((d) => d.close());
  currentTool = tool;
  closePopup();
  stop();
  for (const [key, route] of Object.entries(routes)) {
    const active = key === tool;
    $(route.page).hidden = !active;
    $(route.link).classList.toggle("active", active);
    if (active) $(route.link).setAttribute("aria-current", "page");
    else $(route.link).removeAttribute("aria-current");
  }
  if (tool !== "analyzer") analyzer?.onHide?.();
  if (tool !== "pixel") truePixel?.onHide?.();
  document.title = routes[tool].name + " · Sprite Foundry";
  if (location.hash !== routes[tool].hash) {
    if (transfer) window.history.pushState(null, "", routes[tool].hash);
    else window.history.replaceState(null, "", routes[tool].hash);
  }
  if (tool === "analyzer") {
    const existing = !!analyzer;
    if (!existing) {
      const { mountAnalyzer } = await import("./analyzer.js");
      if (ticket !== navigation) return;
      analyzer = mountAnalyzer(
        $("analyzer-page"),
        studio,
        pendingAnalyzer ? { project: pendingAnalyzer.prepared } : undefined,
      );
      if (pendingAnalyzer && transfer === true) analyzer.importStudio();
      pendingAnalyzer = null;
    }
    if (Array.isArray(transfer)) await analyzer.importClips(transfer);
    else if (existing && transfer) await analyzer.importStudio();
    else if (existing) analyzer.refresh();
  } else if (tool === "pixel") {
    const clip = transfer?.frames?.length ? transfer : null;
    if (!truePixel) {
      const { mountTruePixel } = await import("./true-pixel.js");
      if (ticket !== navigation) return;
      truePixel = mountTruePixel(
        $("true-pixel-page"),
        studio,
        clip,
        pendingPixel?.prepared,
      );
      if (pendingPixel && transfer) {
        if (clip) truePixel.importClip(clip);
        else truePixel.importStudio();
      }
      pendingPixel = null;
    } else if (clip) truePixel.importClip(clip);
    else if (transfer) truePixel.importStudio();
    else truePixel.refresh();
  } else requestAnimationFrame(draw);
}
const stage = $("stage");
function currentPan() {
  if (view === "scene") return { x: sceneX, y: 0 };
  return view === "sheet" ? sheetPan : pan;
}
function paintPan() {
  const position = currentPan();
  $("art-surface").style.transform =
    `translate(${position.x}px, ${position.y}px)`;
}
function movePan(x, y) {
  if (view === "scene") {
    const limit = stage.clientWidth * 0.4;
    sceneX = clamp(x, -limit, limit);
  } else {
    const position = currentPan();
    position.x = x;
    position.y = y;
  }
  paintPan();
}
function endPan() {
  if (!dragStart) return;
  const id = dragStart.id;
  dragStart = null;
  stage.classList.remove("panning");
  if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
}
stage.addEventListener("pointerdown", (e) => {
  if (
    dragStart ||
    !e.isPrimary ||
    e.button !== 0 ||
    e.target.closest(".stage-buttons")
  )
    return;
  e.preventDefault();
  stage.focus({ preventScroll: true });
  dragStart = {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    origin: { ...currentPan() },
  };
  stage.setPointerCapture(e.pointerId);
  stage.classList.add("panning");
});
stage.addEventListener("pointermove", (e) => {
  if (dragStart?.id !== e.pointerId) return;
  const { origin, x, y } = dragStart;
  movePan(origin.x + e.clientX - x, origin.y + e.clientY - y);
});
for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
  stage.addEventListener(event, (e) => {
    if (dragStart?.id === e.pointerId) endPan();
  });
window.addEventListener("blur", endPan);
stage.addEventListener("keydown", (e) => {
  if (e.target !== stage || e.ctrlKey || e.metaKey || e.altKey) return;
  const step = e.shiftKey ? 32 : 8;
  const delta = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  }[e.key];
  if (!delta && e.key !== "Home") return;
  e.preventDefault();
  e.stopPropagation();
  const { x, y } = currentPan();
  if (delta) movePan(x + delta[0], y + delta[1]);
  else movePan(0, 0);
});
stage.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    zoom = boundedZoom(zoom * (e.deltaY < 0 ? 1.12 : 0.89));
    draw();
  },
  { passive: false },
);
bind("recenter", () => movePan(0, 0));
bind("import", () => processing("openImportDialog"));
bind("replace-source", () => processing("openImportDialog"));
bind("import-animation", () => processing("openImportDialog"));
bind("export", () => processing("openExportDialog"));
bind("process", () => processing("openProcessingDialog"));
bind("library", () => processing("openLibraryDialog"));
bind("project-file", projectFile);
bind("prompts", () => openGeneration());
bind("help", help);
bind("shortcut-help", help);
bind("play", play);
bind("prev", () => {
  stop();
  step(-1);
});
bind("next", () => {
  stop();
  step(1);
});
bind("undo", () => travel(false));
bind("redo", () => travel(true));
bind("crop-frame", cropFrames);
bind("frame-more", () => frameActions($("frame-more")));
bind("setup-more", () =>
  popup($("setup-more"), [
    ["spark", "Prepare creation prompts", () => openGeneration()],
    ["layers", "Attach keyed sheet", attachSheet],
    [
      "crop",
      "Adjust canvas",
      async () => {
        const { sizeCanvas } = await import("./canvas-setup.js");
        sizeCanvas(
          state.frames,
          state.frameIndex,
          (frames) => {
            stopAndEdit();
            state.frames = frames;
            state.outW = frames[0].width;
            state.outH = frames[0].height;
            state.size = "native";
            commitFrames();
          },
          notify,
        );
      },
    ],
    [
      "pencil",
      "Rename animation",
      () =>
        editorDialog(
          "Rename animation",
          [
            {
              label: "Animation name",
              value: state.name,
              type: "text",
              max: 100,
            },
          ],
          (name) => {
            if (!name) throw Error("Enter a name.");
            history();
            state.name = name;
            changed();
          },
        ),
    ],
    ["library", "Open asset library", () => processing("openLibraryDialog")],
    ["analyzer", "Send to Sprite Analyzer", () => switchTool("analyzer", true)],
    ["grid", "Convert in True Pixel", () => switchTool("pixel", true)],
  ]),
);
for (const mode of ["sprite", "sheet", "scene"])
  bind("view-" + mode, () => {
    endPan();
    view = mode;
    draw();
  });
bind("onion", () => {
  onionSkin = !onionSkin;
  draw();
});
bind("grid", () => {
  grid = !grid;
  draw();
});
function applyTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = dark ? "#14121d" : "#f6f5fa";
  const btn = $("theme-toggle");
  if (btn) {
    btn.innerHTML = icon(dark ? "sun" : "moon", 18);
    const label = dark ? "Switch to light theme" : "Switch to dark theme";
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-pressed", String(dark));
  }
}
try {
  const savedTheme = localStorage.getItem("sf.theme");
  if (savedTheme === "dark" || savedTheme === "light") applyTheme(savedTheme);
} catch {}
bind("theme-toggle", () => {
  const next =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  try {
    localStorage.setItem("sf.theme", next);
  } catch {}
});
bind("zoom-level", () => {
  zoom = defaultZoom();
  draw();
});
for (const [id, dir] of [
  ["zoom-in", 1],
  ["zoom-out", -1],
])
  bind(id, () => {
    zoom = boundedZoom(zoom * (dir > 0 ? 1.25 : 0.8));
    draw();
  });
bind("expand", async () => {
  if (document.fullscreenElement) await document.exitFullscreen();
  else if ($("preview").classList.contains("expanded"))
    $("preview").classList.remove("expanded");
  else {
    try {
      await $("preview").requestFullscreen();
    } catch {
      $("preview").classList.add("expanded");
    }
  }
  requestAnimationFrame(draw);
});
new ResizeObserver(() => {
  if (currentTool === "auto") draw();
}).observe($("stage"));
$("motion").addEventListener("change", safeRun(settingsChanged));
$("frame-count").addEventListener("change", safeRun(settingsChanged));
$("size").addEventListener(
  "change",
  safeRun(() => {
    if ($("size").value !== "custom") return settingsChanged();
    $("size").value = state.size;
    editorDialog(
      "Custom frame size",
      [
        { label: "Width (px)", value: state.outW, min: 1, max: 4096 },
        { label: "Height (px)", value: state.outH, min: 1, max: 4096 },
      ],
      (w, h) =>
        applySettings(state.motion, state.frames.length, "custom", w, h),
    );
  }),
);
$("fps").addEventListener("change", () => {
  const fps = clamp(Number($("fps").value) || 8, 0.1, 120);
  history();
  state.fps = fps;
  changed();
});
$("loop").addEventListener("change", () => {
  history();
  state.loop = $("loop").checked;
  changed();
});
const strip = $("frame-strip");
strip.addEventListener("click", (e) => {
  const b = e.target.closest("[data-index]");
  if (b) {
    stop();
    selectFrame(+b.dataset.index);
  }
});
strip.addEventListener("contextmenu", (e) => {
  const b = e.target.closest("[data-index]");
  if (b) {
    e.preventDefault();
    stop();
    selectFrame(+b.dataset.index);
    frameActions(b);
  }
});
strip.addEventListener("dragstart", (e) => {
  const b = e.target.closest("[data-index]");
  if (b) {
    e.dataTransfer.setData("text/x-sprite-frame", b.dataset.index);
    e.dataTransfer.effectAllowed = "move";
  }
});
strip.addEventListener("dragover", (e) => {
  if (e.dataTransfer.types.includes("text/x-sprite-frame")) e.preventDefault();
});
strip.addEventListener("drop", (e) => {
  const v = e.dataTransfer.getData("text/x-sprite-frame"),
    b = e.target.closest("[data-index]");
  if (v !== "" && b) {
    e.preventDefault();
    reorder(+v, +b.dataset.index);
  }
});
let dragDepth = 0;
for (const ev of ["dragenter", "dragover", "dragleave", "drop"])
  $("auto-page").addEventListener(
    ev,
    safeRun((e) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      if (ev === "dragenter") dragDepth++;
      if (ev === "dragleave") dragDepth = Math.max(0, dragDepth - 1);
      if (ev === "drop") {
        dragDepth = 0;
        document.body.classList.remove("drop-active");
        return processing("openImportDialog", Array.from(e.dataTransfer.files));
      }
      document.body.classList.toggle("drop-active", dragDepth > 0);
    }),
  );
document.addEventListener("pointerdown", (e) => {
  if (popover && !popover.contains(e.target)) closePopup();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closePopup();
    $("preview").classList.remove("expanded");
    return;
  }
  if (
    currentTool !== "auto" ||
    document.querySelector("dialog[open]") ||
    e.target.closest("input,select,textarea,[contenteditable]") ||
    !ready
  )
    return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    travel(e.shiftKey);
    return;
  }
  if (e.code === "Space" && !e.target.closest("button,a")) {
    e.preventDefault();
    play();
  }
  if (!e.ctrlKey && !e.metaKey && !e.altKey) {
    const key = e.key.toLowerCase();
    if (key === "o" && view === "sprite") {
      onionSkin = !onionSkin;
      draw();
      return;
    }
    if (key === "g") {
      grid = !grid;
      draw();
      return;
    }
  }
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    stop();
    step(e.key === "ArrowLeft" ? -1 : 1);
  }
});
window.addEventListener(
  "hashchange",
  safeRun(() => {
    if (ready) return switchTool(fromHash());
  }),
);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
});
async function init() {
  let record;
  try {
    record = await readSession();
  } catch {}
  if (record?.frames?.length && record?.sources?.length) {
    state = { ...state, ...record };
    selectionToken = record.selectionToken;
  } else {
    const img = new Image();
    img.src = "./assets/ember-fox.png";
    await img.decode();
    const f = canvas(img.width, img.height);
    f.getContext("2d").drawImage(img, 0, 0);
    state.sources = [f];
    state.frames = makeAnimation([f], "idle", 8, 128, 128, true);
  }
  ready = true;
  state.sourceId = ++nextSourceId;
  $("project-file").disabled = false;
  zoom = defaultZoom();
  renderAll();
  if (record) $("storage-status").textContent = "Saved on this device";
  await switchTool(fromHash());
}
init().catch((e) => {
  console.error(e);
  notify("The studio could not open the saved workspace. " + e.message);
});
