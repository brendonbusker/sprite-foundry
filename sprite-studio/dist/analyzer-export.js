// Sprite Analyzer IndexedDB store & atlas/playback export helpers.
import { safeName } from "./shared/dom.js";
import { createStore } from "./shared/idb.js";
import {
  canvas,
  ctx,
  ensureArea,
  frameRect,
  rendered,
  sorted,
} from "./analyzer-engine.js";

const setsStore = createStore(
  "sprite-studio-analyzer",
  1,
  (db) => {
    if (!db.objectStoreNames.contains("sets"))
      db.createObjectStore("sets", { keyPath: "name" });
  },
  "Close other Sprite Foundry tabs, then retry.",
);

export function storeAction(mode, op) {
  return setsStore.action("sets", mode, op);
}

export const toJSON = (obj) => JSON.stringify(obj, null, 2);
export const jsonBlob = (obj) =>
  new Blob([toJSON(obj)], { type: "application/json" });

export function archiveNames() {
  const reserved = new Set(["manifest.json", "integration.txt", "playback.js"]);
  return (name) => {
    const original = safeName(name);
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

export function bundleConfig(s, base, draw = true) {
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
        const bx = Math.floor(((b.x + offset.x) * w) / r.w),
          by = Math.floor(((b.y + offset.y) * h) / r.h);
        hitboxes.push({
          ...b,
          frame: i,
          x: bx,
          y: by,
          w: Math.ceil(((b.x + offset.x + b.w) * w) / r.w) - bx,
          h: Math.ceil(((b.y + offset.y + b.h) * h) / r.h) - by,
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

export function integration(data) {
  return `Import the PNG sprite sheets and their matching JSON files. Treat frame indices as zero-based. Use each frame rectangle in atlas pixel coordinates and nearest-neighbor sampling. Play the selected sequence at its FPS. Each section specifies its frame order, FPS, reverse, ping-pong and loop settings. Attack rectangles use frame-local pixels from the top left and refer to the repacked frame index. Use the per-frame rectangle only while its frame is displayed.\n\n${toJSON(data)}`;
}

// This dependency-free browser player is shipped with exported atlases.
export function playbackSource() {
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
