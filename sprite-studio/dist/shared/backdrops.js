const solids = {
  Dark: "#352f42", Black: "#050505", Gray: "#98959e", White: "#ffffff",
  Magenta: "#e02cba", Green: "#00bd48",
};
const defaultCustom = "#36304c";

// Layers are in CSS painting order. Stops use percentages except in repeating
// stripes, where the period and stop positions are measured in native pixels.
const scenes = {
  Daytime: [
    { angle: 155, stops: [[72, "transparent"], [72, "#7bab7a"]] },
    { angle: 210, stops: [[68, "transparent"], [68, "#94ba87"]] },
    { angle: 180, stops: [[62, "#a4d8ed"], [63, "#dce9b0"], [75, "#dce9b0"], [76, "#8ca868"]] },
  ],
  "Night sky": [
    { center: [80, 18], stops: [[4, "#fff6bd"], [4.4, "#fff6bd00"]] },
    { center: [18, 12], stops: [[0.6, "#fbfdff"], [0.8, "#fbfdff00"]] },
    { center: [58, 26], stops: [[0.5, "#fbfdff"], [0.7, "#fbfdff00"]] },
    { angle: 180, stops: [[0, "#242440"], [100, "#4a4b75"]] },
  ],
  Ocean: [
    { angle: 176, period: 34, stops: [[0, "#faffff00"], [31, "#faffff00"], [32, "#faffff30"], [34, "#faffff00"]] },
    { angle: 180, stops: [[44, "#addbeb"], [45, "#6cabc0"], [57, "#6cabc0"], [59, "#3e849c"], [100, "#275b7f"]] },
  ],
  Dungeon: [
    { angle: 0, period: 24, stops: [[0, "#1614206b"], [2, "#1614206b"], [2, "#16142000"], [24, "#16142000"]] },
    { angle: 90, period: 46, stops: [[0, "#1614206b"], [2, "#1614206b"], [2, "#16142000"], [46, "#16142000"]] },
    { angle: 180, stops: [[0, "#555266"], [100, "#343348"]] },
  ],
};
export const backdropNames = ["Checker", ...Object.keys(solids), ...Object.keys(scenes), "Custom"];

function checkerColors(dark) {
  return dark ? ["#262236", "#2f2a42"] : ["#e5e3ed", "#efedf5"];
}

export function backdropCSS(name, { customColor = defaultCustom, dark = false } = {}) {
  if (name === "Checker") {
    const [a, b] = checkerColors(dark);
    return `repeating-conic-gradient(${a} 0 25%, ${b} 0 50%) 0 0 / 18px 18px`;
  }
  if (name === "Custom") return customColor;
  if (Object.hasOwn(solids, name)) return solids[name];
  if (!Object.hasOwn(scenes, name)) return "transparent";
  return scenes[name].map(({ center, angle, period, stops }) => {
    const gradient = center
      ? `radial-gradient(circle at ${center[0]}% ${center[1]}%`
      : `${period ? "repeating-" : ""}linear-gradient(${angle}deg`;
    return gradient + ", " + stops.map(([p, color]) => color + " " + p + (period ? "px" : "%")).join(", ") + ")";
  }).join(", ");
}

function canvasGradient(g, layer, w, h) {
  const { center, angle, period, stops } = layer;
  if (center) {
    const x = w * center[0] / 100, y = h * center[1] / 100;
    const farCorner = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
    const gradient = g.createRadialGradient(x, y, 0, x, y, farCorner);
    for (const [p, color] of stops) gradient.addColorStop(p / 100, color);
    return gradient;
  }
  const rad = angle * Math.PI / 180;
  const dx = Math.sin(rad), dy = -Math.cos(rad);
  // CSS gradients pass through the center and project the two farthest corners.
  const length = Math.abs(w * dx) + Math.abs(h * dy);
  const x = (w - length * dx) / 2, y = (h - length * dy) / 2;
  const span = period ? Math.ceil(length / period) * period : length;
  const gradient = g.createLinearGradient(x, y, x + dx * span, y + dy * span);
  if (period) {
    for (let offset = 0; offset < span; offset += period) {
      for (const [p, color] of stops) gradient.addColorStop((offset + p) / span, color);
    }
  } else {
    for (const [p, color] of stops) gradient.addColorStop(p / 100, color);
  }
  return gradient;
}

// When the context is scaled for a thumbnail, width and height specify the
// full frame's logical coordinate space, keeping pattern sizes consistent.
export function paintBackdrop(g, name, {
  customColor = defaultCustom, dark = false, width = g.canvas.width, height = g.canvas.height,
} = {}) {
  if (!width || !height || name === "Transparent" || !backdropNames.includes(name)) return;
  g.save();
  if (name === "Checker") {
    const [a, b] = checkerColors(dark);
    const tile = document.createElement("canvas");
    tile.width = tile.height = 18;
    const t = tile.getContext("2d");
    t.fillStyle = b;
    t.fillRect(0, 0, 18, 18);
    t.fillStyle = a;
    t.fillRect(9, 0, 9, 9);
    t.fillRect(0, 9, 9, 9);
    g.imageSmoothingEnabled = false;
    g.fillStyle = g.createPattern(tile, "repeat");
    g.fillRect(0, 0, width, height);
  } else if (Object.hasOwn(scenes, name)) {
    for (let i = scenes[name].length - 1; i >= 0; i--) {
      g.fillStyle = canvasGradient(g, scenes[name][i], width, height);
      g.fillRect(0, 0, width, height);
    }
  } else {
    g.fillStyle = name === "Custom" ? (/^#[0-9a-f]{6}$/i.test(customColor) ? customColor : defaultCustom) : solids[name];
    g.fillRect(0, 0, width, height);
  }
  g.restore();
}
