import {
  importFiles,
  videoSamplingGrid,
  processFrames,
  exportFrames,
  saveProject,
  prepareProject,
  storeProjects,
  getProjectClip,
  loadProject,
  listProjects,
  renameProject,
  deleteProject,
  isVideo,
  newCanvas,
  downloadBlob,
  safeName,
} from "./pipeline.js";
import { escapeHtml as attr, attachBackdropClose } from "./shared/dom.js";
import { backdropNames, paintBackdrop } from "./shared/backdrops.js";

const closeIcon =
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m6 6 12 12m0-12L6 18"/></svg>';
const uploadIcon =
  '<svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/></svg>';
const field = (label, name, input, extra = "") =>
  `<label class="px-field" ${extra}><span>${label}</span>${input}</label>`;
const num = (name, val, min, max, step = 1, placeholder = "") =>
  `<input type="number" name="${name}" min="${min}" max="${max}" step="${step}" value="${attr(val)}" placeholder="${attr(placeholder)}">`;
const select = (name, options, initial) =>
  `<select name="${name}">${options.map(([value, title]) => `<option value="${attr(value)}"${String(initial) === String(value) ? " selected" : ""}>${attr(title)}</option>`).join("")}</select>`;
const box = (name, title, checked = false) =>
  `<label class="px-check"><input type="checkbox" name="${name}"${checked ? " checked" : ""}> ${attr(title)}</label>`;
const fields = (...items) => `<div class="px-fields">${items.join("")}</div>`;
const group = (title, body, open = false) =>
  `<details class="px-group"${open ? " open" : ""}><summary>${title}</summary><div>${body}</div></details>`;
const fpsOf = (studio) =>
  studio.getFPS?.() || studio.getProjectState?.().fps || 12;
const allOf = (studio) => studio.getAllFrames?.() || studio.getFrames();
let dialogId = 0;

