import { canvas } from "./animation.js";
import { icon } from "./icons.js";
export function sizeCanvas(frames, index, onApply, notify) {
  if (!frames.length) return;
  const frame = frames[index],
    w = frame.width,
    h = frame.height;
  const d = document.createElement("dialog");
  d.className = "sf-dialog";
  d.innerHTML =
    '<header><h2>Adjust canvas</h2><button class="icon-button" aria-label="Close">' +
    icon("close") +
    '</button></header><form class="sf-body"><p>Change the space around your sprite. Pixel size and animation timing stay the same.</p><label>Aspect ratio<select name="ratio"><option value="custom">Custom</option><option value="1">Square · 1:1</option><option value=".8">Portrait · 4:5</option><option value=".5625">Portrait · 9:16</option><option value="1.333333">Landscape · 4:3</option><option value="1.777778">Landscape · 16:9</option></select></label><div class="two-fields"><label>Width (px)<input name="w" type="number" min="1" max="8192" required></label><label>Height (px)<input name="h" type="number" min="1" max="8192" required></label></div><div class="two-fields"><label>Anchor<select name="anchor"><option value="bottom">Bottom center</option><option value="center">Center</option><option value="top">Top center</option><option value="left">Center left</option><option value="right">Center right</option></select></label><label>Background<select name="bg"><option value="">Transparent</option><option value="#00ff00">Green screen</option><option value="#0000ff">Blue screen</option><option value="#ff00ff">Magenta screen</option></select></label></div><div class="calibration-preview"><canvas></canvas></div><div class="sf-buttons"><button type="button" class="button" data-cancel>Cancel</button><button class="button primary">Apply to animation</button></div></form>';
  const form = d.querySelector("form"),
    v = form.elements,
    preview = d.querySelector("canvas");
  v.w.value = w;
  v.h.value = h;
  function paint(ctx, f, width, height, scale = 1) {
    const align = v.anchor.value,
      x =
        align === "left"
          ? 0
          : align === "right"
            ? width - f.width
            : Math.round((width - f.width) / 2),
      y =
        align === "bottom"
          ? height - f.height
          : align === "top"
            ? 0
            : Math.round((height - f.height) / 2);
    ctx.imageSmoothingEnabled = false;
    if (v.bg.value) {
      ctx.fillStyle = v.bg.value;
      ctx.fillRect(0, 0, Math.ceil(width * scale), Math.ceil(height * scale));
    }
    ctx.drawImage(
      f,
      Math.round(x * scale),
      Math.round(y * scale),
      Math.round(f.width * scale),
      Math.round(f.height * scale),
    );
  }
  function update() {
    const width = Math.max(1, Number(v.w.value) || w),
      height = Math.max(1, Number(v.h.value) || h),
      scale = Math.min(200 / width, 148 / height, 2);
    preview.width = Math.max(1, Math.round(width * scale));
    preview.height = Math.max(1, Math.round(height * scale));
    paint(preview.getContext("2d"), frame, width, height, scale);
  }
  v.ratio.onchange = () => {
    const ratio = Number(v.ratio.value);
    if (ratio > 0) {
      v.w.value = Math.min(8192, Math.max(w, Math.ceil(h * ratio)));
      v.h.value = Math.min(8192, Math.max(h, Math.ceil(w / ratio)));
    }
    update();
  };
  for (const f of [v.w, v.h])
    f.oninput = () => {
      v.ratio.value = "custom";
      update();
    };
  v.bg.onchange = v.anchor.onchange = update;
  form.onsubmit = (e) => {
    e.preventDefault();
    const width = +v.w.value,
      height = +v.h.value;
    if (width * height * frames.length > 64e6) {
      notify("Use smaller canvas dimensions for this many frames.");
      return;
    }
    const result = frames.map((f) => {
      const output = canvas(width, height);
      paint(output.getContext("2d"), f, width, height);
      return output;
    });
    onApply(result);
    d.close();
  };
  d.querySelector("header button").onclick = d.querySelector(
    "[data-cancel]",
  ).onclick = () => d.close();
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  d.showModal();
  update();
}
