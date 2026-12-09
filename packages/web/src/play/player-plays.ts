/**
 * The skins the player draws the project with. The player draws the project, so each moment of
 * the replay is drawn as the playfield clip that plays it draws it: in that clip's skin, with its
 * cursor and 300s, over the background clip that covers it, and each HUD element that draws the
 * skin's pictures is made with its own clip's skin (`skinOf`). The renderer the playback was
 * loaded with draws the first clip's skin; the skins of the other clips are loaded beside it, one
 * renderer for each skin environment, by the same `PlayGames` the studio's preview uses (its limit
 * of environments, its loading, its memory count), and the renderer is told which draws each
 * moment (`GameRenderer.setPlayRouting`).
 */

import {
  NO_BACKGROUND,
  backgroundClipAt,
  failureLook,
  playfieldLookAt,
  skinEnvironmentsOf,
} from '@ord/core/edit';
import type { EditTimeline, PlayfieldLook, SkinEnvironment } from '@ord/core/edit';
import { PlayGames } from '../export/play-games.ts';
import type { PlayParts } from '../playback/playback-setup.ts';
import type { GameRenderer } from '../render/renderer.ts';
import type { PlayRoute } from '../render/play-route.ts';
import { mediaMemory } from '../render/media/media-memory.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import type { SkinSource } from '../render/types.ts';

/** The number the next player's owner name for the memory it reserves gets. */
let nextOwner = 0;

export interface PlayerPlaysInput {
  /** The element the renderers are laid out in (the picture's area). */
  readonly container: HTMLElement;
  readonly play: Pick<PlayParts, 'data' | 'rules'>;
  /** The skin environment the playback was loaded with: the one `host` draws. */
  readonly hostEnvironment: Readonly<SkinEnvironment>;
  /** The project's time line now; null before there is one. */
  timeline(): Readonly<EditTimeline> | null;
  /** Told when a skin of the video could not be loaded (its plays are drawn in the first skin). */
  onProblem(message: string): void;
  /**
   * The ids of the skins the library has; null when it cannot be read (then every skin is tried).
   * A skin it lacks is not loaded: the studio's opening says so and repairs it, and the plays that
   * use it are drawn in the first skin meanwhile.
   */
  skins(): Promise<ReadonlySet<string> | null>;
  /** Called when the renderer of a skin was made or let go of, so that the picture is drawn again. */
  onSkins(): void;
}

export class PlayerPlays {
  private readonly games: PlayGames;
  private readonly input: PlayerPlaysInput;
  private readonly host: GameRenderer;
  /** The skin environments the renderers were last asked to have, to tell when they must change. */
  private environmentsKey = '';
  private readonly memoryOwner = `player-skins-${nextOwner++}`;
  private disposed = false;
  /** The route made last, given again while nothing it says changed (see `routeAt`). */
  private route: PlayRoute | null = null;
  /** The problems already told. */
  private readonly told = new Set<string>();
  private library: Promise<ReadonlySet<string> | null> | null = null;

  /** Draws the plays through `host`, the renderer the playback was loaded with. */
  constructor(host: GameRenderer, input: PlayerPlaysInput) {
    this.host = host;
    this.input = input;
    this.games = new PlayGames(host, input.hostEnvironment, {
      container: input.container,
      play: input.play,
      // Told once for each skin: the set of drawn skins changing again does not repeat it.
      onProblem: (message) => {
        if (this.told.has(message)) return;
        this.told.add(message);
        input.onProblem(message);
      },
    });
    host.setPlayRouting((time) => this.routeAt(time));
  }