function dialog(title, content, primary, options = {}) {
  const d = document.createElement("dialog"),
    id = "px-tool-" + ++dialogId;
  d.className = "px-dialog" + (options.wide ? " px-wide" : "");
  d.setAttribute("aria-labelledby", id);
  d.innerHTML = `<div class="px-heading"><h2 id="${id}">${title}</h2><button type="button" class="px-x" aria-label="Close">${closeIcon}</button></div>
  <form class="px-form" novalidate><div class="px-body">${content}</div><div class="px-status" role="status" aria-live="polite" hidden></div><footer class="px-foot"><button type="button" class="px-button px-cancel">Close</button>${primary ? `<button type="submit" class="px-button px-primary">${primary}</button>` : ""}</footer></form>`;
  document.body.append(d);
  const form = d.querySelector("form"),
    info = d.querySelector(".px-status"),
    body = d.querySelector(".px-body");
  const close = () => d.close();
  const controller = new AbortController(),
    disposers = [];
  let busy = false;
  d.querySelector(".px-x").onclick = close;
  d.querySelector(".px-cancel").onclick = close;
  d.addEventListener(
    "close",
    () => {
      controller.abort();
      disposers.forEach((fn) => fn());
      d.remove();
    },
    { once: true },
  );
  attachBackdropClose(d);
  d.showModal();
  function status(message = "", error = false) {
    if (!d.open) return;
    info.textContent = message;
    info.hidden = !message;
    info.classList.toggle("px-error", error);
  }
  async function run(task) {
    if (busy) return;
    const invalid = [...form.elements].find(
      (el) => !el.closest("[hidden]") && el.willValidate && !el.validity.valid,
    );
    if (invalid) {
      invalid.reportValidity();
      return;
    }
    busy = true;
    d.classList.add("px-busy");
    form.setAttribute("aria-busy", "true");
    const disabled = [];
    for (const control of d.querySelectorAll(
      "input,select,.px-primary,button[data-job]",
    )) {
      if (!control.disabled) {
        disabled.push(control);
        control.disabled = true;
      }
    }
    try {
      await task();
    } catch (error) {
      if (error?.name !== "AbortError")
        status(error?.message || String(error), true);
    } finally {
      busy = false;
      d.classList.remove("px-busy");
      form.setAttribute("aria-busy", "false");
      disabled.forEach((el) => (el.disabled = false));
    }
  }
  const read = (activeOnly = false) =>
    Object.fromEntries(
      [...form.elements]
        .filter((el) => el.name && (!activeOnly || !el.closest("[hidden]")))
        .map((el) => [el.name, el.type === "checkbox" ? el.checked : el.value]),
    );
  const submit = (fn) =>
    (form.onsubmit = (e) => {
      e.preventDefault();
      const v = read(true);
      run(() => fn(v));
    });
  return {
    d,
    form,
    body,
    status,
    run,
    read,
    submit,
    close,
    signal: controller.signal,
    disposers,
    get busy() {
      return busy;
    },
  };
}
function drawPreview(host, frame, options = {}) {
  host.replaceChildren();
  if (!frame) return;
  const { width = frame.width, height = frame.height } = options;
  const ratio = Math.min(1, 480 / Math.max(width, height));
  const preview = newCanvas(
    Math.max(1, Math.round(width * ratio)),
    Math.max(1, Math.round(height * ratio)),
  );
  const context = preview.getContext("2d");
  context.imageSmoothingEnabled = false;
  context.scale(preview.width / width, preview.height / height);
  if (options.backdrop && options.backdrop !== "Transparent")
    paintBackdrop(context, options.backdrop, options);
  context.drawImage(
    frame,
    Math.floor((width - frame.width) / 2),
    Math.floor((height - frame.height) / 2),
  );
  host.append(preview);
}
function sourceName(file) {
  return (file?.name || "Untitled sprite").replace(/\.[a-z\d]+$/i, "");
}
export function openImportDialog(
  studio,
  initialFiles = [],
  initialOptions = {},
) {
  const savedClip = studio.getSourceClip?.();
  const clipOptions = (v, name) =>
    Object.fromEntries(
      [
        "sampling",
        "targetFrames",
        "fps",
        "step",
        "start",
        "end",
        "maxSide",
        "deduplicate",
        "poseTime",
        "name",
      ]
        .map((k) => [k, k === "name" ? name : v[k]])
        .filter(([, v]) => v !== undefined),
    );
  let files = Array.from(initialFiles || []);
  const formContent = `<label class="px-drop">${uploadIcon}<b>Choose files or drop them here</b><span>Images, sprite sheets, GIFs, and video clips</span><input type="file" multiple accept="image/*,video/*,.apng" aria-label="Choose source files"></label><div class="px-filelist"></div>
    <div data-saved-clip hidden class="px-video-info"><span>Current source video</span><button type="button" class="px-button" data-restore-clip>Re-extract source clip</button><button type="button" class="px-button" data-download-clip>Download source video</button></div>
    <div data-multi hidden>${field(
      "Multiple clips",
      "takes",
      select(
        "takes",
        [
          ["separate", "Save separate takes to the library"],
          ["combine", "Combine frames into one sprite"],
        ],
        "separate",
      ),
    )}<p class="px-hint">The preview shows the first video. All clips use these sampling and trim settings. Leave the end blank to use each full clip.</p></div>
    ${field(
      "Image layout",
      "mode",
      select(
        "mode",
        [
          ["frames", "Image sequence or animation"],
          ["sheet", "Sprite sheet grid"],
        ],
        "frames",
      ),
      "data-image",
    )}
    <div data-grid hidden>${fields(field("Columns", "columns", num("columns", 4, 1, 1200)), field("Rows", "rows", num("rows", 1, 1, 1200)), field("Frame count", "frameCount", num("frameCount", "", 1, 1200, 1, "All cells")))}
      ${fields(field("Outer margin (px)", "margin", num("margin", 0, 0, 4096)), field("Cell spacing (px)", "spacing", num("spacing", 0, 0, 4096)))}</div>
    <div data-video hidden><video class="px-source-video" controls playsinline preload="metadata"></video>
      <div class="px-sample-nav" role="group" aria-label="Step through extraction samples" title="Use the left and right arrow keys to step between samples">
        <button type="button" class="px-button" data-sample-step="-1" aria-disabled="true">Previous sample</button>
        <output data-playhead aria-live="off">—</output>
        <button type="button" class="px-button" data-sample-step="1" aria-disabled="true">Next sample</button>
      </div>
      <div class="px-video-info"><span data-clip-meta></span><button class="px-button" type="button" data-mark="start">Set start here</button><button class="px-button" type="button" data-mark="end">Set end here</button><button class="px-button" type="button" data-range>Preview range</button><button class="px-button" type="button" data-job="pose">Save frame as pose</button></div>
      ${field(
        "Sampling method",
        "sampling",
        select(
          "sampling",
          [
            ["rate", "Extract at a frame rate"],
            ["count", "Extract a fixed frame count"],
          ],
          "rate",
        ),
      )}
      <div data-sample-rate>${fields(field("Sample rate (FPS)", "fps", num("fps", fpsOf(studio), 0.1, 120, "any")), field("Keep every Nth frame", "step", num("step", 1, 1, 1000)))}</div>
      <div data-sample-count hidden>${field("Frames across the selected interval", "targetFrames", num("targetFrames", 8, 1, 1200))}</div>
      ${fields(field("Start time (s)", "start", num("start", 0, 0, 86400, "any")), field("End time (s)", "end", num("end", "", 0, 86400, "any", "End of clip")))}${box("deduplicate", "Skip consecutive duplicate samples")}</div>
    ${field(
      "Longest frame side",
      "maxSide",
      select(
        "maxSide",
        [
          [0, "Original size"],
          [128, "128 pixels"],
          [256, "256 pixels"],
          [512, "512 pixels"],
          [1024, "1024 pixels"],
          [2048, "2048 pixels"],
        ],
        0,
      ),
    )}
    ${field("Sprite name", "name", '<input name="name" type="text" maxlength="120" placeholder="Sprite name">', "data-sprite-name")}`;
  const ui = dialog("Import source", formContent, "Import frames");
  const q = (s) => ui.d.querySelector(s),
    name = q("[name=name]"),
    list = q(".px-filelist"),
    drop = q(".px-drop"),
    fileInput = q("[type=file]");
  const update = () => {
    const video = files.some(isVideo),
      image = files.some((f) => !isVideo(f));
    const multi = files.length > 1 && !image;
    q("[data-saved-clip]").hidden = !savedClip?.file || !!files.length;
    q("[data-multi]").hidden = !multi;
    q("[data-sprite-name]").hidden =
      multi && q("[name=takes]").value === "separate";
    q("[data-video]").hidden = !video;
    q("[data-image]").hidden = !image;
    q("[data-grid]").hidden = !image || q("[name=mode]").value !== "sheet";
    list.textContent = files.length
      ? files.length === 1
        ? files[0].name
        : files.length +
          " files · " +
          files
            .slice(0, 3)
            .map((f) => f.name)
            .join(", ") +
          (files.length > 3 ? "…" : "")
      : "";
    list.hidden = !files.length;
    q(".px-primary").disabled = !files.length;
  };
  const player = q(".px-source-video");
  let previewURL,
    playingRange = false;
  const sampleNav = q(".px-sample-nav"),
    previousSample = q('[data-sample-step="-1"]'),
    nextSample = q('[data-sample-step="1"]'),
    playhead = q("[data-playhead]");
  let sampleGrid = null;
  function sampleNeighbors() {
    if (!sampleGrid) return { previous: -1, next: -1, current: -1 };
    const { start, interval, count } = sampleGrid;
    const position = (player.currentTime - start) / interval;
    const nearest = Math.round(position);
    // Browsers can round a seek time to milliseconds. A near-exact match must
    // still step forward instead of redisplaying the same extraction sample.
    const onSample =
      Math.abs(position - nearest) <= Math.min(0.05, 0.001 / interval);
    const index = onSample ? nearest : position;
    const previous = Math.min(count - 1, Math.ceil(index) - 1);
    const next = Math.max(0, Math.floor(index) + 1);
    const current = onSample && nearest >= 0 && nearest < count ? nearest : -1;
    return { previous, next: next < count ? next : -1, current };
  }
  function updatePlayhead() {
    const { previous, next, current } = sampleNeighbors();
    previousSample.setAttribute("aria-disabled", String(previous < 0));
    nextSample.setAttribute("aria-disabled", String(next < 0));
    const label =
      current >= 0
        ? "Sample " + (current + 1) + " of " + sampleGrid.count
        : "Playhead";
    const text = Number.isFinite(player.duration)
      ? label + " · " + player.currentTime.toFixed(3) + " s"
      : "—";
    playhead.setAttribute("aria-live", player.paused ? "polite" : "off");
    if (playhead.textContent !== text) playhead.textContent = text;
  }
  function stepSample(direction) {
    if (!sampleGrid || ui.busy) return;
    const { previous, next } = sampleNeighbors();
    const index = direction < 0 ? previous : next;
    if (index < 0) return;
    playingRange = false;
    player.pause();
    player.currentTime = sampleGrid.timeAt(index);
    updatePlayhead();
  }
  previousSample.onclick = () => stepSample(-1);
  nextSample.onclick = () => stepSample(1);
  sampleNav.onkeydown = (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    stepSample(event.key === "ArrowLeft" ? -1 : 1);
  };
  const clipInfo = () => {
    const duration = player.duration;
    sampleGrid = null;
    if (!Number.isFinite(duration)) {
      q("[data-clip-meta]").textContent = "";
      updatePlayhead();
      return;
    }
    const values = ui.read();
    const timingFields =
      values.sampling === "count" ? ["targetFrames"] : ["step", "fps"];
    const editingNumber = ["start", "end", ...timingFields].some(
      (key) => ui.form.elements.namedItem(key).validity.badInput,
    );
    sampleGrid = editingNumber ? null : videoSamplingGrid(duration, values);
    updatePlayhead();
    q("[data-clip-meta]").textContent =
      duration.toFixed(2) +
      " s · " +
      player.videoWidth +
      " × " +
      player.videoHeight +
      " px · " +
      (sampleGrid?.count || 0) +
      " sampled frames";
  };
  const releaseVideo = () => {
    playingRange = false;
    player.pause();
    player.removeAttribute("src");
    player.load();
    if (previewURL) URL.revokeObjectURL(previewURL);
    previewURL = null;
  };
  ui.disposers.push(releaseVideo);
  player.onloadedmetadata = clipInfo;
  ui.form.addEventListener("input", clipInfo);
  for (const mark of ui.d.querySelectorAll("[data-mark]"))
    mark.onclick = () => {
      q("[name=" + mark.dataset.mark + "]").value = String(
        Number(player.currentTime.toFixed(6)),
      );
      clipInfo();
    };
  q("[data-range]").onclick = async () => {
    if (!sampleGrid) {
      ui.status(
        "Choose an end time after the start and within the clip.",
        true,
      );
      return;
    }
    player.currentTime = sampleGrid.start;
    playingRange = true;
    try {
      await player.play();
      ui.status();
    } catch {
      ui.status("The browser could not play this clip.", true);
    }
  };
  player.onseeked = updatePlayhead;
  player.ontimeupdate = () => {
    updatePlayhead();
    if (playingRange && (!sampleGrid || player.currentTime >= sampleGrid.end)) {
      player.pause();
      playingRange = false;
    }
  };
  const choose = (newFiles, options = {}) => {
    files = Array.from(newFiles);
    name.value = files.length ? sourceName(files[0]) : "";
    releaseVideo();
    const video = files.find(isVideo);
    if (video) {
      previewURL = URL.createObjectURL(video);
      player.src = previewURL;
      player.onloadedmetadata = () => {
        if (Number(options.poseTime) > 0)
          player.currentTime = Number(options.poseTime);
        clipInfo();
      };
    }
    sampleGrid = null;
    updatePlayhead();
    q("[name=maxSide]").value = video ? "512" : "0";
    for (const [key, value] of Object.entries(options)) {
      const input = ui.form.elements.namedItem(key);
      if (!input || input.type === "file") continue;
      if (input.type === "checkbox") input.checked = !!value;
      else input.value = value;
    }
    const fixed = q("[name=sampling]").value === "count";
    q("[data-sample-rate]").hidden = fixed;
    q("[data-sample-count]").hidden = !fixed;
    update();
    ui.status();
  };
  q("[data-restore-clip]").onclick = () =>
    choose([savedClip.file], { ...savedClip.options, name: studio.getName() });
  q("[data-download-clip]").onclick = () =>
    downloadBlob(savedClip.file, savedClip.file.name || "source-video");
  q("[data-job=pose]").onclick = () =>
    ui.run(async () => {
      const file = files.find(isVideo);
      if (!file || player.readyState < 2 || player.seeking)
        throw new Error("Pause the video on a loaded frame first.");
      player.pause();
      const v = ui.read(),
        limit = Number(v.maxSide),
        ratio =
          limit > 0
            ? Math.min(
                1,
                limit / Math.max(player.videoWidth, player.videoHeight),
              )
            : 1;
      const frame = newCanvas(
        Math.max(1, Math.round(player.videoWidth * ratio)),
        Math.max(1, Math.round(player.videoHeight * ratio)),
      );
      frame.getContext("2d").drawImage(player, 0, 0, frame.width, frame.height);
      const poseTime = player.currentTime,
        name = sourceName(file) + " · pose " + poseTime.toFixed(3) + "s";
      await saveProject(
        [frame],
        name,
        { sourceName: file.name, projectName: name, fps: 1, poseTime },
        undefined,
        [frame],
        { file, options: { ...clipOptions(v, name), poseTime } },
      );
      ui.status("Saved " + name + " to the sprite library.");
    });
  fileInput.onchange = () => {
    if (fileInput.files.length) choose(fileInput.files);
  };
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add("over");
  };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove("over");
    if (!ui.busy) choose(e.dataTransfer.files);
  };
  q("[name=mode]").onchange = update;
  q("[name=takes]").onchange = update;
  q("[name=sampling]").onchange = (e) => {
    q("[data-sample-rate]").hidden = e.target.value === "count";
    q("[data-sample-count]").hidden = e.target.value !== "count";
    clipInfo();
  };
  choose(files, initialOptions);
  ui.submit(async (v) => {
    ui.status("Reading source…");
    const split =
      files.length > 1 && files.every(isVideo) && v.takes === "separate";
    const groups = split ? files.map((f) => [f]) : [files];
    const staged = [];
    let first;
    for (const group of groups) {
      const file = group[0],
        name = split ? sourceName(file) : v.name.trim() || sourceName(file);
      let clipFPS;
      const options = clipOptions(v, name);
      let frames;
      try {
        frames = await importFiles(group, {
          ...v,
          signal: ui.signal,
          onClipInfo: (data) => {
            clipFPS ??= data.fps;
          },
          onProgress: (i, n) =>
            ui.status("Reading " + file.name + " · " + i + " of " + n + "…"),
        });
      } catch (error) {
        if (error.name === "AbortError") throw error;
        throw new Error(file.name + " · " + (error.message || error));
      }
      const sourceClip =
        group.length === 1 && isVideo(file) ? { file, options } : null;
      const metadata = {
        projectName: name,
        sourceName: group.length === 1 ? file.name : name,
        motion: "original",
        size: "native",
        columns: Math.ceil(Math.sqrt(frames.length)),
        outW: frames[0].width,
        outH: frames[0].height,
        disabled: [],
        frameIndex: 0,
        loop: true,
      };
      if (clipFPS) metadata.fps = Math.max(0.1, Math.min(120, clipFPS));
      if (!first) first = { frames, name, metadata, sourceClip };
      if (split) {
        ui.status("Saving " + name + "…");
        staged.push(
          await prepareProject(
            frames,
            name,
            metadata,
            undefined,
            frames,
            sourceClip,
          ),
        );
      }
    }
    ui.signal.throwIfAborted();
    if (staged.length) await storeProjects(staged);
    ui.signal.throwIfAborted();
    await studio.importFrames(first.frames, first.name);
    if (first.sourceClip)
      await studio.setSourceClip?.(
        first.sourceClip.file,
        first.sourceClip.options,
      );
    await studio.restoreProjectState?.({
      ...studio.getProjectState?.(),
      ...first.metadata,
    });
    ui.close();
    studio.notify?.(
      split
        ? "Saved " + groups.length + " takes and opened " + first.name
        : "Imported " +
            first.frames.length +
            (first.frames.length === 1 ? " frame" : " frames"),
    );
  });
  return ui.d;
}
export function openProcessingDialog(studio) {
  const originals = allOf(studio);
  if (!originals.length) {
    studio.notify?.("Import a sprite to process its frames.");
    return;
  }
  const metadata = studio.getProjectState?.() || {},
    sourceClip = studio.getSourceClip?.();
  let index = Math.min(
    originals.length - 1,
    Math.max(0, studio.getCurrentIndex?.() ?? metadata.frameIndex ?? 0),
  );
  const content = `<div class="px-compare"><figure><div class="px-preview" data-before></div><figcaption>Source</figcaption></figure><figure><div class="px-preview" data-after></div><figcaption data-result-caption>Preview</figcaption></figure></div>
    <div class="px-preview-tools">${field("Inspect frame", "previewIndex", num("previewIndex", index + 1, 1, originals.length))}<button type="button" class="px-button" data-job="preview">Update preview</button></div>
    ${group(
      "Background & edges",
      field(
        "Background removal",
        "background",
        select(
          "background",
          [
            ["keep", "Keep original transparency"],
            ["auto", "Detect background from borders"],
            ["green", "Green screen"],
            ["blue", "Blue screen"],
            ["color", "Custom chroma key color"],
            ["neural", "AI subject cutout · on this device"],
          ],
          "keep",
        ),
      ) +
        "<div data-key hidden>" +
        fields(
          field(
            "Screen color",
            "keyColor",
            '<input type="color" name="keyColor" value="#00ff00">',
            "data-color",
          ),
          field("Tolerance (%)", "tolerance", num("tolerance", 13, 0, 100)),
          field("Edge softness (%)", "feather", num("feather", 6, 0, 100)),
        ) +
        box("connected", "Only remove colors connected to the border") +
        box("despill", "Reduce color spill", true) +
        "</div>" +
        '<p data-ai class="px-hint" hidden>The bundled U²-Net model finds the foreground on your device. Preview a frame to check the matte.</p>' +
        fields(
          field(
            "Alpha cutoff (0–255)",
            "alphaThreshold",
            num("alphaThreshold", 0, 0, 255),
          ),
          field("Erode edges (px)", "erode", num("erode", 0, 0, 3)),
        ),
      true,
    )}
    ${group(
      "Canvas & alignment",
      field(
        "Alignment",
        "align",
        select(
          "align",
          [
            ["preserve", "Preserve source motion"],
            ["trim", "Trim shared transparent margins"],
            ["center", "Center each silhouette"],
            ["feet", "Align each silhouette at its feet"],
          ],
          "preserve",
        ),
      ) +
        fields(
          field(
            "Width (px)",
            "width",
            num("width", "", 1, 16384, 1, "Automatic"),
          ),
          field(
            "Height (px)",
            "height",
            num("height", "", 1, 16384, 1, "Automatic"),
          ),
          field("Padding (px)", "padding", num("padding", 0, 0, 8191)),
        ) +
        fields(
          field("Content scale (%)", "scale", num("scale", 100, 1, 1000)),
          field("Offset X (px)", "offsetX", num("offsetX", 0, -16384, 16384)),
          field("Offset Y (px)", "offsetY", num("offsetY", 0, -16384, 16384)),
        ) +
        box("flipX", "Flip horizontally") +
        box("flipY", "Flip vertically") +
        box("smooth", "Smooth resized edges"),
    )}
    ${group(
      "Palette",
      field(
        "Colors per frame",
        "paletteSize",
        select(
          "paletteSize",
          [
            [0, "Keep original colors"],
            [4, "4 colors"],
            [8, "8 colors"],
            [16, "16 colors"],
            [32, "32 colors"],
            [64, "64 colors"],
            [128, "128 colors"],
            [256, "256 colors"],
          ],
          0,
        ),
      ),
    )}
    ${field(
      "Apply to",
      "scope",
      select(
        "scope",
        [
          ["all", "All frames"],
          ["current", "Inspected frame only"],
        ],
        "all",
      ),
    )}`;
  const ui = dialog("Process frames", content, "Apply to frames");
  const q = (s) => ui.d.querySelector(s);
  const draw = () => {
    drawPreview(q("[data-before]"), originals[index]);
    drawPreview(q("[data-after]"), originals[index]);
    q("[data-result-caption]").textContent = "Preview";
  };
  q("[name=previewIndex]").onchange = () => {
    index = Math.max(
      0,
      Math.min(
        originals.length - 1,
        Number(q("[name=previewIndex]").value) - 1 || 0,
      ),
    );
    q("[name=previewIndex]").value = index + 1;
    draw();
  };
  q("[name=background]").onchange = (e) => {
    const value = e.target.value;
    q("[data-key]").hidden = !["auto", "color", "green", "blue"].includes(
      value,
    );
    q("[data-color]").hidden = value !== "color";
    q("[data-ai]").hidden = value !== "neural";
  };
  const process = async (frames, v) => {
    const opts = {
      ...v,
      signal: ui.signal,
      onProgress: (i, n) =>
        ui.status("Processing frame " + i + " of " + n + "…"),
    };
    return processFrames(frames, opts);
  };
  ui.form.addEventListener("input", (e) => {
    if (e.target.name !== "previewIndex" && e.target.name !== "scope")
      q("[data-result-caption]").textContent = "Preview · update to refresh";
  });
  q("[data-job=preview]").onclick = () => {
    const v = ui.read();
    ui.run(async () => {
      ui.status(
        v.background === "neural"
          ? "Loading the subject cutout model…"
          : "Updating preview…",
      );
      const [result] = await process([originals[index]], v);
      ui.signal.throwIfAborted();
      drawPreview(q("[data-after]"), result);
      q("[data-result-caption]").textContent =
        "Preview · " + result.width + " × " + result.height;
      ui.status();
    });
  };
  ui.submit(async (v) => {
    ui.status(
      v.background === "neural"
        ? "Loading the subject cutout model…"
        : "Processing frames…",
    );
    let result;
    if (v.scope === "current") {
      result = originals.slice();
      [result[index]] = await process([originals[index]], v);
    } else result = await process(originals, v);
    ui.signal.throwIfAborted();
    const name = studio.getName();
    const width = Math.max(...result.map((f) => f.width)),
      height = Math.max(...result.map((f) => f.height));
    await studio.importFrames(result, name);
    if (sourceClip?.file)
      await studio.setSourceClip?.(sourceClip.file, sourceClip.options);
    await studio.restoreProjectState?.({
      ...metadata,
      motion: "original",
      size: "native",
      outW: width,
      outH: height,
    });
    ui.close();
    studio.notify?.("Applied frame processing");
  });
  draw();
  return ui.d;
}
export function openExportDialog(studio, { format = "png", customColor = "#36304c" } = {}) {
  const frames = studio.getFrames();
  if (!frames.length) {
    studio.notify?.("Enable at least one frame to export.");
    return;
  }
  const metadata = studio.getProjectState?.() || {},
    sourceClip = studio.getSourceClip?.(),
    currentIndex = studio.getCurrentIndex?.() ?? metadata.frameIndex ?? 0,
    currentFrame = allOf(studio)[currentIndex],
    w = Math.max(...frames.map((f) => f.width)),
    h = Math.max(...frames.map((f) => f.height));
  const content = `<div class="px-export-card"><div class="px-preview"></div><div><b data-export-name></b><p>${frames.length} ${frames.length === 1 ? "frame" : "frames"} · ${w} × ${h} px</p></div></div>
    ${field("File name", "name", '<input name="name" type="text" maxlength="120" required>')}
    ${field(
      "Export format",
      "format",
      select(
        "format",
        [
          ["png", "PNG sprite sheet"],
          ["bundle", "PNG sprite sheet + JSON manifest (.zip)"],
          ["json", "JSON atlas manifest"],
          ["zip", "Individual PNG frames (.zip)"],
          ["gif", "Animated GIF"],
          ...(currentFrame ? [["frame", "Current frame (.png)"]] : []),
          ["pack", "Full asset pack (.zip)"],
          ...(sourceClip?.file
            ? [
                ["audio", "Source video audio (.mp3)"],
                ["source", "Original video"],
              ]
            : []),
        ],
        format,
      ),
    )}
    <div data-gif-options hidden>${fields(
      field(
        "GIF backdrop", "gifBackdrop",
        select("gifBackdrop", ["Transparent", ...backdropNames].map((name) => [name, name]), "Transparent"),
      ),
      field(
        "Custom color", "gifBackdropColor",
        '<input type="color" name="gifBackdropColor" value="' + attr(customColor) + '">',
        "data-gif-custom hidden",
      ),
    )}</div>
    <div data-atlas>${fields(field("Columns", "columns", num("columns", Math.min(frames.length, metadata.columns || Math.ceil(Math.sqrt(frames.length))), 1, frames.length)), field("Rows", "rows", num("rows", "", 1, 1200, 1, "Automatic")), field("Cell padding (px)", "padding", num("padding", 0, 0, 512)))}</div>
    ${fields(
      field(
        "Export scale",
        "exportScale",
        select(
          "exportScale",
          [
            [1, "1× · original"],
            [2, "2×"],
            [3, "3×"],
            [4, "4×"],
            [8, "8×"],
          ],
          1,
        ),
        "data-size",
      ),
      field(
        "Timing (FPS)",
        "fps",
        num("fps", fpsOf(studio), 0.1, 120, "any"),
        "data-time",
      ),
    )}
    <div data-loop>${box("loop", "Loop animation", metadata.loop !== false)}</div>
    <p class="px-hint" data-output></p>`;
  const ui = dialog("Export sprite", content, "Download");
  const q = (s) => ui.d.querySelector(s);
  q("[name=name]").value = studio.getName();
  q("[data-export-name]").textContent = studio.getName();
  const dark = document.documentElement.dataset.theme === "dark";
  const update = (event) => {
    const v = ui.read(),
      atlas = ["png", "bundle", "json"].includes(v.format),
      cols = Math.max(1, Number(v.columns)),
      rows = Math.max(Number(v.rows), Math.ceil(frames.length / cols)),
      p = Number(v.padding),
      s = Number(v.exportScale);
    const gif = v.format === "gif";
    q("[data-gif-options]").hidden = !gif;
    q("[data-gif-custom]").hidden = v.gifBackdrop !== "Custom";
    if (!event || ["format", "gifBackdrop", "gifBackdropColor"].includes(event.target.name)) {
      const options = gif
        ? { width: w, height: h, backdrop: v.gifBackdrop, customColor: v.gifBackdropColor, dark }
        : undefined;
      drawPreview(q(".px-preview"), frames[0], options);
    }
    q("[data-atlas]").hidden = !atlas;
    q("[data-time]").hidden = !["gif", "json", "bundle", "pack"].includes(
      v.format,
    );
    q("[data-loop]").hidden = q("[data-time]").hidden;
    q("[data-size]").hidden = ["audio", "source", "pack"].includes(v.format);
    q("[data-output]").hidden = ["audio", "source", "pack"].includes(v.format);
    q("[data-output]").textContent = atlas
      ? "Sheet dimensions · " +
        (w + 2 * p) * cols * s +
        " × " +
        (h + 2 * p) * rows * s +
        " px"
      : "Frame dimensions · " +
        (v.format === "frame" ? currentFrame.width : w) * s +
        " × " +
        (v.format === "frame" ? currentFrame.height : h) * s +
        " px";
    if (v.format === "gif" && Number(v.fps) > 100)
      q("[data-output]").textContent +=
        " · GIF timing uses a maximum of 100 FPS.";
  };
  ui.form.oninput = update;
  ui.submit(async (v) => {
    ui.status("Preparing download…");
    if (v.format === "source") {
      downloadBlob(
        sourceClip.file,
        sourceClip.file.name || safeName(v.name) + ".mp4",
      );
      ui.close();
      return;
    }
    if (v.format === "pack" || v.format === "audio") {
      const { downloadClipAudio, downloadTakePack } = await import(
        "./take-pack.js"
      );
      if (v.format === "audio")
        await downloadClipAudio(sourceClip.file, v.name);
      else
        await downloadTakePack([
          {
            name: v.name,
            frames,
            fps: Number(v.fps) || 12,
            columns: Number(v.columns) || metadata.columns,
            loop: v.loop,
            sourceClip,
          },
        ]);
      ui.signal.throwIfAborted();
      ui.close();
      studio.notify?.("Download ready");
      return;
    }
    const target = v.format === "frame" ? [currentFrame] : frames;
    const result = await exportFrames(target, {
      ...v,
      gifBackdropDark: dark,
      signal: ui.signal,
      onProgress: (i, n) => ui.status("Encoding " + i + " of " + n + "…"),
      download: false,
    });
    ui.signal.throwIfAborted();
    downloadBlob(result.blob, result.filename);
    ui.close();
    studio.notify?.("Downloaded " + result.filename);
  });
  update();
  return ui.d;
}

