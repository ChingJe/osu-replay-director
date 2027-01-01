/**
 * What a scene's view offers the player's preview and the export: a display to put on a stage,
 * laid out for the output's frame and drawn at any instant of the scene. `ScenePackView` is the
 * implementation; the preview, the export and the test harness depend on this narrow surface
 * only, so what draws a scene can change without touching them.
 */

import type { OwnValues, PlayNumber } from '@ord/core/edit';
import type { Container } from 'pixi.js';
import type { PackFailure } from '../render/pack/undrawn.ts';
import type { HudSide, HudState } from '../render/types.ts';

/** A play of a card of two, where the card shows it. */
export interface CardSide {
  readonly play: PlayNumber;
  /** The play as it stands at a moment; null: its result. */
  readonly live: Readonly<HudState> | null;
  /** What it is compared by, as a comparison would be given it. */
  readonly shown: HudSide;
}

/** What of a clip its look does not say. */
export interface SceneShown {
  /** The play as it stands at a moment; null: its result. */
  readonly live: Readonly<HudState> | null;
  /** The plays of a card of two, left first; absent on a card of one, which shows `live`. */
  readonly sides?: readonly [CardSide, CardSide] | undefined;
  /** Whether the card says that its result is the final one. */
  readonly finalTag: boolean;
  /** The clip's own values (see `ShownValues`); absent: those the view was made with. */
  readonly own?: OwnValues | undefined;
  /** The clip's id, by which an animation keeps the frame it shows; absent: no clip. */
  readonly clip?: string | undefined;
  /** The length the card is timed by (`cardTimedLength`); absent: the duration. */
  readonly timedLength?: number | undefined;
}

/**
 * What the cards whose look has no view yet show meanwhile, by clip: the view each showed last and
 * the own values it showed it with.
 */
export type HeldScenes = ReadonlyMap<
  string,
  { readonly view: SceneView; readonly own: OwnValues | undefined }
>;

export interface SceneView {
  /** What the scene draws, in the frame's pixels; the caller puts it on its stage. */
  readonly display: Container;
  /** Lays the scene out for an output frame of this size. */
  layout(frame: { width: number; height: number }): void;
  /**
   * Shows the scene at `sceneTime` (ms since its start) of a scene lasting `duration` ms, for the
   * clip `shown` tells of: clips of one look share a view, so each says it every time.
   */
  update(sceneTime: number, duration: number, shown?: Readonly<SceneShown>): void;
  /** Why the last `update` shows nothing of the card's style; null or absent when it drew. */
  failure?(): PackFailure | null;
  /** Settles once the pictures it draws are loaded, or cannot be; it is laid out before. */
  loadPictures(): Promise<void>;
  destroy(): void;
}
