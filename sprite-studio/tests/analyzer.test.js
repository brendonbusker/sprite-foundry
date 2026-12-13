import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { withStudio } from "./browser.js";

test("older linked sheets recover unused padding and preserve real or referenced blank frames", () =>
  withStudio(async (page) => {
    const counts = await page.evaluate(async () => {
      const {
        canvas,
        ctx,
        config,
        makeSheet,
        packedImages,
        frameCount,
        prepareAnalyzerProject,
      } = await import("./analyzer-engine.js");
      const frames = [canvas(4, 4), canvas(4, 4), canvas(4, 4)];
      const packed = packedImages(frames, 2);
      const s = makeSheet(packed.image, "Idle", packed);
      const saved = config(s);
      delete saved.count;
      const source = { name: s.name, frames };
      const restore = (settings, linked = true) =>
        frameCount(
          prepareAnalyzerProject({
            version: 1,
            sheets: [
              {
                image: s.image,
                config: { ...saved, ...settings },
                source: linked ? source : null,
              },
            ],
          }).sheets[0],
        );
      const results = [
        restore({}),
        restore({ selected: [0, 1, 2, 3] }),
        restore({ active: 3 }),
        restore({ sections: [{ id: "pause", name: "Pause", frames: [3] }] }),
        restore({ offsets: { 3: { x: 0, y: 0 } } }),
        restore({}, false),
        restore({ count: 4 }),
      ];
      ctx(s.image).fillRect(4, 4, 1, 1);
      return [...results, restore({})];
    });
    assert.deepEqual(counts, [3, 4, 4, 4, 4, 4, 4, 4]);
  }));

test("pasting an uneven frame preserves native pixels, offsets and hitboxes across reflow and restoration", () =>
  withStudio(async (page) => {
    const result = await page.evaluate(async () => {
      const {
        makeSheet,
        canvas,
        ctx,
        rendered,
        frameCount,
        config,
        copyAnalyzerFrame,
        insertAnalyzerFrame,
        prepareAnalyzerProject,
        applyConfig,
      } = await import("./analyzer-engine.js");
      const { bundleConfig } = await import("./analyzer-export.js");
      const image = canvas(17, 8),
        g = ctx(image);
      for (let x = 0; x < image.width; x++) {
        g.fillStyle = "rgb(" + 12 * x + ",10,230)";
        g.fillRect(x, 1, 1, 6);
      }
      const s = makeSheet(image, "Poses", {
        cols: 3,
        rows: 1,
        mx: 1,
        my: 1,
        gx: 1,
      });
      s.offsets[2] = { x: -1, y: 0 };
      s.boxes[2] = {
        x: 3,
        y: 0,
        w: 2,
        h: 2,
        type: "attack",
        damage: 2,
        kx: 0,
        ky: 0,
      };
      s.sections = [
        { id: "main", name: "Main", frames: [0, 2] },
        { id: "other", name: "Other", frames: [2, 0] },
      ];
      const pixels = (sheet) =>
        Array.from({ length: frameCount(sheet) }, (_, i) =>
          rendered(sheet, i).toDataURL(),
        );
      const original = pixels(s),
        before = config(s);
      const clip = copyAnalyzerFrame(s, 2);
      const proto = CanvasRenderingContext2D.prototype;
      const read = proto.getImageData;
      proto.getImageData = () => {
        throw Error("Pasting should reuse silhouette bounds.");
      };
      try {
        insertAnalyzerFrame(s, 0, clip, "main");
      } finally {
        proto.getImageData = read;
      }
      const boundsCopied =
        !!s.bounds[1] &&
        s.bounds[1] !== s.bounds[3] &&
        JSON.stringify(s.bounds[1]) === JSON.stringify(s.bounds[3]);
      const frames = pixels(s);
      const restored = prepareAnalyzerProject({
        version: 1,
        sheets: [{ image: s.image, config: config(s) }],
      }).sheets[0];
      const exported = bundleConfig(restored, "poses");
      const separateBoxes = restored.boxes[1] !== restored.boxes[3];
      const copiedOffset = restored.offsets[1];
      const bytesAreEqual = frames.every(
        (frame, i) => frame === original[[0, 2, 1, 2][i]],
      );
      s.image = image;
      applyConfig(s, before);
      return {
        bytesAreEqual,
        boundsCopied,
        roundTrip: JSON.stringify(frames) === JSON.stringify(pixels(restored)),
        undo: JSON.stringify(original) === JSON.stringify(pixels(s)),
        separateBoxes,
        copiedOffset,
        active: restored.active,
        selected: exported.data.selected,
        sections: exported.data.sections.map((sec) => sec.frames),
        boxes: exported.hitboxes.map((b) => [b.frame, b.damage]),
        grid: restored.grid,
      };
    });
    assert.deepEqual(result, {
      bytesAreEqual: true,
      boundsCopied: true,
      roundTrip: true,
      undo: true,
      separateBoxes: true,
      copiedOffset: { x: -1, y: 0 },
      active: 1,
      selected: [0, 1, 2, 3],
      sections: [
        [0, 1, 3],
        [3, 0],
      ],
      boxes: [
        [1, 2],
        [3, 2],
      ],
      grid: { cols: 3, rows: 2, mx: 1, my: 1, gx: 1, gy: 0 },
    });
  }));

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
