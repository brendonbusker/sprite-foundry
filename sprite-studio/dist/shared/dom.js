// Shared DOM, canvas, and accessible dialog utilities (zero-build ESM).
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}

export function safeName(value, fallback = "sprite") {
  return (
    String(value ?? "")
      .trim()
      .replace(/[^\p{L}\p{N} ._-]+/gu, "-")
      .replace(/^\.+|[. ]+$/g, "") || fallback
  ).slice(0, 96);
}

export function createCanvas(width, height) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

export function canvasBlob(frame) {
  return new Promise((resolve, reject) =>
    frame.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("Could not encode this PNG. Try a smaller size.")),
      "image/png",
    ),
  );
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function attachBackdropClose(dialog, canClose = () => true) {
  dialog.addEventListener("click", (e) => {
    if (e.target !== dialog || !canClose()) return;
    const r = dialog.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    ) {
      dialog.close();
    }
  });
}

export function confirmDialog({
  title = "Confirm action",
  message,
  confirmLabel = "Continue",
  cancelLabel = "Cancel",
  danger = false,
  host = document.body,
}) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const d = document.createElement("dialog");
    d.className = "sf-confirm-dialog";
    d.setAttribute("aria-label", title);
    d.innerHTML =
      '<header class="sf-confirm-head"><h2></h2>' +
      '<button type="button" class="sf-confirm-x" data-cancel aria-label="Close">' +
      '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>' +
      "</button></header>" +
      '<p class="sf-confirm-msg"></p>' +
      '<footer class="sf-confirm-foot">' +
      '<button type="button" class="sf-confirm-btn" data-cancel></button>' +
      '<button type="button" class="sf-confirm-btn sf-confirm-ok" data-confirm></button>' +
      "</footer>";
    d.querySelector("h2").textContent = title;
    d.querySelector(".sf-confirm-msg").textContent = message;
    const cancelBtn = d.querySelector("footer [data-cancel]");
    const okBtn = d.querySelector("[data-confirm]");
    cancelBtn.textContent = cancelLabel;
    okBtn.textContent = confirmLabel;
    if (danger) okBtn.classList.add("sf-confirm-danger");

    let settled = false;
    const finish = (accepted) => {
      if (settled) return;
      settled = true;
      if (d.open) d.close();
      d.remove();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
      resolve(accepted);
    };

    d.querySelectorAll("[data-cancel]").forEach(
      (b) => (b.onclick = () => finish(false)),
    );
    okBtn.onclick = () => finish(true);
    attachBackdropClose(d);
    d.addEventListener("close", () => finish(false), { once: true });
    (host || document.body).append(d);
    d.showModal();
    okBtn.focus();
  });
}
