import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { withStudio } from "./browser.js";

test("portable media retains alpha and shared references with either deflate implementation", () =>
  withStudio(async (page) => {
    const results = await page.evaluate(async () => {
      const { encodeProject, decodeProject } = await import(
        "./project-file.js"
      );
      const nativeEncode = window.CompressionStream;
      const nativeDecode = window.DecompressionStream;
      const frame = document.createElement("canvas");
      frame.width = 64;
      frame.height = 1;
      const ctx = frame.getContext("2d");
      const source = ctx.createImageData(64, 1);
      for (let x = 0; x < 64; x++)
        source.data.set([127, 71 + x, 250 - x, x * 4], x * 4);
      ctx.putImageData(source, 0, 0);
      const expected = ctx.getImageData(0, 0, 64, 1).data;
      const video = new File(["video bytes"], "flow.mp4", {
        type: "video/mp4",
        lastModified: 123456789,
      });
      const results = [];
      try {
        for (const fallbackEncode of [false, true]) {
          window.CompressionStream = fallbackEncode ? undefined : nativeEncode;
          const archive = await encodeProject({
            frame,
            again: frame,
            video,
            clip: video,
          });
          for (const fallbackDecode of [false, true]) {
            window.DecompressionStream = fallbackDecode
              ? undefined
              : nativeDecode;
            const data = await decodeProject(archive);
            const pixels = data.frame
              .getContext("2d")
              .getImageData(0, 0, 64, 1).data;
            results.push(
              data.again === data.frame &&
                data.clip === data.video &&
                pixels.every((v, i) => v === expected[i]) &&
                data.video.name === video.name &&
                data.video.type === video.type &&
                data.video.lastModified === video.lastModified &&
                (await data.video.text()) === "video bytes",
            );
          }
        }
      } finally {
        window.CompressionStream = nativeEncode;
        window.DecompressionStream = nativeDecode;
      }
      return results;
    });
    assert.deepEqual(results, [true, true, true, true]);
  }));

async function saveProject(page) {
  await page.locator("#project-file").click();
  const d = page.locator("dialog[data-project-dialog]");
  await d.locator("[name=projectName]").fill("Knight animation");
  const pending = page.waitForEvent("download");
  await d.locator("[data-project-save]").click();
  const download = await pending;
  assert.equal(download.suggestedFilename(), "Knight animation.spritefoundry");
  await d.waitFor({ state: "hidden" });
  return readFile(await download.path());
}

async function openProject(page, bytes, valid = true) {
  await page.locator("#project-file").click();
  const d = page.locator("dialog[data-project-dialog]");
  const open = d.locator("[data-project-open]");
  await open.focus();
  await d.locator("input[type=file]").setInputFiles({
    name: "Knight animation.spritefoundry",
    mimeType: "application/octet-stream",
    buffer: bytes,
  });
  if (valid) await d.waitFor({ state: "hidden" });
  else {
    await d.getByRole("status").filter({ hasText: "damaged" }).waitFor();
    assert(await open.evaluate((button) => document.activeElement === button));
    await page.keyboard.press("Escape");
  }
}

async function sheet(page) {
  await page.locator("#true-pixel-page [data-do=export]").click();
  const pending = page.waitForEvent("download");
  await page.locator("dialog[open] [data-do=sheet]").click();
  const file = await readFile(await (await pending).path());
  return pixelSignature(page, file);
}

// Independently encoded PNGs can have different ancillary metadata.
async function pixelSignature(page, png) {
  return page.evaluate(async (base64) => {
    let canvas = document.querySelector("#preview-art");
    if (base64) {
      const image = new Image();
      image.src = "data:image/png;base64," + base64;
      await image.decode();
      canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d").drawImage(image, 0, 0);
    }
    const pixels = canvas
      .getContext("2d")
      .getImageData(0, 0, canvas.width, canvas.height).data;
    const digest = await crypto.subtle.digest("SHA-256", pixels);
    return [canvas.width, canvas.height, ...new Uint8Array(digest)];
  }, png?.toString("base64"));
}

