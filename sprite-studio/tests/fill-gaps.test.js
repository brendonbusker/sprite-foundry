import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { withStudio } from "./browser.js";

async function downloadBytes(page, button) {
  const downloading = page.waitForEvent("download");
  await button.click();
  return readFile(await (await downloading).path());
}

// Work from the downloaded PNG to cover conversion, frame placement and export.
async function exportSheet(page, tool) {
  await tool.locator("[data-do=export]").click();
  const selector = page.locator("dialog[open] [data-do=sheet]");
  const png = await downloadBytes(page, selector);
  const pixels = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = "data:image/png;base64," + base64;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    return {
      width: image.width,
      height: image.height,
      rgba: Array.from(ctx.getImageData(0, 0, image.width, image.height).data),
    };
  }, png.toString("base64"));
  assert.equal(pixels.width, 128);
  assert.equal(pixels.height, 64);
  return Buffer.from(pixels.rgba);
}

test("True Pixel fills only requested enclosed gaps across exported frames and restores the edit from a project", () =>
  withStudio(async (page) => {
    const frames = await page.evaluate(() => [0, 1].map((frame) => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      g.translate(frame, 0);
      g.fillStyle = "#2a376e"; // quantizes to the local Sweetie-16 navy
      g.fillRect(8, 8, 46, 42);
      g.fillStyle = "#ef7d57";
      g.fillRect(30, 12, 18, 29);
      g.clearRect(16, 24, 1, 1);
      if (frame === 1) g.clearRect(40, 26, 1, 1);
      g.clearRect(36, 18, 2, 1);
      g.clearRect(34, 32, 3, 3);
      // A hole touching a soft edge must stay soft when alpha is preserved.
      g.clearRect(26, 38, 2, 1);
      g.fillStyle = "rgba(41,54,111,0.5)";
      g.fillRect(26, 38, 1, 1);
      // This opening only touches the exterior diagonally.
      g.clearRect(8, 8, 1, 1);
      g.clearRect(9, 9, 1, 1);
      g.clearRect(10, 10, 1, 1);
      g.fillStyle = "#38b764";
      g.fillRect(22, 35, 1, 1);
      g.fillRect(8, 39, 3, 1);
      return c.toDataURL().split(",")[1];
    }));
    await page.locator("#pixel-link").click();
    const tool = page.locator("#true-pixel-page");
    await tool.locator("[data-do=import]").click();
    const dialog = page.locator("dialog[open]").last();
    await dialog.locator("input[type=file]").setInputFiles(frames.map((data, n) => ({
      name: `gaps-${n}.png`,
      mimeType: "image/png",
      buffer: Buffer.from(data, "base64"),
    })));
    await dialog.getByRole("button", { name: "Import frames", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await tool.locator("[data-setting=palette]").selectOption("Sweetie-16");
    await tool.locator("summary").filter({ hasText: "Background removal" }).click();
    await tool.locator("[data-setting=hardAlpha]").uncheck();
    const gaps = tool.locator("[data-setting=gapFillMaxArea]");
    await gaps.evaluate((field) => field.closest("details").open = true);
    assert.equal(await gaps.inputValue(), "0");
    const source = tool.locator('[data-cell="source"] canvas');
    const original = await source.evaluate((c) => c.toDataURL());

    const before = await exportSheet(page, tool);
    const readout = tool.locator("[data-dim=output]");
    assert.doesNotMatch(await readout.textContent(), /filled/);
    const offset = (frame, x, y) => 4 * (y * 128 + frame * 64 + frame + x);
    const rgba = (buffer, frame, x, y) => {
      const i = offset(frame, x, y);
      return Array.from(buffer.subarray(i, i + 4));
    };
    const navy = [41, 54, 111, 255], peach = [239, 125, 87, 255], clear = [0, 0, 0, 0];
    for (const f of [0, 1]) {
      assert.deepEqual(rgba(before, f, 16, 24), clear);
      assert.deepEqual(rgba(before, f, 16, 23), navy);
      assert.deepEqual(rgba(before, f, 36, 17), peach);
      assert.equal(rgba(before, f, 26, 38)[3], 128);
      assert.deepEqual(rgba(before, f, 27, 38), clear);
    }
    const expected = Buffer.from(before);
    await gaps.selectOption("1");
    for (const f of [0, 1]) expected.set(navy, offset(f, 16, 24));
    expected.set(peach, offset(1, 40, 26));
    assert.deepEqual(await exportSheet(page, tool), expected);
    assert.match(await readout.textContent(), /· 1 pixel filled$/);
    await tool.locator("[data-do=next]").click();
    assert.match(await readout.textContent(), /· 2 pixels filled$/);
    await tool.locator("[data-do=prev]").click();
    await gaps.selectOption("4");
    for (const f of [0, 1]) {
      expected.set(peach, offset(f, 36, 18));
      expected.set(peach, offset(f, 37, 18));
    }
    assert.deepEqual(await exportSheet(page, tool), expected);

    await tool.locator("[data-do=remove-color]").click();
    await tool.locator('[data-swatch="#38b764"]').click();
    await tool.locator('[data-restore-color="#38b764"]').waitFor();
    for (const f of [0, 1]) {
      expected.set(navy, offset(f, 22, 35));
      for (let x = 8; x < 11; x++) expected.set(clear, offset(f, x, 39));
    }
    assert.deepEqual(await exportSheet(page, tool), expected);
    assert.equal(await source.evaluate((c) => c.toDataURL()), original);

    await page.locator("#project-file").click();
    const projectDialog = page.locator("dialog[data-project-dialog]");
    const project = await downloadBytes(page, projectDialog.locator("[data-project-save]"));
    await projectDialog.waitFor({ state: "hidden" });
    await gaps.selectOption("0");
    const removalOnly = Buffer.from(before);
    for (const f of [0, 1]) {
      removalOnly.set(clear, offset(f, 22, 35));
      for (let x = 8; x < 11; x++) removalOnly.set(clear, offset(f, x, 39));
    }
    assert.deepEqual(await exportSheet(page, tool), removalOnly);
    await tool.locator('[data-restore-color="#38b764"]').click();
    assert.deepEqual(await exportSheet(page, tool), before);
    await page.locator("#project-file").click();
    await projectDialog.locator("input[type=file]").setInputFiles({
      name: "Gap cleanup.spritefoundry",
      mimeType: "application/octet-stream",
      buffer: project,
    });
    await projectDialog.waitFor({ state: "hidden" });
    assert.equal(await gaps.inputValue(), "4");
    assert.match(await readout.textContent(), /· 4 pixels filled$/);
    assert.deepEqual(await exportSheet(page, tool), expected);
  }));
