/**
 * The zoom and pan of the monitor's picture: Ctrl+wheel zooms about the pointer, the header's menu
 * chooses a zoom, Space+drag or a drag with the middle button pans, a key (Shift+Z or Alt+Z, a
 * timeline shortcut) goes back to Fit. The picture's holder is scaled and moved with a CSS transform, so
 * the monitor's layer, which follows the canvas where it is on the page, edits what it shows at
 * any zoom with no other change; what is zoomed is the picture as the preview drew it (a still
 * frame is the export's own size, a playing one at most 1080p).
 */

import { holdPress } from '../../ui/held-press.ts';
import {
  FIT_VIEW,
  canPan,
  clampPan,
  fitZoom,
  panBy,
  transformOf,
  wheelZoom,
  zoomAround,
  zoomOf,
} from './monitor-zoom-model.ts';
import type { ZoomSizes, ZoomView } from './monitor-zoom-model.ts';

export interface MonitorZoomConfig {
  /** What the picture and the monitor's layer are in: the pointer is read over it. */
  readonly view: HTMLElement;
  /** The area the picture is fitted in. */
  readonly stage: HTMLElement;
  /** The element that holds the picture's canvas (it is scaled and moved); null before the preview is made. */
  holder(): HTMLElement | null;
  /** The video's size in pixels. */
  videoSize(): { readonly width: number; readonly height: number };
  /** Whether the studio is open (the picture is the preview's). */
  active(): boolean;
  /** Plays or pauses (what Space does when it was not used to pan). */
  playPause(): void;
  /** The view changed: the monitor's layer is placed on the picture again. */
  changed(): void;
}

export class MonitorZoom {
  private readonly config: MonitorZoomConfig;
  private current: ZoomView = FIT_VIEW;
  private readonly listeners = new Set<() => void>();
  private readonly cleanup = new AbortController();
  /** Whether the pointer is over the monitor. */
  private over = false;
  /** Whether Space is held for panning (and the press has not been used as a play/pause yet). */
  private spaceHeld = false;
  /** Whether the Space that is held has panned: it then does not play or pause when released. */
  private spacePanned = false;
  /** The sizes the menu was last told of. */
  private sizesKey = '';
  private panning: { id: number; x: number; y: number; release: () => void } | null = null;

  constructor(config: MonitorZoomConfig) {
    this.config = config;
    const { view } = config;
    const { signal } = this.cleanup;
    view.addEventListener('wheel', (event) => this.onWheel(event), { passive: false, signal });
    view.addEventListener('pointerenter', () => (this.over = true), { signal });
    view.addEventListener('pointerleave', () => (this.over = false), { signal });
    // Before the monitor's own handlers (they are on the picture's layer under `view`): a press
    // that pans is not a click or a drag of the picture.
    view.addEventListener('pointerdown', (event) => this.onPress(event), { capture: true, signal });
    // The middle button would scroll by itself on some systems.
    view.addEventListener(
      'mousedown',
      (event) => {
        if (event.button === 1 && this.config.active()) event.preventDefault();
      },
      { capture: true, signal },
    );
    window.addEventListener('pointermove', (event) => this.onMove(event), { signal });
    window.addEventListener('pointerup', (event) => this.onRelease(event), { signal });
    window.addEventListener('pointercancel', (event) => this.onRelease(event), { signal });
    window.addEventListener('keyup', (event) => this.onKeyUp(event), { capture: true, signal });
    window.addEventListener('blur', () => this.endSpace(), { signal });
  }

  // ---- What it is ---------------------------------------------------------------------------

  get view(): ZoomView {
    return this.current;
  }

  /** The sizes a zoom is worked out from now. */
  sizes(): ZoomSizes {
    // The box the canvas is fitted in, as it fits itself (to the fraction of a pixel).
    const stage = this.config.stage.getBoundingClientRect();
    return {
      stage: { width: stage.width, height: stage.height },
      video: this.config.videoSize(),
      pixelRatio: window.devicePixelRatio || 1,
    };
  }

  /** The zoom the picture is at now: of the video's pixels per screen pixel (1 is 100 %). */
  get zoom(): number {
    return zoomOf(this.current, this.sizes());
  }

  /** The zoom of Fit now. */
  get fitZoom(): number {
    return fitZoom(this.sizes());
  }

  /** Whether the pointer is over the monitor. */
  get pointerOver(): boolean {
    return this.over;
  }

  /** Calls `listener` whenever the view changes; returns what stops it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ---- Changing it ---------------------------------------------------------------------------

  /** Back to Fit. */
  fit(): void {
    this.set(FIT_VIEW);
  }

