/**
 * Builds the parts of the studio's timeline and wires them together (`StudioTimeline` keeps the
 * state of the view and the behaviour): the toolbar, the panel tabs, the track grid with its
 * pointer, key and drag handling, the waveforms, and the listeners they need. The parts reach the
 * timeline's own state and operations through `TimelineHooks`.
 */

import { jobElements } from '@ord/core';
import { clipPlaces } from '@ord/core/edit';
import { assetName, hasAsset, knownAssets, layoutAssets } from '../../assets/asset-catalogue.ts';
import { el } from '../../dom.ts';
import type { TimelineAction } from '../../keys/timeline-keys.ts';
import { TimelineDrag } from '../../ui/timeline-drag.ts';
import { splitSelection, toggleLink, ungroupSelection } from './actions.ts';
import { onFrame } from './axis.ts';
import { PanelTabs } from './panel-tabs.ts';
import type { PanelView } from './panel-tabs.ts';
import { PlayheadView } from './playhead-view.ts';
import { ScrollerWidth } from './scroller-width.ts';
import { AudioController } from './audio-controller.ts';
import { DrawOrderList } from './draw-order.ts';
import { mediaRows } from '../media/media-rows.ts';
import { clipFile } from '../media/media-status.ts';
import { elementNames } from './labels.ts';
import { attachTransitionDrop } from './transition-drop.ts';
import { KeyController } from './key-controller.ts';
import { Renaming } from './renaming.ts';
import type { MenuHost } from './menus.ts';
import type { Drag, PointerHost } from './pointer.ts';
import { PointerRouter } from './routing.ts';
import { buildToolbar } from './toolbar.ts';
import type { Toolbar } from './toolbar.ts';
import { WaveLayer } from './wave/wave-layer.ts';
import { createWaveformStore } from './wave/wave-store.ts';
import type { LaneMarks } from './view-model.ts';
import type { StudioTimelineConfig } from './timeline.ts';

/** What the parts ask of the timeline itself. */
export interface TimelineHooks {
  pxPerMs(): number;
  snapping(): boolean;
  razor(): boolean;
  playhead(): number;
  rendering(): boolean;
  marks(): LaneMarks | null;
  drag(): Drag | null;
  setDrag(drag: Drag | null): void;
  render(): void;
  showZones(on: boolean): void;
  refreshRuler(): void;
  drawWaves(): void;
  viewChanged(view: PanelView): void;
  timeAt(clientX: number): number;
  laneAt(clientY: number, kind: 'video' | 'audio'): string | null;
  showGuide(ms: number | null): void;
  setRazor(on: boolean): void;
  setSnap(on: boolean): void;
  run(action: TimelineAction, alone: boolean): boolean;
  zoomBy(factor: number, anchorClientX?: number): void;
  fit(): void;
  toggleOrder(open?: boolean): void;
  hoverRazor(event: PointerEvent): void;
  click(event: MouseEvent): void;
  contextMenu(event: MouseEvent): void;
  release(event: PointerEvent): void;
  cancel(): boolean;
}

export interface TimelineParts {
  readonly scrubDrag: TimelineDrag;
  readonly order: DrawOrderList;
  readonly guideLine: HTMLElement;
  readonly dropLine: HTMLElement;
  readonly grid: HTMLElement;
  readonly scroller: HTMLElement;
  /** The width of the scroller, without a layout to read it. */
  readonly width: ScrollerWidth;
  readonly playheadView: PlayheadView;
  readonly keys: KeyController;
  readonly audio: AudioController;
  readonly waves: WaveLayer;
  readonly status: HTMLElement;
  readonly toolbar: Toolbar;
  readonly buttons: ReadonlyMap<string, HTMLButtonElement>;
  readonly tabs: PanelTabs;
  readonly element: HTMLElement;
  readonly renaming: Renaming;
  readonly pointer: PointerHost;
  readonly router: PointerRouter;
  readonly menus: MenuHost;
  readonly waveStore: ReturnType<typeof createWaveformStore>;
  readonly cleanup: AbortController;
}

/** The parts the timeline's listeners are made on. */
interface ListenedParts {
  readonly grid: HTMLElement;
  readonly scroller: HTMLElement;
  readonly router: PointerRouter;
  readonly keys: KeyController;
  readonly audio: AudioController;
  readonly renaming: Renaming;
  readonly playheadView: PlayheadView;
}

