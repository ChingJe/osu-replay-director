/**
 * The studio's monitor: the preview's picture (the video's frame as the export draws it) with the
 * editing layer over it. The layer picks the clips of the time line by what the
 * frame plan puts under the pointer, outlines them, and turns drags into edits of the time line
 * (`monitorDrag`); see `monitor-pick.ts`
 * for what is picked, `monitor-sessions.ts` for the drags, `monitor-input.ts` for the pointer
 * and `monitor-view.ts` for what is drawn.
 */

import { VIDEO_TYPES } from '@ord/core';
import { shapeOf, styledClipsOf } from '@ord/core/edit';
import type { CoveredArea } from '@ord/core/edit';
import type { LayoutRect, SceneKind } from '@ord/core';
import { assetName, assetType } from '../../assets/asset-catalogue.ts';
import { watchFramedSites } from '../../render/pack/framed-sites.ts';
import { framingHandles, framingPeers } from './monitor-framing.ts';
import { MonitorInput } from './monitor-input.ts';
import type { MonitorInputConfig } from './monitor-input.ts';
import { boundsOf } from './monitor-pick.ts';
import type { PickSurface, PickTarget } from './monitor-pick.ts';
import { MonitorPeek } from './monitor-peek.ts';
import { MonitorView } from './monitor-view.ts';
import { frameLines } from '../../geometry/snapping.ts';
import { peekTarget } from './peek-target.ts';
import { pictureSizeOf } from '../../assets/picture-size.ts';
import type { StudioState } from '../../project/studio-state.ts';

export interface MonitorConfig {
  /** What the picture is in: the layer covers it. */
  readonly view: HTMLElement;
  readonly state: StudioState;
  /** The layers of the frame at the playhead, front to back (`pickTargets`). */
  targets(): PickTarget[];
  /** What the renderer draws of pictures and texts. */
  readonly surface: PickSurface;
  /** The playhead, video ms. */
  playhead(): number;
  /** The inspector's Rows list and what a click on a row of a leaderboard here selects in it. */
  readonly rows: MonitorInputConfig['rows'];
  coveredArea(): CoveredArea | null;
}

export class Monitor {
  readonly layer: HTMLElement;
  private readonly config: MonitorConfig;
  private readonly shown: MonitorView;
  private readonly input: MonitorInput;
  private readonly peek = new MonitorPeek(assetName);
  private readonly stopPeek: () => void;
  private readonly stopFrames: () => void;
  private framesFrame = 0;
  /** The boxes held for files being prepared, drawn again when the picture changes size. */
  private held: Parameters<MonitorView['showPending']>[0] = [];

  constructor(config: MonitorConfig) {
    this.config = config;
    const shape = () => shapeOf(config.state.timeline);
    this.shown = new MonitorView(config.view, {
      shape,
      coveredArea: () => config.coveredArea(),
    });
    this.layer = this.shown.layer;
    this.input = new MonitorInput({
      state: config.state,
      view: this.shown,
      targets: () => config.targets(),
      surface: config.surface,
      playhead: () => config.playhead(),
      frame: () => frameLines(shape(), config.coveredArea()),
      rows: config.rows,
    });
    this.shown.frame.append(this.peek.element);
    // A view of a style draws its pictures a frame after the project changed: the frames the
    // monitor outlines are worked out again then.
    this.stopFrames = watchFramedSites(() => {
      if (this.framesFrame !== 0) return;
      this.framesFrame = requestAnimationFrame(() => {
        this.framesFrame = 0;
        this.draw();
      });
    });
    this.stopPeek = config.state.subscribe((change) => {
      if (change === 'project' || change === 'status') this.syncPeek();
    });
  }

