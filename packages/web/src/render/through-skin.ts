/**
 * Drawing a frame with the play drawn by a renderer of another skin. The renderer that is shown
 * (the host) owns the WebGL context, the backgrounds and the HUD; each moment of the play may be
 * drawn by another renderer that shares the context (one for each skin the video uses). This is
 * what the host keeps for that: how each live frame is routed (`setRouting`), who drew the last
 * frame, and the layered drawing of a frame whose play another renderer draws.
 */

import type { Container, WebGLRenderer } from 'pixi.js';
import { DrawerSet } from './drawer-set.ts';
import { lookPair } from './look-pair.ts';
import type { PlayRoute } from './play-route.ts';
import type { GameRenderer } from './renderer.ts';
import type { Moment, RenderFrame, StageLook } from './types.ts';

/** What the host lends for drawing a frame through another renderer. */
export interface ThroughHost {
  readonly renderer: WebGLRenderer;
  /** What is drawn: the stage, the failure effect's layers and `front`. */
  readonly root: Container;
  /** The play and what is behind it. */
  readonly stage: Container;
  readonly play: Container;
  /** What lies over the play and the failure effect. */
  readonly front: Container;
  /** The failure effect's layers, drawn over the play; null without an effect. */
  overlay(): Container | null;
  /** Brings the HUD up to `frame`. */
  updateHud(frame: RenderFrame): void;
  /** Draws the play of `frame` with `other`, laid out as the host is, over what is drawn. */
  drawPlayOver(other: GameRenderer, frame: RenderFrame): void;
}

export class ThroughSkins {
  private readonly self: GameRenderer;
  private readonly host: ThroughHost;
  /** What a live frame is drawn with at each moment; null: the host's own skin and `setLook`. */
  private routing: ((moment: Moment | null) => PlayRoute | null) | null = null;
  /** The picture of the host and the failure's, as the effect is given it. */
  private pair: { readonly game: GameRenderer; readonly look: StageLook } | null = null;
  /** Who drew the last frame, so that the cursor's trail starts over when another one does. */
  private lastDrawer: GameRenderer | null = null;
  /** The renderers that drew a frame for the host, for `reset`. */
  private readonly drawers = new DrawerSet<GameRenderer>();

  /** `self` is the host as a renderer: the one that draws when no other does. */
  constructor(self: GameRenderer, host: ThroughHost) {
    this.self = self;
    this.host = host;
  }

  setRouting(routing: ((moment: Moment | null) => PlayRoute | null) | null): void {
    this.routing = routing;
    this.lastDrawer = null;
  }

  routeAt(moment: Moment | null): PlayRoute | null {
    return this.routing === null ? null : this.routing(moment);
  }

  /**
   * The renderer that draws a frame (the host when none else does). The play is given its look,
   * and the cursor's trail starts over when another renderer draws than the last time.
   */
  choose(route: PlayRoute | null): GameRenderer {
    const drawer = route?.game ?? this.self;
    if (route !== null) drawer.setPlayLook(route.look);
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
   * The gameplay picture at `moment` as an effect drawn over it may change it: the
   * host's own `look`, or, where another renderer draws the play, the two as one.
   */
  stageLook(look: StageLook, moment: Moment | null): StageLook {
    const other = this.routeAt(moment)?.game ?? null;
    if (other === null) return look;
    if (this.pair?.game !== other) {
      this.pair = { game: other, look: lookPair(look, other.stageLook) };
    }
    return this.pair.look;
  }

  /**
   * Draws the frame with the play drawn by `other` (a renderer of another skin sharing the host's
   * WebGL context): what is behind the play, the play, then the failure effect and what is over
   * it, as the host's own frame is layered.
   */
  draw(frame: RenderFrame, other: GameRenderer): void {
    this.drawers.add(other);
    const { host } = this;
    const { stage, play, front } = host;
    host.updateHud(frame);
    const overlay = host.overlay();
    const overlayShown = overlay?.visible ?? false;
    const playShown = play.visible;
    try {
      play.visible = false;
      front.visible = false;
      if (overlay !== null) overlay.visible = false;
      host.renderer.render(host.root);
      host.drawPlayOver(other, frame);
      stage.visible = false;
      front.visible = true;
      if (overlay !== null) overlay.visible = overlayShown;
      host.renderer.render({ container: host.root, clear: false });
    } finally {
      stage.visible = true;
      play.visible = playShown;
      front.visible = true;
      if (overlay !== null) overlay.visible = overlayShown;
    }
  }
}
