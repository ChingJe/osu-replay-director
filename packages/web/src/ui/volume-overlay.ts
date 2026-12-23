/**
 * The volume display: round meters in the corner of the window that show the volumes and are
 * changed with Alt+arrows, Alt and the wheel, Ctrl+F4 (mute), or by pointing at one and turning
 * the wheel or dragging. It follows the program's volumes (`volume-sync.ts`), so the player's
 * popover and the settings change what it shows and the other way round.
 *
 * It sits in the top layer (a manual popover), so that it is above a dialog that opens later,
 * and it fades away a second after it was last used.
 */

import {
  currentMutes,
  currentVolume,
  followVolume,
  isStudioOpen,
  setMuted,
  setVolume,
} from '../audio/volume-sync.ts';
import { el } from '../dom.ts';
import { isTextEntry } from '../keys/control-keys.ts';
import { COMMON_SHORTCUTS, matchShortcut } from '../keys/shortcuts.ts';
import type { CommonAction } from '../keys/shortcuts.ts';
import { holdPress } from './held-press.ts';
import { icon } from './icons.ts';
import { HIDE_DELAY_MS, VolumeOverlayModel } from './volume-overlay-model.ts';
import type { Meter, OverlayKey } from './volume-overlay-model.ts';

const LABELS: Readonly<Record<Meter, string>> = {
  master: 'MASTER',
  music: 'MUSIC',
  effects: 'EFFECTS',
  listen: 'LISTEN',
};

const RING_RADIUS = 42;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** The keys of the display among the common shortcuts. */
const KEY_OF_ACTION: Partial<Record<CommonAction, OverlayKey>> = {
  volumeUp: 'up',
  volumeDown: 'down',
  volumePrevious: 'previous',
  volumeNext: 'next',
  volumeMute: 'mute',
};

/** The keys that move a caret in a text field: they stay the field's. */
const CARET_KEYS: ReadonlySet<OverlayKey> = new Set(['up', 'down', 'previous', 'next']);

/** The line under the meters; the arrows are drawn in the key font. */
function hintLine(studio: boolean): (Node | string)[] {
  if (studio) return ['only what you hear · not in the video'];
  const arrows = (text: string): HTMLElement => el('span', { class: 'volume-overlay__keys', text });
  return ['Alt+scroll · Alt+', arrows('↑↓'), ' adjust · Alt+', arrows('←→'), ' switch'];
}

const SVG = 'http://www.w3.org/2000/svg';

