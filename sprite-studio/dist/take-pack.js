import { canvasBlob, downloadBlob, packSheet, safeName } from "./pipeline.js";
import { strToU8, zipSync } from "./vendor/fflate.js";

const sampleRate = 44100;
const mp3FrameSize = 1152;

async function readAudio(file) {
  if (!(file instanceof Blob) || !file.size) {
    throw new Error("Import a source video or audio file first.");
  }
  const Offline =
    window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Offline) throw new Error("This browser cannot decode source audio.");
  const decoder = new Offline(2, 1, sampleRate);
  let audio;
  try {
    audio = await decoder.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error("The source has no audio track this browser can decode.");
  }
  if (!audio.length || !audio.numberOfChannels) {
    throw new Error("The source has no audio samples.");
  }
  if (audio.numberOfChannels <= 2) return audio;

  // Let Web Audio apply its speaker-layout downmix to multichannel sources.
  const mixer = new Offline(2, audio.length, audio.sampleRate);
  const source = mixer.createBufferSource();
  source.buffer = audio;
  source.connect(mixer.destination);
  source.start();
  return mixer.startRendering();
}

function pcm16(channel, offset, count) {
  const block = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    const sample = Math.max(-1, Math.min(1, channel[offset + i]));
    block[i] = Math.round(sample * (sample < 0 ? 32768 : 32767));
  }
  return block;
}

function sourceRange(options = {}) {
  const seconds = (value, fallback) => {
    if (value == null || value === "" || !Number.isFinite(Number(value)))
      return fallback;
    return Math.max(0, Number(value));
  };
  return {
    startSeconds: seconds(options.start, 0),
    endSeconds: seconds(options.end, null),
  };
}

async function encodeMp3(file, range = sourceRange()) {
  const audio = await readAudio(file);
  const start = Math.min(
    audio.length,
    Math.round(range.startSeconds * audio.sampleRate),
  );
  const end =
    range.endSeconds === null
      ? audio.length
      : Math.min(audio.length, Math.round(range.endSeconds * audio.sampleRate));
  if (end <= start)
    throw new Error("The selected time range contains no audio samples.");
  const { Mp3Encoder } = await import("./vendor/lamejs.js");
  const stereo = audio.numberOfChannels === 2;
  const encoder = new Mp3Encoder(
    stereo ? 2 : 1,
    audio.sampleRate,
    stereo ? 192 : 128,
  );
  const left = audio.getChannelData(0);
  const right = stereo ? audio.getChannelData(1) : null;
  const chunks = [];
  for (let offset = start; offset < end; offset += mp3FrameSize) {
    const count = Math.min(mp3FrameSize, end - offset);
    const output = encoder.encodeBuffer(
      pcm16(left, offset, count),
      right ? pcm16(right, offset, count) : undefined,
    );
    if (output.length) chunks.push(new Uint8Array(output));
    if (offset > start && (offset - start) % (mp3FrameSize * 64) === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  const tail = encoder.flush();
  if (tail.length) chunks.push(new Uint8Array(tail));
  return {
    blob: new Blob(chunks, { type: "audio/mpeg" }),
    audioRange: {
      startSeconds: start / audio.sampleRate,
      endSeconds: end / audio.sampleRate,
    },
  };
}

export async function downloadClipAudio(file, name) {
  const { blob: audio } = await encodeMp3(file);
  const filename =
    safeName(name || file.name?.replace(/\.[^.]+$/, "") || "source") + ".mp3";
  downloadBlob(audio, filename);
  return { blob: audio, filename };
}

function archiveName(name, used) {
  const original = safeName(name || "Take");
  let base = original;
  let serial = 2;
  while (used.has(base.toLocaleLowerCase())) base = original + "-" + serial++;
  used.add(base.toLocaleLowerCase());
  return base;
}

export async function downloadTakePack(clips) {
  if (!Array.isArray(clips) || !clips.length)
    throw new Error("Select at least one take to download.");
  const files = Object.create(null);
  const used = new Set();
  const entries = [];
  for (const clip of clips) {
    if (!clip.frames?.length)
      throw new Error(
        "Choose at least one frame in " + (clip.name || "this take") + ".",
      );
    const base = archiveName(clip.name, used);
    const folder = "takes/" + base + "/";
    const { canvas, manifest } = packSheet(clip.frames, {
      name: base,
      fps: clip.fps,
      loop: clip.loop,
      columns: clip.columns,
    });
    const imagePath = folder + base + ".png";
    const atlasPath = folder + base + ".json";
    files[imagePath] = new Uint8Array(
      await (await canvasBlob(canvas)).arrayBuffer(),
    );
    const entry = {
      name: clip.name || base,
      image: imagePath,
      atlas: atlasPath,
      frameCount: clip.frames.length,
      fps: manifest.meta.fps,
      loop: manifest.meta.loop,
      columns: manifest.meta.columns,
      rows: manifest.meta.rows,
      audio: null,
    };
    const source = clip.file || clip.sourceClip?.file;
    if (source) {
      const trim = sourceRange(clip.sourceClip?.options);
      entry.sourceRange = manifest.meta.sourceRange = trim;
      try {
        const { blob: audio, audioRange } = await encodeMp3(source, trim);
        entry.audioRange = manifest.meta.audioRange = audioRange;
        entry.audio = folder + base + ".mp3";
        files[entry.audio] = new Uint8Array(await audio.arrayBuffer());
        manifest.meta.audio = base + ".mp3";
      } catch (error) {
        entry.audioNote = error.message || "Source audio was unavailable.";
      }
    }
    files[atlasPath] = strToU8(JSON.stringify(manifest, null, 2));
    entries.push(entry);
  }
  const index = { version: 1, takes: entries };
  files["index.json"] = strToU8(JSON.stringify(index, null, 2));
  const filename =
    clips.length === 1
      ? safeName(clips[0].name || "sprite") + "-take.zip"
      : "sprite-takes.zip";
  const blob = new Blob([zipSync(files, { level: 0 })], {
    type: "application/zip",
  });
  downloadBlob(blob, filename);
  return { blob, filename, index };
}
