export function canvas(width, height) {
  const result = document.createElement("canvas");
  result.width = width;
  result.height = height;
  return result;
}
export function copyFrame(source) {
  const result = canvas(source.width, source.height);
  result.getContext("2d").drawImage(source, 0, 0);
  return result;
}
export function makeAnimation(
  sources,
  motion,
  count,
  outputWidth,
  outputHeight,
  isFox = false,
) {
  if (!sources.length) return [];
  const result = [];
  for (let i = 0; i < count; i++) {
    const f =
      sources[
        Math.min(sources.length - 1, Math.floor((i * sources.length) / count))
      ];
    const width = outputWidth || f.width,
      height = outputHeight || f.height,
      frame = canvas(width, height),
      ctx = frame.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    const phase = (i * Math.PI * 2) / count,
      fit = Math.min(width / f.width, height / f.height);
    let w = Math.round(f.width * fit),
      h = Math.round(f.height * fit),
      x = 0,
      y = 0,
      tilt = 0,
      lean = 0;
    switch (motion) {
      case "idle":
        h += Math.round((1 - Math.cos(phase)) * height * 0.009);
        w -= Math.round((1 - Math.cos(phase)) * width * 0.004);
        break;
      case "hover":
        y = Math.round(-Math.sin(phase) * height * 0.055);
        break;
      case "bounce":
        y = -Math.round(Math.sin(phase / 2) * height * 0.15);
        h -= Math.round(Math.max(0, Math.cos(phase)) * height * 0.055);
        break;
      case "walk":
        y = -Math.round(Math.abs(Math.sin(phase)) * height * 0.032);
        lean = 0.045 * Math.sin(phase);
        break;
      case "run":
        y = -Math.round(Math.abs(Math.sin(phase)) * height * 0.065);
        lean = 0.065 * Math.sin(phase);
        tilt = Math.sin(phase) * 0.035;
        break;
      case "shake":
        x = Math.round(Math.sin(phase * 2) * width * 0.035);
        tilt = Math.sin(phase) * 0.04;
        break;
      case "spin":
        tilt = phase;
        break;
    }
    const baseX = Math.round((width - w) / 2),
      baseY = Math.round((height - f.height * fit) / 2 + (f.height * fit - h));
    ctx.translate(Math.round(width / 2) + x, Math.round(height / 2) + y);
    ctx.rotate(tilt);
    ctx.transform(1, 0, lean, 1, 0, 0);
    const left = baseX - Math.round(width / 2),
      top = baseY - Math.round(height / 2);
    if (isFox && motion === "idle") {
      // The outer tail and ears move separately while the paws stay planted.
      for (let c = 0; c < f.width; c++) {
        const a = Math.round((c * w) / f.width),
          b = Math.round(((c + 1) * w) / f.width);
        if (a === b) continue;
        const sway = Math.round(
          Math.sin(phase) * 3 * fit * Math.max(0, 1 - c / (f.width * 0.5)),
        );
        ctx.drawImage(f, c, 0, 1, f.height, left + a, top + sway, b - a, h);
      }
    } else ctx.drawImage(f, left, top, w, h);
    result.push(frame);
  }
  return result;
}
