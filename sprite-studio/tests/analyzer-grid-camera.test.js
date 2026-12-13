import assert from "node:assert/strict";
import { test } from "node:test";
import { withStudio } from "./browser.js";

test("sheet zoom follows the pointer after a pan and project restore preserves its camera", () =>
  withStudio(async (page) => {
    await page.locator("#analyzer-link").click();
    const grid = page.locator(".an-sheet-canvas"),
      stage = page.locator(".an-sheet-stage");
    await grid.waitFor();
    const frame = async () => {
      const rect = await grid.boundingBox();
      const view = await stage.boundingBox();
      return {
        x: rect.x - view.x,
        y: rect.y - view.y,
        w: rect.width,
        h: rect.height,
      };
    };
    const viewport = await stage.boundingBox();
    const origin = await frame();
    // Start from the blank stage margin, outside the sheet.
    await page.mouse.move(viewport.x + 5, viewport.y + 5);
    await page.mouse.down();
    await page.mouse.move(viewport.x + 34, viewport.y + 24, { steps: 3 });
    await page.mouse.up();
    const moved = await frame();
    assert(Math.abs(moved.x - origin.x - 29) < 1);
    assert(Math.abs(moved.y - origin.y - 19) < 1);

    const px = moved.x + moved.w * 0.7;
    const py = moved.y + moved.h * 0.3;
    await page.mouse.move(viewport.x + px, viewport.y + py);
    await page.mouse.wheel(0, -120);
    await page.waitForFunction((width) => {
      const sheet = document.querySelector(".an-sheet-canvas");
      return sheet.getBoundingClientRect().width > width;
    }, moved.w);
    const zoomed = await frame();
    assert(Math.abs(zoomed.x + zoomed.w * 0.7 - px) < 1.1);
    assert(Math.abs(zoomed.y + zoomed.h * 0.3 - py) < 1.1);

    await page.locator("#analyzer-page").evaluate(async (host) => {
      const { prepareAnalyzerProject } = await import("./analyzer.js");
      const saved = host._analyzer.captureProject();
      host.querySelector('[data-a="fit"]').click();
      host._analyzer.restoreProject(prepareAnalyzerProject(saved));
    });
    assert.deepEqual(await frame(), zoomed);
    await page.locator("#analyzer-page").evaluate(async (host) => {
      const { prepareAnalyzerProject } = await import("./analyzer.js");
      const old = host._analyzer.captureProject();
      old.view.zoom = "fit";
      old.view.scroll = { x: 0, y: 0 };
      delete old.view.scrollOrigin;
      host._analyzer.restoreProject(prepareAnalyzerProject(old));
    });
    assert.deepEqual(await frame(), origin);
  }));

test("modified drags paint or pan the sheet and a cancelled click leaves selection alone", () =>
  withStudio(async (page) => {
    await page.locator("#analyzer-link").click();
    const host = page.locator("#analyzer-page");
    const grid = host.locator(".an-sheet-canvas");
    await host.locator('[data-a="none"]').click();
    const rect = await grid.boundingBox();
    const { cols, rows } = await host.evaluate(
      (e) => e._analyzer.captureProject().sheets[0].config.grid,
    );
    const width = rect.width / cols;
    const x = rect.x + width / 2;
    const y = rect.y + rect.height / rows / 2;
    const selected = () => host.evaluate(
      (e) => e._analyzer.captureProject().sheets[0].config.selected,
    );
    for (const [key, want] of [
      ["Control", [0, 1]],
      ["Meta", []],
    ]) {
      await page.keyboard.down(key);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + width, y, { steps: 6 });
      await page.mouse.up();
      await page.keyboard.up(key);
      assert.deepEqual(await selected(), want);
    }
    await page.mouse.move(x, y);
    await grid.evaluate((e) => {
      e.addEventListener("pointerdown", (p) => {
        e.dataset.testPointer = String(p.pointerId);
      }, { once: true });
    });
    await page.mouse.down();
    await grid.evaluate((e) => {
      e.dispatchEvent(new PointerEvent("pointercancel", {
        bubbles: true,
        pointerId: Number(e.dataset.testPointer),
        isPrimary: true,
      }));
    });
    await page.mouse.up();
    assert.deepEqual(await selected(), []);

    await page.keyboard.down("Alt");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 28, y + 23, { steps: 3 });
    await page.mouse.up();
    await page.keyboard.up("Alt");
    const panned = await grid.boundingBox();
    assert(Math.abs(panned.x - rect.x + 28) < 1);
    assert(Math.abs(panned.y - rect.y - 23) < 1);
    assert.deepEqual(await selected(), []);
  }));
