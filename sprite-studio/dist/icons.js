const paths = {
  pixels:
    '<path d="M3 3h7v7H3zm11 0h7v7h-7zm-11 11h7v7H3zm11 0h3v3h-3zm4 4h3v3h-3z"/>',
  spark: '<path d="m12 3 2 6 6 2-6 2-2 7-2-7-6-2 6-2zM20 2v4m-2-2h4"/>',
  analyzer:
    '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5"/><path d="M7 13h3l2-5 2 8 2-4h2"/>',
  library: '<path d="M3 7V5h6l2 2h10v12H3z"/><path d="M3 10h18"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 .2c0 2-2.5 2-2.5 4M12 17h.01"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  settings:
    '<path d="M4 7h6m5 0h5M4 17h10m4 0h2"/><circle cx="12.5" cy="7" r="2.5"/><circle cx="16" cy="17" r="2"/>',
  image:
    '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 3-4 6 7"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16m10-16v16M3 9h4m10 0h4M3 15h4m10 0h4"/>',
  play: '<path d="m8 5 11 7-11 7z" fill="currentColor" stroke-width="1"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="3"/>',
  first: '<path d="M5 5v14m14-14L9 12l10 7z"/>',
  prev: '<path d="m15 6-6 6 6 6"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  loop: '<path d="m16 2 4 4-4 4M4 11V9a3 3 0 0 1 3-3h13m-12 16-4-4 4-4m12-1v2a3 3 0 0 1-3 3H4"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18m6-18v18M3 9h18M3 15h18"/>',
  viewport:
    '<rect x="3" y="4" width="18" height="15" rx="2"/><path d="M7 8h3m-3 0v3"/>',
  expand: '<path d="M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6"/>',
  crop: '<path d="M6 3v13a2 2 0 0 0 2 2h13M3 6h13a2 2 0 0 1 2 2v13"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  more: '<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  swap: '<path d="M3 7h16l-4-4m6 14H5l4 4"/>',
  rabbit:
    '<path d="M4 18h9c6 0 7-3 7-6l-1-2 1-6c-3 1-4 4-5 6l-3 1a5 5 0 0 0-9 4m10 3 2 2m1-7h.1"/>',
  pencil: '<path d="m4 15-1 6 6-2L20 8l-5-5zM13 5l5 5"/>',
  tune: '<path d="M7 3v4m0 5v9m10-18v10m0 5v3"/><circle cx="7" cy="9" r="2.5"/><circle cx="17" cy="15" r="2.5"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  undo: '<path d="m9 4-5 5 5 5M4 9h10a6 6 0 0 1 0 12"/>',
  redo: '<path d="m15 4 5 5-5 5m5-5H10a6 6 0 0 0 0 12"/>',
  pulse: '<path d="M3 12h5l3-7 3 14 3-7h4"/>',
  monitor:
    '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  keyboard:
    '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h1m2 0h1m2 0h1m2 0h2M6 12h1m2 0h1m2 0h1m2 0h2M8 15h8"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  save: '<path d="M3 3h15l3 3v15H3zM7 3v6h9V3M7 21v-8h10v8"/>',
  pointer: '<path d="m5 3 15 10-8 1-4 7z"/>',
  eyedropper: '<path d="m13 6 5 5M14 7l4-4a2 2 0 0 1 3 3l-4 4M14 8 4 18l-1 3 3-1L16 10"/>',
  frame:
    '<path d="M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15"/>',
  adjust:
    '<path d="M12 2v20M2 12h20m-13-7 3-3 3 3m-6 14 3 3 3-3M5 9l-3 3 3 3m14-6 3 3-3 3"/>',
  hex: '<path d="m12 3 8 5v8l-8 5-8-5V8z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/>',
  onion: '<circle cx="9.5" cy="12" r="5.5" stroke-dasharray="2.5 2"/><circle cx="14.5" cy="12" r="5.5"/>',
  clear:
    '<path d="m4 4 16 16M3 12s4-7 9-7 9 7 9 7a19 19 0 0 1-4 4m-3 2c-6 2-11-6-11-6"/>',
};
export function icon(name, size = 18) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24" width="' +
    size +
    '" height="' +
    size +
    '" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    (paths[name] || paths.frame) +
    "</svg>"
  );
}
export function decorate(root = document) {
  root.querySelectorAll("[data-icon]").forEach((el) => {
    el.innerHTML = icon(el.dataset.icon, Number(el.dataset.size) || 18);
  });
}
