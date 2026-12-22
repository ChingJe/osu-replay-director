/**
 * What is dragged over the studio, from the desktop (files) or from its own panels (a row of the
 * Media tab, an item of the Elements tab): which place the pointer is over, what to show while the
 * drag goes on (`DropMarks`), and, on the drop, where it was let go. What is then done with it is
 * the host's (`FileDropsHost.drop` and `dropItem`). Both kinds of drag have the same targets and
 * the same marks: only what is known before the drop differs (a file from the desktop has no
 * length yet, so it is shown with a block of a fixed width).
 *
 * Over the timeline a drop is placed at the time and track under the pointer, on the monitor a
 * picture becomes an element at the pointer; files from the desktop on the Media tab and
 * everywhere else are only imported; while a dialog is open nothing is accepted.
 */

import type { LayoutRect } from '@ord/core';
import { frameOfTimeline } from '@ord/core/edit';
import type { ProjectMediaParams } from '@ord/core/edit';
import type { StudioState } from '../../project/studio-state.ts';
import { plural } from '../../text-format.ts';
import type { LibraryItem } from '../library/library-add.ts';
import type { DropSite } from '../timeline/drop-site.ts';
import { droppedBox, LANDSCAPE } from './drop-box.ts';
import { carriesFiles, draggedKinds, onlySounds } from './drop-kinds.ts';
import type { DraggedKind } from './drop-kinds.ts';
import { DropMarks } from './drop-marks.ts';
import type { Mark, MarkBlock } from './drop-marks.ts';
import { previewTimelineDrop, STAND_IN_MS } from './drop-preview.ts';
import type { TimelineDropPreview } from './drop-preview.ts';
import { activeItemDrag, carriesItem, endItemDrag } from './item-drag.ts';
import type { ItemDrag } from './item-drag.ts';
import { previewItemOnMonitor, previewItemOnTimeline } from './item-drop.ts';
import type { ItemContext } from './item-drop.ts';

/** Where files were let go. */
export type DropWhere =
  | { readonly kind: 'timeline'; readonly at: number; readonly track: string | null }
  /** On the monitor, at this place of the picture (reference pixels). */
  | { readonly kind: 'monitor'; readonly point: { readonly x: number; readonly y: number } }
  /** On the Media tab or anywhere else: only imported. */
  | { readonly kind: 'media' | 'window' };

/** What `FileDrops` needs of the studio. */
export interface FileDropsHost {
  /** Whether the studio is open (nothing else takes files). */
  active(): boolean;
  readonly state: StudioState;
  params(): ProjectMediaParams;
  readonly regions: {
    readonly screen: HTMLElement;
    readonly timeline: HTMLElement;
    readonly monitor: HTMLElement;
    readonly library: HTMLElement;
  };
  /** Where a drag at a place of the screen is over the timeline; null before it is drawn. */
  site(clientX: number, clientY: number): DropSite | null;
  /** The picture's place (reference pixels) under the pointer, kept inside the picture. */
  monitorPoint(clientX: number, clientY: number): { x: number; y: number };
  showBox(box: Readonly<LayoutRect> | null): void;
  /** Whether the library panel shows its Media tab. */
  mediaTab(): boolean;
  /** Whether the library panel shows its Layouts tab (it takes a layout preset's file). */
  layoutsTab(): boolean;
  /** The files were let go at `where`. */
  drop(files: readonly File[], where: DropWhere): void;
  /** What putting an item of the studio's panels takes besides where it goes. */
  itemContext(): ItemContext;
  /** The item was let go on the timeline or the monitor. */
  dropItem(item: LibraryItem, where: Extract<DropWhere, { kind: 'timeline' | 'monitor' }>): void;
}

export class FileDrops {
  private readonly host: FileDropsHost;
  private readonly marks: DropMarks;
  private readonly lifetime = new AbortController();
  /** The preview worked out for the last event of a drag, and what it was worked out for. */
  private lastPreview: {
    project: object;
    pointed: string | null;
    at: number;
    kinds: readonly DraggedKind[];
    preview: TimelineDropPreview;
  } | null = null;

  /** The mark worked out for the last event of a drag of an item, and what it was worked out for. */
  private lastItem: {
    project: object;
    drag: ItemDrag;
    looked: ItemDrag['looked'];
    pointed: string | null;
    at: number;
    shown: ReturnType<typeof previewItemOnTimeline>;
  } | null = null;

  constructor(host: FileDropsHost) {
    this.host = host;
    this.marks = new DropMarks((box) => host.showBox(box));
    const listen = { signal: this.lifetime.signal };
    // On the window, after what the panels do with their own files (a layout preset on the library).
    window.addEventListener('dragover', (event) => this.over(event), listen);
    window.addEventListener('dragleave', (event) => this.left(event), listen);
    window.addEventListener('drop', (event) => this.dropped(event), listen);
    // Any drop ends the marks, also one a panel takes for itself and stops before the bubble phase.
    window.addEventListener('drop', () => this.marks.clear(), { ...listen, capture: true });
    // The end of any drag (also when it was let go nowhere, where no drop comes): the marks go.
    window.addEventListener('dragend', () => this.ended(), listen);
  }