  /**
   * While a clip's in or out point is being dragged (its start or end on the time line), the
   * monitor shows the frame of its file there.
   */
  private syncPeek(): void {
    const { state } = this.config;
    const target = state.dragging
      ? peekTarget(
          state.committed.timeline,
          state.timeline,
          (sha256) => (VIDEO_TYPES as readonly string[]).includes(assetType(sha256) ?? ''),
          state.selected.clips,
          state.editContext().frameMs,
          state.draggedEdge,
        )
      : null;
    if (target === null) this.peek.hide();
    else this.peek.show(target);
  }

  /** Whether the safe areas are shown. */
  get safeAreas(): boolean {
    return this.shown.safeAreas;
  }

  setSafeAreas(shown: boolean): void {
    this.shown.setSafeAreas(shown);
  }

  /** The monitor shows a scene (`kind`, named `name`) in place of the gameplay, or the gameplay again (null). */
  setScene(scene: { readonly kind: SceneKind; readonly name: string } | null): void {
    this.shown.setScene(scene?.name ?? null);
  }

  /** Fits the layer to the picture (`canvas`, the renderer's) where it is now. */
  place(canvas: HTMLCanvasElement | null): void {
    if (this.shown.place(canvas)) this.draw();
  }

  /** Draws the selection as the state has it. */
  draw(): void {
    this.input.refreshHover();
    this.shown.drawSafeAreas();
    this.shown.showPending(this.held);
    const { state } = this.config;
    const targets = this.config.targets();
    const byId = new Map(targets.map((target) => [target.clipId, target]));
    const items = state.selected.clips.flatMap((id) => byId.get(id) ?? []);
    this.shown.showSelection({
      items,
      shared: items.length >= 2 ? boundsOf(items.map((item) => item.quad)) : null,
    });
    // The pictures the user chose in the selected clips can be framed on the picture: those of
    // the clips drawn now are outlined, back to front so that the top-most takes the pointer.
    const picked = state.selected.clips;
    const clips = new Map(
      (picked.length === 0 ? [] : styledClipsOf(state.timeline)).map((clip) => [clip.id, clip]),
    );
    const selected = new Set(picked);
    const size = (sha256: string) => pictureSizeOf(sha256, () => this.draw());
    const handles = [...targets]
      .reverse()
      .filter((target) => selected.has(target.clipId))
      .flatMap((target) => framingHandles(clips.get(target.clipId), target, size));
    this.input.setFrames(handles, framingPeers(picked.flatMap((id) => clips.get(id) ?? [])));
    this.shown.showFrames(handles);
  }

  /**
   * Shows the "Media offline" card over each of `cards`: where the video would draw a picture or
   * video whose file the library has lost.
   */
  showOffline(cards: readonly { box: LayoutRect; rotation: number; name: string }[]): void {
    this.shown.showOffline(cards);
  }

  /** The pointer's place in reference pixels, kept inside the picture. */
  referencePoint(clientX: number, clientY: number): { x: number; y: number } {
    return this.shown.clampedPoint({ clientX, clientY });
  }

  /** Shows the dashed box of dragged files at `box` (reference pixels); null hides it. */
  showDropBox(box: Readonly<LayoutRect> | null): void {
    this.shown.showDropBox(box);
  }

  /** Draws the boxes held for pictures and videos being prepared. */
  showPending(
    held: readonly { jobId: string; name: string; text: string; box: Readonly<LayoutRect> }[],
  ): void {
    this.held = held;
    this.shown.showPending(held);
  }

  /** Works out again what a click under the pointer would pick (the picture or the selection changed). */
  refreshHover(): void {
    this.input.refreshHover();
  }

  /** Takes back the drag in progress (Esc); returns whether there was one. */
  cancel(): boolean {
    return this.input.cancel();
  }

  /** Whether the monitor has the keyboard (the arrow keys then move the clips selected). */
  get focused(): boolean {
    return this.shown.frame === document.activeElement;
  }

  dispose(): void {
    this.stopPeek();
    this.stopFrames();
    cancelAnimationFrame(this.framesFrame);
    this.peek.destroy();
    this.input.dispose();
    this.shown.dispose();
  }
}
