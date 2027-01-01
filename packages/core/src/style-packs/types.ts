/**
 * The shape of a style pack's `style.json` as authors write it. Anything a value can be (a
 * number, a colour, a switch) may also be an expression written as a text (see `expression.ts`);
 * the validator parses those once and checks their types, so these types only describe the
 * JSON. Every object accepts only the keys listed here.
 */

import type { StyledType } from '../styles/element-types.ts';
import type { ImageType } from '../images/image-info.ts';

export const STYLE_PACK_FORMAT = 'osu-replay-director/style';
/**
 * The format version that added `item.score.total` to the rows of `leaderboard.rows` and
 * `follow` (a leaderboard that follows the play). A pack of version 1 reads and draws as it
 * always did. Features that need version 2 name it through this constant, so a later version
 * does not move them.
 */
export const FORMAT_VERSION_2 = 2;

/**
 * The format version that opened six properties to every pack: `overflow`, `textEdge`,
 * `fitSpacing` and `endBefore` of a text, the `slant` of its plate and the `stepped` of a polygon.
 * A pack of version 1 or 2 reads and draws as it always did.
 * The properties name the version through this constant, so a later version does not move them.
 */
export const FORMAT_VERSION_3 = 3;

/**
 * The format version that added each shipped font a pack may name, for the fonts that were not
 * in version 1 (`jetbrains-mono` joined version 3 before it was released). A pack older than
 * that is refused where it names the font.
 */
export const FONT_SINCE: Readonly<Record<string, number>> = { 'jetbrains-mono': FORMAT_VERSION_3 };

/**
 * The format version that added the list value `hitError.bins`. A pack of version 1 to 3 reads
 * and draws as it always did. The value names the version through this constant, so a later
 * version does not move it.
 */
export const FORMAT_VERSION_4 = 4;

/** The first format version with `orientation`. */
export const FORMAT_VERSION_5 = 5;

/**
 * The first format version with the cursor (`cursor.x`, `cursorSmooth()`), `k1.sinceDown` and its
 * like, `sqrt()`, `atan2()`, a country's flag and `under` of a parameter.
 */
export const FORMAT_VERSION_6 = 6;

/**
 * The newest version of the format this program reads; a newer file is refused. It is the version
 * `FORMAT_VERSION_6` names, which is why the two share a value.
 *
 * @alias
 */
export const STYLE_PACK_FORMAT_VERSION = FORMAT_VERSION_6;

export interface StyleParamBase {
  key: string;
  label: string;
  /** The inspector's section title; none: the pack's own "options" section. */
  group?: string;
  /** A hint shown on the label. */
  help?: string;
  /** An expression of parameters only; the row is greyed while it is false. */
  enabledIf?: string;
  /** Where the inspector draws the row instead of with the style's options: under `Country`. */
  under?: 'country';
}

export type StyleParam = StyleParamBase &
  (
    | { kind: 'number'; default: number; min: number; max: number; step: number; unit?: string }
    | { kind: 'colour'; default: string }
    | { kind: 'enum'; default: string; choices: { value: string; label: string }[] }
    | { kind: 'boolean'; default: boolean }
    | { kind: 'text'; default: string; maxLength: number }
    | { kind: 'template'; default: string; maxLength: number; purpose: string }
    | { kind: 'font'; default: string }
    | { kind: 'image'; default: string; choices: string[] }
    | { kind: 'asset'; default: string; types: ImageType[] }
  );

export interface StyleAsset {
  file: string;
  /** Top, right, bottom, left, in source pixels. */
  slice?: [number, number, number, number];
}

export interface StyleFont {
  file: string;
  family: string;
  weight?: number;
  style?: 'normal' | 'italic';
  license: string;
}

export type StyleKeyframes = Record<string, Record<string, unknown>>;

/** The node types a pack's frame is made of. */
export const NODE_TYPES = [
  'group',
  'rect',
  'ellipse',
  'polygon',
  'image',
  'text',
  'repeat',
] as const;
export type NodeType = (typeof NODE_TYPES)[number];

/** A node as authored: its type, its own properties and the shared ones, loosely typed. */
export interface StyleNode {
  type: NodeType;
  [property: string]: unknown;
}

/**
 * How a scene's pack is timed (see `sceneTimingOf`): the length it is made for, when its own
 * animations are done, the card's own entrance and exit, and the background clip under it.
 */
export interface SceneTiming {
  /** The length the pack is made for, ms. */
  natural: number;
  /** When all the animations of the pack's entrance are done, ms; left out: worked out from the animations. */
  settle?: number;
  /** The card's own entrance (fading in, growing from 96 %), ms; 0 for none. */
  in?: number;
  /** How long before the end of the clip the card leaves, ms; or an expression of parameters. */
  out?: number | string;
  /** Whether the program fades the whole card out over `out`; or an expression of parameters. */
  fade?: boolean | string;
  /** What the background clip under the card starts with. */
  background?: { blur?: number; dim?: number; colour?: string };
}

/**
 * `follow` of a leaderboard pack: a window of `rows` rows onto the whole list that scrolls with
 * the play's row (see `run/follow.ts`). Each is a number or an expression of parameters only;
 * `anchor` is a keyword or `var(--key)` of an enum parameter.
 */
export interface StyleFollow {
  rows: number | string;
  anchor: string;
  /** Real ms a change of up to `places` places takes. */
  duration: number | string;
  places?: number | string;
  stretch?: number | string;
}

export interface StylePackManifest {
  $schema?: string;
  format: typeof STYLE_PACK_FORMAT;
  formatVersion: number;
  id: string;
  type: StyledType;
  name: string;
  version: string;
  author: string;
  license: string;
  description?: string;
  notice?: string;
  /** Made for vertical videos: its box and place are in the vertical reference frame. */
  orientation?: 'vertical';
  /** A card for videos of two plays, which reads both (`left.play.grade`); left out: of one play. */
  plays?: 2;
  box: {
    width: number;
    height: number;
    resize?: 'scale' | 'fill';
    minWidth?: number;
    minHeight?: number;
  };
  place: { x: number; y: number };
  /** Only for the pack of a scene (and required there). */
  scene?: SceneTiming;
  /** Only for the pack of a leaderboard: the window that follows the play. */
  follow?: StyleFollow;
  params?: StyleParam[];
  vars?: Record<string, string>;
  assets?: Record<string, StyleAsset>;
  fonts?: Record<string, StyleFont>;
  keyframes?: Record<string, StyleKeyframes>;
  root: StyleNode[];
}
