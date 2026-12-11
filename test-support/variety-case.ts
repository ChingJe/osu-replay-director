/**
 * A case of the look checks made from real answers of the osu! API (see `variety-looks.ts`): the
 * shapes the cards, the HUD sets and the thumbnail styles take it in, the same as the made-up
 * extreme data set's.
 */
import type { SceneData, ThumbnailFacts } from '../packages/core/src/index.ts';
import type { Value } from '../packages/core/src/style-packs/run/values.ts';

/** One case: a name (the category or categories of the manifest) and the shapes the looks take. */
export interface VarietyCase {
  readonly name: string;
  /** The play as the cards take it. */
  readonly scene: SceneData;
  /** Values of a set of styles that replace the middle of a play's (see `ExtremeVariant.hud`). */
  readonly hud: Readonly<Record<string, Value>>;
  /** The same, with every leaderboard row lacking its picture (offline, or one that did not load). */
  readonly hudWithoutPictures: Readonly<Record<string, Value>>;
  /** Where the play's row is on a leaderboard that follows it. */
  readonly follow: { readonly place: number; readonly known: boolean };
  /** The play as the thumbnail styles take it. */
  readonly thumbnail: ThumbnailFacts;
}
