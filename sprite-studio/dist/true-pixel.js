import { backdropNames, backdropCSS } from "./shared/backdrops.js";
import { icon } from "./icons.js";
import { newCanvas, exportFrames, downloadBlob, safeName } from "./pipeline.js";
import { openImportDialog, openExportDialog } from "./processing-ui.js";
import {
  presets,
  pixelDefaults,
  maxGapFillArea,
  paletteColorLimit,
  convertPixels,
  previewGapFill,
} from "./true-pixel-engine.js";
import { cropFrame, openFrameCrop } from "./frame-crop.js";
import { clamp, escapeHtml as escape } from "./shared/dom.js";
const maxPixelSide = 512;
const sizePresets = [16, 32, 48, 64, 96, 128, 256];
const colorPresets = [8, 16, 32, 64, 128, 256];
const label = (title, html) =>
  '<label class="tp-field"><span>' + title + "</span>" + html + "</label>";
const opts = (items) =>
  items
    .map((it) => {
      const [v, n] = Array.isArray(it) ? it : [it, it];
      return '<option value="' + escape(v) + '">' + escape(n) + "</option>";
    })
    .join("");
const sel = (k, title, items) =>
  label(title, '<select data-setting="' + k + '">' + opts(items) + "</select>");
const num = (k, title, min, max) =>
  label(
    title,
    '<input type="number" min="' +
      min +
      '" max="' +
      max +
      '" step="1" data-setting="' +
      k +
      '">',
  );
const range = (k, title, min, max, live = false) =>
  label(
    title + ' <output data-read="' + k + '"></output>',
    '<input type="range" aria-label="' + title + '"' + (live ? " data-live-range" : "") + ' min="' +
      min +
      '" max="' +
      max +
      '" data-setting="' +
      k +
      '">',
  );
const box = (k, title) =>
  '<label class="tp-check"><input type="checkbox" data-setting="' +
  k +
  '">' +
  title +
  "</label>";
const pair = (...items) =>
  '<div class="tp-fields">' + items.join("") + "</div>";
const btn = (k, text, ic = "", style = "") =>
  '<button type="button" class="tp-btn ' +
  style +
  '" data-do="' +
  k +
  '">' +
  (ic ? icon(ic, 15) : "") +
  text +
  "</button>";
const disclosure = (name, body, open = false) =>
  '<details class="tp-group" ' +
  (open ? "open" : "") +
  "><summary>" +
  name +
  icon("chevron", 14) +
  "</summary><div>" +
  body +
  "</div></details>";
const colorString = (rgb) =>
  "#" + rgb.map((n) => n.toString(16).padStart(2, "0")).join("");
function getProfiles() {
  try {
    const data = JSON.parse(
      localStorage.getItem("sf.truepixel.profiles") || "{}",
    );
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}
function resolutionSlider(axis, title) {
  return (
    '<label class="tp-field tp-resolution" data-resolution-row="' +
    axis +
    '">' +
    "<span>" +
    title +
    '<span class="tp-resolution-value" data-resolution-read="' +
    axis +
    '" aria-hidden="true"></span></span>' +
    '<input type="range" min="1" max="' +
    maxPixelSide +
    '" step="1" aria-label="' +
    title +
    '" data-resolution="' +
    axis +
    '">' +
    "</label>"
  );
}
function presetButtons(prefix, label, values) {
  return (
    '<div class="tp-chips" data-presets="' +
    prefix +
    '" role="group" aria-label="' +
    label +
    '">' +
    values.map((n) => btn(prefix + "-" + n, n)).join("") +
    "</div>"
  );
}
function settingsPanel() {
  const scale = sel(
    "scale",
    "PNG scale",
    ["1", "2", "4", "8", "16"].map((v) => [v, v + "×"]),
  );
  return (
    '<div class="tp-side-title">' +
    icon("settings", 17) +
    "<h2>Pixel settings</h2></div>" +
    disclosure(
      "Resolution",
      '<div class="tp-resolution-home"><div class="tp-scrubbers">' +
        resolutionSlider("target", "Longest side") +
        resolutionSlider("width", "Target width") +
        resolutionSlider("height", "Target height") +
        "</div></div>" +
        pair(
          num("width", "Width (px)", 1, maxPixelSide),
          num("height", "Height (px)", 1, maxPixelSide),
        ) +
        box("lock", "Lock source aspect ratio") +
        presetButtons("preset", "Target resolution presets", sizePresets) +
        sel("fit", "Frame fit", [
          ["animation", "Animation · fixed canvas"],
          ["tight", "Tight crop"],
          ["stretch", "Tight stretch"],
        ]) +
        pair(
          sel("align", "Placement", [
            ["center", "Center"],
            ["feet", "Ground line"],
          ]),
          scale,
        ) +
        '<span class="tp-scale-dim" data-scaled-size></span>',
      true,
    ) +
    disclosure(
      "Color & dithering",
      sel("palette", "Palette", [
        "Auto extract",
        ["GBA", "Game Boy Advance (GBA)"],
        ["SNES", "Super Nintendo (SNES)"],
        ...Object.keys(presets),
      ]) +
        '<span class="tp-scale-dim" data-snes-info hidden>Up to 15 colors from your artwork, plus transparency. Adjust Alpha cutoff to refine the edges.</span>' +
        sel("gbaEntries", "GBA palette entries", [
          [16, "16 · 15 colors + transparency"],
          [256, "256 · 255 colors + transparency"],
        ]) +
        num("colors", "Maximum auto colors", 2, 256) +
        presetButtons("colors", "Maximum auto color presets", colorPresets) +
        box("shared", "Use one palette across all frames") +
        '<div class="tp-dither-home"><div class="tp-dither-controls">' +
        sel("dither", "Dithering", [
          ["none", "None"],
          ["ordered", "Ordered (Bayer)"],
          ["floyd", "Floyd–Steinberg"],
        ]) +
        range("intensity", "Dither intensity", 0, 100, true) +
        '</div></div><div class="tp-swatches" data-swatches aria-label="Result palette"></div>',
      true,
    ) +
    disclosure(
      "Detail & edges",
      '<div class="tp-gap-home"><div class="tp-gap-controls">' +
        range("gapFillMaxArea", "Fill tiny gaps", 0, maxGapFillArea, true) +
        '<span class="tp-scale-dim">Maximum area of each enclosed gap, in output pixels.</span></div></div>' +
        box("edge", "Enhance edge detail") +
        range("edgeStrength", "Sharpen strength", 1, 200) +
        box("outline", "Darken outlines") +
        range("outlineThreshold", "Edge threshold", 5, 90) +
        range("outlineOpacity", "Outline opacity", 10, 100) +
        label(
          "Outline color",
          '<input type="color" data-setting="outlineColor">',
        ) +
        range("contrast", "Contrast", -80, 80) +
        range("brightness", "Brightness", -80, 80),
    ) +
    disclosure(
      "Background removal",
      sel("background", "Matte", [
        ["keep", "Preserve source alpha"],
        ["auto", "Detect border color"],
        ["green", "Green screen"],
        ["blue", "Blue screen"],
        ["color", "Custom chroma color"],
        ["neural", "On-device AI subject cutout"],
      ]) +
        pair(
          label("Key color", '<input type="color" data-setting="key">'),
          btn("sample", "Pick from source", "pointer"),
        ) +
        range("tolerance", "Key tolerance", 0, 100) +
        box("prekey", "Remove before downsampling") +
        box("despill", "Clean color spill at edges") +
        range("passes", "Cleanup reach (px)", 1, 30) +
        box("hardAlpha", "Hard pixel alpha") +
        range("alphaCutoff", "Alpha cutoff", 1, 255),
    ) +
    disclosure(
      "Animation stability",
      sel("sampling", "Downsampling", [
        ["area", "Area average"],
        ["nearest", "Nearest pixel"],
        ["mode", "Most frequent color"],
      ]) +
        sel(
          "cap",
          "Mode sampling cap",
          [256, 512, 768, 1024].map((v) => [v, v + " px"]),
        ) +
        box("temporal", "Smooth single-frame flicker") +
        range("stability", "Temporal strength", 0, 100) +
        box("auto", "Reconvert after settings change"),
    )
  );
}
function readRemovedColors(colors = []) {
  projectCheck(
    Array.isArray(colors) &&
      colors.every((color) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)),
    "setting removedColors",
  );
  return [...new Set(colors.map((color) => color.toLowerCase()))];
}

// Read the same bounds and choices that the settings panel offers. The
// detached controls never change the currently open workspace.
function projectSettings(raw) {
  projectCheck(
    raw && typeof raw === "object" && !Array.isArray(raw),
    "settings",
  );
  const template = document.createElement("template");
  template.innerHTML = settingsPanel();
  const settings = structuredClone(pixelDefaults);
  for (const [key, fallback] of Object.entries(pixelDefaults)) {
    if (!Object.hasOwn(raw, key)) continue;
    const value = raw[key];
    if (key === "removedColors") {
      settings[key] = readRemovedColors(value);
      continue;
    }
    const field = template.content.querySelector(
      '[data-setting="' + key + '"]',
    );
    let valid;
    if (typeof fallback === "boolean") valid = typeof value === "boolean";
    else if (field?.tagName === "SELECT")
      valid =
        typeof value === typeof fallback &&
        [...field.options].some((o) => o.value === String(value));
    else if (key === "fps")
      valid = Number.isFinite(value) && value >= 0.1 && value <= 120;
    else if (typeof fallback === "number")
      valid =
        Number.isInteger(value) &&
        value >= Number(field.min) &&
        value <= Number(field.max);
    else valid = typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
    projectCheck(valid, "setting " + key);
    settings[key] = value;
  }
  return settings;
}

function projectCheck(condition, field) {
  if (!condition) throw Error("Invalid True Pixel project " + field + ".");
}

