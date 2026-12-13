import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { withStudio } from "./browser.js";

test("green-screen processing cleans mixed edges and preserves sprite details in the exported PNG", () =>
  withStudio(async (page) => {
    const fixture = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = 288;
      const ctx = c.getContext("2d");
      function rect(x, y, w, h, color) {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
      }
      rect(0, 0, 512, 288, "#05f903");
      rect(168, 50, 160, 190, "#60525e");
      // Mix 1/8 screen with 7/8 armor, as downsampling a silhouette edge can.
      rect(167, 50, 1, 190, "#556752");
      rect(190, 62, 70, 24, "#f4b667"); // hair
      rect(212, 86, 44, 30, "#bc794e"); // skin
      rect(220, 130, 16, 24, "#05f903"); // enclosed opening
      rect(328, 126, 67, 3, "#22f3f1"); // cyan weapon touching the screen
      rect(310, 160, 18, 12, "#4e654d"); // muted green fabric at the silhouette
      return c.toDataURL().split(",")[1];
    });
    const dialog = page.locator("dialog[open]").last();
    await page.locator("#import").click();
    await dialog.locator("[type=file]").setInputFiles({
      name: "green-screen.png",
      mimeType: "image/png",
      buffer: Buffer.from(fixture, "base64"),
    });
    await dialog
      .getByRole("button", { name: "Import frames", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });

    async function apply(connected, despill) {
      await page.locator("#process").click();
      await dialog.locator("[name=background]").selectOption("green");
      await dialog.locator("[name=connected]").setChecked(connected);
      await dialog.locator("[name=despill]").setChecked(despill);
      await dialog
        .getByRole("button", { name: "Apply to frames", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      return page.locator("#preview-art").evaluate((c) => {
        const ctx = c.getContext("2d");
        const pixel = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
        return {
          background: pixel(10, 20),
          fringe: pixel(167, 115),
          armor: pixel(170, 115),
          hair: pixel(200, 66),
          skin: pixel(220, 95),
          hole: pixel(226, 140),
          blade: pixel(380, 127),
          fabricEdge: pixel(327, 165),
          fabricCenter: pixel(318, 165),
        };
      });
    }
    const raw = await apply(false, false);
    assert.equal(raw.background[3], 0);
    assert.equal(raw.hole[3], 0);
    assert(raw.fringe[1] > Math.max(raw.fringe[0], raw.fringe[2]) + 12);
    const repaired = await apply(false, true);
    await page.locator("#undo").click();
    await page.locator("#undo").click();
    const connected = await apply(true, true);
    assert.equal(connected.background[3], 0);
    assert.deepEqual(connected.hole, [5, 249, 3, 255]);
    await page.locator("#undo").click();
    const clean = await apply(false, true);
    assert.equal(clean.hole[3], 0);
    assert.equal(clean.background[3], 0);
    for (const { fringe } of [clean, repaired]) {
      assert(fringe[3] > 200, "Lost the predominantly opaque armor edge");
      assert(
        fringe[1] <= Math.max(fringe[0], fringe[2]) + 5,
        "The edge still has green spill",
      );
    }
    assert.deepEqual(clean.armor, [96, 82, 94, 255]);
    assert.deepEqual(clean.hair, [244, 182, 103, 255]);
    assert.deepEqual(clean.skin, [188, 121, 78, 255]);
    assert.deepEqual(clean.blade, [34, 243, 241, 255]);
    assert.deepEqual(clean.fabricEdge, [78, 101, 77, 255]);
    assert.deepEqual(clean.fabricCenter, [78, 101, 77, 255]);

    await page.locator("#export").click();
    await dialog.locator("[name=format]").selectOption("frame");
    const pending = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Download", exact: true }).click();
    const png = await readFile(await (await pending).path());
    const matches = await page
      .locator("#preview-art")
      .evaluate(async (preview, bytes) => {
        const image = new Image();
        image.src = "data:image/png;base64," + bytes;
        await image.decode();
        const c = document.createElement("canvas");
        c.width = image.width;
        c.height = image.height;
        const ctx = c.getContext("2d");
        ctx.drawImage(image, 0, 0);
        const rgba = ctx.getImageData(0, 0, c.width, c.height).data;
        const expected = preview
          .getContext("2d")
          .getImageData(0, 0, c.width, c.height).data;
        if (c.width !== 512 || c.height !== 288) return false;
        for (let i = 0; i < rgba.length; i += 4) {
          const alpha = expected[i + 3];
          if (rgba[i + 3] !== alpha) return false;
          // Canvas PNG encoders can round translucent RGB during premultiplication.
          const tolerance = alpha === 255 ? 0 : 1;
          for (let channel = 0; channel < 3; channel++) {
            const delta = Math.abs(expected[i + channel] - rgba[i + channel]);
            if (Math.round((delta * alpha) / 255) > tolerance) return false;
          }
        }
        return true;
      }, png.toString("base64"));
    assert(matches, "Decoded frame PNG differs from the processed preview");
  }));
