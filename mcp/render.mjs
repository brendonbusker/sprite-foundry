import { stat, mkdir, open, readFile, unlink, rmdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { renderDefaults } from "./settings.mjs";

const origin = "http://127.0.0.1";
const engineRoot = fileURLToPath(new URL("../sprite-studio/dist/", import.meta.url));
const bridge = fileURLToPath(new URL("./browser-render.mjs", import.meta.url));
const prefix = "/sprite-studio/dist/";
const mediaTypes = new Set([".mp4", ".m4v", ".mov", ".webm", ".ogv", ".gif", ".png", ".apng", ".webp", ".jpg", ".jpeg"]);
const filenames = {
  sheet: "sheet.png", atlas: "sheet.json", gif: "preview.gif",
  contactSheet: "contact-sheet.png", report: "report.json",
};

// Playwright fulfills this private origin in memory. No listening port or
// public site is needed. Only installed engine modules can be requested.
async function serveModule(route) {
  const url = new URL(route.request().url());
  if (url.origin !== origin || route.request().method() !== "GET") return route.abort();
  if (url.pathname === "/") {
    return route.fulfill({ contentType: "text/html", body: '<!doctype html><input type="file">' });
  }
  if (url.pathname === "/mcp/browser-render.mjs") {
    return route.fulfill({ path: bridge, contentType: "text/javascript" });
  }
  if (!url.pathname.startsWith(prefix)) return route.abort();
  const name = url.pathname.slice(prefix.length);
  if (!/^(?:shared\/|vendor\/)?[\w.-]+\.(?:js|mjs|wasm|onnx)$/.test(name)) return route.abort();
  const type = name.endsWith(".wasm") ? "application/wasm" :
    name.endsWith(".onnx") ? "application/octet-stream" : "text/javascript";
  return route.fulfill({ path: path.join(engineRoot, name), contentType: type });
}

async function withBrowser(signal, run) {
  signal?.throwIfAborted();
  const browser = await chromium.launch({
    executablePath: process.env.SPRITE_FOUNDRY_CHROMIUM || undefined,
  });
  const cancel = () => { void browser.close().catch(() => {}); };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    signal?.throwIfAborted();
    const page = await browser.newPage({ serviceWorkers: "block" });
    await page.route("**/*", serveModule);
    await page.goto(origin);
    return await run(page);
  } finally {
    signal?.removeEventListener("abort", cancel);
    await browser.close();
  }
}

function outputPaths(outputDir) {
  if (!path.isAbsolute(outputDir)) throw new Error("Supply an absolute output directory.");
  return Object.fromEntries(Object.entries(filenames).map(([key, name]) => [key, path.join(outputDir, name)]));
}

async function downloadArtifact(page, key, destination) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.evaluate(async ({ key, filename }) => {
      const { saveArtifact } = await import("/mcp/browser-render.mjs");
      saveArtifact(key, filename);
    }, { key, filename: path.basename(destination) }),
  ]);
  await download.saveAs(destination);
}

export async function renderSprite({ inputPath, outputDir, settings = {} }, { signal } = {}) {
  const paths = outputPaths(outputDir);
  if (!path.isAbsolute(inputPath) || !mediaTypes.has(path.extname(inputPath).toLowerCase())) {
    throw new Error("Supply an absolute local video or image file path (such as MP4, WebM, GIF or PNG).");
  }
  const source = await stat(inputPath);
  if (!source.isFile() || !source.size || source.size > 256 * 1024 * 1024) {
    throw new Error("Choose a non-empty media file up to 256 MiB.");
  }
  await mkdir(path.dirname(outputDir), { recursive: true });
  // Atomically reserve the destination so simultaneous variants cannot collide.
  try {
    await mkdir(outputDir);
  } catch (err) {
    if (err.code === "EEXIST") throw new Error("Output directory already exists. Choose a new directory for each render.");
    throw err;
  }
  const created = [];
  const createArtifact = async (filename) => {
    const file = await open(filename, "wx");
    created.push(filename);
    return file;
  };
  try {
    const effective = { ...renderDefaults, ...settings };
    effective.samplingFps ??= effective.fps;
    const { atlas, ...summary } = await withBrowser(signal, async (page) => {
      await page.locator("input").setInputFiles(inputPath);
      const result = await page.evaluate(async (settings) => {
        const { render } = await import("/mcp/browser-render.mjs");
        return render(document.querySelector("input").files[0], settings);
      }, effective);
      for (const key of ["sheet", "gif", "contactSheet"]) {
        const handle = await createArtifact(paths[key]);
        await handle.close();
        await downloadArtifact(page, key, paths[key]);
      }
      return result;
    });
    effective.columns = atlas.meta.columns;
    const report = { inputPath, paths, settings: effective, ...summary };
    for (const [file, value] of [[paths.atlas, atlas], [paths.report, report]]) {
      signal?.throwIfAborted();
      const handle = await createArtifact(file);
      try {
        await handle.writeFile(JSON.stringify(value, null, 2) + "\n");
      } finally {
        await handle.close();
      }
    }
    return report;
  } catch (err) {
    await Promise.allSettled(created.map((file) => unlink(file)));
    await rmdir(outputDir).catch(() => {});
    signal?.throwIfAborted();
    throw err;
  }
}

export async function inspectFrame({ outputDir, frame, crop, scale = 1, backdrop = "White", backdropColor }, { signal } = {}) {
  const paths = outputPaths(outputDir);
  const [atlasInfo, sheetInfo] = await Promise.all([stat(paths.atlas), stat(paths.sheet)]);
  if (!atlasInfo.isFile() || atlasInfo.size > 4 * 1024 * 1024 || !sheetInfo.isFile() || sheetInfo.size > 140 * 1024 * 1024) {
    throw new Error("Invalid Sprite Foundry sheet or atlas.");
  }
  const atlas = JSON.parse(await readFile(paths.atlas, "utf8"));
  const rect = atlas.frames?.[frame - 1]?.frame;
  if (!Number.isInteger(frame) || frame < 1 || !rect) throw new Error("Frame number is outside this render. The first frame is 1.");
  return withBrowser(signal, async (page) => {
    await page.locator("input").setInputFiles(paths.sheet);
    const png = await page.evaluate(async (options) => {
      const { inspect } = await import("/mcp/browser-render.mjs");
      return inspect(document.querySelector("input").files[0], options);
    }, { rect, crop, scale, backdrop, backdropColor });
    return Buffer.from(png, "base64");
  });
}