/** Listens to the pointer, the wheel, the scroll and the window for the timeline; ends with `signal`. */
function listenToTimeline(
  config: StudioTimelineConfig,
  hooks: TimelineHooks,
  signal: AbortSignal,
  parts: ListenedParts,
): void {
  const { grid, scroller, router, keys, audio, renaming, playheadView } = parts;
  const detachTransitions = attachTransitionDrop(grid, {
    state: config.state,
    frameMs: () => config.frameMs(),
    pxPerMs: () => hooks.pxPerMs(),
    elements: () => elementNames(config.state.layout),
    showZones: (on) => hooks.showZones(on),
  });
  signal.addEventListener('abort', detachTransitions);
  grid.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || hooks.drag() !== null) return;
    // A double press adds a keyframe or a volume point. It is told from the presses (not the
    // browser's double-click): the first press may draw the rows again, and a click whose
    // press node is gone is not dispatched at all.
    if (
      router.doublePress(event) &&
      (keys.doubleClick(event) ||
        router.doublePressOnFade(event) ||
        audio.doubleClick(event) ||
        router.doublePressOnGap(event))
    ) {
      return;
    }
    router.press(event);
  });
  scroller.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button === 0 && hooks.drag() === null) router.pressBelowRows(event, scroller);
    },
    { signal },
  );
  // The browser's own drag of a selection or an image would end a drag of ours (pointercancel).
  grid.addEventListener('dragstart', (event) => event.preventDefault());
  grid.addEventListener('pointermove', (event) => hooks.hoverRazor(event));
  grid.addEventListener('pointerleave', () => {
    if (hooks.drag() === null) hooks.showGuide(null);
  });
  grid.addEventListener('click', (event) => hooks.click(event));
  grid.addEventListener('dblclick', (event) => renaming.doubleClick(event));
  grid.addEventListener('contextmenu', (event) => hooks.contextMenu(event));
  grid.addEventListener('change', (event) => renaming.fieldChange(event));
  grid.addEventListener('keydown', (event) => renaming.key(event));
  grid.addEventListener('focusout', (event) => renaming.blur(event));
  scroller.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      hooks.zoomBy(event.deltaY < 0 ? 1.25 : 0.8, event.clientX);
    },
    { passive: false, signal },
  );
  playheadView.watchUser(signal);
  scroller.addEventListener(
    'scroll',
    () => {
      playheadView.onScroll();
      hooks.refreshRuler();
    },
    { signal, passive: true },
  );
  window.addEventListener('pointermove', (event) => hooks.drag()?.move(event), { signal });
  window.addEventListener('pointerup', (event) => hooks.release(event), { signal });
  window.addEventListener('pointercancel', () => hooks.cancel(), { signal });
}

