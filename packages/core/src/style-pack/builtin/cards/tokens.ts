/**
 * The tokens of a look of the cards: everything one look says about its shapes that the
 * generators and their parts (`parts/`) read. Fonts, colours and the corner radius come from the
 * component theme, so a card follows the theme it is shown in; the tokens hold what a theme has
 * no role for: how a plate is cut, how a picture is framed, how a bar or a chart is drawn. A part
 * that draws a shape another way has a token of another `kind` there; the parts switch on `kind`
 * (the same way the sets of the HUD do), so a further look is added by tokens and by the cases
 * of the parts it draws differently.
 */

import { ARC_THEME } from '../../../theme/theme.ts';
import type { ComponentTheme } from '../../../theme/theme.ts';
import type { StyleParam } from '../../types.ts';

/** What a card's background clip starts with (see the pack's `scene.background`). */
export interface CardBackground {
  readonly blur: number;
  readonly dim: number;
  readonly colour: string;
}

/** The soft, dark background of cards on plates: the beatmap's picture, blurred and dimmed. */
export const CARD_BACKGROUND: CardBackground = { blur: 28, dim: 0.7, colour: '#0c1220' };

/** The accent colour of a card: the theme's, unless the user chooses another. */
export const ACCENT_PARAM: StyleParam = {
  key: 'accent',
  kind: 'colour',
  label: 'Accent',
  default: 'accent',
  help: 'Theme accent follows the project theme (the thumbnail shares it). Custom keeps its own colour.',
};

/** A shadow under text: where it falls and how dark it is (black at `alpha`). */
export interface HardShadow {
  readonly x: number;
  readonly y: number;
  readonly alpha: number;
}

/** The banner at the top of a card: a picture under a tint, with a rule along its lower edge. */
export interface BannerTokens {
  /** A plate with rounded upper corners and an accent rule `rule` px high at its foot. */
  readonly kind: 'plate';
  readonly rule: number;
}

/** The panel under a banner. */
export interface PanelTokens {
  /** A plate in the theme's solid surface with rounded lower corners. */
  readonly kind: 'plate';
}

/** The player's picture. */
export interface AvatarTokens {
  /** A square with rounded corners (at most `radiusCap`) and a hard shadow `drop` px below it. */
  readonly kind: 'rounded';
  readonly radiusCap: number;
  readonly drop: number;
}

/** The small labels (a country code, "Score") and the large ones (pp, FAILED). */
export interface LabelTokens {
  /** A parallelogram that leans by `slant` times the text's size. */
  readonly kind: 'slanted';
  readonly slant: number;
}

/** The mods of the play. */
export interface ModTokens {
  /** A rounded plate in the colour of the mod's kind, `radiusCap` at most. */
  readonly kind: 'chip';
  readonly radiusCap: number;
}

/** The rows of facts ("98.41% accuracy | 84,231 plays"). */
export interface FactTokens {
  /** A 1 px line between two facts. */
  readonly kind: 'rules';
}

/** The CS, AR, OD and HP bars. */
export interface BarTokens {
  /** A label, then a rounded track with a coloured fill and a white tick for the base value. */
  readonly kind: 'fill';
  readonly height: number;
  readonly radiusCap: number;
  readonly labelWidth: number;
}

/** The line charts (plays per month, difficulty over time). */
export interface CurveTokens {
  /** An area under a line. */
  readonly kind: 'area';
  readonly lineWidth: number;
  /** The opacity of the area under the line of the first series. */
  readonly fill: number;
}

/** The four counts of the judgements (300, 100, 50, Miss). */
export interface JudgementTokens {
  /** Parallelograms in the judgement's colour, a count on each. */
  readonly kind: 'slanted';
  readonly slant: number;
}

/** The frame of the grade on the results. */
export interface GradeTokens {
  /** A circle with the beatmap picture inside and a light ring `ring` px wide. */
  readonly kind: 'ring';
  readonly ring: number;
}

/** The row of the player's best scores that stands for this play. */
export interface TopPlayTokens {
  /** An accent tint under the row and a `bar` px bar at its left. */
  readonly kind: 'tint';
  readonly bar: number;
}

/** The colours the skills are drawn in on the results' difficulty chart. */
export interface SkillTokens {
  readonly aim: string;
  /** The colour of speed; `accent` is the card's accent colour. */
  readonly speed: string;
  readonly reading: string;
  readonly flashlight: string;
}

export interface CardTokens {
  /** The look's id: the last part of the ids of its packs (`builtin:playerCard.arc`). */
  readonly id: 'arc';
  readonly name: string;
  readonly description: string;
  /** The theme the look is made for: its layout preset's. */
  readonly theme: Readonly<ComponentTheme>;
  readonly background: CardBackground;
  /** The corner radius is the theme's, at most this. */
  readonly radiusCap: number;
  readonly textShadow: HardShadow | null;
  readonly banner: BannerTokens;
  readonly panel: PanelTokens;
  readonly avatar: AvatarTokens;
  readonly label: LabelTokens;
  readonly mod: ModTokens;
  readonly facts: FactTokens;
  readonly bars: BarTokens;
  readonly curve: CurveTokens;
  readonly judgements: JudgementTokens;
  readonly grade: GradeTokens;
  readonly topPlay: TopPlayTokens;
  readonly skills: SkillTokens;
  /** The sizes of the name and of the rank on the player card. */
  readonly sizes: { readonly name: number; readonly rank: number };
}

/** Arc: the information laid out as a banner over a panel, in the theme's colours. */
export const ARC_CARD_TOKENS: CardTokens = {
  id: 'arc',
  name: 'Arc',
  description: 'A banner over a panel of figures and charts, in the colours of the theme.',
  theme: ARC_THEME,
  background: CARD_BACKGROUND,
  radiusCap: 14,
  textShadow: { x: 0, y: 2, alpha: 0.55 },
  banner: { kind: 'plate', rule: 5 },
  panel: { kind: 'plate' },
  avatar: { kind: 'rounded', radiusCap: 12, drop: 3 },
  label: { kind: 'slanted', slant: 0.35 },
  mod: { kind: 'chip', radiusCap: 6 },
  facts: { kind: 'rules' },
  bars: { kind: 'fill', height: 42, radiusCap: 7, labelWidth: 64 },
  curve: { kind: 'area', lineWidth: 3, fill: 0.16 },
  judgements: { kind: 'slanted', slant: 16 },
  grade: { kind: 'ring', ring: 6 },
  topPlay: { kind: 'tint', bar: 6 },
  skills: { aim: '#7ee07a', speed: 'accent', reading: '#ff6b6b', flashlight: '#e8c23a' },
  sizes: { name: 76, rank: 100 },
};

/** The looks of the cards, in the order their packs are listed. */
export const CARD_LOOKS: readonly CardTokens[] = [ARC_CARD_TOKENS];
