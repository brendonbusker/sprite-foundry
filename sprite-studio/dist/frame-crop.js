import { newCanvas, alphaBounds } from "./pipeline.js";
import { clamp, attachBackdropClose } from "./shared/dom.js";
const fullRect = ({ width, height }) => ({ x: 0, y: 0, width, height });
const keys = ["x", "y", "width", "height"];
const handles = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

// Map edges independently so adjacent selections stay aligned across sizes.
export function mapCropRect(rect, reference, target) {
  const sx = target.width / reference.width;
  const sy = target.height / reference.height;
  const x = clamp(Math.round(rect.x * sx), 0, target.width - 1);
  const y = clamp(Math.round(rect.y * sy), 0, target.height - 1);
  const right = clamp(
    Math.round((rect.x + rect.width) * sx),
    x + 1,
    target.width,
  );
  const bottom = clamp(
    Math.round((rect.y + rect.height) * sy),
    y + 1,
    target.height,
  );
  return { x, y, width: right - x, height: bottom - y };
}

export function cropFrame(frame, rect, keepSize = false) {
  const { x, y, width, height } = mapCropRect(rect, frame, frame);
  if (width === frame.width && height === frame.height) return frame;
  const result = newCanvas(
    keepSize ? frame.width : width,
    keepSize ? frame.height : height,
  );
  const g = result.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.drawImage(
    frame,
    x,
    y,
    width,
    height,
    keepSize ? x : 0,
    keepSize ? y : 0,
    width,
    height,
  );
  return result;
}