function svgElement(name: string, attrs: Record<string, string>): SVGElement {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

/** One round meter. */
interface Ring {
  readonly element: HTMLElement;
  readonly fill: SVGElement;
  readonly number: HTMLElement;
  readonly label: HTMLElement;
  readonly mute: HTMLButtonElement | null;
}

function buildRing(meter: Meter): Ring {
  const fill = svgElement('circle', {
    class: 'volume-ring__fill',
    cx: '50',
    cy: '50',
    r: String(RING_RADIUS),
  });
  const gauge = svgElement('svg', { class: 'volume-ring__svg', viewBox: '0 0 100 100' });
  gauge.append(
    svgElement('circle', {
      class: 'volume-ring__track',
      cx: '50',
      cy: '50',
      r: String(RING_RADIUS),
    }),
    fill,
  );
  const number = el('div', { class: 'volume-ring__number num' });
  const label = el('span', { class: 'volume-ring__label' });
  const mute =
    meter === 'master' || meter === 'listen'
      ? el(
          'button',
          {
            class: 'volume-ring__mute',
            attrs: {
              type: 'button',
              tabindex: '-1',
              'aria-label': 'Mute',
              'data-tip': 'Mute (Ctrl+F4)',
              'data-volume-overlay': 'mute',
            },
          },
          [],
        )
      : null;
  const element = el('div', { class: 'volume-ring', attrs: { 'data-meter': meter } }, [
    el('div', { class: 'volume-ring__gauge' }, [gauge, number, mute]),
    label,
  ]);
  return { element, fill, number, label, mute };
}

/** Draws one ring: its arc, figure, label, the pressed state of its mute button and whether it is the picked one. */
function drawRing(
  ring: Ring,
  meter: Meter,
  percent: number,
  muted: { readonly master: boolean; readonly listen: boolean },
  selected: boolean,
): void {
  const isMuted = (meter === 'master' && muted.master) || (meter === 'listen' && muted.listen);
  ring.fill.setAttribute(
    'stroke-dasharray',
    `${isMuted ? 0 : (percent / 100) * RING_LENGTH} ${RING_LENGTH}`,
  );
  ring.number.textContent = isMuted ? '' : String(percent);
  ring.label.textContent = isMuted ? 'MUTED' : LABELS[meter];
  ring.element.toggleAttribute('data-selected', selected);
  ring.element.toggleAttribute('data-muted', isMuted);
  if (ring.mute) {
    // Redrawn only when the picture changes: a press on the button is not lost to a redraw.
    const silent = isMuted || percent === 0;
    if (ring.mute.dataset.silent !== String(silent)) {
      ring.mute.dataset.silent = String(silent);
      ring.mute.replaceChildren(icon(silent ? 'volume-x' : 'volume-2', 'sm'));
    }
    ring.mute.setAttribute('aria-pressed', String(isMuted));
  }
}

/** Puts the display above the player's control bar when there is one (the studio has its own layout). */
function placeAboveControls(root: HTMLElement, studio: boolean): void {
  const bar = studio ? null : document.querySelector('[data-player="controls"]');
  root.style.setProperty(
    '--volume-overlay-bottom',
    bar === null
      ? '18px'
      : `${Math.round(window.innerHeight - bar.getBoundingClientRect().top + 12)}px`,
  );
}

/** Mounts the display into the page; returns the function that takes it away. */
export function mountVolumeOverlay(parent: HTMLElement = document.body): () => void {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const model = new VolumeOverlayModel({
    volume: currentVolume,
    muted: currentMutes,
    setVolume,
    setMuted,
    studio: isStudioOpen,
  });
  const rings = new Map<Meter, Ring>();
  const ringsRow = el('div', { class: 'volume-overlay__rings' });
  const hint = el('div', { class: 'volume-overlay__hint' });
  const root = el(
    'div',
    {
      class: 'volume-overlay',
      attrs: { popover: 'manual', 'data-volume-overlay': 'root', 'aria-hidden': 'true' },
    },
    [ringsRow, hint],
  );
  parent.append(root);

  let pointerOn = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shownInTopLayer = false;

  const now = (): number => performance.now();

  function toTopLayer(): void {
    if (typeof root.showPopover !== 'function') return;
    try {
      if (shownInTopLayer) root.hidePopover();
      root.showPopover();
      shownInTopLayer = true;
    } catch {
      // Not in a document that can show it: the display is then an ordinary fixed element.
    }
  }

  function scheduleHide(): void {
    clearTimeout(timer);
    if (!model.visible || pointerOn) return;
    timer = setTimeout(() => {
      model.tick(now(), pointerOn);
      render();
    }, HIDE_DELAY_MS + 10);
  }

  function ringOf(meter: Meter): Ring {
    let ring = rings.get(meter);
    if (!ring) {
      ring = buildRing(meter);
      rings.set(meter, ring);
    }
    return ring;
  }

  let wasVisible = false;
  /** The meters in the row now, to put them there again only when they change. */
  let shownMeters = '';
  /** Which hint line is drawn (null: none yet). */
  let hintFor: boolean | null = null;

  /** Draws the meters, the picked one and whether the display shows. */
  function render(): void {
    const studio = isStudioOpen();
    const volume = currentVolume();
    const muted = currentMutes();
    const meters = model.meters();
    const listed = meters.join();
    if (listed !== shownMeters) {
      shownMeters = listed;
      ringsRow.replaceChildren(...meters.map((meter) => ringOf(meter).element));
    }
    for (const meter of meters) {
      drawRing(ringOf(meter), meter, volume[meter], muted, meter === model.selected);
    }
    if (hintFor !== studio) {
      hintFor = studio;
      hint.replaceChildren(...hintLine(studio));
    }
    root.toggleAttribute('data-for-studio', studio);
    if (model.visible && !wasVisible) {
      // Above whatever opened since it was last up, and faded in from nothing.
      toTopLayer();
      void root.offsetWidth;
    }
    root.toggleAttribute('data-shown', model.visible);
    placeAboveControls(root, studio);
    root.setAttribute('aria-hidden', String(!model.visible));
    wasVisible = model.visible;
    scheduleHide();
  }

  followVolume(() => render(), signal);

  window.addEventListener(
    'keydown',
    (event) => {
      if (event.isComposing) return;
      const action = matchShortcut(COMMON_SHORTCUTS, event)?.action;
      const key = action === undefined ? undefined : KEY_OF_ACTION[action];
      if (key === undefined) return;
      const target = event.target instanceof Element ? event.target : null;
      if (CARET_KEYS.has(key) && isTextEntry(target)) return;
      // A held mute key repeats; toggling on each repeat would leave the mute in a random state.
      // A held Alt+Up or Down repeats on purpose: that is what speeds the steps up.
      if (key === 'mute' && event.repeat) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (!model.press(key, now())) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      render();
    },
    { capture: true, signal },
  );

  window.addEventListener(
    'wheel',
    (event) => {
      if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      model.wheel(event.deltaY, now());
      render();
    },
    { capture: true, passive: false, signal },
  );

  // ---- The pointer on the display ----

  const meterOf = (target: EventTarget | null): Meter | null => {
    const ring = target instanceof Element ? target.closest<HTMLElement>('.volume-ring') : null;
    return (ring?.dataset.meter as Meter | undefined) ?? null;
  };

  root.addEventListener('pointerenter', () => {
    pointerOn = true;
    clearTimeout(timer);
  });
  root.addEventListener('pointerleave', () => {
    pointerOn = false;
    if (model.visible) model.touch(now());
    scheduleHide();
  });
  root.addEventListener('pointermove', (event) => {
    const meter = meterOf(event.target);
    if (meter !== null && meter !== model.selected) {
      model.pick(meter, now());
      render();
    }
  });
  root.addEventListener(
    'wheel',
    (event) => {
      const meter = meterOf(event.target);
      if (meter === null) return;
      event.preventDefault();
      event.stopPropagation();
      model.wheel(event.deltaY, now(), meter);
      render();
    },
    { passive: false },
  );
  root.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('[data-volume-overlay="mute"]'))
      return;
    model.toggleMute(now());
    render();
  });

  let drag: { meter: Meter; y: number; letGo(): void } | null = null;
  const endDrag = (): void => {
    drag?.letGo();
    drag = null;
  };
  root.addEventListener('pointerdown', (event) => {
    // Pressing the display must not take the keyboard focus from the page (Space would then
    // press the mute button instead of playing).
    event.preventDefault();
    const meter = meterOf(event.target);
    if (meter === null || event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('[data-volume-overlay="mute"]')) {
      return;
    }
    endDrag();
    const was = currentVolume()[meter];
    const muted = currentMutes();
    const takeBack = (): void => {
      endDrag();
      setVolume(meter, was);
      if (meter === 'master' || meter === 'listen') setMuted(meter, muted[meter]);
      render();
    };
    drag = { meter, y: event.clientY, letGo: holdPress({ drop: endDrag, takeBack }) };
    root.setPointerCapture(event.pointerId);
  });
  root.addEventListener('pointermove', (event) => {
    if (drag === null) return;
    model.drag(drag.meter, drag.y - event.clientY, now());
    drag.y = event.clientY;
    render();
  });
  root.addEventListener('pointerup', endDrag);
  root.addEventListener('pointercancel', endDrag);

  toTopLayer();
  render();
  return () => {
    lifetime.abort();
    endDrag();
    clearTimeout(timer);
    root.remove();
  };
}
