import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium } from "playwright";
import { GifReader } from "../../sprite-studio/dist/vendor/omggif.js";

const client = new Client({ name: "sprite-foundry-test", version: "1" });
const server = fileURLToPath(new URL("../server.mjs", import.meta.url));
// Four H.264 frames of a moving blue square with a 2 × 2 green hole on a green screen.
const inputPath = fileURLToPath(new URL("./fixtures/keyed-square.mp4", import.meta.url));
const settings = {
  width: 32, height: 24, fps: 4, palette: "NES", background: "green",
  dither: "ordered", intensity: 20, columns: 2, gifBackdrop: "White",
};
let work;

before(async () => {
  work = await mkdtemp(path.join(tmpdir(), "sprite-foundry-mcp-test-"));
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [server] }));
});
after(async () => {
  await client.close();
  if (work) await rm(work, { recursive: true, force: true });
});

const call = (name, args) => client.callTool({ name, arguments: args });
function result(response) {
  assert.ok(!response.isError, response.content[0]?.text);
  return response.structuredContent;
}
function pngSize(response) {
  const image = response.content.find(item => item.type === "image");
  assert.equal(image.mimeType, "image/png");
  const png = Buffer.from(image.data, "base64");
  assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a");
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

async function compareSheets(first, second) {
  const browser = await chromium.launch({ executablePath: process.env.SPRITE_FOUNDRY_CHROMIUM });
  try {
    const page = await browser.newPage();
    const files = await Promise.all([first, second].map(file => readFile(file, "base64")));
    return await page.evaluate(async ([a, b]) => {
      async function pixels(base64) {
        const image = new Image();
        image.src = "data:image/png;base64," + base64;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, image.width, image.height).data;
      }
      const [before, after] = await Promise.all([pixels(a), pixels(b)]);
      let filled = 0, changedOpaque = 0;
      for (let i = 0; i < before.length; i += 4) {
        if (before[i + 3] === 0 && after[i + 3] === 255) filled++;
        if (before[i + 3] && before.subarray(i, i + 4).some((c, j) => c !== after[i + j])) {
          changedOpaque++;
        }
      }
      return { filled, changedOpaque, cornerAlpha: after[3] };
    }, files);
  } finally {
    await browser.close();
  }
}

test("the MCP advertises working tools and rejects misspelled settings", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(t => t.name).sort(), ["inspect_frame", "list_sprite_settings", "render_sprite"]);
  const catalog = result(await call("list_sprite_settings", {}));
  assert.ok(catalog.palettes.includes("NES"));
  assert.equal(catalog.defaults.gapFillMaxArea, 0);
  const invalid = await call("render_sprite", { inputPath, outputDir: work, settings: { intesity: 20 } });
  assert.equal(invalid.isError, true);
  assert.match(invalid.content[0].text, /intesity/);
});

test("MP4 → keyed atlas and GIF → inspect frame and compare a gap-fill variant", async () => {
  const outputDir = path.join(work, "requested");
  const response = await call("render_sprite", { inputPath, outputDir, settings });
  const first = result(response);
  assert.deepEqual(first.filledPixels, [0, 0, 0, 0]);
  assert.deepEqual(first.frameSize, { w: 32, h: 24 });
  assert.deepEqual(first.sheetSize, { w: 64, h: 48 });
  assert.deepEqual(first.contactFrames, [1, 2, 3, 4]);
  const [contactWidth, contactHeight] = pngSize(response);
  assert.ok(contactWidth > 32 && contactHeight > 24);
  assert.deepEqual(JSON.parse(await readFile(first.paths.report, "utf8")), first);
  const atlas = JSON.parse(await readFile(first.paths.atlas, "utf8"));
  assert.equal(atlas.meta.image, path.basename(first.paths.sheet));
  assert.deepEqual(atlas.frames.map(f => f.duration), [250, 250, 250, 250]);
  assert.deepEqual(atlas.frames[2].frame, { x: 0, y: 24, w: 32, h: 24 });
  assert.deepEqual(pngSize(await call("inspect_frame", {
    outputDir, frame: 2, crop: { x: 6, y: 4, width: 8, height: 10 }, scale: 4,
  })), [32, 40]);
  const outside = await call("inspect_frame", { outputDir, frame: 5 });
  assert.equal(outside.isError, true);

  const second = result(await call("render_sprite", {
    inputPath, outputDir: path.join(work, "cleaned"), settings: { ...settings, gapFillMaxArea: 4 },
  }));
  assert.deepEqual(second.filledPixels, [4, 4, 4, 4]);
  const baselineSheet = await readFile(first.paths.sheet);
  assert.deepEqual(await compareSheets(first.paths.sheet, second.paths.sheet),
    { filled: 16, changedOpaque: 0, cornerAlpha: 0 });
  const duplicate = await call("render_sprite", { inputPath, outputDir, settings });
  assert.equal(duplicate.isError, true);
  assert.deepEqual(await readFile(first.paths.sheet), baselineSheet);

  const original = new GifReader(await readFile(first.paths.gif));
  const cleaned = new GifReader(await readFile(second.paths.gif));
  assert.equal(original.numFrames(), 4);
  assert.equal(cleaned.numFrames(), 4);
  for (let i = 0; i < 4; i++) {
    assert.equal(original.frameInfo(i).delay, 25);
    const a = new Uint8Array(32 * 24 * 4), b = new Uint8Array(a.length);
    original.decodeAndBlitFrameRGBA(i, a);
    cleaned.decodeAndBlitFrameRGBA(i, b);
    const hole = (10 * 32 + 12 + 2 * (i % 2)) * 4;
    assert.deepEqual([...a.slice(hole, hole + 4)], [255, 255, 255, 255]);
    assert.notDeepEqual(a.slice(hole, hole + 4), b.slice(hole, hole + 4));
    assert.deepEqual(a.slice(0, 4), b.slice(0, 4));
  }
});
