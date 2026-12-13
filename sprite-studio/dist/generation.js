import { icon } from "./icons.js";
import {
  archetypes,
  motions,
  palettes,
  buildCharacter,
  animateSource,
  inferMotion,
} from "./sprite-generator.js";

const draftKey = "sprite-foundry.creation-draft.v1";
const defaults = {
  subject: "",
  style: "Pixel art",
  camera: "Three-quarter view",
  plate: "Green screen",
  shape: "1:1",
  margin: "25%",
  pose: "Relaxed standing pose",
  action: "Walk",
  motionText: "",
  length: "1",
  loop: true,
  steady: true,
  type: "Prompt",
  palette: "Prompt",
  color: "#8954cf",
  seed: "314",
  size: "64",
  count: "8",
  localMotion: "Idle",
  nativeBackdrop: "Transparent",
  face: "Right",
};
let draft = { ...defaults };
try {
  const saved = JSON.parse(localStorage.getItem(draftKey) || "{}");
  Object.keys(defaults).forEach((k) => {
    if (typeof saved[k] === typeof defaults[k]) draft[k] = saved[k];
  });
} catch {}
let customRef = null,
  liveDialog = null;
function remember() {
  try {
    localStorage.setItem(draftKey, JSON.stringify(draft));
  } catch {}
}
function el(tag, cls = "", content = "") {
  const item = document.createElement(tag);
  if (cls) item.className = cls;
  if (content) item.textContent = content;
  return item;
}
function button(label, cls = "", iconName = "") {
  const b = el("button", "gn-btn " + cls);
  b.type = "button";
  if (iconName) b.innerHTML = icon(iconName, 15);
  b.append(document.createTextNode(label));
  return b;
}
function heading(text) {
  return el("h3", "gn-heading", text);
}
function inlineLink(label, url) {
  const a = el("a", "gn-btn", label);
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
function field(label, input) {
  const l = el("label", "gn-field");
  l.append(el("span", "", label), input);
  return l;
}
function grid(...children) {
  const g = el("div", "gn-fields");
  g.append(...children);
  return g;
}
function row(...children) {
  const g = el("div", "gn-actions");
  g.append(...children);
  return g;
}
function select(items, value, action) {
  const input = el("select");
  for (const v of items) input.add(new Option(v, v));
  input.value = value;
  if (!input.value) input.selectedIndex = 0;
  input.addEventListener("change", () => action(input.value));
  return input;
}
function setChoice(label, key, items, render) {
  return field(
    label,
    select(items, draft[key], (value) => {
      draft[key] = value;
      remember();
      render?.();
    }),
  );
}
function textField(label, key, placeholder, update) {
  const area = el("textarea");
  area.rows = 2;
  area.placeholder = placeholder;
  area.value = draft[key];
  area.maxLength = 2200;
  area.addEventListener("input", () => {
    draft[key] = area.value;
    remember();
    update?.();
  });
  return field(label, area);
}
function toggle(label, key, update) {
  const l = el("label", "gn-check"),
    input = el("input");
  input.type = "checkbox";
  input.checked = draft[key];
  input.onchange = () => {
    draft[key] = input.checked;
    remember();
    update();
  };
  l.append(input, document.createTextNode(label));
  return l;
}
const examples = {
  Idle: "breathe gently and blink once",
  Walk: "walk in place with a clear heel-to-toe stride",
  Run: "run in place with a quick, energetic stride",
  Jump: "crouch, spring upward, and land on the original ground line",
  Attack: "perform a single clean attack and return to the ready stance",
  Block: "raise a guard, hold briefly, then lower it",
  Cast: "lean forward, cast a spell, and return to the start pose",
  Hit: "recoil briefly from a hit",
  Fall: "fall to the ground in one clear motion",
  Fly: "hover in place with rhythmic wing beats",
  Spin: "turn in place through one full revolution",
};
const plateText = {
  "Green screen": "a perfectly flat, solid bright green background (#00C34C)",
  "Blue screen": "a perfectly flat, solid blue background (#1546E3)",
  Transparent: "a fully transparent background with a clean alpha channel",
  White: "a solid white background",
};
export function imageBrief(d) {
  const subject = d.subject.trim() || "a game character of my choosing";
  return (
    "Create one full-body " +
    d.style.toLowerCase() +
    " game sprite of " +
    subject +
    ". Show the character in " +
    d.camera.toLowerCase() +
    ", facing " +
    d.face.toLowerCase() +
    ", in a " +
    d.pose.toLowerCase() +
    ". Use a " +
    d.shape +
    " canvas with " +
    d.margin +
    " empty margin around the complete silhouette, including equipment. Center the feet on a stable baseline. Use " +
    plateText[d.plate] +
    "." +
    (/screen/.test(d.plate)
      ? " Keep the screen color off the character and its gear."
      : "") +
    " Use a readable silhouette and consistent lighting. Return a single clean image without text, contact shadows, ground, or a sprite sheet."
  );
}
export function videoBrief(d) {
  const subject = d.subject.trim() ? " of " + d.subject.trim() : "";
  return (
    "Using the supplied character image" +
    subject +
    " as the first-frame reference, animate this action: " +
    (d.motionText.trim() || examples[d.action] || d.action) +
    ". Target one action taking about " +
    d.length +
    " second" +
    (d.length === "1" ? "" : "s") +
    ". " +
    (d.loop
      ? "Finish in the same pose, position, and scale as the first frame for a seamless loop. "
      : "Leave a clear final pose. ") +
    (d.steady
      ? "Lock the camera, scale and ground line. "
      : "Keep the whole character visible. ") +
    "Preserve the reference design, style and facing direction. Maintain the " +
    d.shape +
    " framing and at least " +
    d.margin +
    " clear space around moving limbs and equipment. " +
    (d.plate === "Transparent"
      ? "Use a flat solid chroma background throughout the clip."
      : "Keep " + plateText[d.plate] + " unchanged in every frame. ") +
    "Avoid camera cuts, subtitles, logos, scenery and additional characters."
  );
}
async function readImage(file) {
  if (
    !file.type.startsWith("image/") &&
    !/\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(file.name)
  )
    throw new Error("Choose an image file for the reference.");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (img.naturalWidth * img.naturalHeight > 36000000)
      throw new Error("Resize this reference to 36 megapixels or less.");
    const c = el("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}
function pickFile(accept, callback, fail) {
  const inp = el("input");
  inp.type = "file";
  inp.accept = accept;
  inp.onchange = async () => {
    if (inp.files[0])
      try {
        await callback(inp.files[0]);
      } catch (error) {
        fail(error.message || "Could not open the file.");
      }
  };
  inp.click();
}
function savePNG(canvas, name) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = el("a");
    a.href = url;
    a.download = (name || "sprite-reference").replace(/\.[^.]+$/, "") + ".png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, "image/png");
}
async function copy(text, output) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    output.focus();
    output.select();
    return document.execCommand("copy");
  }
}
function boxPreview(source) {
  const a = el("div", "gn-ref-art");
  const img = el("canvas");
  const scale = Math.min(300 / source.width, 215 / source.height, 3);
  img.width = Math.max(1, Math.round(source.width * scale));
  img.height = Math.max(1, Math.round(source.height * scale));
  img.getContext("2d").imageSmoothingEnabled = false;
  img.getContext("2d").drawImage(source, 0, 0, img.width, img.height);
  a.append(img);
  return a;
}

