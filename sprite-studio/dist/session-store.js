import { createStore } from "./shared/idb.js";

const sessionStore = createStore("sprite-foundry-session", 1, (db) => {
  if (!db.objectStoreNames.contains("sessions"))
    db.createObjectStore("sessions");
});
const database = () => sessionStore.open();
const encodedFrameCache = new WeakMap();
export async function saveSession(record, stillCurrent) {
  function encode(frame) {
    let pending = encodedFrameCache.get(frame);
    if (!pending) {
      pending = new Promise((resolve, reject) =>
        frame.toBlob(
          (blob) =>
            blob ? resolve(blob) : reject(Error("Frame could not be saved")),
          "image/png",
        ),
      ).catch((error) => {
        encodedFrameCache.delete(frame);
        throw error;
      });
      encodedFrameCache.set(frame, pending);
    }
    return pending;
  }
  const frames = await Promise.all(record.frames.map(encode)),
    sources = await Promise.all(record.sources.map(encode));
  const db = await database();
  if (!stillCurrent()) return;
  await new Promise((resolve, reject) => {
    const tx = db.transaction("sessions", "readwrite");
    tx.objectStore("sessions").put({ ...record, frames, sources }, "current");
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
// Selecting a frame only writes its index. The token ties that index to the
// saved edit, including when two tabs have different animations open.
export async function saveSelection(token, frameIndex) {
  const db = await database();
  await new Promise((resolve, reject) => {
    const tx = db.transaction("sessions", "readwrite");
    tx.objectStore("sessions").put({ token, frameIndex }, "selection");
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}
export async function readSession() {
  const db = await database();
  const store = db.transaction("sessions").objectStore("sessions");
  const read = (key) =>
    new Promise((resolve, reject) => {
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const [record, selection] = await Promise.all([
    read("current"),
    read("selection"),
  ]);
  if (!record?.frames?.length) return null;
  if (
    selection &&
    selection.token === record.selectionToken &&
    Number.isInteger(selection.frameIndex)
  )
    record.frameIndex = Math.max(
      0,
      Math.min(record.frames.length - 1, selection.frameIndex),
    );
  const cache = new Map();
  function decode(blob) {
    if (!cache.has(blob))
      cache.set(
        blob,
        (async () => {
          const image = await createImageBitmap(blob);
          try {
            const c = document.createElement("canvas");
            c.width = image.width;
            c.height = image.height;
            c.getContext("2d").drawImage(image, 0, 0);
            encodedFrameCache.set(c, Promise.resolve(blob));
            return c;
          } finally {
            image.close();
          }
        })(),
      );
    return cache.get(blob);
  }
  return {
    ...record,
    frames: await Promise.all(record.frames.map(decode)),
    sources: await Promise.all(record.sources.map(decode)),
  };
}