export function openLibraryDialog(studio) {
  const ui = dialog(
    "Sprite library",
    `<div class="px-save-box">${field("Save Auto Sprite animation as", "saveName", '<input name="saveName" type="text" maxlength="120" autocomplete="off">')}<button class="px-button px-primary" type="button" data-job="save">Save sprite</button></div>
    <div class="px-library-head"><strong data-counter>Saved sprites</strong><label title="Gallery card size">Card size <input aria-label="Gallery card size" type="range" min="135" max="245" value="170"></label></div>
    <div data-batch hidden class="px-batch"><span></span><button class="px-button" type="button" data-job="merge">Open as sequence</button><button class="px-button" type="button" data-job="analyze">Open in Analyzer</button><button class="px-button" type="button" data-job="download">Download sheets</button><button class="px-button" type="button" data-job="pack">Export pack</button></div>
    <div class="px-shelf">Loading saved sprites…</div>`,
    null,
    { wide: true },
  );
  const q = (s) => ui.d.querySelector(s),
    shelf = q(".px-shelf"),
    checked = new Set();
  let urls = [],
    hoverTimer,
    hoverRequest = 0;
  const revoke = () => {
    urls.forEach((url) => URL.revokeObjectURL(url));
    urls = [];
  };
  const stopHover = () => {
    hoverRequest++;
    clearInterval(hoverTimer);
    hoverTimer = undefined;
  };
  ui.disposers.push(revoke, stopHover);
  q("[name=saveName]").value = studio.getName();
  q("[type=range]").oninput = (e) =>
    shelf.style.setProperty("--px-card-size", e.target.value + "px");
  const selection = () => {
    q("[data-batch]").hidden = !checked.size;
    q("[data-batch] span").textContent = checked.size + " selected";
  };
  const restore = async (id) => {
    const source = await loadProject(id);
    ui.signal.throwIfAborted();
    await studio.importFrames(source.frames, source.name);
    if (source.sources.length)
      await studio.restoreSources?.(source.sources, source.metadata?.isFox);
    if (source.sourceClip?.file)
      await studio.setSourceClip?.(
        source.sourceClip.file,
        source.sourceClip.options,
      );
    await studio.restoreProjectState?.({
      ...source.metadata,
      projectName: source.name,
    });
    return source;
  };
  async function refresh() {
    const projects = await listProjects();
    if (!ui.d.open) return;
    stopHover();
    revoke();
    shelf.replaceChildren();
    checked.clear();
    selection();
    q("[data-counter]").textContent = "Saved sprites (" + projects.length + ")";
    if (!projects.length) {
      const empty = document.createElement("p");
      empty.className = "px-library-empty";
      empty.textContent =
        "Your saved sprites will appear here. Save the current sprite to reopen it on this browser.";
      shelf.append(empty);
      return;
    }
    for (const p of projects) {
      const card = document.createElement("article");
      card.className = "px-saved-card";
      card.innerHTML = `<div class="px-card-image"><button type="button" data-job="open" aria-label="Open saved sprite"><img alt=""></button><input type="checkbox" aria-label="Select sprite"></div><strong></strong><small></small>
      <div class="px-card-actions"><select aria-label="Sprite action"><option value="">Actions…</option><option value="open">Open</option><option value="analyze">Open in Analyzer</option><option value="sheet">Download sheet</option><option value="zip">Download frames</option><option value="pack">Export full pack</option>${p.hasClip ? '<option value="extract">Re-extract source clip</option><option value="source">Download original video</option><option value="audio">Extract audio (MP3)</option>' : ""}<option value="rename">Rename</option><option value="delete">Delete</option></select></div><div class="px-card-confirm" hidden></div>`;
      const find = (s) => card.querySelector(s),
        img = find("img"),
        url = URL.createObjectURL(p.thumbnail);
      urls.push(url);
      img.src = url;
      find("strong").textContent = p.name;
      find("small").textContent =
        p.frameCount + " frames · " + new Date(p.date).toLocaleDateString();
      const selectionBox = find("[type=checkbox]");
      selectionBox.setAttribute("aria-label", "Select " + p.name);
      selectionBox.onchange = () => {
        if (selectionBox.checked) checked.add(p.id);
        else checked.delete(p.id);
        selection();
      };
      const openBtn = find("[data-job=open]");
      openBtn.setAttribute("aria-label", "Open " + p.name);
      openBtn.onclick = () =>
        ui.run(async () => {
          await restore(p.id);
          ui.close();
        });
      openBtn.onpointerenter = async (e) => {
        if (
          e.pointerType === "touch" ||
          window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        )
          return;
        stopHover();
        const ticket = hoverRequest;
        if (p.frameCount < 2) return;
        try {
          const src = await loadProject(p.id, { includeSources: false });
          if (ticket !== hoverRequest || !ui.d.open) return;
          openBtn.querySelectorAll("canvas").forEach((c) => c.remove());
          const first = src.frames[0];
          const preview = newCanvas(
            first?.width || img.naturalWidth || 100,
            first?.height || img.naturalHeight || 100,
          );
          openBtn.append(preview);
          img.hidden = true;
          const g = preview.getContext("2d");
          g.imageSmoothingEnabled = false;
          let i = 0;
          const active = src.frames.filter(
            (_, j) => !src.metadata?.disabled?.includes(j),
          );
          if (!active.length) active.push(...src.frames);
          const animate = () => {
            const frame = active[i++ % active.length];
            g.clearRect(0, 0, preview.width, preview.height);
            const scale = Math.min(
              preview.width / frame.width,
              preview.height / frame.height,
            );
            const dw = Math.round(frame.width * scale),
              dh = Math.round(frame.height * scale);
            g.drawImage(
              frame,
              Math.round((preview.width - dw) / 2),
              Math.round((preview.height - dh) / 2),
              dw,
              dh,
            );
          };
          animate();
          hoverTimer = setInterval(
            animate,
            1000 / Math.max(0.1, Math.min(120, src.metadata?.fps || 12)),
          );
        } catch {
          /* A concurrent delete can end a preview. */
        }
      };
      openBtn.onpointerleave = () => {
        stopHover();
        openBtn.querySelectorAll("canvas").forEach((c) => c.remove());
        img.hidden = false;
      };
      const confirm = find(".px-card-confirm"),
        actions = find("select");
      actions.onchange = () => {
        const action = actions.value;
        actions.value = "";
        confirm.hidden = true;
        if (action === "rename" || action === "delete") {
          confirm.hidden = false;
          confirm.replaceChildren();
          if (action === "rename") {
            const input = document.createElement("input");
            input.type = "text";
            input.value = p.name;
            input.maxLength = 120;
            input.setAttribute("aria-label", "New sprite name");
            confirm.append(input);
          } else {
            const warning = document.createElement("span");
            warning.textContent = "Delete this saved sprite?";
            confirm.append(warning);
          }
          const yes = document.createElement("button"),
            no = document.createElement("button");
          yes.type = "button";
          no.type = "button";
          yes.className = no.className = "px-button";
          yes.textContent = action === "rename" ? "Save" : "Delete";
          no.textContent = "Cancel";
          yes.onclick = () =>
            ui.run(async () => {
              if (action === "delete") await deleteProject(p.id);
              else
                await renameProject(p.id, confirm.querySelector("input").value);
              await refresh();
            });
          no.onclick = () => (confirm.hidden = true);
          confirm.append(yes, no);
          return;
        }
        if (action === "open") {
          ui.run(async () => {
            await restore(p.id);
            ui.close();
          });
          return;
        }
        if (action === "analyze" || action === "pack") {
          ui.run(() => openSelected([p.id], action));
          return;
        }
        if (action === "source" || action === "extract" || action === "audio") {
          ui.run(async () => {
            const clip = await getProjectClip(p.id);
            ui.signal.throwIfAborted();
            if (!clip?.file)
              throw new Error("This sprite has no saved source video.");
            if (action === "extract") {
              ui.close();
              openImportDialog(studio, [clip.file], {
                ...clip.options,
                name: p.name,
              });
            } else if (action === "source")
              downloadBlob(clip.file, clip.file.name || "source-video");
            else {
              ui.status("Extracting audio…");
              const { downloadClipAudio } = await import("./take-pack.js");
              await downloadClipAudio(clip.file, p.name);
              ui.status("Downloaded source audio");
            }
          });
          return;
        }
        if (action === "sheet" || action === "zip")
          ui.run(async () => {
            const src = await loadProject(p.id, { includeSources: false }),
              active = src.frames.filter(
                (_, j) => !src.metadata?.disabled?.includes(j),
              );
            ui.signal.throwIfAborted();
            await exportFrames(active, {
              format: action === "sheet" ? "png" : "zip",
              name: src.name,
              ...src.metadata,
            });
          });
      };
      if (!studio.openAnalyzer)
        actions.querySelector("[value=analyze]").remove();
      shelf.append(card);
    }
  }
  q("[data-job=save]").onclick = () =>
    ui.run(async () => {
      const name = q("[name=saveName]").value.trim();
      if (!name) throw new Error("Enter a sprite name.");
      ui.status("Saving frames…");
      await saveProject(
        allOf(studio),
        name,
        { ...studio.getProjectState?.(), projectName: name },
        undefined,
        studio.getSources?.() || [],
        studio.getSourceClip?.(),
      );
      await refresh();
      ui.status("Saved " + name);
    });
  async function openSelected(ids, action) {
    ui.status(
      action === "pack" ? "Preparing asset pack…" : "Loading selected sheets…",
    );
    const clips = [];
    for (const id of ids) {
      const source = await loadProject(id, {
          includeSources: false,
          includeClip: action === "pack",
        }),
        meta = source.metadata || {};
      clips.push({
        name: source.name,
        frames: source.frames.filter((_, i) => !meta.disabled?.includes(i)),
        fps: meta.fps || 12,
        columns: meta.columns,
        loop: meta.loop !== false,
        sourceClip: source.sourceClip,
      });
    }
    ui.signal.throwIfAborted();
    if (action === "pack") {
      const { downloadTakePack } = await import("./take-pack.js");
      await downloadTakePack(clips);
      ui.status("Downloaded asset pack");
      return;
    }
    // The analyzer receives separate sheets, and the open Auto Sprite project is retained.
    await studio.openAnalyzer?.(clips);
    ui.close();
  }
  q("[data-job=analyze]").hidden = !studio.openAnalyzer;
  q("[data-job=analyze]").onclick = () =>
    ui.run(() => openSelected(checked, "analyze"));
  q("[data-job=pack]").onclick = () =>
    ui.run(() => openSelected(checked, "pack"));
  q("[data-job=merge]").onclick = () =>
    ui.run(async () => {
      ui.status("Opening selected sprites…");
      const frames = [],
        names = [];
      for (const id of checked) {
        const src = await loadProject(id, { includeSources: false });
        frames.push(
          ...src.frames.filter((_, i) => !src.metadata?.disabled?.includes(i)),
        );
        names.push(src.name);
      }
      ui.signal.throwIfAborted();
      await studio.importFrames(frames, names.join(" + "));
      ui.close();
    });
  q("[data-job=download]").onclick = () =>
    ui.run(async () => {
      const { zipSync } = await import("./vendor/fflate.js"),
        files = {};
      let i = 0;
      for (const id of checked) {
        const src = await loadProject(id, { includeSources: false }),
          active = src.frames.filter(
            (_, n) => !src.metadata?.disabled?.includes(n),
          );
        const { blob } = await exportFrames(active, {
          format: "png",
          ...src.metadata,
          name: src.name,
          download: false,
        });
        files[
          String(++i).padStart(2, "0") + "-" + safeName(src.name) + ".png"
        ] = new Uint8Array(await blob.arrayBuffer());
      }
      ui.signal.throwIfAborted();
      downloadBlob(
        new Blob([zipSync(files, { level: 0 })], { type: "application/zip" }),
        "sprite-sheets.zip",
      );
      ui.status("Downloaded selected sheets");
    });
  ui.form.onsubmit = (e) => {
    e.preventDefault();
    q("[data-job=save]").click();
  };
  refresh().catch((err) => {
    shelf.textContent = "";
    ui.status(err.message, true);
  });
  return ui.d;
}
