import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { GifReader } from "../dist/vendor/omggif.js";
import { withStudio } from "./browser.js";

async function download(page, dialog) {
  const pending = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download", exact: true }).click();
  const file = await pending;
  const bytes = await readFile(await file.path());
  await dialog.waitFor({ state: "hidden" });
  return bytes;
}

async function canvasPixels(canvas) {
  return Buffer.from(await canvas.evaluate((c) =>
    Array.from(c.getContext("2d").getImageData(0, 0, c.width, c.height).data),
  ));
}

async function importFrames(page, open, frames) {
  await open.click();
  const dialog = page.locator("dialog.px-dialog[open]");
  await dialog.locator("input[type=file]").setInputFiles(frames.map((data, i) => ({
    name: "pose-" + i + ".png", mimeType: "image/png", buffer: Buffer.from(data, "base64"),
  })));
  await dialog.getByRole("button", { name: "Import frames", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
}

test("GIF exports preserve the sprite, preview backdrop, frame timing and transparency choices", () =>
  withStudio(async (page) => {
    const files = await page.evaluate(() => [0, 1].map((i) => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#b13e53";
      ctx.fillRect(25 + i * 7, 29, 5, 6);
      ctx.fillStyle = "#ffcd75";
      ctx.fillRect(26 + i * 7, 30, 2, 2);
      return c.toDataURL().split(",")[1];
    }));
    await page.locator("#pixel-link").click();
    const tool = page.locator("#true-pixel-page");
    const transient = page.locator("dialog[open]").last();
    await importFrames(page, tool.locator("[data-do=import]"), files);
    await tool.locator("[data-setting=palette]").selectOption("Sweetie-16");
    await tool.locator("[data-do=convert]").click();
    await tool.getByText(/2 converted frames/).waitFor();
    const output = tool.locator('[data-cell="output"] canvas');
    const sprites = [await canvasPixels(output)];
    await tool.locator("[data-do=next]").click();
    sprites.push(await canvasPixels(output));
    await tool.locator("[data-do=prev]").click();
    assert.notDeepEqual(sprites[0], sprites[1]);

    const previewBackdrop = tool.locator("[data-background]");
    const choices = await previewBackdrop.locator("option").evaluateAll((list) => list.map((o) => o.value));
    await previewBackdrop.selectOption("Custom");
    await tool.locator("[data-custom-background]").fill("#123456");
    const dialog = page.locator("dialog.px-dialog[open]");
    const format = dialog.locator("[name=format]");
    const backdrop = dialog.locator("[name=gifBackdrop]");
    const custom = dialog.locator("[name=gifBackdropColor]");
    const preview = dialog.locator(".px-preview canvas");
    const openExport = async (action) => {
      await tool.locator("[data-do=export]").click();
      await transient.locator('[data-do="' + action + '"]').click();
      await dialog.waitFor();
    };
    const solids = {
      Dark: 0x352f42, Black: 0x050505, Gray: 0x98959e, White: 0xffffff,
      Magenta: 0xe02cba, Green: 0x00bd48, Custom: 0x1470ad,
    };
    const scenes = new Set(["Daytime", "Night sky", "Ocean", "Dungeon"]);
    const signatures = new Set();
    for (const choice of ["Transparent", ...choices]) {
      await openExport(choice === "Transparent" ? "extra" : "gif");
      if (choice === "Transparent") {
        assert.equal(await format.inputValue(), "png");
        assert(await backdrop.isHidden());
        await format.selectOption("gif");
        assert.deepEqual(
          await backdrop.locator("option").evaluateAll((list) => list.map((o) => o.value)),
          ["Transparent", ...choices],
        );
      }
      assert.equal(await format.inputValue(), "gif");
      assert.equal(await backdrop.inputValue(), "Transparent");
      await backdrop.selectOption(choice);
      assert.equal(await custom.isVisible(), choice === "Custom");
      if (choice === "Custom") {
        assert.equal(await custom.inputValue(), "#123456");
        await custom.fill("#1470ad");
      }
      await dialog.locator("[name=fps]").fill("8");
      await dialog.locator("[name=loop]").setChecked(choice !== "Custom");
      const shown = await canvasPixels(preview);
      const reader = new GifReader(await download(page, dialog));
      assert.deepEqual([reader.width, reader.height, reader.numFrames()], [64, 64, 2]);
      assert.equal(reader.loopCount(), choice === "Custom" ? null : 0);
      const frames = sprites.map((sprite, i) => {
        assert.equal(reader.frameInfo(i).delay, i === 0 ? 13 : 12);
        const decoded = Buffer.alloc(sprite.length);
        reader.decodeAndBlitFrameRGBA(i, decoded);
        return decoded;
      });
      if (choice === "Transparent") {
        assert.deepEqual(frames, sprites);
        assert.deepEqual(shown, sprites[0]);
        continue;
      }
      const backgroundColors = new Set();
      for (let p = 0; p < sprites[0].length; p += 4) {
        for (const [i, sprite] of sprites.entries()) {
          assert.equal(frames[i][p + 3], 255, choice);
          if (sprite[p + 3])
            assert.equal(frames[i].readUInt32BE(p), sprite.readUInt32BE(p), choice + " sprite");
          else if (Object.hasOwn(solids, choice)) {
            const rgb = frames[i].readUIntBE(p, 3);
            assert.equal(rgb, solids[choice], choice);
          }
        }
        if (!sprites[0][p + 3] && !sprites[1][p + 3]) {
          assert.equal(frames[0].readUInt32BE(p), frames[1].readUInt32BE(p), choice + " backdrop moved");
          backgroundColors.add(frames[0].readUIntBE(p, 3));
        }
      }
      if (scenes.has(choice)) {
        assert(backgroundColors.size > 2, choice + " should have scenery");
        // GIF indexing may approximate a gradient with a smaller palette.
        let error = 0;
        for (let p = 0; p < shown.length; p += 4) {
          assert.equal(shown[p + 3], 255);
          for (let channel = 0; channel < 3; channel++)
            error += Math.abs(shown[p + channel] - frames[0][p + channel]);
        }
        assert(error / (reader.width * reader.height * 3) < 4, choice + " preview differs from export");
        signatures.add(frames[0].toString("base64"));
      } else {
        if (choice === "Checker")
          assert.deepEqual(backgroundColors, new Set([0xe5e3ed, 0xefedf5]));
        assert.deepEqual(shown, frames[0], choice + " preview");
      }
    }
    assert.equal(signatures.size, scenes.size);

    // Switching formats must clear the visible matte and export transparent PNG art.
    await openExport("gif");
    await backdrop.selectOption("White");
    assert.equal((await canvasPixels(preview))[3], 255);
    await format.selectOption("frame");
    assert(await backdrop.isHidden());
    assert(await custom.isHidden());
    assert.deepEqual(await canvasPixels(preview), sprites[0]);
    const png = await download(page, dialog);
    const decoded = await page.evaluate(async (encoded) => {
      const im = new Image();
      im.src = "data:image/png;base64," + encoded;
      await im.decode();
      const c = document.createElement("canvas");
      c.width = im.width;
      c.height = im.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(im, 0, 0);
      return Array.from(ctx.getImageData(0, 0, c.width, c.height).data);
    }, png.toString("base64"));
    assert.deepEqual(Buffer.from(decoded), sprites[0]);
    assert.equal(await previewBackdrop.inputValue(), "Custom");
    assert.equal(await tool.locator("[data-custom-background]").inputValue(), "#123456");
  }));

test("Auto Sprite keeps a stationary backdrop when frames cross the GIF palette limit", () =>
  withStudio(async (page) => {
    const files = await page.evaluate(() => [false, true].map((gradient) => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const ctx = c.getContext("2d");
      for (let y = 0; y < 52; y++) {
        for (let x = 0; x < 52; x++) {
          ctx.fillStyle = gradient
            ? "rgb(" + [Math.round(x * 4.8), Math.round(y * 4.8), (23 * x + y) % 255].join(",") + ")"
            : "#b13e53";
          ctx.fillRect(6 + x, 6 + y, 1, 1);
        }
      }
      return c.toDataURL().split(",")[1];
    }));
    const dialog = page.locator("dialog.px-dialog[open]");
    await importFrames(page, page.locator("#import"), files);
    await page.locator("#theme-toggle").click();
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    for (const choice of ["Checker", "Custom", "Ocean"]) {
      await page.locator("#export").click();
      await dialog.locator("[name=format]").selectOption("gif");
      await dialog.locator("[name=gifBackdrop]").selectOption(choice);
      if (choice === "Custom") await dialog.locator("[name=gifBackdropColor]").fill("#1470ad");
      await dialog.locator("[name=exportScale]").selectOption("2");
      const preview = await canvasPixels(dialog.locator(".px-preview canvas"));
      if (choice === "Checker") {
        const tiles = [preview.readUIntBE(0, 3), preview.readUIntBE(9 * 4, 3)];
        assert.deepEqual(new Set(tiles), new Set([0x262236, 0x2f2a42]));
      }
      const reader = new GifReader(await download(page, dialog));
      assert.deepEqual([reader.width, reader.height, reader.numFrames()], [128, 128, 2]);
      const frames = files.map((_, i) => {
        const rgba = Buffer.alloc(4 * reader.width * reader.height);
        reader.decodeAndBlitFrameRGBA(i, rgba);
        return rgba;
      });
      for (let y = 0; y < reader.height; y++) {
        for (let x = 0; x < reader.width; x++) {
          const nativeX = x >> 1, nativeY = y >> 1;
          if (nativeX >= 6 && nativeX < 58 && nativeY >= 6 && nativeY < 58) continue;
          const i = 4 * (y * reader.width + x);
          assert.equal(frames[0].readUInt32BE(i), frames[1].readUInt32BE(i), choice + " changed over time");
          if (choice !== "Ocean")
            assert.equal(frames[0].readUInt32BE(i), preview.readUInt32BE(4 * (nativeY * 64 + nativeX)), choice);
        }
      }
    }
  }));
