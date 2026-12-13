import { isAbsolute } from "node:path";
import { z } from "zod";
import { backdropNames } from "../sprite-studio/dist/shared/backdrops.js";
import { maxGapFillArea, pixelDefaults, presets } from "../sprite-studio/dist/true-pixel-engine.js";

const integer = (min, max) => z.int().min(min).max(max);
const percent = integer(0, 100);
const fps = z.number().min(0.1).max(120);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit hex color such as #00ff00");
const absolutePath = z.string().min(1).refine(isAbsolute, "Use an absolute local filesystem path");
const palette = z.enum(["Auto extract", "GBA", "SNES", ...Object.keys(presets)]);
const backdrop = z.enum(["Transparent", ...backdropNames]);
const background = z.enum(["keep", "auto", "green", "blue", "color", "neural"]);
const dither = z.enum(["none", "ordered", "floyd"]);

const conversion = {
  width: integer(1, 512).describe("Output frame width in pixels."),
  height: integer(1, 512).describe("Output frame height in pixels."),
  fit: z.enum(["animation", "tight", "stretch"]).describe("Use animation for a fixed canvas."),
  align: z.enum(["center", "feet"]),
  sampling: z.enum(["area", "nearest", "mode"]).describe("Image downsampling method."),
  cap: z.union([z.literal(256), z.literal(512), z.literal(768), z.literal(1024)]),
  palette,
  colors: integer(2, 256).describe("Maximum auto-extracted colors."),
  gbaEntries: z.union([z.literal(16), z.literal(256)]),
  shared: z.boolean().describe("Share one extracted palette across frames."),
  dither: dither.describe("ordered is ordered Bayer, floyd is Floyd–Steinberg."),
  intensity: percent.describe("Dither strength in percent. For 20% use 20."),
  edge: z.boolean(),
  edgeStrength: integer(1, 200),
  outline: z.boolean(),
  outlineColor: color,
  outlineThreshold: integer(5, 90),
  outlineOpacity: integer(10, 100),
  contrast: integer(-80, 80),
  brightness: integer(-80, 80),
  background: background.describe("Use green for green screen or color with an explicit key."),
  key: color,
  tolerance: percent,
  prekey: z.boolean().describe("Remove background before downsampling."),
  despill: z.boolean(),
  passes: integer(1, 30).describe("Spill cleanup reach in pixels."),
  hardAlpha: z.boolean(),
  alphaCutoff: integer(1, 255),
  removedColors: z.array(color).max(256).describe("Erase exact output palette colors across all frames."),
  gapFillMaxArea: integer(0, maxGapFillArea).describe("Maximum area of each enclosed hole in output pixels. Zero disables repair."),
  temporal: z.boolean(),
  stability: percent.describe("Temporal smoothing strength."),
  fps: fps.describe("Atlas playback rate and default video sampling rate. GIF encodes centisecond delays, up to 100 FPS."),
  loop: z.boolean(),
};

const renderFields = {
  ...conversion,
  samplingFps: fps.describe("Video samples per second when sampling by rate. Defaults to fps."),
  start: z.number().nonnegative().describe("Inclusive video start in seconds."),
  end: z.number().positive().describe("Exclusive video end in seconds. Defaults to clip duration."),
  targetFrames: integer(1, 1200).describe("Extract this many equally spaced video frames across the selected time range. Overrides samplingFps and step."),
  step: integer(1, 1000).describe("Take every Nth sample when sampling by rate."),
  maxSide: integer(0, 16384).describe("Longest imported side in pixels. Zero keeps the native dimensions."),
  columns: integer(1, 1200).describe("Atlas columns, up to the decoded frame count. Defaults to a roughly square grid."),
  gifBackdrop: backdrop.describe("GIF background. The PNG sheet always preserves alpha."),
  gifBackdropColor: color.describe("Color for a Custom GIF backdrop."),
};

export const renderDefaults = {
  ...Object.fromEntries(Object.keys(conversion).map(key => [key, pixelDefaults[key]])),
  start: 0,
  step: 1,
  maxSide: 512,
  gifBackdrop: "White",
  gifBackdropColor: "#36304c",
};

export const catalog = {
  palettes: palette.options,
  backgrounds: background.options,
  dithering: { none: "None", ordered: "Ordered Bayer", floyd: "Floyd–Steinberg" },
  gifBackdrops: backdrop.options,
  defaults: renderDefaults,
  dynamicDefaults: { samplingFps: "fps", end: "Clip duration", columns: "Ceiling of the square root of frame count" },
};

const settingsSchema = z.strictObject(renderFields).partial().refine(
  options => options.end === undefined || options.end > (options.start ?? 0),
  { path: ["end"], message: "The end time must be later than the start time" },
);

export const renderInput = z.strictObject({
  inputPath: absolutePath.describe("Absolute path to the local source clip or image."),
  outputDir: absolutePath.describe("New directory for this render. Use a distinct directory for each variant."),
  settings: settingsSchema.optional().describe("Sprite Foundry settings. Use list_sprite_settings for defaults."),
});

export const inspectInput = z.strictObject({
  outputDir: absolutePath.describe("Output directory created by render_sprite."),
  frame: integer(1, 1200).describe("One-based frame number, matching the labels on the contact sheet."),
  crop: z.strictObject({
    x: integer(0, 511), y: integer(0, 511), width: integer(1, 512), height: integer(1, 512),
  }).optional().describe("Optional rectangle in native output-frame pixels, relative to the top left."),
  scale: integer(1, 8).optional().describe("Nearest-neighbor zoom, from 1× to 8×."),
  backdrop: backdrop.optional().describe("Backdrop for this inspection only. Defaults to White."),
  backdropColor: color.optional().describe("Color for a Custom inspection backdrop."),
});
