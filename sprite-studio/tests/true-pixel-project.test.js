import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { withStudio } from "./browser.js";

test("True Pixel restores cropped sources, exclusions, video and manual export without changing tabs", () =>
  withStudio(async (page) => {
    await page.click("#pixel-link");
    const root = page.locator("#true-pixel-page");
    const action = (key) => root.locator('[data-do="' + key + '"]');
    const field = (key) => root.locator('[data-setting="' + key + '"]');
    await root.locator(".tp-thumb").first().waitFor();
    await page.evaluate(() => {
      const sources = [
        [24, 18],
        [20, 15],
        [24, 20],
      ].map(([w, h], n) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const g = c.getContext("2d");
        g.fillStyle = ["#238845", "#7139dc", "#b44129"][n];
        g.fillRect(2, 3, w - 4, h - 7);
        g.fillStyle = "rgba(85,102,161,0.4)";
        g.fillRect(0, 0, 6, 7);
        return c;
      });
      document.querySelector("#true-pixel-page")._pixel.importClip({
        name: "Test take",
        frames: sources,
        fps: 7.25,
        loop: false,
      });
    });
    await field("auto").evaluate((el) => (el.closest("details").open = true));
    await field("auto").uncheck();
    await field("palette").selectOption("GBA");
    await field("gbaEntries").selectOption("256");
    await field("shared").uncheck();
    await field("fit").selectOption("tight");
    await field("dither").selectOption("floyd");
    await field("intensity").fill("81");
    await root.locator("[data-background]").selectOption("Custom");
    await root.locator("[data-custom-background]").fill("#992255");
    await root.locator("[data-pixelgrid]").check();
    await action("in").click();
    await root.locator(".tp-split").press("ArrowRight");
    async function crop(r, all, keepSize) {
      await action("crop").click();
      const d = page.locator("dialog.fc-dialog[open]");
      for (const [key, value] of Object.entries(r))
        await d.locator('[name="' + key + '"]').fill(String(value));
      await d.locator('[name="scope"]').selectOption(all ? "all" : "current");
      await d.locator('[name="keepSize"]').setChecked(keepSize);
      await d.getByRole("button", { name: "Apply crop" }).click();
      await d.waitFor({ state: "hidden" });
    }
    await crop({ x: 1, y: 2, width: 19, height: 13 }, true, true);
    await root.locator('[data-frame="1"]').click();
    const afterFirstCrop = await root
      .locator('[data-cell="source"] canvas')
      .evaluate((c) => c.toDataURL());
    await crop({ x: 3, y: 2, width: 12, height: 9 }, false, false);
    await root.locator('[data-frame="2"]').click();
    await action("exclude").click();
    await root.locator('[data-frame="0"]').click();
    await root.locator('[data-frame="1"]').click({ modifiers: ["Control"] });
    await root.evaluate(async (el) => {
      const { prepareTruePixelProject } = await import("./true-pixel.js");
      const project = el._pixel.captureProject();
      project.settings.removedColors = ["#00FF11", "#00ff11"];
      el._pixel.restoreProject(prepareTruePixelProject(project));
    });
    const sheet = async () => {
      await action("export").click();
      const dl = page.waitForEvent("download");
      await page.locator('dialog[open] [data-do="sheet"]').click();
      return readFile(await (await dl).path());
    };
    const before = await sheet();
    const saved = await page.evaluate(async () => {
      const api = document.querySelector("#true-pixel-page")._pixel;
      const { prepareTruePixelProject } = await import("./true-pixel.js");
      const capture = api.captureProject();
      capture.sourceClip = {
        file: new File([Uint8Array.of(7, 11, 13)], "scene.mp4", {
          type: "video/mp4",
          lastModified: 12345,
        }),
        options: {
          start: "0.25",
          end: "1.25",
          sampling: "count",
          targetFrames: 3,
        },
      };
      const { encodeProject, decodeProject } = await import(
        "./project-file.js"
      );
      const decoded = await decodeProject(
        await encodeProject({ pixel: capture }),
      );
      window.preparedTP = prepareTruePixelProject(decoded.pixel);
      for (const corrupted of [
        {
          ...capture,
          crops: [
            {
              rects: [{ x: -1, y: 0, width: 2, height: 1 }, null, null],
              keepSize: false,
            },
          ],
        },
        { ...capture, settings: { ...capture.settings, palette: "Unknown" } },
        {
          ...capture,
          settings: { ...capture.settings, removedColors: ["green"] },
        },
        { ...capture, excluded: [0, 1, 2] },
        { ...capture, completed: { ...capture.completed, palettes: [] } },
        {
          ...capture,
          completed: {
            ...capture.completed,
            frames: capture.completed.frames.slice(1),
          },
        },
      ]) {
        let rejected = false;
        try {
          prepareTruePixelProject(corrupted);
        } catch {
          rejected = true;
        }
        if (!rejected) throw Error("Accepted invalid True Pixel data");
      }
      return {
        name: capture.name,
        settings: capture.settings,
        view: capture.view,
        crops: capture.crops,
        index: capture.index,
        marked: capture.marked,
        excluded: capture.excluded,
        marker: capture.marker,
      };
    });
    assert.deepEqual(saved.excluded, [2]);
    assert.deepEqual(saved.marked, [0, 1]);
    assert.equal(saved.index, 1);
    assert.equal(saved.settings.fps, 7.25);
    assert.deepEqual(saved.settings.removedColors, ["#00ff11"]);
    await page.click("#auto-link");
    const installed = await page.evaluate(() => {
      const api = document.querySelector("#true-pixel-page")._pixel;
      api.restoreProject(null);
      api.restoreProject(window.preparedTP);
      const restored = api.captureProject().completed;
      return {
        reused:
          restored?.frames[1].image === window.preparedTP.completed.frames[1],
        excluded: restored?.frames[2],
        palettes: restored?.palettes.length,
        geometry: restored?.frames[1].geometry,
        expectedGeometry: window.preparedTP.completed.geometry[1],
      };
    });
    assert(installed.reused);
    assert.equal(installed.excluded, null);
    assert.equal(installed.palettes, 2);
    assert.deepEqual(installed.geometry, installed.expectedGeometry);
    await page.waitForTimeout(360);
    assert.equal(new URL(page.url()).hash, "#auto-sprite");
    assert(await root.isHidden());
    await page.click("#pixel-link");
    const restored = await page.evaluate(async () => {
      const r = document
        .querySelector("#true-pixel-page")
        ._pixel.captureProject();
      return {
        name: r.name,
        settings: r.settings,
        view: r.view,
        crops: r.crops,
        index: r.index,
        marked: r.marked,
        excluded: r.excluded,
        marker: r.marker,
        file: [
          r.sourceClip.file.name,
          r.sourceClip.file.type,
          r.sourceClip.file.lastModified,
          ...new Uint8Array(await r.sourceClip.file.arrayBuffer()),
        ],
        options: r.sourceClip.options,
      };
    });
    const { file, options, ...restoredState } = restored;
    assert.deepEqual(restoredState, saved);
    assert.deepEqual(file, ["scene.mp4", "video/mp4", 12345, 7, 11, 13]);
    assert.equal(options.start, "0.25");
    assert.deepEqual(await sheet(), before);
    assert(
      await root.evaluate(
        (el) =>
          el._pixel.captureProject().completed.frames[1].image ===
          window.preparedTP.completed.frames[1],
      ),
    );
    await action("undoCrop").click();
    assert.equal(
      await root.evaluate((el) => el._pixel.captureProject().completed),
      null,
    );
    assert.equal(
      await root
        .locator('[data-cell="source"] canvas')
        .evaluate((c) => c.toDataURL()),
      afterFirstCrop,
    );
    await action("undoCrop").click();
    assert(
      await page.evaluate(() => {
        const root = document.querySelector("#true-pixel-page"),
          r = root._pixel.captureProject();
        return (
          !r.crops.length &&
          r.originals[r.index].toDataURL() ===
            root.querySelector('[data-cell="source"] canvas').toDataURL()
        );
      }),
    );
    await page.evaluate(() =>
      document.querySelector("#true-pixel-page")._pixel.restoreProject(null),
    );
    const reset = await page.evaluate(() => {
      const r = document
        .querySelector("#true-pixel-page")
        ._pixel.captureProject();
      return [
        r.originals.length,
        r.settings.palette,
        r.settings.auto,
        r.view.zoom,
        r.index,
        r.excluded.length,
        r.crops.length,
      ];
    });
    assert.deepEqual(reset, [8, "Auto extract", true, 1, 0, 0, 0]);
  }));

