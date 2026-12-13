import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { withStudio } from "./browser.js";

test("gap slider live previews preserve temporal smoothing on fresh and reopened tight-cropped frames", () =>
  withStudio(async (page) => {
    await page.locator("#pixel-link").click();
    const tool = page.locator("#true-pixel-page");
    await tool.locator(".tp-thumb").first().waitFor();
    await tool.evaluate((el) => {
      const frames = Array.from({ length: 3 }, (_, i) => {
        const c = document.createElement("canvas");
        c.width = c.height = 64;
        const g = c.getContext("2d");
        g.fillStyle = "#29366f";
        g.fillRect(16, 16, 32, 32);
        if (i === 1) {
          g.fillStyle = "#333c57";
          g.fillRect(20, 21, 1, 1);
        }
        g.clearRect(23, 24, 2, 1);
        g.clearRect(21, 31, 5, 1);
        return c;
      });
      el._pixel.importClip({ name: "Temporal gaps", frames, fps: 12, loop: true });
    });
    const field = (key) => tool.locator('[data-setting="' + key + '"]');
    await tool.getByText("Animation stability", { exact: true }).click();
    await field("auto").uncheck();
    await tool.getByText("Detail & edges", { exact: true }).click();
    await field("palette").selectOption("Sweetie-16");
    await field("fit").selectOption("tight");
    await tool.locator('[data-frame="1"]').click();
    const gap = field("gapFillMaxArea");
    for (let i = 0; i < 4; i++) await gap.press("ArrowRight");
    const convert = tool.locator("[data-do=convert]");
    const readout = tool.locator("[data-dim=output]");
    const result = tool.locator('[data-cell="output"] canvas');
    const inspect = () => result.evaluate((c) => {
      const ctx = c.getContext("2d");
      const sample = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
      return [sample(4, 5), sample(7, 8), sample(5, 15)];
    });
    const navy = [41, 54, 111, 255], transparent = [0, 0, 0, 0];
    await convert.click();
    await tool.locator("[data-status]").filter({ hasText: "3 converted frames" }).waitFor();
    assert.deepEqual(await inspect(), [navy, navy, transparent]);

    await page.locator("#project-file").click();
    const dialog = page.locator("dialog[data-project-dialog]");
    const download = page.waitForEvent("download");
    await dialog.locator("[data-project-save]").click();
    const project = await readFile(await (await download).path());
    await dialog.waitFor({ state: "hidden" });
    for (const reopen of [false, true]) {
      if (reopen) {
        await page.locator("#project-file").click();
        await dialog.locator("input[type=file]").setInputFiles({
          name: "Gaps.spritefoundry", mimeType: "application/octet-stream", buffer: project,
        });
        await dialog.waitFor({ state: "hidden" });
      }
      assert.equal(await gap.inputValue(), "4");
      await gap.press("Home");
      await tool.locator('[data-cell="output"] .tp-overlay').filter({ hasText: "LIVE PREVIEW" }).waitFor();
      await readout.filter({ hasText: /^32 × 32 px$/ }).waitFor();
      assert.deepEqual(await inspect(), [navy, transparent, transparent]);
      await gap.press("End");
      await readout.filter({ hasText: "32 × 32 px · 7 pixels filled" }).waitFor();
      assert.deepEqual(await inspect(), [navy, navy, navy]);
      const preview = await result.evaluate((c) => c.toDataURL());
      await convert.click();
      await tool.locator("[data-status]").filter({ hasText: "3 converted frames" }).waitFor();
      assert.equal(await result.evaluate((c) => c.toDataURL()), preview);
    }
  }));
