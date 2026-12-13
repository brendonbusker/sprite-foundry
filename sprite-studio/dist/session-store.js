let connection;
function database() {
  if (!connection)
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open("sprite-foundry-session", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("sessions");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  return connection;
}
export async function saveSession(record, stillCurrent) {
  const cache = new Map();
  function encode(frame) {
    if (!cache.has(frame))
      cache.set(
        frame,
        new Promise((resolve, reject) =>
          frame.toBlob(
            (blob) =>
              blob ? resolve(blob) : reject(Error("Frame could not be saved")),
            "image/png",
          ),
        ),
      );
    return cache.get(frame);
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
export async function readSession() {
  const db = await database();
  const record = await new Promise((resolve, reject) => {
    const request = db
      .transaction("sessions")
      .objectStore("sessions")
      .get("current");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  if (!record?.frames?.length) return null;
  const cache = new Map();
  function decode(blob) {
    if (!cache.has(blob))
      cache.set(
        blob,
        (async () => {
          const image = await createImageBitmap(blob),
            c = document.createElement("canvas");
          c.width = image.width;
          c.height = image.height;
          c.getContext("2d").drawImage(image, 0, 0);
          image.close();
          return c;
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
