/**
 * The studio's monitor: the preview's picture (the video's frame as the export draws it) with the
 * editing layer over it. The layer picks the clips of the time line by what the
 * frame plan puts under the pointer, outlines them, and turns drags into edits of the time line
 * (`monitorDrag`); see `monitor-pick.ts`
 * for what is picked, `monitor-sessions.ts` for the drags, `monitor-input.ts` for the pointer
 * and `monitor-view.ts` for what is drawn.
 */

import type { LayoutRect, SceneKind } from '@ord/core';
import { MonitorInput } from './monitor-input.ts';
import { boundsOf } from './monitor-pick.ts';
import type { PickSurface, PickTarget } from './monitor-pick.ts';
import { MonitorView } from './monitor-view.ts';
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
}

export class Monitor {
  readonly layer: HTMLElement;
  private readonly config: MonitorConfig;
  private readonly shown: MonitorView;
  private readonly input: MonitorInput;

  constructor(config: MonitorConfig) {
    this.config = config;
    this.shown = new MonitorView(config.view);
    this.layer = this.shown.layer;
    this.input = new MonitorInput({
      state: config.state,
      view: this.shown,
      targets: () => config.targets(),
      surface: config.surface,
      playhead: () => config.playhead(),
    });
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
    const { state } = this.config;
    const targets = this.config.targets();
    const byId = new Map(targets.map((target) => [target.clipId, target]));
    const items = state.selected.clips.flatMap((id) => byId.get(id) ?? []);
    this.shown.showSelection({
      items,
      shared: items.length >= 2 ? boundsOf(items.map((item) => item.quad)) : null,
    });
  }

  /**
   * Shows the "Media offline" card over each of `cards`: where the video would draw a picture or
   * video whose file the library has lost.
   */
  showOffline(cards: readonly { box: LayoutRect; rotation: number; name: string }[]): void {
    this.shown.showOffline(cards);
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
    this.input.dispose();
    this.shown.dispose();
  }
}
