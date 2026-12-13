import {
  alphaBounds,
  canvasBlob,
  downloadBlob,
  newCanvas,
  safeName,
} from "./pipeline.js";
import { icon } from "./icons.js";
export function inspectFrames(frames, activeIndex, name, applyIndex) {
  const dialog = document.createElement("dialog");
  dialog.className = "sf-dialog inspect-dialog";
  dialog.innerHTML =
    '<header><h2>Inspect frames</h2><button class="icon-button" aria-label="Close">' +
    icon("close") +
    '</button></header><div class="sf-body"><p>Choose a frame to edit it. Edge markers indicate where visible pixels touch the canvas boundary.</p><div class="inspect-gallery"></div><div class="sf-buttons"><button class="button" data-contact>Download contact sheet</button></div></div>';
  const columns = Math.min(10, Math.ceil(Math.sqrt(frames.length))),
    cellW = 94,
    cellH = 94;
  const sheet = newCanvas(
      columns * cellW,
      Math.ceil(frames.length / columns) * cellH,
    ),
    g = sheet.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.fillStyle = "#2a2432";
  g.fillRect(0, 0, sheet.width, sheet.height);
  const grid = dialog.querySelector(".inspect-gallery");
  frames.forEach((f, i) => {
    const b = alphaBounds(f),
      edges = [];
    if (b) {
      if (b.x === 0) edges.push("left");
      if (b.y === 0) edges.push("top");
      if (b.x + b.w === f.width) edges.push("right");
      if (b.y + b.h === f.height) edges.push("bottom");
    }
    const flags = b
      ? edges.length
        ? "Edge · " + edges.join(", ")
        : "Clear margins"
      : "Blank frame";
    const thumb = newCanvas(84, 62),
      c = thumb.getContext("2d");
    c.imageSmoothingEnabled = false;
    const s = Math.min(84 / f.width, 62 / f.height);
    c.drawImage(
      f,
      (84 - s * f.width) / 2,
      (62 - s * f.height) / 2,
      s * f.width,
      s * f.height,
    );
    const x = (i % columns) * cellW,
      y = Math.floor(i / columns) * cellH;
    g.drawImage(thumb, x + 5, y + 4);
    g.fillStyle = "#eadff6";
    g.font = "12px monospace";
    g.fillText(String(i + 1).padStart(2, "0"), x + 6, y + 82);
    g.strokeStyle = "#4f425e";
    g.strokeRect(x + 0.5, y + 0.5, cellW - 1, cellH - 1);
    const tile = document.createElement("button");
    tile.className = "inspect-tile";
    if (i === activeIndex) tile.classList.add("current");
    const num = document.createElement("b");
    num.textContent = "Frame " + (i + 1);
    const note = document.createElement("small");
    note.textContent = flags;
    tile.append(thumb, num, note);
    tile.onclick = () => {
      applyIndex(i);
      dialog.close();
    };
    grid.append(tile);
  });
  dialog.querySelector("[data-contact]").onclick = async () =>
    downloadBlob(
      await canvasBlob(sheet),
      safeName(name) + "-contact-sheet.png",
    );
  dialog.querySelector("header button").onclick = () => dialog.close();
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