test("a pending conversion cannot overwrite a restored manual project", () =>
  withStudio(async (page) => {
    await page.route("**/true-pixel-engine.js", async (route) => {
      const response = await route.fetch();
      const code = (await response.text()).replace(
        "export async function convertPixels(",
        "async function convertOriginal(",
      );
      await route.fulfill({
        response,
        body:
          code +
          `
        export async function convertPixels(...args) {
          const result=await convertOriginal(...args);
          if (window.holdOldResult) {
            window.holdOldResult=false;
            await new Promise(resolve => window.releaseOldResult=resolve);
          }
          return result;
        }
      `,
      });
    });
    await page.click("#pixel-link");
    const root = page.locator("#true-pixel-page");
    await page.waitForFunction(() =>
      /converted/.test(
        document.querySelector("#true-pixel-page [data-status]")?.textContent,
      ),
    );
    await page.evaluate(async () => {
      const api = document.querySelector("#true-pixel-page")._pixel;
      const { prepareTruePixelProject } = await import("./true-pixel.js");
      const r = api.captureProject();
      r.name = "Restored manual clip";
      r.settings.auto = false;
      r.settings.width = 47;
      r.settings.height = 43;
      r.settings.lock = false;
      delete r.settings.removedColors;
      r.preview = false;
      delete r.completed; // Older project files contain editable sources only.
      window.restoredManual = prepareTruePixelProject(r);
      window.holdOldResult = true;
    });
    await root.locator('[data-setting="palette"]').selectOption("Game Boy");
    await page.waitForFunction(
      () => typeof window.releaseOldResult === "function",
    );
    assert.equal(
      await root.evaluate((el) => el._pixel.captureProject().completed),
      null,
    );
    await page.evaluate(() => {
      document
        .querySelector("#true-pixel-page")
        ._pixel.restoreProject(window.restoredManual);
      window.releaseOldResult();
    });
    await page.waitForTimeout(400);
    assert(
      await root
        .locator('[data-cell="output"] canvas')
        .evaluate((c) => c.hidden),
    );
    assert.equal(
      await root.locator('[data-setting="width"]').inputValue(),
      "47",
    );
    assert.equal(
      await root.locator('[data-setting="auto"]').isChecked(),
      false,
    );
    assert.deepEqual(
      await root.evaluate((el) => el._pixel.captureProject().settings.removedColors),
      [],
    );
  }));
