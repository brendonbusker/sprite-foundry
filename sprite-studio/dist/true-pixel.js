import { icon } from "./icons.js";
import { newCanvas, exportFrames, downloadBlob, safeName } from "./pipeline.js";
import { openImportDialog, openExportDialog } from "./processing-ui.js";
import { presets, pixelDefaults, convertPixels } from "./true-pixel-engine.js";

const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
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
const range = (k, title, min, max) =>
  label(
    title + ' <output data-read="' + k + '"></output>',
    '<input type="range" min="' +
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
const backgrounds = [
  "Checker",
  "Dark",
  "Black",
  "Gray",
  "White",
  "Magenta",
  "Green",
  "Daytime",
  "Night sky",
  "Ocean",
  "Dungeon",
  "Custom",
];
const colorString = (rgb) =>
  "#" + rgb.map((n) => n.toString(16).padStart(2, "0")).join("");
function getProfiles() {
  try {
    return JSON.parse(localStorage.getItem("sf.truepixel.profiles") || "{}");
  } catch {
    return {};
  }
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
      pair(
        num("width", "Width (px)", 1, 512),
        num("height", "Height (px)", 1, 512),
      ) +
        box("lock", "Lock source aspect ratio") +
        '<div class="tp-chips">' +
        [16, 32, 48, 64, 96, 128, 256]
          .map((n) => btn("preset-" + n, n))
          .join("") +
        "</div>" +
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
        ),
      true,
    ) +
    disclosure(
      "Color & dithering",
      sel("palette", "Palette", ["Auto extract", ...Object.keys(presets)]) +
        num("colors", "Maximum auto colors", 2, 256) +
        box("shared", "Use one palette across all frames") +
        sel("dither", "Dithering", [
          ["none", "None"],
          ["ordered", "Ordered (Bayer)"],
          ["floyd", "Floyd–Steinberg"],
        ]) +
        range("intensity", "Dither intensity", 0, 100) +
        '<div class="tp-swatches" data-swatches aria-label="Result palette"></div>',
      true,
    ) +
    disclosure(
      "Detail & edges",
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
export function mountTruePixel(root, studio) {
  if (root._pixel) return root._pixel;
  root.classList.add("tp-root");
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
    btn("profiles", "Profiles", "settings") +
    btn("studio", "Use editor frames", "layers") +
    '</div></div><div class="tp-split">' +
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
    '</div><div class="tp-playbar"><div class="tp-row">' +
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
    opts(backgrounds) +
    '</select></label><input data-custom-background type="color" value="#36304c" aria-label="Custom preview background" hidden><label class="tp-check"><input data-pixelgrid type="checkbox">Grid</label><button class="tp-btn" type="button" data-do="out" aria-label="Zoom out">' +
    icon("minus", 13) +
    '</button><button class="tp-btn" type="button" data-do="zoomreset">100%</button><button class="tp-btn" type="button" data-do="in" aria-label="Zoom in">' +
    icon("plus", 13) +
    "</button></div></section>" +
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
  let settings = { ...pixelDefaults },
    frames = [],
    name = "Sprite",
    sourceClip = null,
    index = 0,
    marked = new Set(),
    excluded = new Set(),
    marker = null,
    output = new Map(),
    resultPalette = [],
    sourceAspect = 1;
  let busy = null,
    ver = 0,
    outputVersion = -1,
    debounce = 0,
    played = 0,
    play = false,
    zoom = 1,
    panX = 0,
    panY = 0,
    drag = null,
    picking = false,
    gridOn = false,
    loader = false,
    active = true;
  const profileStorage = "sf.truepixel.profiles";
  const thumbnails = q(".tp-strip"),
    stageSource = q('[data-cell="source"] canvas'),
    stageResult = q('[data-cell="output"] canvas');
  const included = () =>
    frames.map((_, i) => i).filter((i) => !excluded.has(i));
  const status = (msg) => {
    q("[data-status]").textContent = msg;
  };
  const note = (msg) => {
    status(msg);
    studio.notify?.(msg);
  };
  function fields() {
    all("[data-setting]").forEach((f) => {
      const k = f.dataset.setting;
      if (f.type === "checkbox") f.checked = settings[k];
      else f.value = settings[k];
    });
    all("[data-read]").forEach((o) => {
      const k = o.dataset.read;
      o.value =
        settings[k] +
        ([
          "tolerance",
          "stability",
          "edgeStrength",
          "intensity",
          "outlineThreshold",
          "outlineOpacity",
        ].includes(k)
          ? "%"
          : "");
    });
    for (const [k, disabled] of Object.entries({
      alphaCutoff: !settings.hardAlpha,
      intensity: settings.dither === "none",
      colors: settings.palette !== "Auto extract",
      shared: settings.palette !== "Auto extract",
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
    for (const a of ["showcase", "editor", "analyzer", "export"])
      button(a).disabled = !any || !!busy;
    for (const a of ["prev", "next", "play"]) button(a).disabled = !has || !any;
    q("[data-count]").textContent =
      included().length + " / " + frames.length + " frames";
  }
  function resetOutput() {
    output.clear();
    resultPalette = [];
    q("[data-swatches]").replaceChildren();
    outputVersion = -1;
  }
  function dirty() {
    clearTimeout(debounce);
    busy?.abort();
    ver++;
    resetOutput();
    stop();
    paintPreview();
    updateButtons();
    status(
      frames.length
        ? "Settings changed. Convert the selected frames."
        : "Choose a source.",
    );
    if (settings.auto && active && frames.length)
      debounce = setTimeout(() => convert().catch(showError), 280);
  }
  function showError(e) {
    if (e.name !== "AbortError")
      note(e.message || "The conversion could not finish.");
  }
  async function convert() {
    clearTimeout(debounce);
    if (ready()) return true;
    const chosen = included();
    if (!chosen.length) throw Error("Restore or import at least one frame.");
    const revision = ver;
    if (busy?.revision === revision) return busy.promise;
    busy?.abort();
    const controller = new AbortController();
    controller.revision = revision;
    busy = controller;
    stop();
    updateButtons();
    controller.promise = (async () => {
      try {
        const result = await convertPixels(
          chosen.map((i) => frames[i]),
          settings,
          {
            signal: controller.signal,
            onProgress: (stage, i, n) =>
              status(stage + " " + i + " of " + n + " frames…"),
          },
        );
        if (controller.signal.aborted || ver !== revision) return false;
        output = new Map(chosen.map((i, j) => [i, result.frames[j]]));
        resultPalette = result.palette;
        outputVersion = revision;
        q("[data-swatches]").replaceChildren(
          ...resultPalette.map((v) => {
            const sw = document.createElement("span"),
              hex = colorString(v);
            sw.style.background = hex;
            sw.title = hex;
            return sw;
          }),
        );
        status(
          chosen.length +
            " converted " +
            (chosen.length === 1 ? "frame" : "frames") +
            " · " +
            resultPalette.length +
            " palette colors",
        );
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
    if (!src) {
      canvas.width = 1;
      canvas.height = 1;
      dim.textContent =
        key === "output" && frames.length ? "Awaiting conversion" : "";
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
    canvas.style.setProperty("--tp-ratio", src.width / src.height);
  }
  function view() {
    for (const cv of [stageSource, stageResult])
      cv.style.transform =
        "translate(" + panX + "px," + panY + "px) scale(" + zoom + ")";
    button("zoomreset").textContent = Math.round(zoom * 100) + "%";
  }
  function paintPreview() {
    draw(stageSource, frames[index], "source");
    draw(stageResult, output.get(index), "output");
    view();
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
        b.setAttribute("aria-label", "Frame " + (n + 1));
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
        txt.textContent = String(n + 1).padStart(2, "0");
        b.append(c, txt);
        return b;
      }),
    );
    paintPreview();
    updateButtons();
  }
  function selectFrame(i) {
    index = clamp(i, 0, frames.length - 1);
    paintPreview();
  }
  function source(fs, title, fps, loop = true, clip = null) {
    if (!fs?.length) return;
    busy?.abort();
    stop();
    frames = [...fs];
    name = title || "Sprite";
    sourceClip = clip;
    settings.loop = loop;
    index = 0;
    marked.clear();
    excluded.clear();
    marker = null;
    sourceAspect = frames[0].width / frames[0].height;
    if (settings.lock) {
      settings.width = Math.min(
        64,
        Math.max(1, Math.round(64 * Math.min(1, sourceAspect))),
      );
      settings.height = clamp(
        Math.round(settings.width / sourceAspect),
        1,
        512,
      );
    }
    settings.fps = clamp(Number(fps) || 12, 0.1, 120);
    fields();
    drawStrip();
    dirty();
  }
  const localImport = {
    getFPS: () => 30,
    getProjectState: () => ({ fps: settings.fps, loop: settings.loop }),
    getSourceClip: () => sourceClip,
    setSourceClip: (file, options = {}) => {
      sourceClip = file ? { file, options } : null;
    },
    restoreProjectState: (v) => {
      settings.fps = clamp(Number(v.fps) || 30, 0.1, 120);
      settings.loop = v.loop ?? settings.loop;
      fields();
    },
    importFrames: (fs, n) => source(fs, n, 30),
    notify: (m) => studio.notify?.(m),
  };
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
      getCurrentIndex: () => Math.max(0, included().indexOf(index)),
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
      if (!profiles[saved.value]) return;
      settings = { ...pixelDefaults, ...profiles[saved.value] };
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
        [n]: { ...settings },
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
      f = output.get(index) || framesOut[0],
      scale = settings.scale;
    host.innerHTML =
      '<p class="tp-meta">' +
      f.width +
      " × " +
      f.height +
      " px · " +
      framesOut.length +
      ' frames</p><div class="tp-exportgrid">' +
      btn("raw", "Current PNG · 1×", "image") +
      btn("scaled", "Current PNG · " + scale + "×", "expand") +
      btn("sheet", "Sprite sheet PNG", "grid") +
      btn("zip", "Individual PNGs (ZIP)", "library") +
      btn("extra", "More export options", "settings") +
      "</div>";
    host.onclick = async (e) => {
      const a = e.target.closest("[data-do]")?.dataset.do;
      if (!a) return;
      try {
        if (a === "extra") {
          d.close();
          openExportDialog(saveAdapter());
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
    if (!(await convert())) return;
    const { d, host } = modal("Pixel art showcase");
    const sourceFrame = frames[index],
      final = output.get(index) || output.values().next().value;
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
        const size = +key.slice(7);
        settings.width = size;
        settings.height = settings.lock
          ? clamp(Math.round(size / sourceAspect), 1, 512)
          : size;
        fields();
        dirty();
        return;
      }
      switch (key) {
        case "import":
          openImportDialog(localImport);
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
            selectFrame(
              ids[
                (ids.indexOf(index) + (key === "prev" ? -1 : 1) + ids.length) %
                  ids.length
              ],
            );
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
          panX = panY = 0;
          view();
          break;
        case "out":
        case "in":
          zoom = clamp(zoom * (key === "in" ? 1.25 : 0.8), 0.25, 12);
          view();
          break;
        case "sample":
          picking = true;
          root.classList.add("tp-picking");
          status(
            "Click a pixel in the original preview to sample the background.",
          );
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
      settings[key] = value;
      if (key === "lock" && value)
        settings.height = clamp(
          Math.round(settings.width / sourceAspect),
          1,
          512,
        );
      if (settings.lock && key === "width")
        settings.height = clamp(Math.round(value / sourceAspect), 1, 512);
      if (settings.lock && key === "height")
        settings.width = clamp(Math.round(value * sourceAspect), 1, 512);
      fields();
      if (key === "fps" || key === "scale") return;
      if (key === "auto") {
        if (settings.auto && !ready()) dirty();
        return;
      }
      dirty();
      return;
    }
    if (f.hasAttribute("data-background")) {
      all(".tp-stage").forEach((a) => (a.dataset.theme = f.value));
      q("[data-custom-background]").hidden = f.value !== "Custom";
    }
    if (f.hasAttribute("data-pixelgrid")) {
      gridOn = f.checked;
      q(".tp-split").classList.toggle("tp-gridded", gridOn);
    }
  });
  root.addEventListener("input", (e) => {
    const f = e.target;
    if (f.matches("[data-setting][type=range]"))
      q('[data-read="' + f.dataset.setting + '"]').value = f.value;
    if (f.hasAttribute("data-thumb-size"))
      root.style.setProperty("--tp-thumb", f.value + "px");
    if (f.hasAttribute("data-custom-background"))
      root.style.setProperty("--tp-stagecolor", f.value);
  });
  root.addEventListener("keydown", (e) => {
    if (
      ["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(e.target.tagName) &&
      !e.target.closest("[data-frame]")
    )
      return;
    if ((e.key === "Delete" || e.key === "Backspace") && marked.size) {
      e.preventDefault();
      exclude();
    }
  });
  const split = q(".tp-split");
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
    if (picking && e.target === stageSource && frames[index]) {
      const r = stageSource.getBoundingClientRect(),
        x = clamp(
          Math.floor(((e.clientX - r.left) * stageSource.width) / r.width),
          0,
          stageSource.width - 1,
        ),
        y = clamp(
          Math.floor(((e.clientY - r.top) * stageSource.height) / r.height),
          0,
          stageSource.height - 1,
        );
      settings.key = colorString(
        Array.from(
          stageSource
            .getContext("2d")
            .getImageData(x, y, 1, 1)
            .data.slice(0, 3),
        ),
      );
      settings.background = "color";
      picking = false;
      root.classList.remove("tp-picking");
      fields();
      dirty();
      return;
    }
    if (e.button === 1 || e.altKey) {
      e.preventDefault();
      split.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, px: panX, py: panY };
    }
  });
  split.addEventListener("pointermove", (e) => {
    if (drag) {
      panX = drag.px + e.clientX - drag.x;
      panY = drag.py + e.clientY - drag.y;
      view();
    }
  });
  split.addEventListener("lostpointercapture", () => {
    drag = null;
  });
  root.addEventListener("dragover", (e) => {
    if (Array.from(e.dataTransfer.types).includes("Files")) e.preventDefault();
  });
  root.addEventListener("drop", (e) => {
    if (e.dataTransfer.files.length) {
      e.preventDefault();
      openImportDialog(localImport, [...e.dataTransfer.files]);
    }
  });
  fields();
  updateButtons();
  importStudio();
  const api = {
    importStudio,
    onHide() {
      active = false;
      stop();
      clearTimeout(debounce);
      busy?.abort();
    },
    refresh() {
      active = true;
      if (!ready() && !busy && settings.auto && frames.length) {
        clearTimeout(debounce);
        debounce = setTimeout(() => convert().catch(showError), 60);
      }
    },
  };
  root._pixel = api;
  return api;
}
