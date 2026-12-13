let connection;
function database() {
  if (!connection)
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open("sprite-foundry-session", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("sessions");
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          connection = null;
        };
        db.onclose = () => {
          connection = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      connection = null;
      throw error;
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
