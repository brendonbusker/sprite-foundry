import { canvasBlob, downloadBlob, exportFrames, importFiles, newCanvas, packSheet } from "../sprite-studio/dist/pipeline.js";
import { convertPixels } from "../sprite-studio/dist/true-pixel-engine.js";
import { paintBackdrop } from "../sprite-studio/dist/shared/backdrops.js";

// A fresh browser page owns each render. Download blobs directly through
// Playwright so the full-size sheet and GIF never enter the agent's context.
const artifacts = {};
export function saveArtifact(key, name) {
  downloadBlob(artifacts[key], name);
}

function reviewFrames(count, filledPixels) {
  const slots = Math.min(12, count);
  const indices = Array.from({ length: slots }, (_, i) =>
    slots === 1 ? 0 : Math.round(i * (count - 1) / (slots - 1)));
  // Add the frame with the most repairs if evenly spaced samples missed it.
  const highest = Math.max(...filledPixels);
  if (highest > 0) {
    const index = filledPixels.indexOf(highest);
    if (!indices.includes(index)) indices.push(index);
  }
  return indices.sort((a, b) => a - b);
}

function contactSheet(frames, indices) {
  const columns = Math.min(4, indices.length), cellW = 192, cellH = 132;
  const sheet = newCanvas(columns * cellW, Math.ceil(indices.length / columns) * cellH);
  const g = sheet.getContext("2d");
  g.fillStyle = "white";
  g.fillRect(0, 0, sheet.width, sheet.height);
  g.font = "12px monospace";
  g.imageSmoothingEnabled = false;
  indices.forEach((index, i) => {
    const frame = frames[index];
    const x = (i % columns) * cellW, y = Math.floor(i / columns) * cellH;
    const scale = Math.min((cellW - 8) / frame.width, (cellH - 24) / frame.height);
    const w = Math.round(frame.width * scale), h = Math.round(frame.height * scale);
    g.drawImage(frame, x + Math.floor((cellW - w) / 2), y + 3 + Math.floor((cellH - 24 - h) / 2), w, h);
    g.fillStyle = "#252530";
    g.fillText("Frame " + (index + 1), x + 6, y + cellH - 6);
    g.strokeStyle = "#d8d8dc";
    g.strokeRect(x + 0.5, y + 0.5, cellW - 1, cellH - 1);
  });
  return sheet;
}

export async function render(file, settings) {
  const { width, height, fps, loop, columns, gifBackdrop, gifBackdropColor,
    start, end, maxSide, targetFrames, samplingFps, step } = settings;
  let clip;
  const source = await importFiles([file], {
    start, end, maxSide, step, fps: samplingFps, targetFrames,
    sampling: targetFrames === undefined ? "fps" : "count",
    onClipInfo: (info) => { clip = info; },
  });
  if (source.length * width * height > 96 * 1024 * 1024) {
    throw new Error("Converted frames exceed Sprite Foundry’s sequence size limit. Reduce frame size or count.");
  }
  const { frames, filledPixels } = await convertPixels(source, settings);
  const { manifest, canvas } = packSheet(frames, { name: "sheet", columns, fps, loop });
  artifacts.sheet = await canvasBlob(canvas);
  const indices = reviewFrames(frames.length, filledPixels);
  artifacts.contactSheet = await canvasBlob(contactSheet(frames, indices));
  artifacts.gif = (await exportFrames(frames, {
    format: "gif", fps, loop, gifBackdrop, gifBackdropColor, download: false,
  })).blob;
  return {
    atlas: manifest, frameCount: frames.length, filledPixels,
    totalFilledPixels: filledPixels.reduce((sum, n) => sum + n, 0),
    contactFrames: indices.map((i) => i + 1),
    clip: clip ?? null,
    // Tight crop can change the frame sizes. Atlas coordinates describe
    // the uniform cells that will actually be imported by a game.
    frameSize: manifest.frames[0].sourceSize, sheetSize: manifest.meta.size,
  };
}

export async function inspect(file, { rect, crop, scale, backdrop, backdropColor }) {
  const image = await createImageBitmap(file);
  try {
    const inBounds = (x, y, w, h, maxW, maxH) =>
      [x, y, w, h].every(Number.isSafeInteger) && x >= 0 && y >= 0 &&
      w > 0 && h > 0 && x + w <= maxW && y + h <= maxH;
    if (!inBounds(rect.x, rect.y, rect.w, rect.h, image.width, image.height)) {
      throw new Error("Atlas frame lies outside the sprite sheet.");
    }
    const { x, y, width, height } = crop ?? { x: 0, y: 0, width: rect.w, height: rect.h };
    if (!inBounds(x, y, width, height, rect.w, rect.h)) {
      throw new Error("The crop must lie wholly inside the frame.");
    }
    if (!Number.isInteger(scale) || scale < 1 || scale > 8 ||
        Math.max(width, height) * scale > 2048) {
      throw new Error("Inspection images are limited to 2048 px on each side. Reduce the scale or crop.");
    }
    const output = newCanvas(width * scale, height * scale);
    const g = output.getContext("2d");
    g.scale(scale, scale);
    g.translate(-x, -y);
    g.imageSmoothingEnabled = false;
    paintBackdrop(g, backdrop, { width: rect.w, height: rect.h, customColor: backdropColor });
    g.drawImage(image, rect.x + x, rect.y + y, width, height, x, y, width, height);
    return output.toDataURL("image/png").split(",")[1];
  } finally {
    image.close();
  }
}
