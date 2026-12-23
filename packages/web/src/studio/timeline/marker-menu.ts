/**
 * The menu that chooses which kinds of markers the marker lane shows: a box for each kind, with
 * its colour and how many there are. A box takes effect at once; the menu closes when the
 * pointer is pressed outside it, on Esc, or when the window loses the focus.
 */

import { el } from '../../dom.ts';
import { MARKER_COLOURS, MARKER_KINDS, MARKER_LABELS } from '../../playback/timeline-markers.ts';
import type { MarkerKind } from '../../playback/timeline-markers.ts';
import { dialogHasKeys } from '../../keys/control-keys.ts';
import { closeWhenLeft } from '../../ui/dismiss.ts';
import { overlayHost, placeVertically } from '../../ui/popup-place.ts';

/** The menu that is open, if any (one at a time). */
let open: { menu: HTMLElement; close(): void } | null = null;

/**
 * Opens the menu under `anchor`: `shown` is the set of kinds shown (changed in place by the
 * boxes), `counts` how many markers there are of each kind, and `changed` runs after each box.
 */
export function openMarkerMenu(
  anchor: HTMLElement,
  counts: Readonly<Record<MarkerKind, number>>,
  shown: Set<MarkerKind>,
  changed: () => void,
): void {
  // A second press on the button closes the menu.
  if (open !== null) {
    open.close();
    return;
  }
  const lifetime = new AbortController();
  const menu = el(
    'div',
    { class: 'tl-marker-menu', attrs: { role: 'group', 'data-menu': 'markers' } },
    MARKER_KINDS.map((kind) => {
      const box = el('input', {
        attrs: { type: 'checkbox', 'data-marker-kind': kind },
      });
      box.checked = shown.has(kind);
      box.addEventListener('change', () => {
        if (box.checked) shown.add(kind);
        else shown.delete(kind);
        changed();
      });
      const dot = el('span', { class: 'dot', attrs: { 'data-kind': kind } });
      dot.style.setProperty('--mc', MARKER_COLOURS[kind]);
      return el('label', {}, [
        box,
        dot,
        el('span', { text: MARKER_LABELS[kind] }),
        el('span', { class: 'n', text: String(counts[kind]) }),
      ]);
    }),
  );
  overlayHost().append(menu);
  const rect = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8))}px`;
  placeVertically(menu, rect);
  const close = (): void => {
    lifetime.abort();
    menu.remove();
    open = null;
  };
  open = { menu, close };
  closeWhenLeft(
    (target) => menu.contains(target) || anchor.contains(target),
    close,
    lifetime.signal,
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.code !== 'Escape' || dialogHasKeys(null)) return;
      event.stopPropagation();
      close();
    },
    { capture: true, signal: lifetime.signal },
  );
}
