import { hasFailedBy, sceneValues } from '@ord/core';
import type { BoardQuery, ComparedPlay, ImageRef, SceneData, Value } from '@ord/core';
import { withoutUnreadableFlags } from '../render/media/held-flags.ts';
import type { AssetMedia, Picture } from '../render/media/asset-media.ts';
import { sideScore } from '../render/pack/pack-values.ts';
import type { HudSide, HudState } from '../render/types.ts';
import { LiveValues } from './live-values.ts';

/** What a card is drawn with besides the plays: of the whole card. */
export interface CardRead {
  readonly board: Readonly<BoardQuery>;
  /** The mods the card leaves out of what it reads of a play. */
  readonly hiddenMods: readonly string[];
  /** The icons of the skin the card draws its mods with; null: text badges, or not loaded yet. */
  modIcons(): Parameters<typeof sceneValues>[1];
  readonly hasBackground: boolean;
  readonly media: AssetMedia;
}

/**
 * Takes out of `values` the pictures that are not there: a picture that cannot be drawn (the
 * avatar did not load, or is not drawn at all) is no picture, so a card shows what it shows for a
 * player who has none (the stand-in avatar) or a beatmap without a background.
 */
export function withoutMissingPictures(
  values: Map<string, Value>,
  images: { readonly avatar: unknown; readonly background: unknown },
): void {
  // Only the website's picture can be missing; one of the user's own is held by the library's media.
  const avatar = values.get('player.avatar') as ImageRef | null | undefined;
  if (images.avatar === null && avatar?.source === 'avatar') {
    values.set('player.avatar', null);
  }
  if (images.background === null) values.set('beatmap.background', null);
}

/** One play as a card reads it: the values of its result, and those of a moment of it. */
export class CardPlay {
  readonly avatar: Picture | null;
  private readonly card: CardRead;
  private data: SceneData;
  private result: Map<string, Value>;
  private live: LiveValues;

  constructor(data: SceneData, avatar: Picture | null, card: CardRead) {
    this.data = data;
    this.avatar = avatar;
    this.card = card;
    this.result = this.valuesOf(data);
    this.live = this.liveOf(data);
  }

  /** Reads `data` of the same play from now on. */
  show(data: SceneData): void {
    this.data = data;
    this.renew();
  }

  /** What the values are made with changed (the icons of the mods arrived). */
  renew(): void {
    this.result = this.valuesOf(this.data);
    this.live = this.liveOf(this.data);
  }

  /** The values at `state`; null: of the result. */
  at(state: Readonly<HudState> | null): Map<string, Value> {
    const values = state === null ? this.result : this.live.at(state);
    withoutUnreadableFlags(values, this.card.media);
    return values;
  }

  /**
   * What the play is compared by where `side` is; without one, of its result as far as the scene
   * data tells it.
   */
  compared(side: HudSide | undefined): ComparedPlay {
    if (side === undefined) return { pp: this.data.play.pp, score: null, failedAt: null };
    const { widgets, widgetSources: sources } = side.state;
    const failed = sources != null && hasFailedBy(sources, side.glideTime);
    return {
      pp: widgets?.pp.current ?? null,
      score: sideScore(side),
      failedAt: failed ? sources.markedFailTime : null,
    };
  }

  private valuesOf(data: SceneData): Map<string, Value> {
    const { hiddenMods, hasBackground } = this.card;
    const values = sceneValues(data, this.card.modIcons(), hiddenMods);
    withoutMissingPictures(values, { avatar: this.avatar, background: hasBackground || null });
    return values;
  }

  private liveOf(data: SceneData): LiveValues {
    return new LiveValues(data, this.card.board, (at) => this.valuesOf(at));
  }
}
