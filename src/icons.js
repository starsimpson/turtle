// The app's own small set of pictures, all drawn with the same round line.
const PATHS = {
  folder: '<path d="M3 7.5a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.7 8.7h.01M15.3 8.7h.01M12 12h.01M8.7 15.3h.01M15.3 15.3h.01" stroke-width="2.8"/>',
  share: '<path d="M12 15V4M8 7.5 12 3.5l4 4M6 11.5v6a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-6"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  step: '<path d="M6 6v12l8-6z" fill="currentColor"/><path d="M18 6v12"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/>',
  back: '<path d="M14.5 6 8.5 12l6 6"/>',
  next: '<path d="m9.5 6 6 6-6 6"/>',
  undo: '<path d="M8.5 5 4.5 9l4 4M5 9h9a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="m15.5 5 4 4-4 4M19 9h-9a5 5 0 0 0 0 10h3"/>',
  keyboard: '<rect x="3" y="6.5" width="18" height="11.5" rx="2.5"/><path d="M7 10.3h.01M10.3 10.3h.01M13.7 10.3h.01M17 10.3h.01M8.5 14.3h7"/>',
  grid: '<path d="M9 4v16M15 4v16M4 9h16M4 15h16"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  minus: '<path d="M5.5 12h13"/>',
  middle: '<circle cx="12" cy="12" r="5.5"/><path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4"/>',
  repeat: '<path d="M5 11V9.5A3.5 3.5 0 0 1 8.5 6H18M15 3l3 3-3 3M19 13v1.5A3.5 3.5 0 0 1 15.5 18H6M9 15l-3 3 3 3"/>',
  book: '<path d="M12 7c-2-1.7-4.7-2-8-2v12.5c3.3 0 6 .3 8 2 2-1.7 4.7-2 8-2V5c-3.3 0-6 .3-8 2zM12 7v12.5"/>',
  pen: '<path d="m5 19 1-4.2L16.3 4.5a1.8 1.8 0 0 1 2.5 0l.7.7a1.8 1.8 0 0 1 0 2.5L9.2 18z"/><path d="m14.5 6.5 3 3"/>',
  penoff: '<path d="m5 19 1-4.2L16.3 4.5a1.8 1.8 0 0 1 2.5 0l.7.7a1.8 1.8 0 0 1 0 2.5L9.2 18z" opacity=".45"/><path d="m4 5 16 15" stroke="#e03131"/>',
  palette: '<path d="M12 4a8 8 0 1 0 0 16c1.5 0 2-1 1.6-2.1-.5-1.5.4-2.6 2-2.6H17a3.2 3.2 0 0 0 3.2-3.3C20.2 7.5 16.5 4 12 4z"/><path d="M8 11.5h.01M10.5 8h.01M14.7 8.3h.01" stroke-width="2.8"/>',
  home: '<path d="m4 11.5 8-7 8 7M6.5 10v9h11v-9"/>',
  picture: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="m4 16 4.5-4.5 4 4 2.5-2.5 5 5M15.5 9h.01"/>',
  page: '<path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9.5A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5zM9 11h6M9 15h6"/>',
  trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.5 11v5M13.5 11v5"/>',
  dots: '<path d="M5.5 12h.01M12 12h.01M18.5 12h.01" stroke-width="3.4"/>',
  up: '<path d="M12 20V5M5.5 11.5 12 5l6.5 6.5" stroke-width="3.2"/>',
  down: '<path d="M12 4v15M5.5 12.5 12 19l6.5-6.5" stroke-width="3.2"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5" stroke-width="3"/>',
  cross: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11" stroke-width="2.8"/>',
};

export const icon = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;

// <i data-icon="play"></i> in the page becomes the picture.
export function drawIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) el.outerHTML = icon(el.dataset.icon);
}
