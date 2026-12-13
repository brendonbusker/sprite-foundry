import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { withStudio } from "./browser.js";

test("picking an output pixel removes only its exact converted color from every exported frame", () =>
  withStudio(async (page) => {
    const files = await page.evaluate(() => [0, 1].map((frame) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      const ctx = canvas.getContext("2d");
      // Use colors slightly off the NES palette to distinguish sampling the
      // result from sampling the original. Each frame moves the two specks.
      ctx.fillStyle = "#01a301";
      ctx.fillRect(28 + frame, 28, 1, 1);
      ctx.fillRect(40 + frame, 35, 1, 1);
      ctx.fillStyle = "#219801";
      ctx.fillRect(29 + frame, 28, 1, 1);
      return canvas.toDataURL().split(",")[1];
    }));
    await page.locator("#pixel-link").click();
    const tool = page.locator("#true-pixel-page");
    const dialog = page.locator("dialog[open]").last();
    await tool.locator("[data-do=import]").click();
    await dialog.locator("input[type=file]").setInputFiles(files.map((file, i) => ({
      name: `specks-${i}.png`,
      mimeType: "image/png",
      buffer: Buffer.from(file, "base64"),
    })));
    await dialog.getByRole("button", { name: "Import frames", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await tool.locator("[data-setting=palette]").selectOption("NES");
    await tool.locator("[data-do=convert]").click();
    await tool.getByText(/2 converted frames/).waitFor();

    const output = tool.locator('[data-cell="output"] canvas');
    const source = tool.locator('[data-cell="source"] canvas');
    const pixel = (canvas, x, y) => canvas.evaluate((c, [px, py]) =>
      Array.from(c.getContext("2d").getImageData(px, py, 1, 1).data), [x, y]);
    assert.deepEqual(await pixel(output, 28, 28), [0, 163, 0, 255]);
    assert.deepEqual(await pixel(output, 29, 28), [32, 152, 0, 255]);
    const original = await source.evaluate((canvas) => canvas.toDataURL());

    await tool.locator("[data-do=in]").click();
    await tool.locator(".tp-split").press("Shift+ArrowRight");
    const picker = tool.locator("[data-do=remove-color]");
    async function clickResultPixel(x, y) {
      await output.scrollIntoViewIfNeeded();
      const point = await output.evaluate((canvas, [px, py]) => {
        const box = canvas.getBoundingClientRect();
        return {
          x: box.left + (px + 0.5) * box.width / canvas.width,
          y: box.top + (py + 0.5) * box.height / canvas.height,
        };
      }, [x, y]);
      await page.mouse.click(point.x, point.y);
    }
    await picker.click();
    await clickResultPixel(27, 28);
    assert.equal(await tool.locator("[data-restore-color]").count(), 0);
    assert.equal(await picker.getAttribute("aria-pressed"), "true");
    await page.keyboard.press("Escape");
    assert.equal(await picker.getAttribute("aria-pressed"), "false");
    await picker.click();
    await clickResultPixel(28, 28);
    const restore = tool.locator('[data-restore-color="#00a300"]');
    await restore.waitFor();
    await page.waitForFunction(() => {
      const c = document.querySelector('[data-cell="output"] canvas');
      return c.width === 64 && c.getContext("2d").getImageData(28, 28, 1, 1).data[3] === 0;
    });
    assert.deepEqual(await pixel(output, 29, 28), [32, 152, 0, 255]);
    assert.equal(await source.evaluate((canvas) => canvas.toDataURL()), original);

    await tool.locator("[data-do=export]").click();
    const downloading = page.waitForEvent("download");
    await dialog.locator("[data-do=sheet]").click();
    const image = await readFile(await (await downloading).path());
    const sheet = await page.evaluate(async (png) => {
      const img = new Image();
      img.src = "data:image/png;base64," + png;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, img.width, img.height);
      const visible = [];
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]) visible.push([i / 4, ...data.subarray(i, i + 4)]);
      }
      return { width: img.width, height: img.height, visible };
    }, image.toString("base64"));
    assert.deepEqual(sheet, {
      width: 128,
      height: 64,
      visible: [
        [28 * 128 + 29, 32, 152, 0, 255],
        [28 * 128 + 64 + 30, 32, 152, 0, 255],
      ],
    });
    await picker.click();
    const nearby = tool.locator('[data-swatch="#209800"]');
    await nearby.focus();
    await nearby.press("Enter");
    const restoreNearby = tool.locator('[data-restore-color="#209800"]');
    await restoreNearby.waitFor();
    assert.equal(await tool.locator("[data-restore-color]").count(), 2);
    await restore.click();
    await tool.locator("[data-do=next]").click();
    await page.waitForFunction(() => {
      const c = document.querySelector('[data-cell="output"] canvas');
      return c.getContext("2d").getImageData(29, 28, 1, 1).data[3] === 255;
    });
    assert.deepEqual(await pixel(output, 41, 35), [0, 163, 0, 255]);
    assert.deepEqual(await pixel(output, 30, 28), [0, 0, 0, 0]);
    await restoreNearby.click();
    await tool.locator("[data-do=convert]").click();
    await tool.getByText(/2 converted frames/).waitFor();
    assert.deepEqual(await pixel(output, 30, 28), [32, 152, 0, 255]);
  }));
