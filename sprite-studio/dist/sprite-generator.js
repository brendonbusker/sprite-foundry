// Original indexed pixel patterns. Each symbol is a palette role, so a palette
// change recolors the highlights and shadows together and keeps the silhouette.
const patterns = {
  knight: [
    "........a........",
    "......aaahh......",
    ".....aahhaa......",
    "......abbbb......",
    "....bbmmmmbbb....",
    "...bmHHHHmmmmb..",
    "...bHmmmHHmmmmb.",
    "...bmmbbbbbbmmb..",
    "...bmmbggggbmmb..",
    "....bmbbkggbmb...",
    ".....bmmmmmbb....",
    "...bbbaaaaabbb...",
    "..bHmmhhaahmmmb..",
    "..bmmhaaaahmmmb..",
    "...bbhaaahmbbb...",
    "....bmmmmmmmb....",
    "....baagggaab....",
    "....bbmmmmmbb....",
    ".....bmmmmb......",
    "....bbmmbmmbb....",
    "...bmmmbbmmmb...",
  ],
  mage: [
    "..........bb.....",
    ".........bhhb....",
    "........bhahb....",
    ".......bhaab.....",
    "......bhaaaab....",
    ".....bhaaaaab....",
    "....bhagggaaab...",
    "..bbHHHHHHHHHbb..",
    ".bhhahaaaaaahhhb.",
    "...bbgggggkbb....",
    "....bggbkggb.....",
    "....bHggggHb.....",
    "...bhahHhhahb....",
    "..bhaahhhhaahb...",
    "..bhagggggaaab...",
    "...bhaahaahab....",
    "...bhaaaaaaab....",
    "..bhaaaaaaaahb...",
    "..bhhaaaahhaab...",
    ".bhhhhhaaaaahhb..",
    "..bbbbb.bbbbb....",
  ],
  ranger: [
    ".........bb..bb..",
    "......bbbhabbbh..",
    ".....bhaaaabhbb..",
    "....bhhaaahhb....",
    "...bhhaaaahab....",
    "..bhhaaaahhaab...",
    "..bhhhHHHHHHhb...",
    "...bbggggggbb....",
    "...bgggbkgggb....",
    "....bggggggb.....",
    ".....bggggb......",
    "...bbhaaaahbb....",
    "..bHhaahggahab...",
    "..bhaaahggaaab...",
    "...bagggaaabb....",
    "....bgggaaab.....",
    "....bhaaaahb.....",
    "....bbggggbb.....",
    ".....bmaamb.....",
    "....bbmaammb....",
    "...bmmmb.bmmmb...",
  ],
  robot: [
    ".......gg........",
    ".......bb........",
    ".......bm........",
    "....bbbbbbbb.....",
    "...bHHHmmmmmb....",
    "..bHmmmmmmmmmb...",
    "..bmmbbbbbbmmb...",
    "..bmmbhhhgbmmb...",
    "..bmmbbbbbbmmb...",
    "...bmmHHHmmmb....",
    "....bbmmmmbb.....",
    "..bbbaaaaabbb....",
    ".bHHbmhhahbmHb...",
    ".bHmbmhaahbmmb...",
    "..bmbmgggmbmb....",
    "..bmbmgggmbmb....",
    "...bbaaaaabb.....",
    "....bmmmbmb......",
    "....bmmm.mb......",
    "...bbmmb.bmbb....",
    "...bmmmb.bmmmb...",
  ],
  cat: [
    "..bb.......bb....",
    "..bgb.....bgb....",
    "..bggbbbbbggb....",
    "..bhaaaaaaahb....",
    ".bhhahaaaaahhb...",
    ".bhaaHaaaahaab...",
    ".bhabbhaabhhab...",
    ".bhakghaakghab...",
    "..bhhHHggHHhb....",
    "...bhHHggHHb.....",
    "....bbgggbb......",
    "....bhhhhhab.....",
    "...bhaahhaahb....",
    "b..bhaahhaahb....",
    "hbbhaahhhhaahb...",
    ".hhbaahhhhaahb...",
    "..bbhaaaaaaahb...",
    "...bbhhaahhhb....",
    "....bbbb.bbbb....",
  ],
  dragon: [
    "......bb..b......",
    "......bgbbgb.....",
    "....bbbhaahb.....",
    "...bhhhaaaahbb...",
    "...bhabkgaaahhb..",
    "....bhggaaahhhhb.",
    "..b.bhgggggggbb..",
    ".bgb.bhhaahbb....",
    "bghgbbhhaahb.....",
    "bahhaahhaahbb....",
    "bahhaahhagggb....",
    ".bhaahhaaggghb...",
    "..bhhhaaaggghb...",
    "...bbhaaaggghb.b.",
    "....bhhaaagghbbh.",
    "....bhhhaaahhaab.",
    "....bbhhaahhbbb..",
    "...bhhhb.bhhhb...",
    "...bbbb...bbbb...",
  ],
  mushroom: [
    "......bbbb.......",
    "....bbhhhabb.....",
    "...bhhhHHaaab....",
    "..bHHhaHHaaaab...",
    "..bHHhaaaaHHab...",
    ".bhhaaaaaaHHhab..",
    ".bhhaaHHaaaaaab..",
    "bhhhhaHHaaaHHhab.",
    "bHHhhhhhhhaHHhab.",
    ".bbHHHHHHHHHHbb..",
    "...bbbggggbbb....",
    "....bHgggggb.....",
    "....bHgbkggb.....",
    "....bHgggggb.....",
    "...bHHgggggHb....",
    "...bHHHggggHb....",
    "....bbggggbb.....",
    "...bggb..bggb....",
  ],
  slime: [
    ".....bb..b.......",
    "....bhaabhb......",
    "....bhaaahb......",
    ".....baahbb......",
    "....bbhaahbbb....",
    "...bhhhhhaaaab...",
    "..bhhHHhaaaaaab..",
    "..bhHHhhaaaaaab..",
    ".bhhhhaaaaaaaaab.",
    ".bhaabbaaaabbaab.",
    ".bhaaHbaaaaHbaab.",
    "bhhaaaaaaggaaaahb",
    "bhhhaaaggggaaaahb",
    ".bHHhhhhhhhhhhhb.",
    "..bbbbbbbbbbbbb..",
  ],
  ghost: [
    "......bbbbb......",
    "....bbHHhhabb....",
    "...bHHhhhaaaab...",
    "..bHHhhhhaaaaab..",
    "..bHhhhhhhaaaab..",
    ".bHHhhbbhhbbaaab.",
    ".bHhhbkbhbkbhaab.",
    ".bHhhbbhhhbbhaab.",
    "..bHhhhggghhhaab.",
    ".bbHhhhhhhhaaabb.",
    "bHHhhhhaaaaahahb.",
    ".bbHhhhaaaaaahhb.",
    "...bHhhhaaaaahhb.",
    "...bHhhhhaaahhb..",
    "..bHhhHhhahhhhb..",
    "..bhbb.bhhbbhhb..",
    "...b....bb..bb...",
  ],
  bat: [
    ".bb...........bb.",
    ".bhb...b.b...bhb.",
    ".bhhb.bhbhb.bhhb.",
    ".bhahbbhahbbhahb.",
    "bhaaahbaaaabhaaab",
    "bhhhaabgkagbaaahb",
    "bhahhbbggggbbhahb",
    "bhb.bbhhgghbb.bhb",
    ".b...bhhhhhab..b.",
    "......bhhhhb.....",
    ".......bbbb......",
  ],
  potion: [
    ".....bbbbbb......",
    ".....bggggb......",
    ".....bggggb......",
    "....bHHHHHHb.....",
    ".....bHmmmb......",
    ".....bHmmmb......",
    "....bHHmmmmb.....",
    "...bHHmmmmmmb....",
    "..bHHmmmmmHHmb...",
    ".bHHmmaaaaaahmb..",
    ".bHHmaaHaaahahb..",
    ".bHHmaHHaaahahb..",
    ".bHmmhaaaaaahhb..",
    ".bHmmaaaaaahhmb..",
    "..bmmhhhaahhmb...",
    "...bHHHHHHmmb....",
    "....bbbbbbbb.....",
  ],
  wisp: [
    ".........bb......",
    "........bHb......",
    ".......bhhb......",
    "....b.bahab......",
    "...bhbhaaab.b....",
    "..bhahhaaabhab...",
    "..bhaahaaaaaab...",
    ".bhhhaaaaaaaahb..",
    ".bhhaaghhgaahhb..",
    ".bhhaaHHHHaaahb..",
    "..bhaHHggHHaab...",
    "...bhHHggHHhb....",
    "....bhHHHHhb.....",
    ".....bbbbbb......",
  ],
};
export const archetypes = Object.keys(patterns);
export const motions = [
  "Still",
  "Idle",
  "Walk",
  "Run",
  "Jump",
  "Attack",
  "Block",
  "Cast",
  "Hit",
  "Fall",
  "Fly",
  "Spin",
];
const words = {
  knight: /knight|warrior|viking|soldier|samurai|sword|paladin/i,
  mage: /witch|mage|wizard|sorcer|magic|warlock/i,
  ranger: /archer|ranger|elf|rogue|forest|scout/i,
  robot: /robot|mech|droid|cyborg/i,
  cat: /cat|kitten|fox|tiger|feline/i,
  dragon: /dragon|lizard|dinosaur|drake/i,
  mushroom: /mushroom|fungus|toadstool/i,
  slime: /slime|blob|jelly/i,
  ghost: /ghost|phantom|spirit|specter/i,
  bat: /bat|vampire/i,
  potion: /potion|bottle|elixir|flask/i,
  wisp: /fire|flame|wisp|orb|projectile/i,
};
export const palettes = {
  Iris: "#8954cf",
  Tide: "#378db7",
  Ember: "#da643d",
  Rose: "#d55885",
  Moss: "#54996c",
  Honey: "#c89435",
  Frost: "#62b7c4",
  Slate: "#6a758f",
};
const hues = {
  red: "#c84642",
  blue: "#467cbb",
  green: "#4d9c62",
  black: "#526179",
  white: "#a6b2c7",
  purple: palettes.Iris,
  violet: palettes.Iris,
  pink: palettes.Rose,
  orange: palettes.Ember,
  gold: palettes.Honey,
  yellow: "#e1b63c",
  teal: palettes.Frost,
  cyan: palettes.Frost,
};
function hash(s) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
}
function blend(a, b, t) {
  const v = (n) => [1, 3, 5].map((i) => parseInt(n.slice(i, i + 2), 16));
  const av = v(a),
    bv = v(b);
  return (
    "#" +
    av
      .map((n, i) =>
        Math.round(n + (bv[i] - n) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
function canvas(w, h) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  return el;
}
function pickType(s, h) {
  return (
    Object.keys(words).find((k) => words[k].test(s)) ||
    archetypes[h % archetypes.length]
  );
}
export function inferMotion(prompt, fallback = "Idle") {
  const map = {
    Walk: /walk|stride/i,
    Run: /run|sprint/i,
    Jump: /jump|leap|hop/i,
    Attack: /attack|slash|thrust|swing|strike/i,
    Block: /block|defend/i,
    Cast: /cast|spell/i,
    Hit: /hit|recoil/i,
    Fall: /fall|death/i,
    Fly: /fly|float|flap/i,
    Spin: /spin|turn/i,
    Still: /still|stationary/i,
  };
  return Object.entries(map).find(([, r]) => r.test(prompt))?.[0] || fallback;
}
export function buildCharacter(settings) {
  const {
    prompt = "",
    seed = 1,
    palette = "Prompt",
    type = "Prompt",
  } = settings;
  const h = hash(prompt + "|" + seed);
  const species = type === "Prompt" ? pickType(prompt, h) : type;
  const named = Object.keys(hues).find((k) =>
    new RegExp("\\b" + k + "\\b", "i").test(prompt),
  );
  const accent =
    palettes[palette] ||
    (palette === "Custom" ? settings.color : null) ||
    prompt.match(/#[0-9a-f]{6}\b/i)?.[0] ||
    hues[named] ||
    Object.values(palettes)[h % 8];
  const ink = blend(accent, "#161429", 0.82);
  const colors = {
    b: ink,
    a: blend(accent, "#171924", 0.12),
    h: blend(accent, "#fff1cd", 0.32),
    H: "#fff2d5",
    k: "#191927",
    m: ["#81a0b7", "#a1a1b7", "#839da4"][h % 3],
    g: ["#e8ac76", "#c68d69", "#e4bd86", "#b38269"][(h >>> 4) % 4],
  };
  if (["slime", "dragon", "wisp", "bat"].includes(species))
    colors.g = blend(accent, "#f7dc86", 0.64);
  const pattern = patterns[species] || patterns.mage;
  const img = canvas(23, 25),
    ctx = img.getContext("2d");
  const dx = 2 + ((h >>> 7) % 2),
    dy = 24 - pattern.length;
  pattern.forEach((row, y) =>
    Array.from(row).forEach((pixel, x) => {
      if (colors[pixel]) {
        ctx.fillStyle = colors[pixel];
        ctx.fillRect(x + dx, y + dy, 1, 1);
      }
    }),
  );
  if (/crown|royal|king|queen/i.test(prompt)) {
    ctx.fillStyle = "#e4ab42";
    ctx.fillRect(dx + 4, dy, 7, 2);
    for (const x of [4, 7, 10]) ctx.fillRect(dx + x, dy - 1, 1, 2);
  }
  if (/spark|enchanted|glow|star/i.test(prompt)) {
    ctx.fillStyle = "#eac960";
    for (let i = 0; i < 3; i++) {
      const x = [0, 19, 21][i],
        y = 3 + ((h >>> (i * 4)) % 11);
      ctx.fillRect(x, y, 3, 1);
      ctx.fillRect(x + 1, y - 1, 1, 3);
    }
  }
  return { image: img, name: species, accent, ink };
}
// Image-space poses retain the original pixels of uploaded character artwork.
export function animateSource(source, settings = {}, character = null) {
  const motion = settings.motion || "Idle",
    still = motion === "Still",
    count = still ? 1 : Math.max(2, Math.min(32, Number(settings.count) || 8));
  const frameSize = Math.max(16, Math.min(512, Number(settings.size) || 64)),
    aspect = settings.aspect || "1:1";
  const [aw, ah] = aspect.split(":").map(Number);
  const width = Math.round(frameSize * Math.min(1, aw / ah)),
    height = Math.round(frameSize * Math.min(1, ah / aw));
  const frames = [],
    flip = settings.facing === "Left",
    side = Math.min(width, height),
    facing = flip ? -1 : 1;
  const sourceScale = Math.min(
    (width * 0.76) / source.width,
    (height * 0.75) / source.height,
  );
  const wholeScale = Math.max(
    1,
    Math.min(
      Math.round(sourceScale),
      Math.floor((width * 0.92) / source.width),
      Math.floor((height * 0.91) / source.height),
    ),
  );
  const scale = character && sourceScale >= 1 ? wholeScale : sourceScale;
  const w = Math.max(1, Math.round(source.width * scale)),
    h = Math.max(1, Math.round(source.height * scale));
  for (let i = 0; i < count; i++) {
    const img = canvas(width, height),
      c = img.getContext("2d");
    c.imageSmoothingEnabled = false;
    if (settings.background && settings.background !== "Transparent") {
      c.fillStyle =
        settings.background === "Green screen"
          ? "#00c34c"
          : settings.background === "Blue screen"
            ? "#1546e3"
            : settings.background;
      c.fillRect(0, 0, width, height);
    }
    const phase = (i / count) * Math.PI * 2,
      wave = Math.sin(phase),
      pulse = (1 - Math.cos(phase)) / 2;
    let sx = 1,
      sy = 1,
      y = 0,
      x = 0,
      angle = 0,
      step = 0;
    switch (motion) {
      case "Idle":
        sy = 1 + 0.037 * wave;
        sx = 1 - 0.018 * wave;
        break;
      case "Run":
      case "Walk": {
        const power = motion === "Run" ? 1 : 0.65;
        y = -Math.abs(wave) * 0.085 * side * power;
        step = wave * power;
        angle = (motion === "Run" ? 0.09 : 0.03) + 0.025 * wave;
        break;
      }
      case "Jump":
        y = -side * 0.22 * pulse;
        sy = 1 + 0.06 * wave;
        sx = 1 - 0.07 * wave;
        break;
      case "Attack":
        x = side * 0.15 * pulse;
        angle = 0.15 * pulse - 0.035;
        step = 0.55 * pulse;
        break;
      case "Block":
        sx = 1 + 0.09 * pulse;
        sy = 1 - 0.12 * pulse;
        angle = -0.05 * pulse;
        break;
      case "Cast":
        y = -side * 0.045 * pulse;
        angle = -0.055 * pulse;
        break;
      case "Hit":
        x = -side * 0.09 * pulse;
        angle = -0.15 * pulse;
        break;
      case "Fall": {
        const t = i / (count - 1);
        angle = 1.48 * t;
        sy = 1 - 0.22 * t;
        y = -side * 0.23 * t;
        break;
      }
      case "Fly":
        y = -side * 0.12 * pulse;
        sy = 1 + 0.06 * wave;
        break;
      case "Spin":
        sx = Math.cos(phase);
        break;
    }
    c.save();
    c.translate(
      Math.round(width * 0.49 + x * facing),
      Math.round(height * 0.87 + y),
    );
    c.scale(facing, 1);
    c.rotate(angle);
    c.scale(sx, sy);
    if (step) {
      for (let row = 0; row < source.height; row++) {
        const top = row / source.height,
          leg = Math.max(0, (top - 0.63) / 0.37),
          arm = Math.sin(Math.max(0, (top - 0.28) / 0.38) * Math.PI) * 0.1;
        const dx = Math.round((leg * step + arm * step) * w * 0.19),
          left = Math.floor(source.width / 2),
          outLeft = Math.round((w * left) / source.width);
        const y0 = Math.round((row * h) / source.height) - h,
          rowH =
            Math.round(((row + 1) * h) / source.height) -
            Math.round((row * h) / source.height);
        if (rowH) {
          c.drawImage(
            source,
            0,
            row,
            left,
            1,
            -Math.floor(w / 2) + dx,
            y0,
            outLeft,
            rowH,
          );
          c.drawImage(
            source,
            left,
            row,
            source.width - left,
            1,
            -Math.floor(w / 2) + outLeft - dx,
            y0,
            w - outLeft,
            rowH,
          );
        }
      }
    } else c.drawImage(source, -Math.floor(w / 2), -h, w, h);
    if (character?.name === "knight" || character?.name === "mage") {
      c.save();
      c.translate(w * 0.22, -h * 0.37);
      c.rotate(
        motion === "Attack"
          ? -1.3 * pulse - 0.2
          : motion === "Block"
            ? -0.9 * pulse
            : motion === "Cast"
              ? -0.55 * pulse
              : wave * 0.065,
      );
      const u = Math.max(1, Math.round(w / 21));
      if (character.name === "knight") {
        c.fillStyle = character.ink;
        c.fillRect(0, -7 * u, 2 * u, 10 * u);
        c.fillStyle = "#cadfe0";
        c.fillRect(0, -8 * u, u, 7 * u);
        c.fillStyle = "#f1ce74";
        c.fillRect(-u, -u, 4 * u, u);
      } else {
        c.fillStyle = "#865e4e";
        c.fillRect(0, -7 * u, u, 11 * u);
        c.fillStyle = character.accent;
        c.fillRect(-u, -9 * u, 3 * u, 3 * u);
        c.fillStyle = "#fff2d5";
        c.fillRect(-u, -9 * u, u, u);
      }
      c.restore();
    }
    c.restore();
    if (motion === "Cast" && pulse > 0.12) {
      const u = Math.max(1, Math.round(side / 32)),
        tx = Math.round(width * 0.5 + facing * side * (0.14 + pulse * 0.26)),
        ty = Math.round(height * 0.53 - Math.sin(phase) * side * 0.08);
      c.fillStyle = character?.accent || "#9f78e7";
      c.fillRect(tx - 2 * u, ty - u, 4 * u, 2 * u);
      c.fillRect(tx - u, ty - 2 * u, 2 * u, 4 * u);
      c.fillStyle = "#fff5c3";
      c.fillRect(tx - u, ty - u, 2 * u, 2 * u);
    }
    frames.push(img);
  }
  return frames;
}
