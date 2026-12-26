/**
 * The tokens of a set's optional styles: other ways to draw an element than the set's own, listed
 * after it in the style menu (`combo.arc-track` after `combo.arc`). A set has the optional styles
 * whose tokens it gives; each has a `shape` of a `kind`, as the set's own elements do, so that
 * another set can draw the same style its own way. Part of `SetTokens` (`token-types.ts`). Places
 * are in px of the element's box in the 1920 by 1080 reference frame.
 */

import type { BadgeTokens } from './badge-token-types.ts';
import type { BreakBurst } from './counter-token-types.ts';
import type { ChaseTokens } from './chase-token-types.ts';
import type { HistogramTokens } from './histogram-token-types.ts';
import type { PaperInk } from './paper-token-types.ts';
import type { PlayerRing } from './player-token-types.ts';
import type { PlateInk } from './token-types.ts';
import type { ComboTrackTokens } from './track-token-types.ts';
import type { LineEdge } from '../line-edges.ts';

/** The optional styles a set has, by the part of their ids after the set's (`track` of `combo.arc-track`). */
export interface SetVariants {
  readonly comboTrack?: ComboTrackTokens;
  readonly chase?: ChaseTokens;
  readonly badge?: BadgeTokens;
  readonly histogram?: HistogramTokens;
  readonly vertical?: VerticalTokens;
  readonly pair?: PairTokens;
}

/** The styles for videos of two plays: the comparison, and the player, the small figures and the song around it. */
export interface PairTokens {
  readonly shape:
    PairPlain | PairBlocks | PairLines | PairSlants | PairSheets | PairBrackets | PairGems;
  /** The edge of what has no plate, as `edges` of the set; none where all of it is on plates. */
  readonly edge?: LineEdge;
}

/** A block for each play, taller for the one that leads, and everything else on blocks. */
export interface PairBlocks {
  readonly kind: 'blocks';
  readonly ink: PlateInk;
}

/** No shapes to compare: the figures of the play ahead are larger and in the accent. */
export interface PairLines {
  readonly kind: 'lines';
  /** The colour of the edge under the rules and letters. */
  readonly edgeColour: string;
  /** The share of the ink, 0 to 1, in the quieter texts. */
  readonly muted: number;
}

/** Leaning slabs with hard shadows, and a ring of notches that lights towards the leader. */
export interface PairSlants {
  readonly kind: 'slants';
  /** The ink on a slab in the accent. */
  readonly ink: PlateInk;
  /** A notch that is not lit. */
  readonly off: string;
}

/** Corner brackets and a scale the difference is read on, straight on the picture. */
export interface PairBrackets {
  readonly kind: 'brackets';
  /** The colour of the edge over and under the line across the picture. */
  readonly edgeColour: string;
  /** The share of the accent, 0 to 1, in the ticks of the level scale. */
  readonly dim: number;
  /** The share of the surface, 0 to 1, under a mod. */
  readonly bed: number;
  /** The colour of a mod by what it does to the play, and of any other mod. */
  readonly classes: {
    readonly groups: readonly { readonly mods: readonly string[]; readonly colour: string }[];
    readonly other: string;
  };
}

/** Sheets of paper with an ink slipped behind, the left play's in the accent. */
export interface PairSheets {
  readonly kind: 'sheets';
  /** The ink of the right play. */
  readonly secondInk: string;
}

/** A cut stone that says who is ahead, and everything else on plates with cut corners. */
export interface PairGems {
  readonly kind: 'gems';
  /** The thin outline of a plate and of a stone that is not lit. */
  readonly outline: string;
  /** The lit line: between the playfields, round the stone, and the difference. */
  readonly light: string;
  /** Under the acronym of a mod. */
  readonly raised: string;
}

/** A bar for each play, and figures on rounded plates. */
export interface PairPlain {
  readonly kind: 'plain';
  readonly plateRadius: number;
  readonly modRadius: number;
  /** The bar of the play that does not lead, and the line between the two. */
  readonly bar: string;
  /** What a bar lies on, over its whole length. */
  readonly bed: string;
}

/** The styles for vertical videos: the song, the player, the combo, the pp and the place on the leaderboard. */
export interface VerticalTokens {
  readonly shape:
    | VerticalPlain
    | VerticalBlocks
    | VerticalLines
    | VerticalSlabs
    | VerticalPaper
    | VerticalBracket
    | VerticalCut;
  /** The edge of the elements that have no plate, as `edges` of the set. */
  readonly edges?: { readonly mapInfo: LineEdge; readonly playerInfo: LineEdge };
}

/** Leaning plates with a rule along the top, the mods on plates of their own. */
export interface VerticalPlain {
  readonly kind: 'plain';
  readonly lean: number;
  readonly rule: number;
  readonly pictureRadius: number;
  readonly modRadius: number;
}

export interface VerticalBlocks {
  readonly kind: 'blocks';
  /** The ink on a block in the accent or in the text colour. */
  readonly ink: PlateInk;
}

export interface VerticalLines {
  readonly kind: 'lines';
  /** The edge round the letters and the lines, px, and its colour. */
  readonly edge: number;
  readonly edgeColour: string;
}

export interface VerticalSlabs {
  readonly kind: 'slabs';
  /** How far down and right the hard shadow of a slab is, px. */
  readonly drop: number;
  readonly textShadow: { readonly x: number; readonly y: number };
  /** The ink on a slab in the accent or in the text colour. */
  readonly ink: PlateInk;
  readonly ring: PlayerRing;
  readonly burst: BreakBurst;
}

/** Plates of paper, the second ink `off` px beside each. */
export interface VerticalPaper extends PaperInk {
  readonly kind: 'paper';
  readonly off: number;
}

/** Corner brackets and no plates, texts and marks in an edge of the colour `edge`. */
export interface VerticalBracket {
  readonly kind: 'bracket';
  readonly arm: number;
  readonly stroke: number;
  readonly edge: string;
}

/** Plates with cut corners, those of the counters cut by `counterCut`. */
export interface VerticalCut {
  readonly kind: 'cut';
  readonly cut: number;
  readonly counterCut: number;
}