  /**
   * How the moment `time` of the replay is drawn. Asked for every frame, so it makes nothing
   * while the answer stays the same: the route made last is given again when the renderer, the
   * cursor and 300s and the background it says are the same ones.
   */
  private routeAt(time: number): PlayRoute | null {
    const timeline = this.input.timeline();
    // Before there is a project nothing is routed: the renderer's own look stands.
    if (timeline === null) return null;
    const look = playfieldLookAt(timeline, time);
    const found = this.games.of(look);
    const game = found === this.host ? null : found;
    const background = backgroundClipAt(timeline, time);
    const dim = background === null ? NO_BACKGROUND.dim : background.dim;
    const blur = background === null ? NO_BACKGROUND.blur : background.blur;
    const last = this.route;
    if (
      last !== null &&
      last.game === game &&
      last.look.cursorSize === look.cursorSize &&
      last.look.automaticCursorSize === look.automaticCursorSize &&
      last.look.hideHit300 === look.hideHit300 &&
      last.background.dim === dim &&
      last.background.blur === blur
    ) {
      return last;
    }
    this.route = {
      game,
      look: {
        cursorSize: look.cursorSize,
        automaticCursorSize: look.automaticCursorSize,
        hideHit300: look.hideHit300,
      },
      background: { dim, blur },
    };
    return this.route;
  }

  /**
   * Has the renderers of the skin environments the project draws (and none of the others): made
   * when a clip first uses one, let go of when none does. Called again whenever the project
   * changes.
   */
  follow(): void {
    const timeline = this.input.timeline();
    if (timeline === null || this.disposed) return;
    this.followFailure();
    const { drawn, elementsOnly } = skinEnvironmentsOf(timeline, currentStyles());
    const key = JSON.stringify([drawn, elementsOnly]);
    if (key === this.environmentsKey) return;
    this.environmentsKey = key;
    void this.known().then(async (known) => {
      if (this.disposed) return;
      const inLibrary = (list: readonly SkinEnvironment[]): readonly SkinEnvironment[] =>
        known === null ? list : list.filter((environment) => known.has(environment.skinId));
      const changed = await this.games.ensure(inLibrary(drawn), inLibrary(elementsOnly));
      if (this.disposed) return;
      // The textures of the skins besides the host's count against the memory limit.
      mediaMemory.reserve(this.memoryOwner, this.games.extraBytes);
      this.followFailure();
      if (changed) this.input.onSkins();
    });
  }

  /**
   * Tells the host how the play of the failure effect is drawn: with the look of the project's
   * failure effect clip, in the skin of that look (the host's while it is not loaded).
   */
  private followFailure(): void {
    const timeline = this.input.timeline();
    const look = timeline === null ? null : failureLook(timeline);
    if (look === null) {
      this.host.setFailurePlay(null);
      return;
    }
    const game = this.games.of(look);
    this.host.setFailurePlay({
      game: game === this.host ? null : game,
      look: {
        cursorSize: look.cursorSize,
        automaticCursorSize: look.automaticCursorSize,
        hideHit300: look.hideHit300,
      },
    });
  }

  /** The skins the library has, read once. */
  private known(): Promise<ReadonlySet<string> | null> {
    this.library ??= this.input.skins();
    return this.library;
  }

  /** How many skin environments are loaded now (the host's included). */
  get environments(): number {
    return this.games.size;
  }

  /** The loaded skin of `environment` for a HUD part that draws its pictures; null where the host's serves (see `PlayGames.skinOf`). */
  skinOf(environment: Readonly<SkinEnvironment>): SkinSource | null {
    return this.games.skinOf(environment);
  }

  /** Whether a play drawn with `look` has its own skin loaded (else the host's draws it). */
  ready(look: Readonly<PlayfieldLook>): boolean {
    return this.games.ready(look);
  }

  /** What the skins of the environments loaded besides the host's take decoded, bytes. */
  get extraBytes(): number {
    return this.games.extraBytes;
  }

  /** Lets go of every renderer of another skin; the host stays its owner's. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.host.setPlayRouting(null);
    this.host.setFailurePlay(null);
    this.route = null;
    this.games.dispose();
    mediaMemory.reserve(this.memoryOwner, 0);
  }
}
