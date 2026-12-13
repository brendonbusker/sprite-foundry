import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { withStudio } from "./browser.js";

const red = [255, 0, 0, 255];
const green = [0, 255, 0, 255];
const blue = [0, 0, 255, 255];

async function importThreeFrames(page) {
  await page.locator("#analyzer-link").click();
  const analyzer = page.locator("#analyzer-page");
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 16;
    const ctx = canvas.getContext("2d");
    for (const [i, color] of ["#f00", "#0f0", "#00f"].entries()) {
      ctx.fillStyle = color;
      ctx.fillRect(i * 16 + 2, 2, 12, 12);
      ctx.fillStyle = "white";
      ctx.fillRect(i * 16 + 2 + i, 3, 1, 1);
    }
    return canvas.toDataURL().split(",")[1];
  });
  await analyzer.locator("[data-input]").setInputFiles({
    name: "Three colors.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await analyzer
    .locator(".an-file.active b")
    .filter({ hasText: "Three colors" })
    .waitFor();
  assert.equal(
    await analyzer.locator("[data-selected]").textContent(),
    "3 / 3 selected",
  );
  return analyzer;
}

const downloadBytes = async (page, trigger) => {
  const pending = page.waitForEvent("download");
  await trigger.click();
  return readFile(await (await pending).path());
};

async function pngFrames(page, png) {
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = "data:image/png;base64," + base64;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const frames = [];
    for (let y = 0; y < image.height; y += 16) {
      for (let x = 0; x < image.width; x += 16) {
        const pixels = ctx.getImageData(x, y, 16, 16).data;
        if (pixels.some((channel) => channel !== 0))
          frames.push(Array.from(pixels));
      }
    }
    return frames;
  }, png.toString("base64"));
}

test("Analyzer grid pans at fit, leaves the frame selection intact and recenters", () =>
  withStudio(async (page) => {
    const analyzer = await importThreeFrames(page);
    const fit = analyzer.locator("[data-a=fit]");
    const canvas = analyzer.locator(".an-sheet-canvas");
    const selected = analyzer.locator("[data-selected]");
    const active = analyzer.locator("[data-frameinfo]");
    await fit.click();
    await canvas.scrollIntoViewIfNeeded();
    const original = await canvas.boundingBox();
    const originalFrame = await active.textContent();
    const start = {
      x: original.x + original.width / 2,
      y: original.y + original.height / 2,
    };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 29, start.y + 19, { steps: 4 });
    await page.mouse.up();
    const moved = await canvas.boundingBox();
    assert(Math.abs(moved.x - original.x - 29) < 1);
    assert(Math.abs(moved.y - original.y - 19) < 1);
    assert.equal(await selected.textContent(), "3 / 3 selected");
    assert.equal(await active.textContent(), originalFrame);

    // The second cell is still clickable at its new screen position.
    await page.mouse.click(start.x + 29, start.y + 19);
    assert.equal(await selected.textContent(), "2 / 3 selected");
    assert.equal(await active.textContent(), "Frame 2 / 3");
    await fit.click();
    await canvas.scrollIntoViewIfNeeded();
    const recentered = await canvas.boundingBox();
    assert(Math.abs(recentered.x - original.x) < 1);
    assert(Math.abs(recentered.y - original.y) < 1);
  }));

test("Analyzer pastes a loop pose at the end or middle and preserves its pixels through export and project reload", () =>
  withStudio(async (page) => {
    const analyzer = await importThreeFrames(page);
    const action = (key) => analyzer.locator('[data-a="' + key + '"]').first();
    const field = (key) => analyzer.locator('[data-v="' + key + '"]');
    const film = analyzer.locator(".an-filmstrip button");
    const colors = () =>
      film
        .locator("canvas")
        .evaluateAll((frames) =>
          frames.map((c) =>
            Array.from(
              c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1)
                .data,
            ),
          ),
        );
    assert.deepEqual(await colors(), [red, green, blue]);
    assert(await action("paste-frame").isDisabled());
    await film.first().click();
    await action("copy-frame").click();
    const grid = analyzer.locator(".an-sheet-canvas");
    const gridSize = await grid.boundingBox();
    await grid.click({
      position: { x: (gridSize.width * 5) / 6, y: gridSize.height / 2 },
    });
    assert.deepEqual(await colors(), [red, green, blue]);
    await action("paste-frame").click();
    assert.deepEqual(await colors(), [red, green, blue, red]);

    // Adding the fourth frame wrapped the sheet to a second row.
    const wrapped = await grid.boundingBox();
    const secondCell = { x: wrapped.width / 2, y: wrapped.height / 4 };
    await grid.click({ position: secondCell });
    assert.deepEqual(await colors(), [red, green, blue, red]);
    const stage = analyzer.locator(".an-sheet-stage");
    await stage.press("ControlOrMeta+v");
    const expected = [red, green, red, blue, red];
    assert.deepEqual(await colors(), expected);
    assert(await action("finish-paste").isVisible());
    await stage.press("Escape");
    assert(await action("finish-paste").isHidden());
    await grid.click({ position: secondCell });
    assert.deepEqual(await colors(), [red, red, blue, red]);
    await action("undo").click();
    assert.deepEqual(await colors(), expected);
    await action("undo").click();
    assert.deepEqual(await colors(), [red, green, blue, red]);
    await action("redo").click();
    assert.deepEqual(await colors(), expected);

    await film.first().click();
    const preview = analyzer.locator(".an-preview canvas");
    await field("fps").fill("5");
    await field("fps").press("Tab");
    await page.clock.install({ time: new Date("2025-01-01T00:00:00Z") });
    await page.clock.pauseAt(new Date("2025-01-01T00:01:00Z"));
    await action("play").click();
    assert.equal(await action("play").getAttribute("aria-pressed"), "true");
    for (const expectedColor of [...expected, red]) {
      assert.deepEqual(
        await preview.evaluate((c) =>
          Array.from(
            c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1)
              .data,
          ),
        ),
        expectedColor,
      );
      await page.clock.runFor(208);
    }
    await action("play").click();
    await page.clock.resume();

    await analyzer
      .locator("summary")
      .filter({ hasText: "Frame size & format" })
      .click();
    await field("format").selectOption("png");
    const pixels = await pngFrames(
      page,
      await downloadBytes(page, action("export")),
    );
    assert.equal(pixels.length, 5);
    assert.deepEqual(
      pixels.map((frame) => frame.slice(4 * (8 * 16 + 8), 4 * (8 * 16 + 9))),
      expected,
    );
    assert.deepEqual(pixels[0], pixels[2]);
    assert.deepEqual(pixels[0], pixels[4]);

    await page.locator("#project-file").click();
    const dialog = page.locator("dialog[data-project-dialog]");
    const project = await downloadBytes(
      page,
      dialog.locator("[data-project-save]"),
    );
    await dialog.waitFor({ state: "hidden" });
    await action("undo").click();
    assert.equal(await film.count(), 4);
    await page.locator("#project-file").click();
    await dialog.locator("input[type=file]").setInputFiles({
      name: "Loop.spritefoundry",
      mimeType: "application/octet-stream",
      buffer: project,
    });
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(await colors(), expected);
    assert.deepEqual(
      await pngFrames(page, await downloadBytes(page, action("export"))),
      pixels,
    );
  }));
