import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { withStudio } from "./browser.js";

test("Analyzer selects exact source pixels in uneven grids and exports edited hitboxes", () =>
  withStudio(async (page) => {
    await page.locator("#analyzer-link").click();
    const analyzer = page.locator("#analyzer-page");
    const action = (key) => analyzer.locator('[data-a="' + key + '"]').first();
    const field = (key) => analyzer.locator('[data-v="' + key + '"]');
    const grid = analyzer.locator(".an-sheet-canvas");
    async function pick(x, y, modifiers = []) {
      await grid.scrollIntoViewIfNeeded();
      const size = await grid.boundingBox();
      await grid.click({
        position: { x: x * size.width, y: y * size.height },
        modifiers,
      });
    }

    await pick(0.97, 0.97);
    const base64 = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 17;
      c.height = 9;
      const g = c.getContext("2d");
      for (const [i, color] of ["red", "green", "blue"].entries()) {
        g.fillStyle = color;
        g.fillRect(1 + i * 5, 1, 4, 7);
      }
      return c.toDataURL().split(",")[1];
    });
    await analyzer.locator("[data-input]").setInputFiles({
      name: "Three poses.png",
      mimeType: "image/png",
      buffer: Buffer.from(base64, "base64"),
    });
    await analyzer
      .locator(".an-file.active b")
      .filter({ hasText: "Three poses" })
      .waitFor();
    await action("gridopts").click();
    for (const [key, value] of Object.entries({
      cols: 3,
      rows: 1,
      mx: 1,
      gx: 1,
    }))
      await field("grid-" + key).fill(String(value));
    await analyzer.locator("dialog [type=submit]").click();

    const count = analyzer.locator("[data-selected]");
    await action("none").click();
    await pick(7.5 / 17, 0.5, ["Shift"]);
    assert.equal(await count.textContent(), "2 / 3 selected");
    await action("none").click();
    await pick(6.12 / 17, 0.5);
    assert.equal(
      await count.textContent(),
      "1 / 3 selected",
      "The first pixel in the second cell must select it",
    );
    await pick(5.3 / 17, 0.5);
    assert.equal(
      await count.textContent(),
      "1 / 3 selected",
      "A gutter must not select a neighboring frame",
    );
    await analyzer.locator(".an-sheet-stage").focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    assert.equal(await count.textContent(), "2 / 3 selected");

    await analyzer.locator("[data-tab=combat]").click();
    await action("addbox").focus();
    await page.keyboard.press("Enter");
    assert(await field("box-x").evaluate((e) => e === document.activeElement));
    await field("box-w").fill("1");
    await field("box-h").fill("1");
    await field("box-damage").fill("17");
    // The pointer changes the field on blur, then must still activate Copy.
    await action("copybox").click();
    await analyzer
      .locator("summary")
      .filter({ hasText: "Frame size & format" })
      .click();
    await field("ow").fill("1");
    await field("format").selectOption("json");
    const pending = page.waitForEvent("download");
    await action("export").click();
    const data = JSON.parse(
      await readFile(await (await pending).path(), "utf8"),
    );
    assert.deepEqual(
      data.frames.map((f) => f.source),
      [1, 2],
    );
    assert.deepEqual(
      data.hitboxData.map((b) => b.frame),
      [0, 1],
    );
    for (const box of data.hitboxData) {
      assert.equal(box.damage, 17);
      assert(box.w >= 1 && box.h >= 1);
    }
  }));
