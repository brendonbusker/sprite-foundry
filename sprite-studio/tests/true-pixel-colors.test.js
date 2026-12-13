import assert from "node:assert/strict";
import { test } from "node:test";
import { withStudio } from "./browser.js";

test("output color removal matches sampled soft-alpha RGB and updates tight bounds", () =>
  withStudio(async (page) => {
    const result = await page.evaluate(async () => {
      const { convertPixels } = await import("./true-pixel-engine.js");
      const read = (canvas) =>
        canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      const hexAt = (data, offset) =>
        "#" +
        Array.from(data.slice(offset, offset + 3), (value) =>
          value.toString(16).padStart(2, "0"),
        ).join("");
      const sources = [1, 2].map((kept) => {
        const canvas = document.createElement("canvas");
        canvas.width = 4;
        canvas.height = 1;
        const ctx = canvas.getContext("2d");
        const image = ctx.createImageData(4, 1);
        for (let x = 0; x < 4; x++) {
          const green = [56, 183, 100, x === 0 ? 51 : 255];
          image.data.set(x === kept ? [255, 205, 117, 255] : green, x * 4);
        }
        ctx.putImageData(image, 0, 0);
        return canvas;
      });
      const settings = {
        width: 4,
        height: 1,
        palette: "Sweetie-16",
        hardAlpha: false,
        dither: "ordered",
        intensity: 20,
      };
      const { frames } = await convertPixels(sources, settings);
      const baseline = frames.map(read);
      const translucent = hexAt(baseline[0], 0);
      const opaque = hexAt(baseline[0], 12);
      const masked = await convertPixels(sources, {
        ...settings,
        removedColors: [translucent],
      });
      const exact = masked.frames.every((frame, n) => {
        const expected = baseline[n].slice();
        for (let p = 0; p < expected.length; p += 4)
          if (hexAt(expected, p) === translucent) expected.fill(0, p, p + 4);
        return read(frame).every((value, i) => value === expected[i]);
      });
      const tight = await convertPixels(sources, {
        ...settings,
        fit: "tight",
        removedColors: [translucent, opaque],
      });
      const restored = await convertPixels(sources, settings);
      return {
        exact,
        alpha: baseline[0][3],
        bounds: tight.geometry.map((g) => g.output),
        restored: restored.frames.every((f, n) =>
          read(f).every((v, i) => v === baseline[n][i]),
        ),
      };
    });
    assert(result.alpha > 0 && result.alpha < 255);
    assert(result.exact);
    assert.deepEqual(result.bounds, [
      { x: 1, y: 0, w: 1, h: 1 },
      { x: 2, y: 0, w: 1, h: 1 },
    ]);
    assert(result.restored);
  }));
