/**
 * The layout's elements of the scenes other than the gameplay (the intro cards, the results, the
 * failure card): one `Hud` per scene, kept while only the elements' places change
 * (`Hud.retarget`), made again when anything else of the look does. The renderer that holds them
 * gives them its skin and lays them out in its frame; whoever draws a scene draws its HUD over
 * the scene's own card.
 *
 * The HUD of every scene some element shows in is made with the look, before any scene is drawn:
 * its pictures and videos are then in use from the start, so that an export decodes their frames
 * for the first frame of the scene as for every other (`AssetMedia.prepare` decodes the frames
 * of what is in use), and the player starts loading them before the scene shows.
 */

import { SCENE_KINDS } from '@ord/core';
import type { SceneKind } from '@ord/core';
import type { HudState, VideoLook } from '../types.ts';
import type { FrameLayout } from './element.ts';
import type { Hud } from './hud.ts';

/** What the elements of a scene show at an instant of it. */
export interface SceneShot {
  readonly scene: SceneKind;
  /** The HUD they show (the play's result, `resultHud`), and its beatmap time. */
  readonly state: Readonly<HudState>;
  readonly time: number;
  /**
   * The instant's time in the scene's clip, ms (`sceneClipTime`: for the failure card, in the
   * failure clip, from the failure effect's start): when the elements with spans show, and the
   * clock of their pictures and videos.
   */
  readonly clipTime: number;
  /**
   * How much of the scene's card shows at the instant (`cardAlpha`): the elements fade in and
   * out with it, so that none shows before the card or stays after it.
   */
  readonly alpha: number;
}

export class SceneHuds {
  private readonly make: (look: Readonly<VideoLook>, scene: SceneKind) => Hud;
  private look: Readonly<VideoLook>;
  private readonly huds = new Map<SceneKind, Hud>();
  private frame: FrameLayout | null = null;
  private shown = true;

  constructor(make: (look: Readonly<VideoLook>, scene: SceneKind) => Hud, look: VideoLook) {
    this.make = make;
    this.look = look;
    this.makeShown();
  }

  /** Makes the HUD of every scene some element of the look shows in. */
  private makeShown(): void {
    const { elements } = this.look.layout;
    for (const scene of SCENE_KINDS) {
      if (elements.some((element) => element.scenes.includes(scene))) this.get(scene);
    }
  }

  /** The HUD of `scene`, made on first use, laid out in the last frame given. */
  get(scene: SceneKind): Hud {
    let hud = this.huds.get(scene);
    if (hud === undefined) {
      hud = this.make(this.look, scene);
      hud.setShown(this.shown);
      if (this.frame !== null) hud.layout(this.frame);
      this.huds.set(scene, hud);
    }
    return hud;
  }

  /** The HUD of `shot`'s scene (see {@link get}), brought up to `shot`. */
  show(shot: SceneShot): Hud {
    const hud = this.get(shot.scene);
    hud.update({ ...shot.state, videoTime: shot.clipTime }, shot.time, null, shot.clipTime);
    hud.container.alpha = shot.alpha;
    return hud;
  }

  /**
   * Draws `look` from now on: the HUDs that can follow it keep their parts, the others are
   * dropped (taken out of what they were drawn in) and made again.
   */
  setLook(look: Readonly<VideoLook>): void {
    this.look = look;
    for (const [scene, hud] of this.huds) {
      if (hud.retarget(look)) {
        if (this.frame !== null) hud.layout(this.frame);
        continue;
      }
      hud.container.removeFromParent();
      hud.destroy();
      this.huds.delete(scene);
    }
    this.makeShown();
  }

  /** Lays every HUD out in `frame`. */
  layout(frame: FrameLayout): void {
    this.frame = frame;
    for (const hud of this.huds.values()) hud.layout(frame);
  }

  /** Shows or hides the HUDs (the "hide UI" toggle). */
  setShown(shown: boolean): void {
    this.shown = shown;
    for (const hud of this.huds.values()) hud.setShown(shown);
  }

  destroy(): void {
    for (const hud of this.huds.values()) hud.destroy();
    this.huds.clear();
  }
}