function clipAspect(list) {
  if (!list.length) return 1;
  const width = Math.max(...list.map((f) => f.width));
  const height = Math.max(...list.map((f) => f.height));
  return width / height;
}

function prepareCompletedConversion(saved, sources, excluded, settings) {
  if (saved == null) return null;
  const includedCount = sources.length - excluded.length;
  projectCheck(
    includedCount > 0 &&
      Array.isArray(saved.frames) &&
      saved.frames.length === sources.length &&
      Array.isArray(saved.palettes) &&
      saved.palettes.length > 0 &&
      saved.palettes.length <= includedCount,
    "completed conversion",
  );
  const limit = paletteColorLimit(settings);
  const palettes = saved.palettes.map((colors) => {
    projectCheck(
      Array.isArray(colors) &&
        colors.length <= limit &&
        colors.every(
          (rgb) =>
            Array.isArray(rgb) &&
            rgb.length === 3 &&
            rgb.every((v) => Number.isInteger(v) && v >= 0 && v <= 255),
        ),
      "completed palette",
    );
    return colors.map((rgb) => [...rgb]);
  });
  const readRect = (rect, bounds) => {
    projectCheck(
      rect &&
        [rect.x, rect.y, rect.w, rect.h].every(Number.isInteger) &&
        rect.x >= 0 &&
        rect.y >= 0 &&
        rect.w > 0 &&
        rect.h > 0 &&
        rect.w <= bounds.width - rect.x &&
        rect.h <= bounds.height - rect.y,
      "completed frame geometry",
    );
    return { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  };
  const excludedIndices = new Set(excluded);
  const result = { frames: [], geometry: [], palettes: [], filledPixels: [] };
  for (const [i, entry] of saved.frames.entries()) {
    if (excludedIndices.has(i)) {
      projectCheck(entry === null, "excluded conversion frame");
      continue;
    }
    projectCheck(
      entry &&
        entry.image instanceof HTMLCanvasElement &&
        entry.geometry &&
        Number.isInteger(entry.palette) &&
        entry.palette >= 0 &&
        entry.palette < palettes.length,
      "completed frame",
    );
    const source = readRect(entry.geometry.source, sources[i]);
    const placement = readRect(entry.geometry.placement, settings);
    const output = readRect(entry.geometry.output, settings);
    const scale = entry.geometry.scale;
    projectCheck(
      Number.isFinite(scale) &&
        scale > 0 &&
        output.w === entry.image.width &&
        output.h === entry.image.height &&
        (settings.fit === "tight" ||
          (output.w === settings.width && output.h === settings.height)),
      "completed frame size",
    );
    result.frames.push(entry.image);
    result.geometry.push({ source, placement, output, scale });
    result.palettes.push(palettes[entry.palette]);
    if (entry.filledPixels !== undefined) {
      projectCheck(
        Number.isInteger(entry.filledPixels) && entry.filledPixels >= 0 &&
          entry.filledPixels <= output.w * output.h,
        "filled pixel count",
      );
    }
    result.filledPixels.push(entry.filledPixels);
  }
  return result;
}

export function prepareTruePixelProject(raw) {
  projectCheck(
    raw && Array.isArray(raw.originals) && raw.originals.length <= 1200,
    "sources",
  );
  const originals = [...raw.originals];
  projectCheck(
    originals.every(
      (f) => f instanceof HTMLCanvasElement && f.width && f.height,
    ),
    "source frame",
  );
  projectCheck(
    typeof raw.name === "string" && Array.isArray(raw.crops),
    "clip",
  );
  const settings = projectSettings(raw.settings);
  const validIndex = (n) =>
    Number.isInteger(n) && n >= 0 && n < originals.length;
  const indices = (values, label) => {
    projectCheck(Array.isArray(values) && values.every(validIndex), label);
    return [...new Set(values)];
  };
  const index = raw.index,
    marker = raw.marker;
  projectCheck(
    validIndex(index) || (!originals.length && index === 0),
    "current frame",
  );
  projectCheck(marker === null || validIndex(marker), "selection anchor");
  const marked = indices(raw.marked, "marked frames");
  const excluded = indices(raw.excluded, "excluded frames");
  projectCheck(
    !originals.length || excluded.length < originals.length,
    "included frames",
  );
  let sourceClip = null;
  if (raw.sourceClip != null) {
    const { file, options = {} } = raw.sourceClip;
    projectCheck(
      file instanceof File &&
        options &&
        typeof options === "object" &&
        !Array.isArray(options),
      "source video",
    );
    projectCheck(
      Object.values(options).every(
        (v) =>
          v === null ||
          typeof v === "string" ||
          typeof v === "boolean" ||
          Number.isFinite(v),
      ),
      "video settings",
    );
    sourceClip = { file, options: { ...options } };
  }
  projectCheck(
    raw.view === undefined ||
      (raw.view && typeof raw.view === "object" && !Array.isArray(raw.view)),
    "preview settings",
  );
  const view = {
    zoom: 1,
    panX: 0,
    panY: 0,
    backdrop: "Checker",
    customBackground: "#36304c",
    grid: false,
    thumbnailSize: 67,
    ...raw.view,
  };
  projectCheck(
    Number.isFinite(view.zoom) &&
      view.zoom >= 0.25 &&
      view.zoom <= 12 &&
      Number.isFinite(view.panX) &&
      Number.isFinite(view.panY),
    "camera",
  );
  projectCheck(
    backdropNames.includes(view.backdrop) &&
      typeof view.grid === "boolean" &&
      /^#[0-9a-f]{6}$/i.test(view.customBackground),
    "backdrop",
  );
  projectCheck(
    Number.isInteger(view.thumbnailSize) &&
      view.thumbnailSize >= 47 &&
      view.thumbnailSize <= 118,
    "thumbnail size",
  );

  // Compose crop origins and visible intersections first. Loading or rejecting
  // a long crop history should not allocate a full set of bitmaps per edit.
  const boxes = originals.map(({ width, height }) => ({
    x: 0,
    y: 0,
    width,
    height,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
  }));
  let sourceAspect = clipAspect(boxes);
  const crops = raw.crops.map((step) => {
    projectCheck(
      step &&
        Array.isArray(step.rects) &&
        step.rects.length === boxes.length &&
        typeof step.keepSize === "boolean",
      "crop history",
    );
    const previousAspect = sourceAspect;
    const rects = step.rects.map((rect, i) => {
      if (rect === null) return null;
      projectCheck(rect && typeof rect === "object", "crop rectangle");
      const { x, y, width, height } = rect,
        b = boxes[i];
      projectCheck(
        [x, y, width, height].every(Number.isInteger) &&
          x >= 0 &&
          y >= 0 &&
          width > 0 &&
          height > 0 &&
          width <= b.width - x &&
          height <= b.height - y,
        "crop bounds",
      );
      const left = b.x + x,
        top = b.y + y;
      b.left = Math.max(b.left, left);
      b.top = Math.max(b.top, top);
      b.right = Math.min(b.right, left + width);
      b.bottom = Math.min(b.bottom, top + height);
      if (!step.keepSize) Object.assign(b, { x: left, y: top, width, height });
      return { x, y, width, height };
    });
    projectCheck(rects.some(Boolean), "empty crop");
    if (!step.keepSize && rects.every(Boolean))
      sourceAspect = clipAspect(boxes);
    return { rects, keepSize: step.keepSize, previousAspect };
  });
  let croppedPixels = 0;
  for (const [i, b] of boxes.entries()) {
    const source = originals[i];
    b.unchanged =
      b.left === 0 &&
      b.top === 0 &&
      b.right === source.width &&
      b.bottom === source.height;
    if (!b.unchanged) croppedPixels += b.width * b.height;
  }
  // Use the same decoded sequence budget as media import. Reused originals
  // consume no additional pixel buffers when reconstructing the edits.
  if (croppedPixels > 96 * 1024 * 1024)
    throw Error(
      "The cropped True Pixel sequence is too large to open in the browser.",
    );
  const frames = boxes.map((b, i) => {
    const source = originals[i];
    if (b.unchanged) return source;
    const canvas = newCanvas(b.width, b.height),
      w = b.right - b.left,
      h = b.bottom - b.top;
    if (w > 0 && h > 0)
      canvas
        .getContext("2d")
        .drawImage(
          source,
          b.left,
          b.top,
          w,
          h,
          b.left - b.x,
          b.top - b.y,
          w,
          h,
        );
    return canvas;
  });
  return {
    name: raw.name,
    originals,
    frames,
    crops,
    sourceAspect,
    settings,
    sourceClip,
    index,
    marker,
    marked,
    excluded,
    view,
    preview: raw.preview === true,
    completed: prepareCompletedConversion(
      raw.completed,
      frames,
      excluded,
      settings,
    ),
  };
}

export function mountTruePixel(
  root,
  studio,
  initialClip = null,
  initialProject = null,
) {
  if (root._pixel) return root._pixel;
  root.classList.add("tp-root");
  root.style.setProperty("--tp-checker-light", backdropCSS("Checker"));
  root.style.setProperty("--tp-checker-dark", backdropCSS("Checker", { dark: true }));
  root.innerHTML =
    '<div class="page-head"><div><h1>True Pixel<span class="title-pixels" aria-hidden="true"><b></b><b></b><b></b></span></h1><p>Convert artwork and motion into palette-matched pixel sprites.</p></div><div class="head-actions">' +
    btn("import", "Import", "upload") +
    btn("export", "Export", "download", "tp-primary") +
    "</div></div>" +
    '<div class="tp-layout"><aside class="tp-card tp-side">' +
    settingsPanel() +
    '</aside><div class="tp-main"><section class="tp-card"><div class="tp-cardhead"><h2>' +
    icon("viewport", 17) +
    'Conversion preview</h2><div class="tp-row">' +
    btn("crop", "Crop source", "crop") +
    btn("undoCrop", "Undo crop", "undo") +
    btn("profiles", "Profiles", "settings") +
    btn("studio", "Use editor frames", "layers") +
    '</div></div><div class="tp-split" tabindex="0" role="group" aria-label="Original and pixel previews. Drag or use arrow keys to pan both. Press Home to recenter." aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home">' +
    ["source", "output"]
      .map(
        (k, i) =>
          '<div class="tp-cell" data-cell="' +
          k +
          '"><div class="tp-stage" data-theme="Checker"><span class="tp-overlay">' +
          (i ? "PIXEL RESULT" : "ORIGINAL") +
          '</span><canvas aria-label="' +
          (i ? "Pixel result" : "Original source") +
          '"></canvas><span class="tp-dim" data-dim="' +
          k +
          '"></span></div></div>',
      )
      .join("") +
    '</div><div class="tp-live-controls"></div><div class="tp-playbar"><div class="tp-row">' +
    btn("play", "Play", "play") +
    btn("prev", "", "prev") +
    btn("next", "", "next") +
    '<label class="tp-inline">FPS <input type="number" data-setting="fps" min="0.1" max="120" step="any"></label>' +
    box("loop", "Loop") +
    '</div><div class="tp-row">' +
    btn("cancel", "Cancel") +
    btn("convert", "Convert frames", "spark", "tp-primary") +
    "</div></div>" +
    '<div class="tp-previewopts"><label class="tp-inline">Backdrop <select data-background>' +
    opts(backdropNames) +
    '</select></label><input data-custom-background type="color" value="#36304c" aria-label="Custom preview background" hidden><label class="tp-check"><input data-pixelgrid type="checkbox">Grid</label><button class="tp-btn" type="button" data-do="out" aria-label="Zoom out">' +
    icon("minus", 13) +
    '</button><button class="tp-btn" type="button" data-do="zoomreset" title="Reset zoom and center both previews">100%</button><button class="tp-btn" type="button" data-do="in" aria-label="Zoom in">' +
    icon("plus", 13) +
    "</button>" +
    btn("recenter", "Recenter", "adjust") +
    btn("remove-color", "Remove color", "eyedropper") +
    '</div><div class="tp-color-cleanup" hidden><span data-pick-hint role="status" hidden>Pick a pixel in the result or a palette swatch to remove that color from every frame.</span><div class="tp-row" data-removed-row hidden><span>Removed colors</span><div class="tp-row" data-removed-colors role="group" aria-label="Restore removed colors"></div></div></div></section>' +
    '<section class="tp-card"><div class="tp-cardhead"><h2>' +
    icon("film", 17) +
    'Frame queue</h2><span class="tp-meta" data-count></span></div><div class="tp-strip" aria-label="Source frame list"></div><div class="tp-queuefoot"><div class="tp-row">' +
    btn("exclude", "Exclude marked") +
    btn("restore", "Restore all") +
    '</div><label class="tp-inline">Thumbnails <input type="range" min="47" max="118" value="67" data-thumb-size></label></div></section>' +
    '<section class="tp-card tp-output"><div><h2>Converted animation</h2><p class="tp-meta" data-status role="status"></p></div><div class="tp-row">' +
    btn("editor", "Edit frames", "layers") +
    btn("analyzer", "Sprite Analyzer", "analyzer") +
    btn("showcase", "Showcase", "film") +
    "</div></section></div></div>";
  const q = (s) => root.querySelector(s),
    all = (s) => [...root.querySelectorAll(s)],
    button = (a) => q('[data-do="' + a + '"]');
  button("prev").setAttribute("aria-label", "Previous frame");
  button("next").setAttribute("aria-label", "Next frame");
  button("recenter").title = "Center both previews at the current zoom";
  button("remove-color").title = "Pick an exact result color to make transparent across all frames";
  // On a phone, keep live controls within sight of the preview.
  const scrubbers = q(".tp-scrubbers");
  const ditherControls = q(".tp-dither-controls");
  const gapControls = q(".tp-gap-controls");
  const narrow = window.matchMedia("(max-width: 740px)");
  const placeSliders = () => {
    if (narrow.matches)
      q(".tp-live-controls").append(scrubbers, ditherControls, gapControls);
    else {
      q(".tp-resolution-home").append(scrubbers);
      q(".tp-dither-home").append(ditherControls);
      q(".tp-gap-home").append(gapControls);
    }
  };
  placeSliders();
  narrow.addEventListener("change", placeSliders);
  let settings = { ...pixelDefaults },
    frames = [],
    originals = [],
    toolDialog = null,
    name = "Sprite",
    sourceClip = null,
    index = 0,
    marked = new Set(),
    excluded = new Set(),
    marker = null,
    output = new Map(),
    shownPalette = null,
    sourceAspect = 1;
  let cropHistory = [];
  let busy = null,
    ver = 0,
    sourceRevision = 0,
    outputVersion = -1,
    outputPaletteCurrent = false,
    outputGapBaseCurrent = false,
    debounce = 0,
    autoDue = false,
    scrubPointer = null,
    liveMode = false,
    liveFrame = null,
    liveJob = null,
    liveTick = 0,
    preparedSourceCache = {},
    played = 0,
    play = false,
    zoom = 1,
    panX = 0,
    panY = 0,
    drag = null,
    picking = null,
    gridOn = false,
    loader = false,
    active = true;
  const profileStorage = "sf.truepixel.profiles";
  const thumbnails = q(".tp-strip"),
    stageSource = q('[data-cell="source"] canvas'),
    stageResult = q('[data-cell="output"] canvas');
  const resultDetails = new WeakMap();
  const included = () =>
    frames.map((_, i) => i).filter((i) => !excluded.has(i));
  const status = (msg) => {
    q("[data-status]").textContent = msg;
  };
  const note = (msg) => {
    status(msg);
    studio.notify?.(msg);
  };
  function setResolution(axis, value) {
    const size = clamp(Math.round(Number(value) || 1), 1, maxPixelSide);
    // A number input can emit change after its live input was clamped. The
    // rounded short side may represent several valid long-side values.
    if (axis !== "target" && size === settings[axis]) return false;
    let { width, height } = settings;
    if (settings.lock) {
      // Measure against the source, so repeatedly dragging the control never
      // accumulates rounding error in a narrow or tall sprite.
      const longestAxis = sourceAspect >= 1 ? "width" : "height";
      let longest = size;
      if (axis !== "target" && axis !== longestAxis) {
        longest = Math.min(
          maxPixelSide,
          size * Math.max(sourceAspect, 1 / sourceAspect),
        );
      }
      width = Math.max(1, Math.round(longest * Math.min(sourceAspect, 1)));
      height = Math.max(1, Math.round(longest * Math.min(1 / sourceAspect, 1)));
    } else if (axis === "target") {
      width = height = size;
    } else if (axis === "width") {
      width = size;
    } else {
      height = size;
    }
    const changed = width !== settings.width || height !== settings.height;
    settings.width = width;
    settings.height = height;
    return changed;
  }
  function resolutionFields() {
    const { width, height, lock } = settings;
    const longest = Math.max(width, height);
    for (const slider of all("[data-resolution]")) {
      const axis = slider.dataset.resolution;
      const target = axis === "target";
      const value = target ? longest : settings[axis];
      const row = slider.closest("[data-resolution-row]");
      row.hidden = target !== lock;
      slider.value = String(value);
      const readout = target ? width + " × " + height + " px" : value + " px";
      row.querySelector("[data-resolution-read]").textContent = readout;
      slider.setAttribute("aria-valuetext", readout);
    }
    for (const size of sizePresets) {
      const b = button("preset-" + size);
      b.setAttribute(
        "aria-pressed",
        String(lock ? longest === size : width === size && height === size),
      );
      b.setAttribute(
        "aria-label",
        lock
          ? size + " pixels on longest side"
          : size + " by " + size + " pixels",
      );
    }
    const group = q('[data-presets="colors"]');
    const automatic = settings.palette === "Auto extract";
    group.hidden = !automatic;
    for (const count of colorPresets) {
      const b = button("colors-" + count);
      b.disabled = !automatic;
      b.setAttribute("aria-label", count + " colors");
      b.setAttribute(
        "aria-pressed",
        String(automatic && settings.colors === count),
      );
    }
    scaledDimensions();
  }
  function applyResolutionInput(axis, value) {
    const changed = setResolution(axis, value);
    for (const k of ["width", "height"])
      q('[data-setting="' + k + '"]').value = settings[k];
    resolutionFields();
    if (changed) dirty({ preview: true });
  }
  function applyLiveRange(input) {
    if (input.dataset.resolution) {
      applyResolutionInput(input.dataset.resolution, input.value);
      return true;
    }
    if (!input.hasAttribute("data-live-range")) return false;
    const key = input.dataset.setting;
    if (!input.disabled && settings[key] !== input.valueAsNumber) {
      settings[key] = input.valueAsNumber;
      showRangeValue(input);
      dirty({ preview: true, preservePalette: true, gapOnly: key === "gapFillMaxArea" });
    }
    return true;
  }
  function setBackdrop(name) {
    for (const stage of all(".tp-stage")) {
      stage.dataset.theme = name;
      stage.style.background = name === "Checker" ? "" : backdropCSS(name, { customColor: "var(--tp-stagecolor)" });
    }
  }
  function scaledDimensions() {
    const readout = q("[data-scaled-size]");
    const frame =
      settings.fit === "tight"
        ? liveFrame?.index === index && liveFrame.revision === ver
          ? liveFrame.canvas
          : outputVersion === ver
            ? output.get(index)
            : null
        : settings;
    readout.hidden = !frame;
    readout.textContent = frame
      ? "Scaled PNG · " +
        frame.width * settings.scale +
        " × " +
        frame.height * settings.scale +
        " px"
      : "";
  }
  const percentReadKeys = new Set([
    "tolerance",
    "stability",
    "edgeStrength",
    "intensity",
    "outlineThreshold",
    "outlineOpacity",
  ]);
  function showRangeValue(input) {
    const key = input.dataset.setting;
    const value = input.valueAsNumber;
    const readout = q('[data-read="' + key + '"]');
    if (key === "gapFillMaxArea") {
      readout.value = value ? value + " px" : "Off";
      input.setAttribute("aria-valuetext", value ? "Up to " + value + (value === 1 ? " pixel" : " pixels") : "Off");
    } else {
      readout.value = value + (percentReadKeys.has(key) ? "%" : "");
    }
  }
  function fields() {
    renderRemovedColors();
    all("[data-setting]").forEach((f) => {
      const k = f.dataset.setting;
      if (f.type === "checkbox") f.checked = settings[k];
      else f.value = settings[k];
    });
    all('input[type="range"][data-setting]').forEach(showRangeValue);
    const automatic = settings.palette === "Auto extract";
    const gba = settings.palette === "GBA";
    const snes = settings.palette === "SNES";
    q("[data-snes-info]").hidden = !snes;
    q('[data-setting="hardAlpha"]').checked = snes || settings.hardAlpha;
    q('[data-setting="gbaEntries"]').closest("label").hidden = !gba;
    q('[data-setting="colors"]').closest("label").hidden = !automatic;
    for (const [k, disabled] of Object.entries({
      hardAlpha: snes,
      alphaCutoff: !snes && !settings.hardAlpha,
      intensity: settings.dither === "none",
      gbaEntries: !gba,
      colors: !automatic,
      shared: Boolean(presets[settings.palette]),
      edgeStrength: !settings.edge,
      outlineColor: !settings.outline,
      outlineOpacity: !settings.outline,
      outlineThreshold: !settings.outline,
      stability: !settings.temporal,
      cap: settings.sampling !== "mode",
      align: settings.fit === "stretch",
    })) {
      q('[data-setting="' + k + '"]').disabled = disabled;
    }
    resolutionFields();
  }
  function stop() {
    clearTimeout(played);
    play = false;
    button("play").innerHTML = icon("play", 15) + "Play";
  }
  function ready() {
    return (
      outputVersion === ver &&
      output.size === included().length &&
      output.size > 0
    );
  }
  function updateButtons() {
    const has = !!frames.length,
      any = !!included().length;
    button("cancel").hidden = !busy;
    button("convert").disabled = !any || !!busy;
    button("exclude").disabled = !marked.size;
    button("restore").disabled = !excluded.size;
    button("crop").disabled = !has;
    button("undoCrop").hidden = !cropHistory.length;
    updatePickButton();
    for (const a of ["editor", "analyzer", "export"])
      button(a).disabled = !any || !!busy;
    button("showcase").disabled = !any || !!busy || excluded.has(index);
    for (const a of ["prev", "next", "play"]) button(a).disabled = !has || !any;
    q("[data-count]").textContent =
      included().length + " / " + frames.length + " frames";
  }
  function resetOutput() {
    output.clear();
    outputVersion = -1;
  }
  function rememberFrames(result) {
    result.frames.forEach((canvas, i) => {
      resultDetails.set(canvas, {
        geometry: result.geometry[i],
        palette: result.palettes?.[i] ?? result.palette,
        filledPixels: settings.gapFillMaxArea ? result.filledPixels[i] : undefined,
        gapArea: settings.gapFillMaxArea,
        gapOffsets: result.gapOffsets?.[i],
      });
    });
  }
  function installConversion(result, chosen) {
    rememberFrames(result);
    output = new Map(chosen.map((i, j) => [i, result.frames[j]]));
    liveFrame = null;
    outputVersion = ver;
    outputPaletteCurrent = true;
    outputGapBaseCurrent = true;
    const perFrame =
      chosen.length > 1 &&
      !settings.shared &&
      !presets[settings.palette];
    status(
      chosen.length +
        " converted " +
        (chosen.length === 1 ? "frame" : "frames") +
        " · " +
        (perFrame
          ? "per-frame palettes"
          : result.palettes[0].length + " palette colors"),
    );
  }
  function cancelLiveWork() {
    cancelAnimationFrame(liveTick);
    liveTick = 0;
    liveJob?.abort();
    liveJob = null;
  }
  function displayedResult() {
    return liveFrame?.index === index ? liveFrame.canvas : output.get(index);
  }
  function canPickResult() {
    return !excluded.has(index) && (
      (liveFrame?.index === index && liveFrame.revision === ver) ||
      (outputVersion === ver && output.has(index))
    );
  }
  function updatePickButton() {
    const control = button("remove-color");
    control.disabled = !canPickResult() && picking !== "output";
    control.setAttribute("aria-pressed", String(picking === "output"));
  }
  function renderRemovedColors() {
    const colors = settings.removedColors;
    const holder = q("[data-removed-colors]");
    holder.replaceChildren(...colors.map((hex) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "tp-btn tp-restore-color";
      chip.dataset.restoreColor = hex;
      chip.style.setProperty("--removed-color", hex);
      chip.title = "Restore " + hex + " in every frame";
      chip.setAttribute("aria-label", chip.title);
      chip.textContent = hex;
      chip.insertAdjacentHTML("beforeend", icon("close", 12));
      return chip;
    }));
    q("[data-removed-row]").hidden = !colors.length;
    q(".tp-color-cleanup").hidden = !colors.length && picking !== "output";
  }
  function changeRemovedColor(hex, remove) {
    stopPicking();
    if (settings.removedColors.includes(hex) === remove) return;
    settings.removedColors = remove
      ? [...settings.removedColors, hex]
      : settings.removedColors.filter((color) => color !== hex);
    renderRemovedColors();
    dirty({ preview: true, preservePalette: true });
    studio.notify?.((remove ? "Removed " : "Restored ") + hex + " across all frames.");
  }
  function maybeConvert() {
    if (autoDue && !liveTick && !liveJob && active && settings.auto) {
      autoDue = false;
      convert(true).catch(showError);
    }
  }
  function scheduleAuto(delay = 280) {
    clearTimeout(debounce);
    autoDue = false;
    if (settings.auto && active && frames.length && scrubPointer === null) {
      debounce = setTimeout(() => {
        autoDue = true;
        maybeConvert();
      }, delay);
    }
  }
  async function previewCompletedGaps(selected, area, signal) {
    const frame = output.get(selected), details = resultDetails.get(frame);
    if (!details.gapOffsets && details.gapArea && details.filledPixels !== 0) {
      // Portable projects store final pixels. Rebuild just this frame's repair
      // indices once using the saved palettes and its actual temporal neighbors.
      const ids = included(), i = ids.indexOf(selected), last = ids.length - 1;
      const useNeighbors = settings.temporal && settings.stability > 0 && ids.length >= 3 &&
        (settings.loop || (i > 0 && i < last));
      const previewIds = useNeighbors
        ? [ids[i === 0 ? last : i - 1], selected, ids[i === last ? 0 : i + 1]]
        : [selected];
      const rebuilt = await convertPixels(previewIds.map((id) => frames[id]), {
        ...settings, gapFillMaxArea: details.gapArea,
      }, {
        signal,
        preparedSourceCache,
        trackGapPixels: true,
        previewFramePalettes: previewIds.map((id) => resultDetails.get(output.get(id)).palette),
      });
      signal.throwIfAborted();
      details.gapOffsets = rebuilt.gapOffsets[useNeighbors ? 1 : 0];
    }
    const { canvas, filledPixels } = previewGapFill(frame, details.gapOffsets ?? [], area);
    resultDetails.set(canvas, {
      geometry: details.geometry, palette: details.palette,
      filledPixels: area ? filledPixels : undefined,
    });
    return canvas;
  }
  function queueLive() {
    if (
      !active ||
      !liveMode ||
      play ||
      !frames[index] ||
      excluded.has(index) ||
      liveTick ||
      liveJob ||
      (liveFrame?.index === index && liveFrame.revision === ver)
    )
      return;
    liveTick = requestAnimationFrame(async () => {
      liveTick = 0;
      const revision = ver,
        selected = index;
      const controller = new AbortController();
      liveJob = controller;
      preparedSourceCache.frame = frames[selected];
      try {
        let canvas;
        if (outputGapBaseCurrent && output.has(selected)) {
          canvas = await previewCompletedGaps(selected, settings.gapFillMaxArea, controller.signal);
        } else {
          const result = await convertPixels([frames[selected]], settings, {
            signal: controller.signal,
            preparedSourceCache,
            ditherPreviewPalette: outputPaletteCurrent
              ? resultDetails.get(output.get(selected))?.palette
              : undefined,
          });
          canvas = result.frames[0];
          rememberFrames(result);
        }
        if (controller.signal.aborted || !active || selected !== index) return;
        liveFrame = { index: selected, revision, canvas };
        paintResult();
      } catch (e) {
        if (!controller.signal.aborted) showError(e);
      } finally {
        if (liveJob === controller) {
          liveJob = null;
          // Finish one useful frame during a continuous drag, then skip all
          // superseded sizes and jump directly to the newest settings.
          if (revision !== ver) queueLive();
          maybeConvert();
        }
      }
    });
  }
  function dirty({ preview = false, preservePalette = false, gapOnly = false } = {}) {
    if (!gapOnly) outputGapBaseCurrent = false;
    if (!preservePalette) {
      if (outputPaletteCurrent) cancelLiveWork();
      outputPaletteCurrent = false;
    }
    busy?.abort();
    ver++;
    stop();
    liveMode = preview && !!frames.length;
    if (liveMode) {
      outputVersion = -1;
      if (!liveFrame && output.has(index))
        q('[data-cell="output"] .tp-overlay').textContent = "PREVIOUS RESULT";
      scaledDimensions();
      queueLive();
    } else {
      cancelLiveWork();
      liveFrame = null;
      resetOutput();
      paintPreview();
    }
    updateButtons();
    status(
      frames.length
        ? "Settings changed. Convert the selected frames."
        : "Choose a source.",
    );
    scheduleAuto();
  }
  function showError(e) {
    if (e.name !== "AbortError")
      note(e.message || "The conversion could not finish.");
  }
  async function convert(automatic = false) {
    clearTimeout(debounce);
    autoDue = false;
    liveMode = false;
    cancelLiveWork();
    if (ready()) return true;
    const chosen = included();
    if (!chosen.length) throw Error("Restore or import at least one frame.");
    const revision = ver;
    if (busy?.revision === revision && !busy.signal.aborted)
      return busy.promise;
    busy?.abort();
    const controller = new AbortController();
    controller.revision = revision;
    controller.automatic = automatic;
    busy = controller;
    preparedSourceCache.frame = frames[index];
    stop();
    updateButtons();
    controller.promise = (async () => {
      try {
        const result = await convertPixels(
          chosen.map((i) => frames[i]),
          settings,
          {
            signal: controller.signal,
            preparedSourceCache,
            trackGapPixels: true,
            onProgress: (stage, i, n) =>
              status(stage + " " + i + " of " + n + " frames…"),
          },
        );
        if (controller.signal.aborted || ver !== revision) return false;
        installConversion(result, chosen);
        paintPreview();
        return true;
      } catch (e) {
        if (e.name === "AbortError") return false;
        throw e;
      } finally {
        if (busy === controller) {
          busy = null;
          updateButtons();
        }
      }
    })();
    return controller.promise;
  }
  function draw(canvas, src, key) {
    const dim = q('[data-dim="' + key + '"]');
    canvas.hidden = !src;
    if (!src) {
      canvas.width = 1;
      canvas.height = 1;
      dim.textContent =
        key === "output" && frames.length
          ? excluded.has(index)
            ? "Excluded frame"
            : "Awaiting conversion"
          : "";
      return;
    }
    if (canvas.width !== src.width || canvas.height !== src.height) {
      canvas.width = src.width;
      canvas.height = src.height;
    }
    const c = canvas.getContext("2d");
    c.clearRect(0, 0, src.width, src.height);
    c.imageSmoothingEnabled = false;
    c.drawImage(src, 0, 0);
    dim.textContent = src.width + " × " + src.height + " px";
    if (key === "output") {
      const count = resultDetails.get(src)?.filledPixels;
      if (count !== undefined)
        dim.textContent += " · " + count + (count === 1 ? " pixel filled" : " pixels filled");
    }
  }
  function placeCanvas(canvas, x, y, width, height) {
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    canvas.style.marginLeft = x + "px";
    canvas.style.marginTop = y + "px";
    // Both canvases zoom about the same point, even when a crop leaves the
    // center of the original sprite outside the exported frame.
    canvas.style.transformOrigin = -x + "px " + -y + "px";
  }
  function layoutComparison() {
    const src = frames[index];
    if (!src) return;
    const left = stageSource.parentElement,
      right = stageResult.parentElement;
    const width = Math.min(left.clientWidth, right.clientWidth) * 0.75;
    const height = Math.min(
      204,
      Math.min(left.clientHeight, right.clientHeight) * 0.76,
    );
    if (!width || !height) return;
    const referenceScale = Math.min(width / src.width, height / src.height);
    const result = displayedResult(),
      geometry = resultDetails.get(result)?.geometry;
    const w = src.width * referenceScale,
      h = src.height * referenceScale;
    placeCanvas(stageSource, -w / 2, -h / 2, w, h);
    if (!geometry) return;

    // The converter maps a rectangle in the source onto an integer rectangle
    // in the target canvas. A tight export keeps a subrectangle of that canvas.
    // Align the centers of the source and placement rectangles in one camera.
    const { source, placement, output: crop, scale } = geometry;
    const pixel = referenceScale / scale;
    const cx = (source.x + source.w / 2 - src.width / 2) * referenceScale;
    const cy = (source.y + source.h / 2 - src.height / 2) * referenceScale;
    placeCanvas(
      stageResult,
      cx + (crop.x - placement.x - placement.w / 2) * pixel,
      cy + (crop.y - placement.y - placement.h / 2) * pixel,
      result.width * pixel,
      result.height * pixel,
    );
  }
  function view() {
    for (const cv of [stageSource, stageResult])
      cv.style.transform =
        "translate(" + panX + "px," + panY + "px) scale(" + zoom + ")";
    button("zoomreset").textContent = Math.round(zoom * 100) + "%";
    button("zoomreset").setAttribute(
      "aria-label",
      "Reset zoom and center previews. Current zoom " +
        Math.round(zoom * 100) +
        "%",
    );
    button("recenter").disabled = panX === 0 && panY === 0;
  }
  function recenter() {
    panX = 0;
    panY = 0;
    view();
  }
  function paintResult() {
    const canvas = displayedResult();
    draw(stageResult, canvas, "output");
    const palette = resultDetails.get(canvas)?.palette || null;
    if (palette !== shownPalette) {
      const swatches = q("[data-swatches]");
      swatches.replaceChildren(
        ...(palette || []).map((rgb) => {
          const hex = colorString(rgb);
          const swatch = document.createElement("button");
          swatch.type = "button";
          swatch.className = "tp-swatch";
          swatch.dataset.swatch = hex;
          labelSwatch(swatch);
          swatch.style.backgroundColor = hex;
          swatch.onclick = () => {
            if (picking === "output") {
              if (canPickResult()) changeRemovedColor(hex, true);
              return;
            }
            navigator.clipboard
              ?.writeText(hex)
              .then(() => studio.notify?.("Copied " + hex))
              .catch(() => studio.notify?.(hex));
          };
          return swatch;
        }),
      );
      shownPalette = palette;
    }
    layoutComparison();
    q('[data-cell="output"] .tp-overlay').textContent =
      liveFrame?.index === index
        ? "LIVE PREVIEW"
        : output.has(index) && outputVersion !== ver
          ? "PREVIOUS RESULT"
          : "PIXEL RESULT";
    scaledDimensions();
    updatePickButton();
    // New source or output geometry still needs to share the current camera.
    view();
  }
  function paintPreview() {
    draw(stageSource, frames[index], "source");
    paintResult();
    for (const tile of thumbnails.children) {
      const n = +tile.dataset.frame;
      tile.setAttribute("aria-pressed", String(index === n));
      tile.classList.toggle("tp-marked", marked.has(n));
      tile.classList.toggle("tp-excluded", excluded.has(n));
    }
  }
  function drawStrip() {
    thumbnails.replaceChildren(
      ...frames.map((f, n) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "tp-thumb";
        b.dataset.frame = n;
        const number = String(n + 1).padStart(2, "0");
        b.setAttribute(
          "aria-label",
          "Frame " + number + (excluded.has(n) ? ", excluded" : ""),
        );
        b.title =
          "Frame " +
          (n + 1) +
          ". Shift selects a range. Ctrl or Command toggles a mark.";
        const c = newCanvas(42, 42),
          g = c.getContext("2d");
        g.imageSmoothingEnabled = false;
        const ratio = Math.min(40 / f.width, 40 / f.height),
          w = Math.max(1, Math.round(f.width * ratio)),
          h = Math.max(1, Math.round(f.height * ratio));
        g.drawImage(f, (42 - w) / 2, (42 - h) / 2, w, h);
        const txt = document.createElement("span");
        txt.textContent = number;
        b.append(c, txt);
        return b;
      }),
    );
    paintPreview();
    updateButtons();
  }
  function selectFrame(i) {
    const next = clamp(i, 0, frames.length - 1);
    if (index !== next) cancelLiveWork();
    index = next;
    paintPreview();
    queueLive();
    maybeConvert();
  }
  function replaceCroppedFrames(next, aspect) {
    cancelLiveWork();
    liveFrame = null;
    preparedSourceCache = {};
    resetOutput();
    frames = next;
    sourceAspect = aspect;
    if (settings.lock)
      setResolution("target", Math.max(settings.width, settings.height));
    fields();
    drawStrip();
    dirty({ preview: true });
  }
  function openCrop() {
    if (!frames.length || toolDialog?.open) return;
    stop();
    const editing = frames;
    const dialog = openFrameCrop({
      frames: editing,
      index,
      onApply({ frames: next, rects, scope, keepSize }) {
        if (!active || frames !== editing)
          throw Error("The source changed. Open Crop source again.");
        if (next.every((f, i) => f === frames[i])) return;
        const resizeClip =
          !keepSize && (scope === "all" || frames.length === 1);
        const aspect = resizeClip ? clipAspect(next) : sourceAspect;
        cropHistory.push({ rects, keepSize, previousAspect: sourceAspect });
        replaceCroppedFrames(next, aspect);
        studio.notify?.(
          scope === "all"
            ? "Cropped the clip."
            : "Cropped frame " + (index + 1) + ".",
        );
      },
    });
    ownDialog(dialog);
  }
  function undoCrop() {
    const edit = cropHistory.at(-1);
    if (!edit) return;
    // History retains numeric rectangles. Rebuild only the affected sources, so
    // a long editing session does not keep a full clip of bitmaps for each crop.
    const next = frames.map((f, i) => {
      if (!edit.rects[i]) return f;
      let restored = originals[i];
      for (let step = 0; step < cropHistory.length - 1; step++) {
        const earlier = cropHistory[step];
        if (earlier.rects[i])
          restored = cropFrame(restored, earlier.rects[i], earlier.keepSize);
      }
      return restored;
    });
    cropHistory.pop();
    replaceCroppedFrames(next, edit.previousAspect);
    studio.notify?.("Crop undone.");
  }
  function source(
    fs,
    title,
    fps,
    loop = true,
    clip = null,
    importDialog = null,
  ) {
    if (!fs?.length) return;
    if (!importDialog) sourceRevision++;
    if (toolDialog?.open && toolDialog !== importDialog) toolDialog.close();
    stopPicking();
    cropHistory.length = 0;
    busy?.abort();
    stop();
    originals = [...fs];
    frames = originals;
    preparedSourceCache = {};
    name = title || "Sprite";
    sourceClip = clip;
    settings.loop = loop;
    settings.removedColors = [];
    index = 0;
    marked.clear();
    excluded.clear();
    marker = null;
    sourceAspect = clipAspect(frames);
    if (settings.lock) {
      setResolution("target", Math.max(settings.width, settings.height));
    }
    settings.fps = clamp(Number(fps) || 12, 0.1, 120);
    fields();
    drawStrip();
    dirty();
  }
  function openLocalImport(files = []) {
    const revision = ++sourceRevision;
    const requireCurrentSource = () => {
      if (!active || sourceRevision !== revision)
        throw new DOMException("Import canceled.", "AbortError");
    };
    const localImport = {
      getFPS: () => 30,
      getProjectState: () => ({ fps: settings.fps, loop: settings.loop }),
      getSourceClip: () => sourceClip,
      setSourceClip: (file, options = {}) => {
        requireCurrentSource();
        sourceClip = file ? { file, options } : null;
      },
      restoreProjectState: (v) => {
        requireCurrentSource();
        settings.fps = clamp(Number(v.fps) || 30, 0.1, 120);
        settings.loop = v.loop ?? settings.loop;
        fields();
      },
      importFrames: (fs, n) => {
        requireCurrentSource();
        source(fs, n, 30, true, null, toolDialog);
      },
      notify: (m) => studio.notify?.(m),
    };
    ownDialog(openImportDialog(localImport, files));
  }
  const importStudio = () => {
    active = true;
    const f = studio.getFrames?.();
    if (f?.length)
      source(
        f,
        studio.getName?.(),
        studio.getFPS?.(),
        studio.getProjectState?.().loop ?? true,
        studio.getSourceClip?.() || null,
      );
  };
  const importClip = ({ frames, name, fps, loop }) => {
    active = true;
    source(frames, name, fps, loop);
  };
  const saveAdapter = () => {
    const out = included()
      .map((i) => output.get(i))
      .filter(Boolean);
    return {
      getSourceClip: () => sourceClip,
      getFrames: () => out,
      getAllFrames: () => out,
      getName: () => safeName(name) + "-pixel",
      getFPS: () => settings.fps,
      getCurrentIndex: () => included().indexOf(index),
      getProjectState: () => ({
        fps: settings.fps,
        loop: settings.loop,
        columns: Math.ceil(Math.sqrt(out.length)),
      }),
      notify: (m) => studio.notify?.(m),
    };
  };
  function playFrames() {
    if (play) {
      stop();
      return;
    }
    const ids = included();
    if (!ids.length) return;
    stopPicking();
    active = true;
    play = true;
    button("play").innerHTML = icon("pause", 15) + "Pause";
    if (!ids.includes(index)) selectFrame(ids[0]);
    const tick = () => {
      if (!play) return;
      const i = ids.indexOf(index) + 1;
      if (i >= ids.length && !settings.loop) {
        stop();
        return;
      }
      selectFrame(ids[i % ids.length]);
      played = setTimeout(tick, 1000 / settings.fps);
    };
    played = setTimeout(tick, 1000 / settings.fps);
  }
  function ownDialog(dialog) {
    toolDialog = dialog;
    dialog?.addEventListener(
      "close",
      () => {
        if (toolDialog === dialog) toolDialog = null;
      },
      { once: true },
    );
  }
  function modal(title) {
    const d = document.createElement("dialog");
    d.className = "tp-dialog";
    d.innerHTML =
      '<div class="tp-cardhead"><h2>' +
      title +
      "</h2>" +
      btn("close", "", "close") +
      '</div><div class="tp-dialog-body"></div>';
    document.body.append(d);
    d.querySelector("[data-do=close]").ariaLabel = "Close";
    d.querySelector("[data-do=close]").onclick = () => d.close();
    d.addEventListener("close", () => d.remove(), { once: true });
    d.showModal();
    ownDialog(d);
    return { d, host: d.querySelector(".tp-dialog-body") };
  }
  function profiles() {
    const { d, host } = modal("Conversion profiles");
    let profiles = getProfiles();
    host.innerHTML =
      label("Saved profile", "<select data-prof></select>") +
      '<div class="tp-row">' +
      btn("load", "Load profile") +
      btn("delete", "Delete profile") +
      "</div>" +
      label(
        "Profile name",
        '<input data-name maxlength="80" placeholder="e.g. Handheld sprites">',
      ) +
      btn("save", "Save current settings", "save", "tp-primary");
    const find = (s) => host.querySelector(s),
      saved = find("[data-prof]"),
      newName = find("[data-name]");
    function refresh() {
      saved.replaceChildren(
        ...Object.keys(profiles)
          .sort()
          .map((n) => new Option(n, n)),
      );
      if (!saved.length) saved.add(new Option("No saved profiles", ""));
      find("[data-do=load]").disabled = find("[data-do=delete]").disabled =
        !saved.value;
    }
    saved.onchange = () => {
      newName.value = saved.value;
    };
    refresh();
    find("[data-do=load]").onclick = () => {
      const profile = profiles[saved.value];
      if (!profile) return;
      try {
        settings = {
          ...pixelDefaults,
          ...profile,
          gbaEntries: Number(profile.gbaEntries) === 256 ? 256 : 16,
          removedColors: readRemovedColors(profile.removedColors),
        };
      } catch {
        note("This profile contains an invalid removed color.");
        return;
      }
      if (settings.lock)
        setResolution("target", Math.max(settings.width, settings.height));
      fields();
      dirty();
      d.close();
    };
    find("[data-do=save]").onclick = () => {
      const n = newName.value.trim();
      if (!n) {
        newName.focus();
        return;
      }
      profiles = Object.assign(Object.create(null), profiles, {
        [n]: structuredClone(settings),
      });
      try {
        localStorage.setItem(profileStorage, JSON.stringify(profiles));
        refresh();
        saved.value = n;
        note("Saved " + n);
      } catch {
        note("Profile storage is unavailable in this browser.");
      }
    };
    find("[data-do=delete]").onclick = () => {
      delete profiles[saved.value];
      try {
        localStorage.setItem(profileStorage, JSON.stringify(profiles));
        refresh();
      } catch {
        note("Could not update profiles.");
      }
    };
  }
  async function exportMenu() {
    if (!(await convert())) return;
    const { d, host } = modal("Export pixel art"),
      framesOut = saveAdapter().getFrames(),
      f = output.get(index),
      scale = settings.scale;
    const info = f
      ? f.width + " × " + f.height + " px"
      : "Frame " + (index + 1) + " is excluded";
    host.innerHTML =
      '<p class="tp-meta">' +
      info +
      " · " +
      framesOut.length +
      ' frames</p><div class="tp-exportgrid">' +
      btn("raw", "Current PNG · 1×", "image") +
      btn("scaled", "Current PNG · " + scale + "×", "expand") +
      btn("sheet", "Sprite sheet PNG", "grid") +
      btn("zip", "Individual PNGs (ZIP)", "library") +
      btn("gif", "Animated GIF…", "film") +
      btn("extra", "More export options", "settings") +
      "</div>";
    for (const button of host.querySelectorAll(
      '[data-do="raw"], [data-do="scaled"]',
    ))
      button.disabled = !f;
    host.onclick = async (e) => {
      const a = e.target.closest("[data-do]")?.dataset.do;
      if (!a) return;
      try {
        if (a === "extra" || a === "gif") {
          d.close();
          ownDialog(openExportDialog(saveAdapter(), {
            format: a === "gif" ? "gif" : "png",
            customColor: q("[data-custom-background]").value,
          }));
          return;
        }
        const only = ["raw", "scaled"].includes(a);
        await exportFrames(only ? [f] : framesOut, {
          name: safeName(name) + "-pixel",
          fps: settings.fps,
          loop: settings.loop,
          format: only ? "frame" : a === "sheet" ? "png" : "zip",
          exportScale: a === "scaled" ? scale : 1,
        });
        d.close();
      } catch (e) {
        note(e.message);
      }
    };
  }
  async function showcase() {
    if (!(await convert()) || !output.has(index)) return;
    const { d, host } = modal("Pixel art showcase");
    const sourceFrame = frames[index],
      final = output.get(index);
    host.innerHTML =
      '<canvas class="tp-reel" width="540" height="960"></canvas><p class="tp-meta" role="status">Preparing comparisons…</p>' +
      btn("record", "Download WebM", "download", "tp-primary");
    const cvs = host.querySelector("canvas"),
      g = cvs.getContext("2d"),
      msg = host.querySelector("p"),
      recordBtn = host.querySelector("button");
    recordBtn.disabled = true;
    const aborter = new AbortController();
    let timer,
      recorder,
      stream,
      origin = performance.now(),
      recording = false;
    d.addEventListener(
      "close",
      () => {
        aborter.abort();
        clearInterval(timer);
        if (recorder?.state === "recording") recorder.stop();
        stream?.getTracks().forEach((t) => t.stop());
      },
      { once: true },
    );
    const stages = [["Original", sourceFrame]],
      variants = [
        [
          "32-pixel grid",
          { width: 32, height: Math.max(1, Math.round(32 / sourceAspect)) },
        ],
        ["Enhanced edges", { edge: true, edgeStrength: 140 }],
        ["Game Boy palette", { palette: "Game Boy" }],
        [
          "Ordered dithering",
          { palette: "PICO-8", dither: "ordered", intensity: 90 },
        ],
      ];
    for (const [label, patch] of variants) {
      const r = await convertPixels(
        [sourceFrame],
        {
          ...settings,
          ...patch,
          background:
            settings.background === "neural" ? "keep" : settings.background,
        },
        { signal: aborter.signal },
      );
      stages.push([label, r.frames[0]]);
    }
    stages.push(["Final result", final]);
    const segment = 1100,
      duration = stages.length * segment;
    function drawAt(t) {
      const [title, img] =
        stages[Math.min(stages.length - 1, Math.floor(t / segment))];
      g.fillStyle = "#242136";
      g.fillRect(0, 0, 540, 960);
      g.fillStyle = "#eeeafd";
      g.font = "600 29px sans-serif";
      g.fillText("True Pixel", 42, 80);
      g.fillStyle = "#b7a7ed";
      g.font = "500 22px sans-serif";
      g.fillText(title, 42, 127);
      for (let y = 0; y < 28; y++)
        for (let x = 0; x < 19; x++) {
          g.fillStyle = (x + y) % 2 ? "#39344c" : "#413b54";
          g.fillRect(42 + x * 24, 174 + y * 24, 24, 24);
        }
      const fit = Math.min(420 / img.width, 609 / img.height);
      g.imageSmoothingEnabled = false;
      g.drawImage(
        img,
        270 - (img.width * fit) / 2,
        510 - (img.height * fit) / 2,
        img.width * fit,
        img.height * fit,
      );
      g.fillStyle = "#f4f1fb";
      g.font = "500 21px sans-serif";
      g.fillText(img.width + " × " + img.height + " px", 42, 899);
    }
    drawAt(0);
    msg.textContent = "Vertical video · 540 × 960";
    origin = performance.now();
    timer = setInterval(() => {
      const t = performance.now() - origin;
      drawAt(recording ? Math.min(duration - 1, t) : t % duration);
      if (recording && t >= duration && recorder?.state === "recording")
        recorder.stop();
    }, 1000 / 24);
    if (!window.MediaRecorder || !cvs.captureStream) {
      msg.textContent = "Video recording is unavailable in this browser.";
      return;
    }
    const mime = [
      "video/webm;codecs=vp9",
      "video/webm;codecs=vp8",
      "video/webm",
    ].find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) {
      msg.textContent = "This browser cannot record WebM.";
      return;
    }
    recordBtn.disabled = false;
    recordBtn.onclick = () => {
      try {
        recordBtn.disabled = true;
        msg.textContent = "Recording showcase…";
        stream = cvs.captureStream(24);
        recorder = new MediaRecorder(stream, { mimeType: mime });
        const chunks = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data);
        };
        recorder.onstop = () => {
          recording = false;
          stream.getTracks().forEach((t) => t.stop());
          if (d.open && chunks.length) {
            downloadBlob(
              new Blob(chunks, { type: "video/webm" }),
              safeName(name) + "-showcase.webm",
            );
            msg.textContent = "Showcase exported.";
            recordBtn.disabled = false;
          }
        };
        drawAt(0);
        origin = performance.now();
        recording = true;
        recorder.start();
      } catch (e) {
        recording = false;
        recordBtn.disabled = false;
        msg.textContent = e.message;
      }
    };
  }
  function exclude() {
    if (!marked.size) return;
    if (included().every((i) => marked.has(i))) {
      note("Keep at least one selected frame.");
      return;
    }
    marked.forEach((i) => excluded.add(i));
    marked.clear();
    if (excluded.has(index)) index = included()[0];
    dirty();
    drawStrip();
  }
  root.addEventListener("click", async (e) => {
    const restore = e.target.closest("[data-restore-color]");
    if (restore) {
      changeRemovedColor(restore.dataset.restoreColor, false);
      return;
    }
    const tile = e.target.closest("[data-frame]");
    if (tile) {
      stop();
      const n = +tile.dataset.frame;
      if (e.shiftKey && marker !== null) {
        marked.clear();
        for (let i = Math.min(marker, n); i <= Math.max(marker, n); i++)
          marked.add(i);
      } else if (e.ctrlKey || e.metaKey) {
        if (marked.has(n)) marked.delete(n);
        else marked.add(n);
        marker = n;
      } else {
        marked.clear();
        marked.add(n);
        marker = n;
      }
      selectFrame(n);
      updateButtons();
      return;
    }
    const key = e.target.closest("[data-do]")?.dataset.do;
    if (!key) return;
    active = true;
    try {
      if (key.startsWith("preset-")) {
        if (setResolution("target", +key.slice(7))) {
          fields();
          dirty({ preview: true });
        }
        return;
      }
      if (key.startsWith("colors-")) {
        const count = Number(key.slice(7));
        if (settings.palette === "Auto extract" && settings.colors !== count) {
          settings.colors = count;
          fields();
          dirty({ preview: true });
        }
        return;
      }
      switch (key) {
        case "crop":
          openCrop();
          break;
        case "undoCrop":
          undoCrop();
          break;
        case "import":
          openLocalImport();
          break;
        case "studio":
          importStudio();
          break;
        case "profiles":
          profiles();
          break;
        case "play":
          playFrames();
          break;
        case "convert":
          await convert();
          break;
        case "cancel":
          busy?.abort();
          status("Conversion canceled.");
          break;
        case "prev":
        case "next": {
          const ids = included();
          if (ids.length) {
            stop();
            const pos = ids.indexOf(index);
            const target =
              pos >= 0
                ? ids[(pos + (key === "prev" ? -1 : 1) + ids.length) % ids.length]
                : key === "next"
                  ? (ids.find((i) => i > index) ?? ids[0])
                  : (ids.findLast((i) => i < index) ?? ids.at(-1));
            selectFrame(target);
          }
          break;
        }
        case "exclude":
          exclude();
          break;
        case "restore":
          excluded.clear();
          marked.clear();
          dirty();
          drawStrip();
          break;
        case "zoomreset":
          zoom = 1;
          recenter();
          break;
        case "recenter":
          recenter();
          break;
        case "out":
        case "in":
          zoom = clamp(zoom * (key === "in" ? 1.25 : 0.8), 0.25, 12);
          view();
          break;
        case "sample":
          setPicking("source");
          status(
            "Click a pixel in the original preview to sample the background.",
          );
          break;
        case "remove-color":
          setPicking(picking === "output" ? null : "output");
          break;
        case "export":
          await exportMenu();
          break;
        case "showcase":
          await showcase();
          break;
        case "editor":
        case "analyzer":
          if (await convert()) {
            const out = saveAdapter().getFrames(),
              n = name + " · pixel";
            if (key === "analyzer" && studio.sendFramesToAnalyzer) {
              await studio.sendFramesToAnalyzer(
                out,
                n,
                settings.fps,
                settings.loop,
              );
              break;
            }
            await studio.importFrames(out, n);
            if (sourceClip?.file)
              await studio.setSourceClip?.(sourceClip.file, sourceClip.options);
            if (studio.getProjectState && studio.restoreProjectState)
              await studio.restoreProjectState({
                ...studio.getProjectState(),
                fps: settings.fps,
                loop: settings.loop,
              });
            if (key === "analyzer") studio.openAnalyzer?.();
          }
          break;
      }
    } catch (e) {
      showError(e);
    }
  });
  root.addEventListener("change", (e) => {
    const f = e.target,
      key = f.dataset.setting;
    if (applyLiveRange(f)) return;
    if (key) {
      let value =
        f.type === "checkbox"
          ? f.checked
          : typeof pixelDefaults[key] === "number"
            ? Number(f.value)
            : f.value;
      if (f.type === "number" || f.type === "range")
        value = clamp(
          key === "fps" ? Number(value || 0) : Math.round(value || 0),
          Number(f.min),
          Number(f.max),
        );
      if (key === "width" || key === "height") {
        applyResolutionInput(key, value);
        return;
      }
      settings[key] = value;
      if (key === "lock") {
        const changed =
          value &&
          setResolution("target", Math.max(settings.width, settings.height));
        fields();
        if (changed) dirty({ preview: true });
        return;
      }
      fields();
      if (key === "fps" || key === "scale") return;
      if (key === "dither") {
        dirty({ preview: true, preservePalette: true });
        return;
      }
      if (["palette", "gbaEntries", "shared"].includes(key)) {
        cancelLiveWork();
        liveFrame = null;
        dirty({ preview: true });
        paintResult();
        return;
      }
      if (key === "auto") {
        if (!settings.auto && busy?.automatic) {
          busy.abort();
          if (liveFrame) liveMode = true;
          status(
            "Auto convert is off. Convert the selected frames when ready.",
          );
        }
        if (!settings.auto || !ready()) scheduleAuto();
        return;
      }
      dirty();
      return;
    }
    if (f.hasAttribute("data-background")) {
      setBackdrop(f.value);
      q("[data-custom-background]").hidden = f.value !== "Custom";
    }
    if (f.hasAttribute("data-pixelgrid")) {
      gridOn = f.checked;
      q(".tp-split").classList.toggle("tp-gridded", gridOn);
    }
  });
  // Native range inputs fire change differently for mouse, touch and keyboard.
  // Keep converting just the selected frame until a pointer gesture ends.
  root.addEventListener("pointerdown", (e) => {
    if (
      e.isPrimary &&
      e.button === 0 &&
      e.target.matches("[data-resolution], [data-live-range]:enabled")
    ) {
      scrubPointer = e.pointerId;
      clearTimeout(debounce);
      autoDue = false;
    }
  });
  function finishScrub(e) {
    if (e.pointerId !== scrubPointer) return;
    scrubPointer = null;
    if (!ready()) scheduleAuto(0);
  }
  window.addEventListener("pointerup", finishScrub);
  window.addEventListener("pointercancel", finishScrub);
  root.addEventListener("input", (e) => {
    const f = e.target;
    if (applyLiveRange(f)) return;
    if (
      f.matches('[data-setting="width"],[data-setting="height"]') &&
      f.value !== "" &&
      f.validity.valid
    ) {
      applyResolutionInput(f.dataset.setting, f.value);
      return;
    }
    if (f.matches("[data-setting][type=range]")) showRangeValue(f);
    if (f.hasAttribute("data-thumb-size"))
      root.style.setProperty("--tp-thumb", f.value + "px");
    if (f.hasAttribute("data-custom-background"))
      root.style.setProperty("--tp-stagecolor", f.value);
  });
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && picking) {
      stopPicking();
      e.preventDefault();
      return;
    }
    if (
      ["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(e.target.tagName) &&
      !e.target.closest("[data-frame]")
    )
      return;
    if ((e.key === "Delete" || e.key === "Backspace") && marked.size) {
      e.preventDefault();
      exclude();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
      if (cropHistory.length) {
        e.preventDefault();
        undoCrop();
      }
      return;
    }
    if (e.target.closest(".tp-split")) return;
    if (e.code === "Space" && !e.target.closest("button,a")) {
      e.preventDefault();
      playFrames();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const ids = included();
      if (!ids.length) return;
      e.preventDefault();
      stop();
      const dir = e.key === "ArrowLeft" ? -1 : 1;
      const pos = ids.indexOf(index);
      const target =
        pos >= 0
          ? ids[(pos + dir + ids.length) % ids.length]
          : dir > 0
            ? (ids.find((i) => i > index) ?? ids[0])
            : (ids.findLast((i) => i < index) ?? ids.at(-1));
      selectFrame(target);
    }
  });
  const split = q(".tp-split");
  const previewSize = new ResizeObserver(layoutComparison);
  previewSize.observe(stageSource.parentElement);
  previewSize.observe(stageResult.parentElement);
  function labelSwatch(swatch) {
    const hex = swatch.dataset.swatch;
    swatch.disabled = picking === "output" && settings.removedColors.includes(hex);
    swatch.title = (picking === "output" ? "Remove color " : "Copy color ") + hex;
    swatch.setAttribute("aria-label", swatch.title);
  }
  function setPicking(mode) {
    if (mode) stop();
    picking = mode;
    root.classList.toggle("tp-picking", mode === "source");
    root.classList.toggle("tp-picking-result", mode === "output");
    q("[data-pick-hint]").hidden = mode !== "output";
    q(".tp-color-cleanup").hidden = mode !== "output" && !settings.removedColors.length;
    all("[data-swatch]").forEach(labelSwatch);
    updatePickButton();
  }
  function stopPicking() {
    if (picking) setPicking(null);
  }
  function endPan(event) {
    if (!drag || (event && event.pointerId !== drag.id)) return;
    const id = drag.id;
    drag = null;
    split.classList.remove("tp-panning");
    if (split.hasPointerCapture(id)) split.releasePointerCapture(id);
  }
  split.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom = clamp(zoom * (e.deltaY < 0 ? 1.12 : 0.89), 0.25, 12);
      view();
    },
    { passive: false },
  );
  split.addEventListener("pointerdown", (e) => {
    if (
      !frames.length ||
      drag ||
      !e.isPrimary ||
      (e.button !== 0 && e.button !== 1)
    )
      return;
    const stage = picking === "output" ? stageResult : stageSource;
    if (picking && e.button === 0 && stage.parentElement.contains(e.target)) {
      e.preventDefault();
      if (picking === "output" && !canPickResult()) return;
      const image = picking === "output" ? displayedResult() : frames[index];
      const r = stage.getBoundingClientRect(),
        x = Math.floor(((e.clientX - r.left) * image.width) / r.width),
        y = Math.floor(((e.clientY - r.top) * image.height) / r.height);
      const inside =
        x >= 0 && x < image.width && y >= 0 && y < image.height;
      const sample =
        inside && image.getContext("2d").getImageData(x, y, 1, 1).data;
      if (!sample || sample[3] === 0) {
        studio.notify?.(picking === "output"
          ? "Pick a visible pixel in the result."
          : "Pick a visible pixel in the original.");
        return;
      }
      const color = colorString(Array.from(sample.subarray(0, 3)));
      if (picking === "output") {
        changeRemovedColor(color, true);
        return;
      }
      stopPicking();
      settings.key = color;
      settings.background = "color";
      fields();
      dirty();
      return;
    }
    e.preventDefault();
    split.focus({ preventScroll: true });
    split.setPointerCapture(e.pointerId);
    split.classList.add("tp-panning");
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, px: panX, py: panY };
  });
  split.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    panX = drag.px + e.clientX - drag.x;
    panY = drag.py + e.clientY - drag.y;
    view();
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    split.addEventListener(event, endPan);
  }
  split.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !frames.length) return;
    if (e.key === "Home") {
      e.preventDefault();
      recenter();
      return;
    }
    const step = e.shiftKey ? 40 : 12;
    const offset = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[e.key];
    if (!offset) return;
    e.preventDefault();
    panX += offset[0];
    panY += offset[1];
    view();
  });
  root.addEventListener("dragover", (e) => {
    if (Array.from(e.dataTransfer.types).includes("Files")) e.preventDefault();
  });
  root.addEventListener("drop", (e) => {
    if (e.dataTransfer.files.length) {
      e.preventDefault();
      openLocalImport([...e.dataTransfer.files]);
    }
  });
  function captureCompletedConversion() {
    if (!ready()) return null;
    const palettes = [],
      paletteIds = new Map();
    const entries = frames.map((_, i) => {
      const image = output.get(i);
      if (!image) return null;
      const { palette, geometry, filledPixels } = resultDetails.get(image);
      if (!paletteIds.has(palette)) {
        paletteIds.set(palette, palettes.length);
        palettes.push(palette.map((rgb) => [...rgb]));
      }
      return {
        image,
        palette: paletteIds.get(palette),
        geometry: structuredClone(geometry),
        ...(filledPixels !== undefined ? { filledPixels } : {}),
      };
    });
    return { frames: entries, palettes };
  }
  function captureProject() {
    return {
      name,
      originals: [...originals],
      settings: structuredClone(settings),
      completed: captureCompletedConversion(),
      sourceClip: sourceClip
        ? { file: sourceClip.file, options: { ...sourceClip.options } }
        : null,
      crops: cropHistory.map(({ rects, keepSize }) => ({
        rects: rects.map((r) => r && { ...r }),
        keepSize,
      })),
      index,
      marked: [...marked],
      excluded: [...excluded],
      marker,
      preview: !settings.auto && Boolean(liveMode || liveFrame || output.size),
      view: {
        zoom,
        panX,
        panY,
        backdrop: q("[data-background]").value,
        customBackground: q("[data-custom-background]").value,
        grid: gridOn,
        thumbnailSize: q("[data-thumb-size]").valueAsNumber,
      },
    };
  }
  function restoreProject(prepared) {
    const reset = prepared === null;
    if (reset) {
      prepared = prepareTruePixelProject({
        name: studio.getName?.() || "Sprite",
        originals: studio.getFrames?.() || [],
        crops: [],
        settings: {
          fps: clamp(Number(studio.getFPS?.()) || pixelDefaults.fps, 0.1, 120),
          loop: studio.getProjectState?.().loop ?? true,
        },
        sourceClip: studio.getSourceClip?.() || null,
        index: 0,
        marked: [],
        excluded: [],
        marker: null,
      });
    }
    sourceRevision++;
    if (root.closest("[hidden]")) active = false;
    if (toolDialog?.open) toolDialog.close();
    stopPicking();
    endPan();
    scrubPointer = null;
    busy?.abort();
    busy = null;
    cancelLiveWork();
    liveFrame = null;
    preparedSourceCache = {};
    resetOutput();
    settings = structuredClone(prepared.settings);
    originals = [...prepared.originals];
    frames = [...prepared.frames];
    name = prepared.name;
    sourceClip = prepared.sourceClip;
    sourceAspect = prepared.sourceAspect;
    cropHistory = [...prepared.crops];
    index = prepared.index;
    marked = new Set(prepared.marked);
    excluded = new Set(prepared.excluded);
    marker = prepared.marker;
    if (reset && frames.length)
      setResolution("target", Math.max(settings.width, settings.height));
    const v = prepared.view;
    zoom = v.zoom;
    panX = v.panX;
    panY = v.panY;
    gridOn = v.grid;
    q("[data-background]").value = v.backdrop;
    setBackdrop(v.backdrop);
    q("[data-custom-background]").value = v.customBackground;
    q("[data-custom-background]").hidden = v.backdrop !== "Custom";
    root.style.setProperty("--tp-stagecolor", v.customBackground);
    q("[data-pixelgrid]").checked = gridOn;
    q(".tp-split").classList.toggle("tp-gridded", gridOn);
    q("[data-thumb-size]").value = v.thumbnailSize;
    root.style.setProperty("--tp-thumb", v.thumbnailSize + "px");
    if (prepared.completed) {
      clearTimeout(debounce);
      autoDue = false;
      liveMode = false;
      stop();
      ver++;
      installConversion(prepared.completed, included());
    }
    fields();
    drawStrip();
    if (!prepared.completed)
      dirty({ preview: !settings.auto && prepared.preview });
  }
  fields();
  updateButtons();
  if (initialProject) restoreProject(initialProject);
  else if (initialClip) importClip(initialClip);
  else importStudio();
  const api = {
    getName: () => name,
    captureProject,
    restoreProject,
    importStudio,
    importClip,
    onHide() {
      active = false;
      sourceRevision++;
      if (toolDialog?.open) toolDialog.close();
      stopPicking();
      endPan();
      stop();
      clearTimeout(debounce);
      autoDue = false;
      scrubPointer = null;
      cancelLiveWork();
      busy?.abort();
    },
    refresh() {
      active = true;
      if (!ready() && (!busy || busy.signal.aborted)) {
        queueLive();
        scheduleAuto(60);
      }
    },
  };
  root._pixel = api;
  return api;
}