export function openGeneration(prompt = "", options = {}, studio) {
  if (!studio) throw new Error("A sprite workspace is required.");
  if (liveDialog?.open) liveDialog.close();
  if (prompt) draft.subject = String(prompt).slice(0, 2200);
  const sourceFrames = studio.getFrames?.() || [];
  let frameIndex = Math.min(
    sourceFrames.length - 1,
    Math.max(
      0,
      Number(options?.frameIndex ?? studio.getFrameIndex?.() ?? 0) || 0,
    ),
  );
  if (options?.reference instanceof HTMLCanvasElement)
    customRef = {
      canvas: options.reference,
      name: studio.getName?.() || "Reference",
    };
  let useUpload = Boolean(customRef);
  let tab =
    options?.mode === "local"
      ? "local"
      : ["animate", "video", "motion", "flow"].includes(options?.mode) ||
          options?.stage === "animate"
        ? "flow"
        : "base";
  let nativeSource = "Generated character",
    timer = 0,
    frameCache = [];
  const dlg = el("dialog", "gn-dialog");
  liveDialog = dlg;
  dlg.setAttribute("aria-labelledby", "gn-dialog-title");
  const header = el("header", "gn-head"),
    title = el("h2", "", "Create a sprite");
  title.id = "gn-dialog-title";
  const close = button("", "gn-close", "close");
  close.setAttribute("aria-label", "Close sprite creation");
  close.onclick = () => dlg.close();
  header.append(title, close);
  const nav = el("nav", "gn-navigation");
  nav.setAttribute("aria-label", "Sprite creation modes");
  const body = el("div", "gn-body"),
    hint = el("span", "gn-status");
  hint.setAttribute("role", "status");
  const footer = el("footer", "gn-footer");
  let updatePrompt = () => {},
    renderNative = () => {};
  const say = (msg) => {
    hint.textContent = msg;
  };
  dlg.append(header, nav, body, footer);
  document.body.append(dlg);
  dlg.showModal();
  dlg.addEventListener(
    "close",
    () => {
      clearInterval(timer);
      dlg.remove();
      if (liveDialog === dlg) liveDialog = null;
    },
    { once: true },
  );
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) {
      const b = dlg.getBoundingClientRect();
      if (
        e.clientX < b.left ||
        e.clientX > b.right ||
        e.clientY < b.top ||
        e.clientY > b.bottom
      )
        dlg.close();
    }
  });
  const tabs = [
    ["base", "Base image", "image"],
    ["flow", "Animate in Flow", "film"],
    ["local", "Pixel generator", "grid"],
  ];
  const navBtns = new Map(
    tabs.map(([key, title, ic]) => {
      const b = button(title, "gn-tab", ic);
      b.onclick = () => {
        tab = key;
        render();
      };
      nav.append(b);
      return [key, b];
    }),
  );
  const current = () =>
    (useUpload && customRef) ||
    (sourceFrames.length
      ? {
          canvas: sourceFrames[frameIndex],
          name:
            (studio.getName?.() || "Editor sprite") + " · " + (frameIndex + 1),
        }
      : null);
  function framePicker(after) {
    const holder = el("div", "gn-reference"),
      r = current();
    holder.append(heading("Reference image"));
    if (r) {
      holder.append(boxPreview(r.canvas));
      const meta = el("p", "gn-meta");
      meta.textContent =
        r.name + " · " + r.canvas.width + " × " + r.canvas.height + " px";
      holder.append(meta);
    } else
      holder.append(
        el(
          "p",
          "gn-note",
          "Choose the base image you made in ChatGPT, or select a frame in the editor.",
        ),
      );
    const upload = button("Choose image", "", "upload");
    upload.onclick = () =>
      pickFile(
        "image/*",
        async (file) => {
          customRef = { canvas: await readImage(file), name: file.name };
          useUpload = true;
          after();
        },
        say,
      );
    const actions = row(upload);
    if (r) {
      const down = button("Save PNG", "", "download");
      down.onclick = () => {
        savePNG(r.canvas, r.name);
        say("Reference PNG prepared.");
      };
      actions.append(down);
    }
    holder.append(actions);
    if (sourceFrames.length) {
      const choices = Array.from(
        { length: sourceFrames.length },
        (_, i) => "Editor frame " + (i + 1),
      );
      if (customRef) choices.unshift("Uploaded reference");
      const selector = select(
        choices,
        customRef && useUpload
          ? "Uploaded reference"
          : "Editor frame " + (frameIndex + 1),
        (v) => {
          useUpload = v === "Uploaded reference";
          if (!useUpload) frameIndex = parseInt(v.split(" ").pop(), 10) - 1;
          after();
        },
      );
      holder.append(field("Source frame", selector));
    }
    return holder;
  }
  function promptPanel(main, side) {
    const isBase = tab === "base";
    main.append(
      heading(isBase ? "Character brief" : "Motion brief"),
      textField(
        "Character",
        "subject",
        "e.g. A violet forest witch with an oversized hat",
        update,
      ),
    );
    const direction = setChoice("Facing", "face", ["Right", "Left"], update);
    if (isBase) {
      main.append(
        grid(
          setChoice(
            "Art style",
            "style",
            [
              "Pixel art",
              "Hand-painted",
              "Cel-shaded",
              "Anime",
              "Ink illustration",
              "Clay render",
              "Semi-realistic",
            ],
            update,
          ),
          setChoice(
            "View",
            "camera",
            [
              "Three-quarter view",
              "Side view",
              "Front view",
              "Back view",
              "Top-down view",
              "Isometric view",
            ],
            update,
          ),
        ),
        grid(
          setChoice(
            "Starting pose",
            "pose",
            [
              "Relaxed standing pose",
              "Combat-ready stance",
              "Crouching pose",
              "Airborne pose",
              "Seated pose",
              "Open-wing pose",
            ],
            update,
          ),
          direction,
        ),
      );
    } else
      main.append(
        grid(
          setChoice("Action", "action", Object.keys(examples), update),
          setChoice(
            "Cycle length",
            "length",
            ["1", "2", "3", "4", "6", "8"],
            update,
          ),
        ),
        textField(
          "Motion details",
          "motionText",
          "e.g. Walk in place with a heavy stride. Keep the cloak moving.",
          update,
        ),
        row(
          toggle("Seamless loop", "loop", update),
          toggle("Fixed camera", "steady", update),
        ),
      );
    main.append(
      grid(
        setChoice(
          "Canvas ratio",
          "shape",
          ["1:1", "4:3", "16:9", "3:4", "9:16"],
          update,
        ),
        setChoice("Background", "plate", Object.keys(plateText), update),
      ),
      setChoice(
        "Room for motion",
        "margin",
        ["10%", "15%", "20%", "25%", "30%", "35%"],
        update,
      ),
    );
    const out = el("textarea", "gn-prompt");
    out.readOnly = true;
    out.rows = 6;
    updatePrompt = () => {
      out.value = isBase ? imageBrief(draft) : videoBrief(draft);
    };
    function update() {
      updatePrompt();
    }
    update();
    const copyBtn = button("Copy prompt", "gn-primary", "copy");
    copyBtn.onclick = async () => {
      const ok = await copy(out.value, out);
      say(ok ? "Prompt copied." : "Select the prompt and copy it.");
    };
    main.append(
      field(isBase ? "ChatGPT prompt" : "Google Flow prompt", out),
      row(
        copyBtn,
        inlineLink(
          isBase ? "Open ChatGPT" : "Open Google Flow",
          isBase ? "https://chatgpt.com/" : "https://flow.google.com/",
        ),
      ),
    );
    side.append(framePicker(render));
    const step = el("div", "gn-step");
    step.append(
      heading(isBase ? "Bring your base image back" : "Bring your motion back"),
      el(
        "p",
        "gn-note",
        isBase
          ? "Choose the image you created in ChatGPT, then use it as the start frame in Flow."
          : "In Flow, use the reference PNG as your start frame. Import the finished clip here to extract and edit its frames.",
      ),
    );
    const importBtn = button(
      isBase ? "Choose base image" : "Import Flow clip",
      isBase ? "" : "gn-primary",
      isBase ? "image" : "film",
    );
    importBtn.onclick = () =>
      pickFile(
        isBase ? "image/*" : "video/*,.mp4,.webm,.mov",
        async (file) => {
          if (isBase) {
            customRef = { canvas: await readImage(file), name: file.name };
            useUpload = true;
            tab = "flow";
            render();
            say("Base image ready for Flow.");
          } else {
            dlg.close();
            try {
              await studio.importFile(file);
            } catch (e) {
              studio.notify?.(e.message || "Could not import video.");
            }
          }
        },
        say,
      );
    step.append(importBtn);
    side.append(step);
    const r = current();
    if (isBase && r) {
      const use = button("Use image in editor", "", "layers");
      use.onclick = () => {
        dlg.close();
        studio.importFrames([r.canvas], r.name.replace(/\.[^.]+$/, ""));
      };
      footer.append(use);
    }
    if (isBase) {
      const next = button("Prepare animation", "gn-primary", "film");
      next.onclick = () => {
        tab = "flow";
        render();
      };
      footer.append(next);
    }
  }
  function nativePanel(main, side) {
    main.append(
      heading("Procedural pixel art"),
      el(
        "p",
        "gn-note",
        "Build a small pixel character from a pattern, palette, and seed, or animate your reference image.",
      ),
    );
    const sources = ["Generated character"];
    if (current()) sources.push("Reference image");
    if (!sources.includes(nativeSource)) nativeSource = sources[0];
    main.append(
      field(
        "Starting art",
        select(sources, nativeSource, (v) => {
          nativeSource = v;
          render();
        }),
      ),
    );
    if (nativeSource === "Generated character") {
      main.append(
        textField(
          "Character description",
          "subject",
          "e.g. A crowned blue cat with sparkles",
          () => {
            const m = inferMotion(draft.subject, draft.localMotion);
            if (m !== draft.localMotion) {
              draft.localMotion = m;
              motionInput.value = m;
            }
            renderNative();
          },
        ),
        grid(
          setChoice(
            "Character pattern",
            "type",
            ["Prompt", ...archetypes],
            () => renderNative(),
          ),
          setChoice(
            "Palette",
            "palette",
            ["Prompt", ...Object.keys(palettes), "Custom"],
            render,
          ),
        ),
      );
      if (draft.palette === "Custom") {
        const col = el("input");
        col.type = "color";
        col.value = draft.color;
        col.oninput = () => {
          draft.color = col.value;
          remember();
          renderNative();
        };
        main.append(field("Accent color", col));
      }
      const seed = el("input");
      seed.type = "number";
      seed.min = 0;
      seed.max = 4294967295;
      seed.value = draft.seed;
      seed.oninput = () => {
        draft.seed = seed.value;
        remember();
        renderNative();
      };
      const reroll = button("Reroll seed", "", "swap");
      reroll.onclick = () => {
        const v = crypto.getRandomValues(new Uint32Array(1))[0];
        draft.seed = String(v);
        seed.value = draft.seed;
        remember();
        renderNative();
      };
      main.append(grid(field("Variation seed", seed), row(reroll)));
    } else main.append(framePicker(render));
    const motionInput = select(motions, draft.localMotion, (v) => {
      draft.localMotion = v;
      remember();
      renderNative();
    });
    main.append(
      grid(
        field("Motion", motionInput),
        setChoice(
          "Frame count",
          "count",
          ["2", "4", "6", "8", "12", "16", "24", "32"],
          () => renderNative(),
        ),
      ),
      grid(
        setChoice(
          "Frame size",
          "size",
          ["32", "48", "64", "96", "128", "256"],
          () => renderNative(),
        ),
        setChoice("Facing", "face", ["Right", "Left"], () => renderNative()),
      ),
      grid(
        setChoice(
          "Canvas ratio",
          "shape",
          ["1:1", "4:3", "16:9", "3:4", "9:16"],
          () => renderNative(),
        ),
        setChoice(
          "Background",
          "nativeBackdrop",
          ["Transparent", "Green screen", "Blue screen"],
          () => renderNative(),
        ),
      ),
    );
    const preview = el("div", "gn-native-preview"),
      canvas = el("canvas"),
      meta = el("p", "gn-meta"),
      stop = button("Pause preview", "", "pause");
    preview.append(canvas);
    side.append(heading("Sprite preview"), preview, meta, stop);
    let frame = 0,
      playing = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = () => {
      if (!frameCache.length) return;
      const f = frameCache[frame % frameCache.length];
      if (canvas.width !== f.width) canvas.width = f.width;
      if (canvas.height !== f.height) canvas.height = f.height;
      const c = canvas.getContext("2d");
      c.clearRect(0, 0, canvas.width, canvas.height);
      c.drawImage(f, 0, 0);
    };
    function playLabel() {
      stop.replaceChildren();
      stop.innerHTML = icon(playing ? "pause" : "play", 14);
      stop.append(
        document.createTextNode(playing ? "Pause preview" : "Play preview"),
      );
      stop.disabled = frameCache.length < 2;
    }
    const exportBtn = button("Use sprite in editor", "gn-primary", "layers");
    footer.append(exportBtn);
    renderNative = () => {
      const generated =
        nativeSource === "Generated character" ? buildCharacter(draft) : null;
      const ref = generated?.image || current()?.canvas;
      if (!ref) return;
      frameCache = animateSource(
        ref,
        {
          motion: draft.localMotion,
          count: draft.count,
          size: draft.size,
          aspect: draft.shape,
          background: draft.nativeBackdrop,
          facing: draft.face,
        },
        generated,
      );
      frame = 0;
      draw();
      playLabel();
      meta.textContent =
        frameCache.length +
        " " +
        (frameCache.length === 1 ? "frame" : "frames") +
        " · " +
        frameCache[0].width +
        " × " +
        frameCache[0].height +
        " px";
      exportBtn.onclick = () => {
        const title = generated
          ? draft.type === "Prompt" && draft.subject.trim()
            ? draft.subject.trim().slice(0, 62)
            : generated.name
          : current().name;
        dlg.close();
        studio.importFrames(frameCache, title + " · " + draft.localMotion);
      };
    };
    stop.onclick = () => {
      playing = !playing;
      playLabel();
    };
    renderNative();
    timer = setInterval(() => {
      if (playing) {
        frame = (frame + 1) % frameCache.length;
        draw();
      }
    }, 125);
  }
  function render() {
    clearInterval(timer);
    frameCache = [];
    say("");
    navBtns.forEach((b, k) =>
      b.setAttribute("aria-pressed", String(k === tab)),
    );
    body.replaceChildren();
    footer.replaceChildren(hint);
    const main = el("section", "gn-controls"),
      side = el("aside", "gn-aside");
    body.append(main, side);
    if (tab === "local") nativePanel(main, side);
    else promptPanel(main, side);
  }
  render();
}