export function buildTimeline(config: StudioTimelineConfig, hooks: TimelineHooks): TimelineParts {
  const { state } = config;
  const waveStore = createWaveformStore();
  const cleanup = new AbortController();
  const scrubDrag = new TimelineDrag({
    scrubStart: () => config.scrub.start(),
    scrub: (ms) => config.scrub.move(ms),
    scrubEnd: () => config.scrub.end(),
  });
  const order = new DrawOrderList(state);
  const guideLine = el('div', { class: 'tl-guide' });
  guideLine.hidden = true;
  const dropLine = el('div', { class: 'tl-dropline' });
  dropLine.hidden = true;
  const grid = el('div', { class: 'tl-grid', attrs: { 'data-studio': 'lanes' } });
  const scroller = el('div', { class: 'tl-scroll', attrs: { 'data-studio': 'timeline-scroll' } }, [
    grid,
  ]);
  const width = new ScrollerWidth(scroller, cleanup.signal);
  const playheadView = new PlayheadView(
    el('div', { class: 'tl-playhead', attrs: { 'data-studio': 'playhead' } }),
    scroller,
    () => width.read(hooks.drag() !== null),
    () => hooks.pxPerMs(),
    () => hooks.refreshRuler(),
  );
  const keys = new KeyController({
    state,
    grid,
    frameMs: () => config.frameMs(),
    playhead: () => hooks.playhead(),
    seek: (ms) => config.seek(ms),
    timeAt: (x) => hooks.timeAt(x),
    beginDrag: (drag) => {
      hooks.setDrag(drag);
    },
    render: () => hooks.render(),
    selected: () => config.keysChanged(),
  });
  const audio = new AudioController({
    state,
    frameMs: () => config.frameMs(),
    timeAt: (x) => hooks.timeAt(x),
    render: () => hooks.render(),
  });
  const waves = new WaveLayer(
    waveStore,
    {
      songUrl: config.songUrl,
      elements: () =>
        jobElements(state.layout, layoutAssets({ layout: state.layout }, knownAssets())),
    },
    () => hooks.drawWaves(),
  );
  const status = el('div', {
    class: 'tl-status',
    attrs: { 'data-studio': 'status-line', role: 'status' },
  });
  const toolbar = buildToolbar(
    {
      select: () => hooks.setRazor(false),
      razor: () => hooks.setRazor(true),
      split: () => hooks.run({ type: 'split' }, false),
      snap: () => hooks.setSnap(!hooks.snapping()),
      loop: () => config.loop.toggle(),
      link: () => toggleLink(state),
      group: () => void hooks.run({ type: 'group' }, false),
      ungroup: () => ungroupSelection(state),
      zoomOut: () => hooks.zoomBy(0.8),
      zoomIn: () => hooks.zoomBy(1.25),
      fit: () => hooks.fit(),
      order: () => hooks.toggleOrder(),
      compact: () => config.density.compact(),
      setCompact: (compact) => config.density.set(compact),
    },
    config.tools,
  );
  const buttons = toolbar.buttons;
  const tabs = new PanelTabs(config.mixer.initial, (view) => hooks.viewChanged(view));
  const element = el(
    'section',
    {
      class: 'studio-panel studio-tl',
      attrs: {
        'data-studio': 'timeline',
        'data-view': config.mixer.initial,
        tabindex: '0',
        'aria-label': 'Timeline',
      },
    },
    [
      el('div', { class: 'studio-panel__head' }, [tabs.element, toolbar.element]),
      scroller,
      order.element,
      config.mixer.element,
      status,
    ],
  );
  const renaming = new Renaming({
    state,
    render: () => hooks.render(),
    rendering: () => hooks.rendering(),
  });
  const pointer: PointerHost = {
    state,
    frameMs: () => config.frameMs(),
    facts: () => config.facts(),
    pxPerMs: () => hooks.pxPerMs(),
    snapping: () => hooks.snapping(),
    playhead: () => hooks.playhead(),
    markers: () => hooks.marks()?.markers.map((marker) => marker.at) ?? [],
    timeAt: (x) => hooks.timeAt(x),
    laneAt: (y, kind) => hooks.laneAt(y, kind),
    guide: (ms) => hooks.showGuide(ms),
  };
  const router = new PointerRouter({
    state,
    grid,
    scroller,
    dropLine,
    scrub: scrubDrag,
    pointer,
    razor: () => hooks.razor(),
    focus: () => element.focus({ preventScroll: true }),
    keys,
    audio,
    setDrag: (drag) => {
      hooks.setDrag(drag);
    },
  });
  const menus: MenuHost = {
    state,
    split: (alone) => splitSelection(state, onFrame(hooks.playhead(), config.frameMs()), alone),
    rename: (id) => renaming.start(id),
    drawOrder: () => hooks.toggleOrder(true),
    fileOf: (id) => {
      const clip = clipPlaces(state.timeline).get(id)?.clip;
      const sha256 =
        clip === undefined ? undefined : clipFile(clip, elementNames(state.layout))?.sha256;
      if (sha256 === undefined || !hasAsset(sha256)) return null;
      // Only a file the Media list shows has a row to reveal.
      const listed = mediaRows(state.project, knownAssets(), assetName);
      return listed.some((asset) => asset.sha256 === sha256) ? sha256 : null;
    },
    revealMedia: (sha256) => config.revealMedia(sha256),
  };
  listenToTimeline(config, hooks, cleanup.signal, {
    grid,
    scroller,
    router,
    keys,
    audio,
    renaming,
    playheadView,
  });
  return {
    scrubDrag,
    order,
    guideLine,
    dropLine,
    grid,
    scroller,
    width,
    playheadView,
    keys,
    audio,
    waves,
    status,
    toolbar,
    buttons,
    tabs,
    element,
    renaming,
    pointer,
    router,
    menus,
    waveStore,
    cleanup,
  };
}