export function openFrameCrop({ frames, index = 0, onApply }) {
  if (!frames?.length) throw Error("Import a frame to crop.");
  const sources = [...frames];
  index = clamp(Math.trunc(index) || 0, 0, sources.length - 1);
  const frame = sources[index];
  const mixed = sources.some(
    (f) => f.width !== frame.width || f.height !== frame.height,
  );
  const d = document.createElement("dialog");
  d.className = "px-dialog fc-dialog";
  d.setAttribute("aria-label", "Crop frames");
  d.innerHTML = `<header class="px-heading"><div><h2>Crop frames</h2><span class="fc-meta">Frame ${index + 1} of ${sources.length} · ${frame.width} × ${frame.height} px</span></div><button type="button" class="px-x" data-crop-cancel aria-label="Close"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m6 6 12 12m0-12L6 18"/></svg></button></header>
    <form class="px-form" novalidate><div class="px-body">
      <div class="fc-stage"><div class="fc-image checkers" tabindex="0" role="group" aria-label="Crop selection. Use the arrow keys to move by one pixel, or hold Shift to move by ten.">
        <canvas aria-label="Source frame"></canvas><div class="fc-mask"><span></span></div>
        <div class="fc-selection">${handles.map((h) => `<i aria-hidden="true" data-handle="${h}"></i>`).join("")}</div>
      </div></div>
      <div class="fc-tools"><p>Drag to select. Drag inside to move or use the handles to resize.</p><div class="fc-tool-btns"><button type="button" class="px-button" data-crop-fit title="Snap crop box to visible sprite pixels">Fit to sprite</button><button type="button" class="px-button" data-crop-reset>Reset</button></div></div>
      <div class="fc-fields">${keys.map((k, i) => `<label class="px-field"><span>${["X", "Y", "Width", "Height"][i]}</span><input name="${k}" type="number" step="1" inputmode="numeric" aria-label="Crop ${k} in pixels"></label>`).join("")}</div>
      <label class="px-field"><span>Apply to</span><select name="scope"><option value="current">Current frame (${index + 1} of ${sources.length})</option><option value="all">Whole clip (${sources.length} ${sources.length === 1 ? "frame" : "frames"})</option></select></label>
      <p class="fc-note" data-mixed hidden>Frames with different sizes use the same relative crop area.</p>
      <label class="px-check"><input type="checkbox" name="keepSize"> Keep frame size</label>
      <p class="fc-note">Clear outside the crop and keep the sprite in place when checked.</p>
      <p class="px-status px-error" role="alert" hidden></p>
    </div><footer class="px-foot"><button class="px-button" type="button" data-crop-cancel>Cancel</button><button class="px-button px-primary" type="submit">Apply crop</button></footer></form>`;
  const q = (s) => d.querySelector(s);
  const form = q("form"),
    fields = form.elements;
  const stage = q(".fc-stage"),
    image = q(".fc-image"),
    canvas = q("canvas");
  canvas.width = frame.width;
  canvas.height = frame.height;
  canvas.getContext("2d").drawImage(frame, 0, 0);
  let rect = fullRect(frame),
    drag = null,
    busy = false;
  function render(editing) {
    image.style.setProperty("--fc-x", (rect.x / frame.width) * 100 + "%");
    image.style.setProperty("--fc-y", (rect.y / frame.height) * 100 + "%");
    image.style.setProperty("--fc-w", (rect.width / frame.width) * 100 + "%");
    image.style.setProperty("--fc-h", (rect.height / frame.height) * 100 + "%");
    image.classList.toggle(
      "fc-full",
      rect.width === frame.width && rect.height === frame.height,
    );
    for (const k of keys) {
      const input = fields[k];
      input.min = k === "x" || k === "y" ? 0 : 1;
      input.max = {
        x: frame.width - 1,
        y: frame.height - 1,
        width: frame.width - rect.x,
        height: frame.height - rect.y,
      }[k];
      if (input !== editing) input.value = rect[k];
    }
  }
  function setField(input, final) {
    const k = input.name;
    if (!keys.includes(k)) return;
    if (input.value !== "" && Number.isFinite(input.valueAsNumber)) {
      rect[k] = clamp(Math.round(input.valueAsNumber), +input.min, +input.max);
      rect.width = Math.min(rect.width, frame.width - rect.x);
      rect.height = Math.min(rect.height, frame.height - rect.y);
    }
    render(final ? null : input);
  }
  form.addEventListener("input", (e) => setField(e.target, false));
  form.addEventListener("change", (e) => {
    setField(e.target, true);
    q("[data-mixed]").hidden = !mixed || fields.scope.value !== "all";
  });
  form.addEventListener("focusout", (e) => {
    if (keys.includes(e.target.name)) setField(e.target, true);
  });
  q("[data-crop-fit]").onclick = () => {
    const b = alphaBounds(frame);
    if (b) {
      rect = { x: b.x, y: b.y, width: b.w, height: b.h };
      render();
    }
  };
  q("[data-crop-reset]").onclick = () => {
    rect = fullRect(frame);
    render();
  };
  d.querySelectorAll("[data-crop-cancel]").forEach(
    (b) => (b.onclick = () => !busy && d.close()),
  );
  attachBackdropClose(d, () => !busy);
  const fit = () => {
    const scale = Math.min(
      (stage.clientWidth - 28) / frame.width,
      (stage.clientHeight - 28) / frame.height,
    );
    image.style.width = Math.max(1, frame.width * scale) + "px";
    image.style.height = Math.max(1, frame.height * scale) + "px";
  };
  const observer = new ResizeObserver(fit);
  // Pointer positions refer to pixel edges; x == width is a valid right edge.
  function point(e) {
    const box = image.getBoundingClientRect();
    return {
      x: clamp(
        Math.round(((e.clientX - box.left) / box.width) * frame.width),
        0,
        frame.width,
      ),
      y: clamp(
        Math.round(((e.clientY - box.top) / box.height) * frame.height),
        0,
        frame.height,
      ),
    };
  }
  function move(start, dx, dy) {
    rect = {
      ...start,
      x: clamp(start.x + dx, 0, frame.width - start.width),
      y: clamp(start.y + dy, 0, frame.height - start.height),
    };
  }
  image.addEventListener("pointerdown", (e) => {
    if (busy || drag || !e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    image.focus({ preventScroll: true });
    const p = point(e);
    const handle = e.target.dataset.handle;
    const interior =
      e.target.closest(".fc-selection") && !image.classList.contains("fc-full");
    const mode = handle || (interior && !e.shiftKey ? "move" : "draw");
    drag = { id: e.pointerId, start: { ...rect }, p, mode };
    image.setPointerCapture(e.pointerId);
  });
  image.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { start, p, mode } = drag,
      pos = point(e);
    if (mode === "move") move(start, pos.x - p.x, pos.y - p.y);
    else if (mode === "draw") {
      if (pos.x === p.x && pos.y === p.y) return;
      const x = Math.min(frame.width - 1, p.x, pos.x),
        y = Math.min(frame.height - 1, p.y, pos.y);
      rect = {
        x,
        y,
        width: Math.max(1, Math.max(p.x, pos.x) - x),
        height: Math.max(1, Math.max(p.y, pos.y) - y),
      };
    } else {
      let x = start.x,
        y = start.y,
        right = x + start.width,
        bottom = y + start.height;
      const dx = pos.x - p.x,
        dy = pos.y - p.y;
      if (mode.includes("w")) x = clamp(x + dx, 0, right - 1);
      if (mode.includes("e")) right = clamp(right + dx, x + 1, frame.width);
      if (mode.includes("n")) y = clamp(y + dy, 0, bottom - 1);
      if (mode.includes("s")) bottom = clamp(bottom + dy, y + 1, frame.height);
      rect = { x, y, width: right - x, height: bottom - y };
    }
    render();
  });
  const release = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    if (image.hasPointerCapture(e.pointerId))
      image.releasePointerCapture(e.pointerId);
  };
  for (const type of ["pointercancel", "pointerup", "lostpointercapture"])
    image.addEventListener(type, release);
  image.addEventListener("keydown", (e) => {
    const delta = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
    if (!delta || busy) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    move(rect, delta[0] * step, delta[1] * step);
    render();
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const scope = fields.scope.value,
      keepSize = fields.keepSize.checked;
    busy = true;
    form.inert = true;
    form.setAttribute("aria-busy", "true");
    const error = q("[role=alert]");
    error.hidden = true;
    try {
      const updatedFrames = [...sources],
        rects = Array(sources.length).fill(null);
      for (let i = 0; i < sources.length; i++) {
        if (scope === "current" && i !== index) continue;
        rects[i] = mapCropRect(rect, frame, sources[i]);
        updatedFrames[i] = cropFrame(sources[i], rects[i], keepSize);
        if (scope === "all" && (i + 1) % 16 === 0) {
          await new Promise((done) => setTimeout(done, 0));
          if (!d.open) return;
        }
      }
      await onApply({
        scope,
        index,
        rect: { ...rect },
        frames: updatedFrames,
        rects,
        keepSize,
      });
      d.close();
    } catch (err) {
      error.textContent = err?.message || "Could not apply the crop.";
      error.hidden = false;
    } finally {
      busy = false;
      form.inert = false;
      form.removeAttribute("aria-busy");
    }
  };
  d.addEventListener("cancel", (e) => {
    if (busy) e.preventDefault();
  });
  d.addEventListener(
    "close",
    () => {
      observer.disconnect();
      d.remove();
    },
    { once: true },
  );
  document.body.append(d);
  d.showModal();
  fit();
  observer.observe(stage);
  render();
  return d;
}
