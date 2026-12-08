/**
 * Drawing a frame with the play drawn by a renderer of another skin. The renderer that is shown
 * (the host) owns the WebGL context, the background and the HUD; each moment of the play may be
 * drawn by another renderer that shares the context (one for each skin the video uses). This is
 * what the host keeps for that: how each live frame is routed (`setRouting`), how the play of the
 * failure effect is drawn (`setFailurePlay`), who drew the last frame, and the layered drawing of
 * a frame whose play another renderer draws.
 */

import type { Container, WebGLRenderer } from 'pixi.js';
import { DrawerSet } from './drawer-set.ts';
import { lookPair } from './look-pair.ts';
import type { PlayDrawLook, PlayRoute } from './play-route.ts';
import type { GameRenderer } from './renderer.ts';
import type { RenderFrame, StageLook } from './types.ts';

/** What the host lends for drawing a frame through another renderer. */
export interface ThroughHost {
  readonly renderer: WebGLRenderer;
  /** What is drawn: the stage and the failure effect's layers. */
  readonly root: Container;
  readonly stage: Container;
  /** The layers of the play: the objects, the spinners, the flashlight's darkness, the cursor. */
  readonly playLayers: readonly Container[];
  /** The HUD's layer over the play. */
  hudLayer(): Container;
  /** The failure effect's layers, drawn over the play with the HUD; null without an effect. */
  overlay(): Container | null;
  /** Brings the HUD up to `frame`. */
  updateHud(frame: RenderFrame): void;
  /** Draws the play of `frame` with `other`, laid out as the host is, over what is drawn. */
  drawPlayOver(other: GameRenderer, frame: RenderFrame): void;
}

export class ThroughSkins {
  private readonly self: GameRenderer;
  private readonly host: ThroughHost;
  /** What a live frame is drawn with at each time; null: the host's own skin and `setLook`. */
  private routing: ((time: number) => PlayRoute | null) | null = null;
  /** How the play is drawn while the failure effect shows (see `setFailurePlay`). */
  private failurePlay: { readonly game: GameRenderer | null; readonly look: PlayDrawLook } | null =
    null;
  /** The picture of the host and the failure's, as the effect is given it. */
  private failureLook: { readonly game: GameRenderer; readonly look: StageLook } | null = null;
  /** Who drew the last frame, so that the cursor's trail starts over when another one does. */
  private lastDrawer: GameRenderer | null = null;
  /** The renderers that drew a frame for the host, for `reset`. */
  private readonly drawers = new DrawerSet<GameRenderer>();
  /** The stage's children and whether each showed, noted by `draw` (kept to be filled again each frame). */
  private readonly children: Container[] = [];
  private readonly shown: boolean[] = [];

  /** `self` is the host as a renderer: the one that draws when no other does. */
  constructor(self: GameRenderer, host: ThroughHost) {
    this.self = self;
    this.host = host;
  }

  /** Draws each live frame as `routing` says for its time (see `GameRenderer.setPlayRouting`). */
  setRouting(routing: ((time: number) => PlayRoute | null) | null): void {
    this.routing = routing;
    this.lastDrawer = null;
  }

  /** See `GameRenderer.setFailurePlay`. */
  setFailurePlay(play: { game: GameRenderer | null; look: PlayDrawLook } | null): void {
    this.failurePlay = play;
  }

  /** What the routing says for beatmap time `time`; null without one. */
  routeAt(time: number): PlayRoute | null {
    return this.routing === null ? null : this.routing(time);
  }

  /**
   * The renderer that draws a frame (the host when none else does): while the failure effect shows
   * (the host has an overlay) it works on the stage of the renderer that draws the play, so a frame under it is
   * drawn by the failure's own renderer, or by the host when it has none. The play is given its
   * look, and the cursor's trail starts over when another renderer draws than the last time.
   */
  choose(route: PlayRoute | null): GameRenderer {
    const failure = this.host.overlay() === null ? null : this.failurePlay;
    const game = this.host.overlay() === null ? (route?.game ?? null) : (failure?.game ?? null);
    const drawer = game ?? this.self;
    const look = failure?.look ?? route?.look;
    if (look !== undefined) drawer.setPlayLook(look);
    if (drawer !== this.lastDrawer && this.lastDrawer !== null) drawer.reset();
    this.lastDrawer = drawer;
    return drawer;
  }

  /** Forgets who drew the last frame and resets the renderers that drew for the host. */
  reset(): void {
    this.lastDrawer = null;
    this.drawers.resetAll();
  }

  /**
   * The gameplay picture as an effect drawn over a play may change it: the host's own `look`, or
   * (while the failure effect shows a play of another renderer) the host's and that renderer's
   * as one, so that the effect changes both alike.
   */
  stageLook(look: StageLook): StageLook {
    const other = this.host.overlay() === null ? null : (this.failurePlay?.game ?? null);
    if (other === null) return look;
    // The play of another skin is drawn by `other`: the effect changes its picture alike.
    if (this.failureLook?.game !== other) {
      this.failureLook = { game: other, look: lookPair(look, other.stageLook) };
    }
    return this.failureLook.look;
  }

  /**
   * Draws the frame with the play drawn by `other` (a renderer of another skin sharing the host's
   * WebGL context): the background and the HUD behind the playfield, the play, then the rest of
   * the HUD over it, as the host's own frame is layered.
   */
  draw(frame: RenderFrame, other: GameRenderer): void {
    this.drawers.add(other);
    const { host, children, shown } = this;
    const above = host.hudLayer();
    host.updateHud(frame);
    // Drawn for every frame: the lists are the same ones each time.
    children.length = 0;
    shown.length = 0;
    for (const child of host.stage.children) {
      children.push(child);
      shown.push(child.visible);
    }
    // The failure effect's own layers (the tint, the stamp) go over the play, with the HUD.
    const overlay = host.overlay();
    const overlayShown = overlay?.visible ?? false;
    try {
      // The background and what lies behind the playfield.
      for (let i = 0; i < children.length; i++) {
        const child = children[i]!;
        child.visible = shown[i]! && child !== above && !host.playLayers.includes(child);
      }
      if (overlay !== null) overlay.visible = false;
      host.renderer.render(host.root);
      host.drawPlayOver(other, frame);
      // The HUD over the play, as it is when it is not hidden.
      for (let i = 0; i < children.length; i++)
        children[i]!.visible = shown[i]! && children[i] === above;
      if (overlay !== null) overlay.visible = overlayShown;
      host.renderer.render({ container: host.root, clear: false });
    } finally {
      for (let i = 0; i < children.length; i++) children[i]!.visible = shown[i]!;
      if (overlay !== null) overlay.visible = overlayShown;
      children.length = 0;
    }
  }
}
