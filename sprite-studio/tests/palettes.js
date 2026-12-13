import { convertPixels, presets } from "../dist/true-pixel-engine.js";
import { exportFrames, newCanvas } from "../dist/pipeline.js";

function fixture(width, height, rgba) {
  const canvas = newCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const image = ctx.createImageData(width, height);
  for (let i = 0; i < width * height; i++) image.data.set(rgba(i), i * 4);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

const pixels = (c) =>
  c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const rgb = (data, i) => data.subarray(i * 4, i * 4 + 3).join(",");
const convert = (frames, options) =>
  convertPixels(frames, {
    width: frames[0].width,
    height: frames[0].height,
    sampling: "nearest",
    ...options,
  });
function assert(ok, message) {
  if (!ok) throw new Error(message);
}

let completed = 0,
  failures = 0;
async function check(label, run) {
  const row = document.createElement("li");
  document.querySelector("#results").append(row);
  try {
    await run();
    row.textContent = "Passed — " + label;
  } catch (error) {
    failures++;
    row.dataset.result = "failed";
    row.textContent = "Failed — " + label + ". " + error.message;
  }
  completed++;
}

await check("Named presets reproduce every swatch", async () => {
  const references = {
    "PICO-8": [16, [255, 0, 77]],
    "Sweetie-16": [16, [239, 125, 87]],
    "Endesga 32": [32, [190, 74, 47]],
    "Neon 5": [5, [79, 221, 206]],
    SLSO8: [8, [255, 170, 94]],
    "Game Boy": [4, [15, 56, 15]],
    CGA: [16, [170, 85, 0]],
    NES: [54, [0, 60, 118]],
    Grayscale: [8, [73, 73, 73]],
    "1-bit": [2, [255, 255, 255]],
  };
  for (const [name, [size, knownSwatch]] of Object.entries(references)) {
    const palette = presets[name];
    assert(palette?.length === size, name + " swatch count changed");
    assert(
      palette.some((swatch) => equal(swatch, knownSwatch)),
      name + " reference swatch missing",
    );
    const source = fixture(size, 1, (i) => [...palette[i], 255]);
    const result = await convert([source], { palette: name, colors: 2 });
    assert(
      equal(pixels(source), pixels(result.frames[0])),
      name + " changed an exact swatch",
    );
  }
  const grays = fixture(2, 1, (i) => (i ? [98, 98, 98, 255] : [0, 0, 0, 255]));
  const result = await convert([grays], { palette: "NES" });
  assert(
    equal(pixels(grays), pixels(result.frames[0])),
    "NES changed black or neutral gray",
  );
});

await check(
  "Transparent pixels consume no adaptive palette entries",
  async () => {
    const source = fixture(32, 8, (i) => {
      if (i === 0) return [255, 0, 0, 255];
      if (i === 1) return [0, 0, 255, 128];
      return i % 2 ? [0, 255, 255, 100] : [255, 0, 255, 127];
    });
    const result = await convert([source], {
      palette: "Auto extract",
      colors: 2,
      alphaCutoff: 128,
    });
    const data = pixels(result.frames[0]);
    assert(
      equal(data.subarray(0, 8), [255, 0, 0, 255, 0, 0, 255, 255]),
      "Lost opaque red or blue at the cutoff",
    );
    for (let a = 11; a < data.length; a += 4)
      assert(data[a] === 0, "Kept a pixel below the cutoff");
  },
);

await check(
  "Adaptive palettes preserve repeating sprite textures",
  async () => {
    const red = [236, 44, 44, 255];
    const blue = [32, 112, 240, 255];
    const source = fixture(256, 256, (i) => {
      if (i === 0) return [24, 216, 104, 255];
      return i % 2 === 0 ? red : blue;
    });
    const { frames } = await convert([source], {
      palette: "Auto extract",
      colors: 2,
    });
    const data = pixels(frames[0]);
    const blueStripe = data.subarray(4, 8);
    const redStripe = data.subarray(8, 12);
    assert(
      blueStripe[2] > blueStripe[0] && redStripe[0] > redStripe[2],
      "A dominant stripe color disappeared during sampling",
    );
  },
);

await check(
  "Temporal smoothing respects the current frame’s palette",
  async () => {
    const outside = fixture(16, 8, (i) =>
      i % 2 ? [168, 54, 80, 255] : [80, 100, 128, 255],
    );
    const middle = fixture(16, 8, (i) =>
      i % 2 ? [220, 220, 210, 255] : [87, 109, 139, 255],
    );
    const result = await convert([outside, middle, outside], {
      palette: "Auto extract",
      colors: 2,
      shared: false,
      temporal: true,
      stability: 100,
      loop: false,
    });
    const expected = new Set(["220,220,210", "87,109,139"]);
    const data = pixels(result.frames[1]);
    for (let i = 0; i < data.length / 4; i++)
      assert(
        expected.has(rgb(data, i)),
        "Middle frame inherited a neighboring color",
      );
  },
);

await check(
  "GBA and SNES sprite palettes reserve transparency and use 5-bit channels",
  async () => {
    const channel = (n) => Math.round((n * 255) / 31);
    const grid = new Set(Array.from({ length: 32 }, (_, i) => channel(i)));
    for (const [name, entries] of [
      ["GBA", 16],
      ["GBA", 256],
      ["SNES", 16],
    ]) {
      const color = (i) => [channel(i % 32), channel(i >> 5), 255, i ? 255 : 0];
      const exact = fixture(entries, 1, color);
      // A previous GBA selection must never raise the SNES sprite bank limit.
      const options = {
        palette: name,
        gbaEntries: name === "SNES" ? 256 : entries,
      };
      const match = await convert([exact], options);
      assert(
        match.palette.length === entries - 1 &&
          equal(pixels(exact), pixels(match.frames[0])),
        "Lost a representable color in the " + entries + "-entry palette",
      );
      // One transparent pixel, followed by enough distinct RGB555 colors to exceed either limit.
      const source = fixture(32, 16, color);
      const { palette, frames } = await convert([source], options);
      assert(
        palette.length > (entries === 16 ? 1 : 15) &&
          palette.length <= entries - 1,
        entries + "-entry palette produced " + palette.length + " colors",
      );
      assert(
        palette.flat().every((c) => grid.has(c)),
        "Channel outside the RGB555 grid",
      );
      const data = pixels(frames[0]),
        swatches = new Set(palette.map((c) => c.join(",")));
      assert(data[3] === 0, "Transparent pixel became opaque");
      for (let i = 1; i < data.length / 4; i++)
        assert(
          data[i * 4 + 3] === 255 && swatches.has(rgb(data, i)),
          "Invalid " + name + " output pixel",
        );
    }
  },
);

await check(
  "SNES keeps one-bit alpha and respects animation palette scope",
  async () => {
    const alpha = [0, 63, 64, 192, 255];
    const sources = [0, 2].map((axis) =>
      fixture(35, 4, (i) => {
        const rgba = [0, 0, 0, alpha[i % alpha.length]];
        rgba[axis] = Math.round(((i % 35) * 255) / 34);
        return rgba;
      }),
    );
    const settings = { palette: "SNES", alphaCutoff: 64, hardAlpha: false };
    for (const shared of [true, false]) {
      for (const dither of ["none", "ordered", "floyd"]) {
        const { frames, palettes } = await convert(sources, {
          ...settings,
          shared,
          dither,
        });
        assert(
          (JSON.stringify(palettes[0]) === JSON.stringify(palettes[1])) ===
            shared,
          "Unexpected palette scope for " + dither,
        );
        frames.forEach((c, n) => {
          const data = pixels(c),
            swatches = new Set(palettes[n].map((v) => v.join(",")));
          assert(
            swatches.size > 1 && swatches.size <= 15,
            "Invalid SNES bank size",
          );
          for (let i = 0; i < data.length / 4; i++) {
            const visible = alpha[i % alpha.length] >= 64;
            assert(
              data[i * 4 + 3] === (visible ? 255 : 0),
              "Wrong alpha at the cutoff",
            );
            if (visible)
              assert(
                swatches.has(rgb(data, i)),
                "Dither produced an out-of-bank color",
              );
          }
        });
      }
    }
    const black = fixture(2, 1, (i) => [0, 0, 0, i ? 255 : 0]);
    const result = await convert([black], settings);
    assert(
      equal(pixels(black), pixels(result.frames[0])),
      "Opaque black lost its visible slot",
    );
  },
);

await check("Dithered preview survives PNG export and decode", async () => {
  const ramp = fixture(32, 16, (i) => {
    const gray = (i % 32) * 8;
    return [gray, gray, gray, i < 32 ? 0 : 255];
  });
  const plain = await convert([ramp], { palette: "1-bit", dither: "none" });
  const { frames } = await convert([ramp], {
    palette: "1-bit",
    dither: "floyd",
    intensity: 100,
  });
  const expected = pixels(frames[0]);
  assert(!equal(expected, pixels(plain.frames[0])), "Dithering had no effect");
  const { blob } = await exportFrames(frames, {
    format: "png",
    download: false,
  });
  const image = await createImageBitmap(blob);
  const decoded = newCanvas(image.width, image.height);
  decoded.getContext("2d").drawImage(image, 0, 0);
  image.close();
  assert(
    decoded.width === ramp.width && decoded.height === ramp.height,
    "PNG dimensions changed",
  );
  assert(
    equal(expected, pixels(decoded)),
    "Decoded RGBA pixels differ from the preview",
  );
});

const status = document.querySelector("#status");
status.dataset.result = failures ? "failed" : "passed";
status.textContent =
  completed - failures + " of " + completed + " checks passed.";
