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
    // The two compact shapes have center pixels with no immediate opaque donor.
    const largerHoles = [
      { size: 5, x: 13, y: 14, width: 5 },
      { size: 6, x: 13, y: 18, width: 3 },
      { size: 7, x: 13, y: 28, width: 7 },
      { size: 8, x: 32, y: 13, width: 4 },
      { size: 9, x: 34, y: 32, width: 3 },
      { size: 10, x: 14, y: 40, width: 3 },
      { size: 11, x: 13, y: 46, width: 11 },
    ];
    const frames = await page.evaluate((holes) => [0, 1].map((frame) => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      g.translate(frame, 0);
      g.fillStyle = "#2a376e"; // quantizes to the local Sweetie-16 navy
      g.fillRect(8, 8, 46, 42);
      g.fillStyle = "#ef7d57";
      g.fillRect(30, 12, 18, 29);
      // Around the 3×3 hole, the left rim is peach and the other sides are navy.
      g.fillStyle = "#29366f";
      g.fillRect(34, 31, 3, 1);
      g.fillRect(37, 32, 1, 3);
      g.fillRect(34, 35, 3, 1);
      g.clearRect(16, 24, 1, 1);
      if (frame === 1) g.clearRect(40, 26, 1, 1);
      g.clearRect(36, 18, 2, 1);
      for (const { size, x, y, width } of holes) {
        for (let i = 0; i < size; i++)
          g.clearRect(x + i % width, y + Math.floor(i / width), 1, 1);
      }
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
    }), largerHoles);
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
    await tool.locator("summary").filter({ hasText: "Detail & edges" }).click();
    const gaps = tool.locator("input[type=range][data-setting=gapFillMaxArea]");
    const limit = tool.locator("output[data-read=gapFillMaxArea]");
    assert.equal(await gaps.getAttribute("min"), "0");
    assert.equal(await gaps.getAttribute("max"), "10");
    assert.equal(await gaps.inputValue(), "0");
    assert.equal(await limit.textContent(), "Off");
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
    // Hold the pointer down until the preview has painted the new pixels.
    await gaps.scrollIntoViewIfNeeded();
    const track = await gaps.boundingBox();
    const midY = track.y + track.height / 2;
    await page.mouse.move(track.x + 4, midY);
    await page.mouse.down();
    try {
      await page.mouse.move(track.x + track.width * 0.12, midY);
      assert.equal(await gaps.inputValue(), "1");
      assert.equal(await limit.textContent(), "1 px");
      await readout.filter({ hasText: /· 1 pixel filled$/ }).waitFor();
      const repairedPixel = await tool.locator('[data-cell="output"] canvas').evaluate((c) =>
        Array.from(c.getContext("2d").getImageData(16, 24, 1, 1).data),
      );
      assert.deepEqual(repairedPixel, navy);
    } finally {
      await page.mouse.up();
    }
    for (const f of [0, 1]) expected.set(navy, offset(f, 16, 24));
    expected.set(peach, offset(1, 40, 26));
    assert.deepEqual(await exportSheet(page, tool), expected);
    assert.match(await readout.textContent(), /· 1 pixel filled$/);
    await tool.locator("[data-do=next]").click();
    assert.match(await readout.textContent(), /· 2 pixels filled$/);
    await tool.locator("[data-do=prev]").click();
    for (let i = 2; i <= 4; i++) await gaps.press("ArrowRight");
    assert.equal(await gaps.inputValue(), "4");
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

    const projectDialog = page.locator("dialog[data-project-dialog]");
    const saveProject = async () => {
      await page.locator("#project-file").click();
      const project = await downloadBytes(page, projectDialog.locator("[data-project-save]"));
      await projectDialog.waitFor({ state: "hidden" });
      return project;
    };
    const reopenProject = async (project) => {
      await page.locator("#project-file").click();
      await projectDialog.locator("input[type=file]").setInputFiles({
        name: "Gap cleanup.spritefoundry",
        mimeType: "application/octet-stream",
        buffer: project,
      });
      await projectDialog.waitFor({ state: "hidden" });
    };
    const project = await saveProject();
    await gaps.press("Home");
    const removalOnly = Buffer.from(before);
    for (const f of [0, 1]) {
      removalOnly.set(clear, offset(f, 22, 35));
      for (let x = 8; x < 11; x++) removalOnly.set(clear, offset(f, x, 39));
    }
    assert.deepEqual(await exportSheet(page, tool), removalOnly);
    await tool.locator('[data-restore-color="#38b764"]').click();
    assert.deepEqual(await exportSheet(page, tool), before);
    await reopenProject(project);
    assert.equal(await gaps.inputValue(), "4");
    assert.match(await readout.textContent(), /· 4 pixels filled$/);
    assert.deepEqual(await exportSheet(page, tool), expected);

    // Check the exact inclusion boundary for every stronger value on both frames.
    for (const { size, x, y, width } of largerHoles.filter((h) => h.size <= 10)) {
      await gaps.press("ArrowRight");
      assert.equal(await limit.textContent(), size + " px");
      for (const frame of [0, 1]) {
        const neighbor = rgba(before, frame, x - 1, y);
        assert.equal(neighbor[3], 255);
        for (let i = 0; i < size; i++) {
          const column = i % width;
          // For the 3×3 center, three of the four nearest original rim pixels are navy.
          const color = size === 9 && column > 0 ? navy : neighbor;
          expected.set(color, offset(frame, x + column, y + Math.floor(i / width)));
        }
      }
      assert.deepEqual(await exportSheet(page, tool), expected, "Maximum hole area " + size);
    }
    const strongProject = await saveProject();
    await gaps.press("Home");
    assert.deepEqual(await exportSheet(page, tool), removalOnly);
    await reopenProject(strongProject);
    assert.equal(await gaps.inputValue(), "10");
    assert.equal(await limit.textContent(), "10 px");
    assert.deepEqual(await exportSheet(page, tool), expected);
  }));
