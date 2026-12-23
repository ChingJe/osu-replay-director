/**
 * The tokens of a set of styles: everything one set says about its look that the generators
 * (`sets/<type>.ts`) read, from the theme and the type sizes to where each element puts its
 * parts. A set that draws a part another way has a `shape` of another `kind` there.
 */

import type { ComponentTheme } from '../../../theme/theme.ts';
import type { LookId } from '../../../theme/looks.ts';
import type { SwitchedEdge, SwitchedPlate } from '../switched-edge.ts';
import type { Backing } from './backing-token-types.ts';
import type { CounterTokens } from './counter-token-types.ts';
import type { SetElementType } from './geometry.ts';
import type { HealthTokens } from './health-token-types.ts';
import type { HitErrorTokens } from './hit-error-token-types.ts';
import type { KeysTokens } from './keys-token-types.ts';
import type { LeaderboardTokens } from './leaderboard-tokens.ts';
import type { ModsTokens } from './mods-tokens.ts';
import type { PlayerInfoTokens } from './player-token-types.ts';
import type { StrainGraphTokens } from './strain-token-types.ts';
import type { TopRowTokens } from './top-row-token-types.ts';
import type { SetVariants } from './variant-token-types.ts';

/** The three sizes of text of the bottom row: a label, a secondary number, a primary number. */
export interface TypeRamp {
  readonly label: number;
  readonly secondary: number;
  readonly primary: number;
}

/**
 * The colours a set uses besides the theme's: the tone of its pictures and the marks of the hit
 * error bar. They are the set's own because a theme has no role for them.
 */
export interface SetPalette {
  /** The tone a profile picture stands in with while it has none, and its initial's ink. */
  readonly standIn: string;
  readonly standInInk: string;
  /** What is written in when it is not a judgement: the slider breaks. */
  readonly neutral: string;
  /** The thin line between two counts. */
  readonly divider: string;
  /** A hit on the error bar, and the tick of the mean error. */
  readonly mark: string;
  readonly mean: string;
  /** The health's track: a role of the theme or a `#rrggbb` (the colour option's default), or `ink` for the set's ink (no option). */
  readonly track: string;
  /** A block of the keys' trail that has been let go, and a key's bar at rest. */
  readonly spent: string;
  readonly rest: string;
  /** The colours of the set's small plates; null for a set that draws none. */
  readonly plates: PlatePalette | null;
}

/** The greys of a set's small plates (the country tag, the mods tag, a rank's block) and what is written on them. */
export interface PlatePalette {
  /** The raised small plates. */
  readonly raised: string;
  /** The ink of small text on a raised plate or a stand-in (country code, a row's initial). */
  readonly smallInk: string;
  /** The ink on a plate in the accent or in the text colour. */
  readonly onLight: string;
}

/**
 * The ink for writing on a plate whose colour is not known in advance (the accent, or the theme's
 * text colour, which a user can change): the dark ink when the plate's luminance is above
 * `threshold` (0–1), the light ink when it is not. `muted` is the quieter ink of each, for the
 * secondary text. The threshold is where black and white writing are equally easy to read.
 */
export interface PlateInk {
  readonly threshold: number;
  readonly dark: { readonly ink: string; readonly muted: string };
  readonly light: { readonly ink: string; readonly muted: string };
}

/**
 * A set whose writing follows one option of every pack, `ink` (a colour that starts as the
 * theme's text colour), instead of the theme's text and muted colours: on a light background the
 * theme's text turns dark and the whole set with it, and an element can be given another ink on
 * its own. The set's other colours that are the ink (a rule, a track) are written with
 * `var(--ink)` in its tokens.
 */
export interface SetInk {
  /** How much of the ink the secondary text shows, from 0 to 1. */
  readonly muted: number;
}

export interface SetTokens {
  /** The set's id in the ids of its packs (`arc` in `score.arc`). */
  readonly id: LookId;
  /** The set's name, which is the name of each of its packs. */
  readonly name: string;
  /** What the set's layout preset says about itself. */
  readonly description: string;
  /** The component theme the set comes with (its `baseId` is the set's id). */
  readonly theme: Readonly<ComponentTheme>;
  /**
   * The letter spacing, in em, the set's labels were made for: the widest spacing of the themes
   * the built-in layout presets draw the set with. The labels that would run into something at a
   * wider spacing say so (`fitSpacing`) and are drawn smaller instead of wider.
   */
  readonly fitSpacing: number;
  /**
   * The hard shadow under the set's text, offset right and down and not blurred; null for a set
   * whose text stands without one. The theme's own text shadow is off in the set's theme.
   */
  readonly shadow: { readonly x: number; readonly y: number } | null;
  /**
   * The thin edge round every text of the set, so that it reads on any picture; null for a set
   * whose text has none.
   */
  readonly outline: { readonly width: number; readonly colour: string } | null;
  /** The edge of the elements that have no plate, for a bright picture: an option of their styles. */
  readonly edges?: Partial<Readonly<Record<SetElementType, SwitchedEdge | SwitchedPlate>>>;
  /** How far the sides of the set's slanted plates lean, in px. */
  readonly slant: number;
  readonly ramp: TypeRamp;
  /** What stands under the combo, the pp and the hit error panel. */
  readonly backing: Backing;
  /** The ink of the set's writing; null for a set that writes in the theme's text and muted colours. */
  readonly ink: SetInk | null;
  /** The weight of the set's numbers (the counters, the top row, the hit error's counts). */
  readonly numberWeight: number;
  /** The weight of the primary number of a counter (the combo, the pp). */
  readonly primaryWeight: number;
  /** The weight of the small labels. */
  readonly labelWeight: number;
  readonly palette: SetPalette;
  readonly topRow: TopRowTokens;
  readonly hitError: HitErrorTokens;
  readonly keys: KeysTokens;
  readonly playerInfo: PlayerInfoTokens;
  readonly leaderboard: LeaderboardTokens;
  readonly health: HealthTokens;
  readonly strainGraph: StrainGraphTokens;
  readonly counters: CounterTokens;
  readonly mods: ModsTokens;
  /** The units written after the tempo and the pp, with the space before them if there is one. */
  readonly units: { readonly bpm: string; readonly pp: string };
  /** The separator of the score's thousands, which its option starts with. */
  readonly scoreSeparator: 'space' | 'comma';
  /** Whether names are set in capitals. */
  readonly capitals: boolean;
  /**
   * Whether the player's name is written in the theme's display font, slanted (a set whose theme
   * has a serif there): the ranks of the leaderboard and its footer are too.
   */
  readonly displayFace: boolean;
  /** The set's optional styles (`variant-token-types.ts`); a set without them has none. */
  readonly variants?: SetVariants;
}