  /** Stops listening and takes the marks away. */
  dispose(): void {
    this.lifetime.abort();
    this.marks.clear();
  }

  /** What a dialog being open says; null when none is. */
  private blocked(): string | null {
    const dialog = document.querySelector('dialog[open]');
    if (dialog === null) return null;
    return dialog.getAttribute('data-dialog') === 'import-panel'
      ? 'Finish the open import first'
      : 'Close the open dialog first';
  }

  private region(event: DragEvent): 'timeline' | 'monitor' | 'library' | 'layouts' | 'window' {
    const target = event.target instanceof Node ? event.target : null;
    const { regions } = this.host;
    if (target !== null && regions.timeline.contains(target)) return 'timeline';
    if (target !== null && regions.monitor.contains(target)) return 'monitor';
    if (target !== null && regions.library.contains(target) && this.host.mediaTab()) {
      return 'library';
    }
    if (target !== null && regions.library.contains(target) && this.host.layoutsTab()) {
      return 'layouts';
    }
    return 'window';
  }

  /** What the drag is over and would do, for `kinds`. */
  private markOf(event: DragEvent, kinds: readonly DraggedKind[]): Mark {
    const refused = this.blocked();
    if (refused !== null) return { kind: 'refused', text: refused };
    const { host } = this;
    const where = this.region(event);
    const count = kinds.length;
    if (where === 'timeline') {
      const site = host.site(event.clientX, event.clientY);
      if (site !== null) {
        const preview = this.previewOf(kinds, site.track, site.at);
        return {
          kind: 'timeline',
          text: preview.text,
          element: host.regions.timeline,
          site,
          ok: preview.ok,
          // The lengths of files from the desktop are not known: one block of a fixed width.
          blocks: this.blocksOf(site, preview, true),
        };
      }
    }
    if (where === 'monitor') {
      const denied = onlySounds(kinds);
      const sounds = kinds.filter((kind) => kind === 'sound').length;
      const shown = count - sounds;
      const point = host.monitorPoint(event.clientX, event.clientY);
      const text = denied
        ? 'Sound cannot be shown on screen · Import to Media'
        : `${shown === 1 ? 'Add as element here' : `Add ${shown} elements here`}${sounds > 0 ? ` (${plural(sounds, 'file')} to Media only)` : ''}`;
      return {
        kind: 'monitor',
        text,
        element: host.regions.monitor,
        denied,
        box: denied ? null : droppedBox(point, LANDSCAPE, 0, frameOfTimeline(host.state.timeline)),
      };
    }
    // Files of no known type may be a layout preset's file: the panel takes those (and says so).
    if (where === 'layouts' && kinds.every((kind) => kind === 'unknown')) {
      return {
        kind: 'media',
        text: count > 1 ? 'Import layout presets' : 'Import layout preset',
        element: host.regions.library,
      };
    }
    if (where === 'library') {
      return {
        kind: 'media',
        text: count > 1 ? `Import ${count} files to Media` : 'Import to Media',
        element: host.regions.library,
      };
    }
    return {
      kind: 'window',
      text:
        count > 1
          ? `Import ${count} files · each is checked first`
          : 'Import · the file is checked first',
      element: host.regions.screen,
    };
  }

  /**
   * The blocks to draw for `preview` at `site`: a block for each clip the drop makes, on its track
   * (a clip for a new track is shown on the lane under the pointer, said to be new); with `sketch`
   * only the first, of the width of a stand-in.
   */
  private blocksOf(site: DropSite, preview: TimelineDropPreview, sketch: boolean): MarkBlock[] {
    if (!preview.ok) {
      return site.lane === null
        ? []
        : [{ lane: site.lane, start: site.at, duration: STAND_IN_MS, newTrack: false }];
    }
    const laneOf = (track: string): HTMLElement | null =>
      site.grid.querySelector<HTMLElement>(`[data-lane="${CSS.escape(track)}"]`);
    const blocks: MarkBlock[] = [];
    let newShown = false;
    for (const block of sketch ? preview.blocks.slice(0, 1) : preview.blocks) {
      const duration = sketch ? STAND_IN_MS : block.duration;
      const start = sketch ? site.at : block.start;
      if (block.track !== null) {
        const lane = laneOf(block.track);
        if (lane !== null) blocks.push({ lane, start, duration, newTrack: false });
      } else if (!newShown && site.lane !== null) {
        // The new track is not drawn yet: its first clip is shown where the pointer is.
        newShown = true;
        blocks.push({ lane: site.lane, start, duration, newTrack: true });
      }
    }
    return blocks;
  }

  /**
   * What a drop of `kinds` on `pointed` at `at` would do: worked out again only when one of those,
   * or the project, is not what it was for the last event (a drag sends events all the time).
   */
  private previewOf(
    kinds: readonly DraggedKind[],
    pointed: string | null,
    at: number,
  ): TimelineDropPreview {
    const project = this.host.state.committed;
    const last = this.lastPreview;
    if (
      last !== null &&
      last.project === project &&
      last.pointed === pointed &&
      last.at === at &&
      last.kinds.length === kinds.length &&
      last.kinds.every((kind, index) => kind === kinds[index])
    ) {
      return last.preview;
    }
    const preview = previewTimelineDrop({
      state: this.host.state,
      params: this.host.params(),
      kinds,
      pointed,
      at,
    });
    this.lastPreview = { project, pointed, at, kinds, preview };
    return preview;
  }