  /** Zooms to `zoom` (1 is 100 %) about the middle of the area (the menu's choice); `null` is Fit. */
  zoomTo(zoom: number | null): void {
    this.set(zoom === null ? FIT_VIEW : zoomAround(this.current, this.sizes(), zoom, 0, 0));
  }

  /** Brings the view back inside the area after the area or the video changed size. */
  refresh(): void {
    const sizes = this.sizes();
    this.set(clampPan(this.current, sizes));
    // Fit's zoom is what the area's size makes of it: the menu says so when that changed (this
    // runs on every frame of the playback, so it says nothing otherwise).
    const key = `${sizes.stage.width}x${sizes.stage.height}/${sizes.video.width}x${sizes.video.height}@${sizes.pixelRatio}`;
    if (key === this.sizesKey) return;
    this.sizesKey = key;
    for (const listener of this.listeners) listener();
  }

  private set(next: ZoomView): void {
    const sizes = this.sizes();
    const same =
      next.zoom === this.current.zoom &&
      next.panX === this.current.panX &&
      next.panY === this.current.panY;
    this.current = next;
    const holder = this.config.holder();
    if (holder !== null) {
      const transform = transformOf(next, sizes);
      if (holder.style.transform !== transform) holder.style.transform = transform;
    }
    if (same) return;
    this.config.changed();
    for (const listener of this.listeners) listener();
  }

  // ---- The pointer and the keys -------------------------------------------------------------

  /** Ctrl+wheel: zoom about the pointer. */
  private onWheel(event: WheelEvent): void {
    if (!this.config.active() || !event.ctrlKey) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = this.config.stage.getBoundingClientRect();
    const sizes = this.sizes();
    const was = zoomOf(this.current, sizes);
    const fit = fitZoom(sizes);
    let wanted = wheelZoom(was, event.deltaY);
    // Zooming out stops at Fit once (a turn that would pass it lands on it).
    if ((was > fit && wanted < fit) || (was < fit && wanted > fit)) wanted = fit;
    this.set(
      zoomAround(
        this.current,
        sizes,
        wanted,
        event.clientX - (rect.left + rect.width / 2),
        event.clientY - (rect.top + rect.height / 2),
      ),
    );
  }

  /** The middle button, or the primary one while Space is held, starts a pan. */
  private onPress(event: PointerEvent): void {
    if (!this.config.active() || this.panning !== null) return;
    const middle = event.button === 1;
    if (!middle && !(event.button === 0 && this.spaceHeld)) return;
    // Nothing to pan when the whole picture is in view: the press goes on to the monitor.
    if (!canPan(this.current, this.sizes())) return;
    event.preventDefault();
    event.stopPropagation();
    const was = this.current;
    const release = holdPress({
      drop: () => this.endPan(),
      takeBack: () => {
        this.endPan();
        this.set(was);
      },
    });
    this.panning = { id: event.pointerId, x: event.clientX, y: event.clientY, release };
    if (this.spaceHeld) this.spacePanned = true;
    this.config.view.classList.add('is-panning');
  }

  private onMove(event: PointerEvent): void {
    const pan = this.panning;
    if (pan === null || event.pointerId !== pan.id) return;
    const dx = event.clientX - pan.x;
    const dy = event.clientY - pan.y;
    this.panning = { ...pan, x: event.clientX, y: event.clientY };
    this.set(panBy(this.current, this.sizes(), dx, dy));
  }

  private onRelease(event: PointerEvent): void {
    if (event.pointerId === this.panning?.id) this.endPan();
  }

  private endPan(): void {
    this.panning?.release();
    this.panning = null;
    this.config.view.classList.remove('is-panning');
  }

  /**
   * A key press the monitor may take; true when it did. Space is held to pan over a zoomed
   * monitor: a Space that panned nothing plays or pauses when it is released, as it did when it
   * was pressed (see `onKeyUp`). Space anywhere else is the player's, on press.
   */
  key(event: KeyboardEvent): boolean {
    if (!this.config.active() || !this.over) return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;
    if (event.code === 'Space' && canPan(this.current, this.sizes())) {
      this.spaceHeld = true;
      return true;
    }
    return false;
  }

  private onKeyUp(event: KeyboardEvent): void {
    if (event.code !== 'Space' || !this.spaceHeld) return;
    const panned = this.spacePanned;
    this.endSpace();
    if (panned) {
      event.preventDefault();
      event.stopPropagation();
    } else {
      this.config.playPause();
    }
  }

  private endSpace(): void {
    this.spaceHeld = false;
    this.spacePanned = false;
  }

  dispose(): void {
    this.cleanup.abort();
    this.config.view.classList.remove('is-panning');
    const holder = this.config.holder();
    if (holder !== null) holder.style.transform = '';
  }
}
