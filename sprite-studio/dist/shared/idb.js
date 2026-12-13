// Shared IndexedDB lifecycle manager (zero-build ESM, GitHub Pages friendly).
export function createStore(name, version, onUpgrade, blockedMessage) {
  let connection = null;
  function open() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const request = indexedDB.open(name, version);
        request.onupgradeneeded = () => onUpgrade(request.result);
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
        request.onblocked = () =>
          reject(
            new Error(
              blockedMessage ||
                "Close other Sprite Foundry tabs, then try again.",
            ),
          );
      }).catch((error) => {
        connection = null;
        throw error;
      });
    }
    return connection;
  }

  async function action(storeName, mode, op) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const req = op(tx.objectStore(storeName));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () =>
        reject(tx.error || new Error("Browser storage is unavailable."));
    });
  }

  return { open, action };
}