test("SNES sprites keep their selected bank, cutoff and exported sheet after reopening", () =>
  withStudio(async (page) => {
    await page.click("#pixel-link");
    const pixel = page.locator("#true-pixel-page");
    const setting = (name) => pixel.locator('[data-setting="' + name + '"]');
    await setting("hardAlpha").evaluate((el) => {
      el.closest("details").open = true;
    });
    await setting("hardAlpha").uncheck();
    await setting("palette").selectOption({ label: "Super Nintendo (SNES)" });
    assert(await setting("hardAlpha").isChecked());
    assert(await setting("hardAlpha").isDisabled());
    assert(await setting("alphaCutoff").isEnabled());
    assert(await setting("gbaEntries").isHidden());
    assert(await setting("colors").isHidden());
    await setting("alphaCutoff").fill("72");
    await setting("shared").uncheck();
    await setting("dither").selectOption("ordered");
    const expected = await sheet(page);
    const file = await saveProject(page);
    await setting("palette").selectOption("Sweetie-16");
    assert.equal(await setting("hardAlpha").isChecked(), false);
    await openProject(page, file);
    assert.equal(await setting("palette").inputValue(), "SNES");
    assert.equal(await setting("alphaCutoff").inputValue(), "72");
    assert.equal(await setting("shared").isChecked(), false);
    assert.equal(await setting("dither").inputValue(), "ordered");
    const banks = await pixel.evaluate(
      (el) => el._pixel.captureProject().completed.palettes,
    );
    assert(banks.length > 1);
    assert(banks.every((bank) => bank.length > 0 && bank.length <= 15));
    assert.deepEqual(await sheet(page), expected);
  }));

test("one project restores all three workspaces in a fresh browser profile", () =>
  withStudio(async (page) => {
    await page.locator("#fps").fill("6.25");
    await page.locator("#fps").press("Tab");
    await page.locator("#crop-frame").click();
    const crop = page.locator("dialog.fc-dialog[open]");
    await crop.locator("[name=width]").fill("95");
    await crop.locator("[name=height]").fill("90");
    await crop.locator("[name=scope]").selectOption("all");
    await crop.locator("[type=submit]").click();
    await crop.waitFor({ state: "hidden" });
    await page.locator(".frame-tile").nth(2).click();
    const before = await pixelSignature(page);

    await page.locator("#analyzer-link").click();
    const analyzer = page.locator("#analyzer-page");
    await analyzer.locator("[data-tab=combat]").click();
    await analyzer.locator("[data-a=addbox]").click();
    await analyzer.locator("[data-v=box-damage]").fill("17");
    await analyzer.locator("[data-v=box-damage]").press("Tab");

    await page.locator("#pixel-link").click();
    const pixel = page.locator("#true-pixel-page");
    await pixel.locator("[data-setting=palette]").selectOption("GBA");
    await pixel.locator("[data-setting=gbaEntries]").selectOption("256");
    await pixel.locator("[data-setting=dither]").selectOption("ordered");
    await pixel.locator("[data-do=crop]").click();
    await crop.locator("[name=x]").fill("4");
    await crop.locator("[name=width]").fill("80");
    await crop.locator("[type=submit]").click();
    await crop.waitFor({ state: "hidden" });
    const expected = await sheet(page);
    const file = await saveProject(page);

    const fresh = await page
      .context()
      .browser()
      .newContext({ acceptDownloads: true });
    try {
      const p = await fresh.newPage();
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(new URL("./", page.url()).href);
      await p.locator(".frame-tile").first().waitFor();
      await openProject(p, file);
      const tool = p.locator("#true-pixel-page");
      await tool.waitFor();
      assert.equal(
        await tool.locator("[data-setting=gbaEntries]").inputValue(),
        "256",
      );
      assert(await tool.locator("[data-do=undoCrop]").isVisible());
      assert.deepEqual(await sheet(p), expected);
      // Save before visiting Analyzer to exercise the still-unmounted workspace.
      const copy = await saveProject(p);
      await openProject(p, copy);
      await p.locator("#analyzer-link").click();
      assert.equal(
        await p.locator("#analyzer-page [data-v=box-damage]").inputValue(),
        "17",
      );
      await p.locator("#auto-link").click();
      assert.equal(await p.locator("#fps").inputValue(), "6.25");
      assert.equal(await p.locator("#stage-size").innerText(), "95 × 90 px");
      assert.deepEqual(await pixelSignature(p), before);
      assert.equal(
        await p.locator(".frame-tile.selected").getAttribute("data-index"),
        "2",
      );

      const damaged = Buffer.from(copy);
      damaged[damaged.length - 1] ^= 1;
      await openProject(p, damaged, false);
      assert.deepEqual(await pixelSignature(p), before);
      await p.locator("#undo").click();
      assert.equal(await p.locator("#stage-size").innerText(), "128 × 128 px");
      assert.deepEqual(errors, []);
    } finally {
      await fresh.close();
    }
  }));