  /** What a drag of an item of the studio's panels over `event`'s place would do; null: it is not taken there. */
  private itemMark(event: DragEvent, drag: ItemDrag): Mark | null {
    const refused = this.blocked();
    if (refused !== null) return { kind: 'refused', text: refused };
    const { host } = this;
    const where = this.region(event);
    if (where === 'timeline') {
      const site = host.site(event.clientX, event.clientY);
      if (site === null) return null;
      const project = host.state.committed;
      const last = this.lastItem;
      const shown =
        last !== null &&
        last.project === project &&
        last.drag === drag &&
        last.looked === drag.looked &&
        last.pointed === site.track &&
        last.at === site.at
          ? last.shown
          : previewItemOnTimeline(host.state, host.itemContext(), drag, site.track, site.at);
      this.lastItem = {
        project,
        drag,
        looked: drag.looked,
        pointed: site.track,
        at: site.at,
        shown,
      };
      return {
        kind: 'timeline',
        text: shown.preview.text,
        element: host.regions.timeline,
        site,
        ok: shown.preview.ok,
        blocks: this.blocksOf(site, shown.preview, shown.sketch),
      };
    }
    if (where === 'monitor') {
      const point = host.monitorPoint(event.clientX, event.clientY);
      const shown = previewItemOnMonitor(host.state, host.itemContext(), drag, point);
      return {
        kind: 'monitor',
        text: shown.text,
        element: host.regions.monitor,
        denied: shown.denied,
        box: shown.box,
      };
    }
    return null;
  }

  private over(event: DragEvent): void {
    if (!this.host.active()) return;
    const drag = activeItemDrag();
    if (drag !== null && carriesItem(event.dataTransfer)) {
      const mark = this.itemMark(event, drag);
      if (mark === null) {
        this.marks.clear();
        return;
      }
      this.marks.show(mark, event.clientX, event.clientY);
      if (mark.kind === 'refused' || (mark.kind === 'monitor' && mark.denied)) {
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      return;
    }
    if (!carriesFiles(event.dataTransfer)) return;
    const kinds = draggedKinds(event.dataTransfer);
    const mark = this.markOf(event, kinds.length === 0 ? ['unknown'] : kinds);
    this.marks.show(mark, event.clientX, event.clientY);
    if (mark.kind === 'refused') {
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
      return;
    }
    // Allows the drop.
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  }

  private ended(): void {
    this.marks.clear();
    endItemDrag();
  }

  private left(event: DragEvent): void {
    // Out of the window: the pointer has no element it went to.
    if (
      event.relatedTarget === null &&
      (event.clientX <= 0 ||
        event.clientY <= 0 ||
        event.clientX >= window.innerWidth ||
        event.clientY >= window.innerHeight)
    ) {
      this.marks.clear();
    }
  }

  /** The drop of an item of the studio's panels; false when it was not let go on a place that takes it. */
  private droppedItem(event: DragEvent, drag: ItemDrag): void {
    const { host } = this;
    const where = this.region(event);
    if (where === 'timeline') {
      const site = host.site(event.clientX, event.clientY);
      if (site === null) return;
      event.preventDefault();
      host.dropItem(drag.item, { kind: 'timeline', at: site.at, track: site.track });
    } else if (where === 'monitor') {
      const point = host.monitorPoint(event.clientX, event.clientY);
      // A sound cannot be shown on screen.
      if (previewItemOnMonitor(host.state, host.itemContext(), drag, point).denied) return;
      event.preventDefault();
      host.dropItem(drag.item, { kind: 'monitor', point });
    }
  }

  private dropped(event: DragEvent): void {
    if (!this.host.active()) return;
    const drag = activeItemDrag();
    if (drag !== null && carriesItem(event.dataTransfer)) {
      this.marks.clear();
      endItemDrag();
      if (this.blocked() === null) this.droppedItem(event, drag);
      return;
    }
    if (!carriesFiles(event.dataTransfer)) return;
    this.marks.clear();
    event.preventDefault();
    if (this.blocked() !== null) return;
    const dropped = [...(event.dataTransfer?.files ?? [])];
    if (dropped.length === 0) return;
    const { host } = this;
    const where = this.region(event);
    if (where === 'timeline') {
      const site = host.site(event.clientX, event.clientY);
      if (site !== null) {
        host.drop(dropped, { kind: 'timeline', at: site.at, track: site.track });
        return;
      }
    }
    if (where === 'monitor') {
      host.drop(dropped, {
        kind: 'monitor',
        point: host.monitorPoint(event.clientX, event.clientY),
      });
      return;
    }
    host.drop(dropped, { kind: where === 'library' ? 'media' : 'window' });
  }
}
