/**
 * Files dragged from the desktop into the studio: which place the pointer is over, what to show
 * while the drag goes on (`DropMarks`), and, on the drop, where the files were let go. What is
 * then done with them is the host's (`FileDropsHost.drop`).
 *
 * Over the timeline the files are placed at the time and track under the pointer, on the monitor
 * they become elements at the pointer, on the Media tab and everywhere else they are only
 * imported; while a dialog is open nothing is accepted.
 */

import type { LayoutRect, VideoScene } from '@ord/core';
import type { ProjectMediaParams } from '@ord/core/edit';
import type { StudioState } from '../../project/studio-state.ts';
import { countOf } from '../../messages.ts';
import type { DropSite } from '../timeline/drop-site.ts';
import { droppedBox, LANDSCAPE } from './drop-box.ts';
import { carriesFiles, draggedKinds, onlySounds } from './drop-kinds.ts';
import type { DraggedKind } from './drop-kinds.ts';
import { DropMarks } from './drop-marks.ts';
import type { Mark } from './drop-marks.ts';
import { previewTimelineDrop } from './drop-preview.ts';
import type { TimelineDropPreview } from './drop-preview.ts';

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
  /** The scene the monitor shows. */
  scene(): VideoScene;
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
  /** The files were let go at `where`. */
  drop(files: readonly File[], where: DropWhere): void;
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

  constructor(host: FileDropsHost) {
    this.host = host;
    this.marks = new DropMarks((box) => host.showBox(box));
    const listen = { signal: this.lifetime.signal };
    // On the window, after what the panels do with their own files (a layout preset on the library).
    window.addEventListener('dragover', (event) => this.over(event), listen);
    window.addEventListener('dragleave', (event) => this.left(event), listen);
    window.addEventListener('drop', (event) => this.dropped(event), listen);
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

  private region(event: DragEvent): 'timeline' | 'monitor' | 'library' | 'window' {
    const target = event.target instanceof Node ? event.target : null;
    const { regions } = this.host;
    if (target !== null && regions.timeline.contains(target)) return 'timeline';
    if (target !== null && regions.monitor.contains(target)) return 'monitor';
    if (target !== null && regions.library.contains(target) && this.host.mediaTab()) {
      return 'library';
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
          newTrack: preview.ok && preview.newTrack,
          lane:
            preview.ok && preview.track !== null
              ? (site.grid.querySelector<HTMLElement>(
                  `[data-lane="${CSS.escape(preview.track)}"]`,
                ) ?? site.lane)
              : site.lane,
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
        : `${shown === 1 ? 'Add as element here' : `Add ${shown} elements here`}${sounds > 0 ? ` (${countOf(sounds, 'file')} to Media only)` : ''}`;
      return {
        kind: 'monitor',
        text,
        element: host.regions.monitor,
        denied,
        box: denied ? null : droppedBox(point, LANDSCAPE, 0),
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
      scene: this.host.scene(),
      kinds,
      pointed,
      at,
    });
    this.lastPreview = { project, pointed, at, kinds, preview };
    return preview;
  }

  private over(event: DragEvent): void {
    if (!this.host.active() || !carriesFiles(event.dataTransfer)) return;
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

  private dropped(event: DragEvent): void {
    if (!this.host.active() || !carriesFiles(event.dataTransfer)) return;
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
