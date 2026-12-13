import { decodeProject, encodeProject } from "./project-file.js";
import { downloadBlob, safeName } from "./pipeline.js";

const invalid = () => Error("This file contains invalid workspace settings.");
const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

function prepareAutoState(record) {
  if (!record) throw invalid();
  const {
    sources,
    frames,
    disabled,
    frameIndex,
    fps,
    sourceClip,
    columns,
    outW,
    outH,
  } = record;
  for (const list of [sources, frames])
    if (
      !Array.isArray(list) ||
      !list.length ||
      !list.every((c) => c instanceof HTMLCanvasElement)
    )
      throw invalid();
  if (
    !Array.isArray(disabled) ||
    !disabled.every((i) => integer(i, 0, frames.length - 1)) ||
    new Set(disabled).size >= frames.length ||
    !integer(frameIndex, 0, frames.length - 1) ||
    !Number.isFinite(fps) ||
    fps < 0.1 ||
    fps > 120 ||
    !integer(columns, 1, 32768) ||
    !integer(outW, 1, 32768) ||
    !integer(outH, 1, 32768) ||
    !["name", "sourceName", "motion", "size"].every(
      (k) => typeof record[k] === "string",
    ) ||
    typeof record.loop !== "boolean" ||
    typeof record.isFox !== "boolean" ||
    (sourceClip != null &&
      (!(sourceClip.file instanceof File) ||
        !sourceClip.options ||
        typeof sourceClip.options !== "object" ||
        Array.isArray(sourceClip.options)))
  )
    throw invalid();
  return {
    frames,
    sources,
    disabled: [...new Set(disabled)],
    frameIndex,
    fps,
    sourceClip: sourceClip || null,
    columns,
    outW,
    outH,
    name: record.name,
    sourceName: record.sourceName,
    motion: record.motion,
    size: record.size,
    loop: record.loop,
    isFox: record.isFox,
  };
}

async function prepareWorkspace(raw) {
  if (
    !raw ||
    !["auto", "analyzer", "pixel"].includes(raw.tool) ||
    typeof raw.name !== "string" ||
    !raw.auto ||
    !Array.isArray(raw.auto.undo) ||
    !Array.isArray(raw.auto.redo) ||
    !Object.hasOwn(raw, "analyzer") ||
    !Object.hasOwn(raw, "pixel")
  )
    throw invalid();
  const auto = {
    current: prepareAutoState(raw.auto.current),
    undo: raw.auto.undo.map(prepareAutoState),
    redo: raw.auto.redo.map(prepareAutoState),
    camera: raw.auto.camera,
  };
  const analyzer =
    raw.analyzer === null
      ? null
      : {
          raw: raw.analyzer,
          prepared: (await import("./analyzer.js")).prepareAnalyzerProject(
            raw.analyzer,
          ),
        };
  const pixel =
    raw.pixel === null
      ? null
      : {
          raw: raw.pixel,
          prepared: (await import("./true-pixel.js")).prepareTruePixelProject(
            raw.pixel,
          ),
        };
  return { name: raw.name, tool: raw.tool, auto, analyzer, pixel };
}

export function openProjectDialog({
  dialog,
  defaultName,
  capture,
  install,
  named,
  notify,
}) {
  if (document.querySelector("dialog[data-project-dialog][open]")) return;
  const d = dialog(
    "Project file",
    "<p>Keep your source media and edits from all three tools in one .spritefoundry file.</p>" +
      '<form><label>Project name<input name="projectName" maxlength="120" required></label>' +
      '<button class="button primary" data-project-save>Download project</button></form>' +
      '<div class="project-open"><button type="button" class="button" data-project-open>Open project…</button>' +
      '<input type="file" accept=".spritefoundry" aria-label="Choose a Sprite Foundry project" hidden>' +
      "<p>Opening a file replaces the workspace in this tab.</p></div>" +
      '<p class="project-progress" role="status" aria-live="polite" hidden></p>',
  );
  d.dataset.projectDialog = "";
  d.setAttribute("aria-label", "Project file");
  const form = d.querySelector("form"),
    nameInput = form.elements.projectName,
    fileInput = d.querySelector('[type="file"]'),
    open = d.querySelector("[data-project-open]"),
    status = d.querySelector('[role="status"]'),
    controller = new AbortController();
  nameInput.value = defaultName;
  d.addEventListener("close", () => controller.abort(), { once: true });
  function show(text) {
    status.hidden = false;
    status.textContent = text;
  }
  let busy = false;
  function setBusy(value) {
    busy = value;
    open.disabled = value;
    form.querySelector("button").disabled = value;
    nameInput.disabled = value;
  }
  async function run(work, retryControl) {
    if (busy) return;
    setBusy(true);
    let failed = false;
    try {
      await work();
    } catch (error) {
      if (d.open && !controller.signal.aborted) {
        failed = true;
        show(error.message || "The project could not be opened or saved.");
      }
    } finally {
      setBusy(false);
      if (
        failed &&
        (document.activeElement === d || !d.contains(document.activeElement))
      )
        retryControl.focus();
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    const name = safeName(nameInput.value.trim() || defaultName);
    run(async () => {
      const blob = await encodeProject(capture(name), {
        signal: controller.signal,
        onProgress: (i, n) => show("Saving media " + i + " of " + n + "…"),
      });
      if (!d.open) return;
      downloadBlob(blob, name + ".spritefoundry");
      named(name);
      d.close();
      notify("Project downloaded.");
    }, form.querySelector("button"));
  };
  open.onclick = () => fileInput.click();
  fileInput.onchange = () => {
    const file = fileInput.files[0];
    fileInput.value = "";
    if (!file) return;
    run(async () => {
      show("Checking project…");
      const raw = await decodeProject(file, {
        signal: controller.signal,
        onProgress: (i, n) => show("Opening media " + i + " of " + n + "…"),
      });
      const prepared = await prepareWorkspace(raw);
      if (!d.open) return;
      // Validation and media decoding finish before touching the current workspace.
      const previous = capture(defaultName);
      try {
        await install(prepared);
      } catch (error) {
        await install(await prepareWorkspace(previous));
        throw error;
      }
      d.close();
      notify("Opened " + prepared.name + ".");
    }, open);
  };
}
