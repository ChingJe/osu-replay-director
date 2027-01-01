/** What a look says of its two cards of two plays; the places of their parts are the same in every look. */

import type { StyleNode } from '../../../types.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import type { Timing } from '../motion.ts';
import type { PaperFrame } from '../parts/avatar.ts';
import type { PartContext } from '../parts/index.ts';

export interface PairLook {
  /** A song title of two lines is broken into lines about as long as each other. */
  readonly balancedTitle?: true;
  /** A long title gets as small as 28 px before it is cut. */
  readonly wholeTitle?: true;
  /** The colour of what is said beside the point: ranks, days, the mapper. */
  readonly quiet: string;
  readonly nameWeight: number;
  /** How far the look's frame of a profile picture reaches over it and under it, px. */
  readonly frame?: { readonly over: number; readonly foot: number };
  /** The picture stands inside the look's brackets, drawn within its square. */
  readonly bracketed?: true;
  /** The picture in a cut frame is cut with it, and the frame stands inside the picture's room. */
  readonly cutPicture?: true;
  /** The paper the picture of the player on `side` is printed on, in a look on paper. */
  readonly paper?: (side: Side) => PaperFrame;
  /** A plate under each name, and a copy of it in the ink of the side slipped to the outer side. */
  readonly namePlate?: {
    readonly fill: string;
    readonly inks: Readonly<Record<Side, string>>;
    readonly slip: number;
  };
  /** The chip of the stars, where it is not in the colour of the rating. */
  readonly starPlate?: {
    readonly fill: string;
    readonly ink: string;
    /** The colour of brackets round the chip. */
    readonly brackets?: string;
    /** Two corners of the chip cut by this much, px, and a diamond for the star. */
    readonly cut?: number;
  };
}

export interface PairOpeningLook extends PairLook {
  /**
   * The black laid over the banner at the title and from under it on, 0 to 1, where the banner's
   * own tint leaves the words unreadable on a white picture. The lines under the title are then
   * written in the text colour, unless the shade is deep enough for them to stay quiet.
   */
  readonly bannerShade?: {
    readonly title: number;
    readonly lines: number;
    readonly quietLines?: true;
  };
  /** The corners of a frame round the banner stand as far from the picture over it as under it. */
  readonly evenFrame?: true;
  /** The words on the banner, where the text colour is not what reads on it. */
  readonly bannerInk?: string;
  /** A sheet under the banner and its facts; the picture lies `inset` px inside the banner. */
  readonly sheet?: {
    readonly under: (width: number, height: number) => StyleNode[];
    readonly inset: number;
  };
  /** The line under the facts, where it is not the one the look's panels end with. */
  readonly footRule?: string;
  /** What stands between two facts under the song, in a row `height` px high. */
  readonly separator?: {
    readonly width: number;
    readonly draw: (id: string, height: number) => StyleNode;
  };
  /** The facts stand straight on the picture, without the look's panel under them. */
  readonly plainFacts?: true;
  /** The line between the players, and how far its shadow lies along it and beside it. */
  readonly divider: {
    readonly width: number;
    readonly fill: string;
    readonly shadow?: { readonly along: number; readonly beside: number };
    /** More lines beside it, each `beside` px from its middle to the other's. */
    readonly copies?: readonly {
      readonly id: string;
      readonly fill: string;
      readonly beside: number;
      readonly width: number;
    }[];
    /** Both ends of the line come to a point this long, px, and an outline goes round it. */
    readonly point?: { readonly length: number; readonly outline: string };
    /** Ticks along it: on both sides of an upright line, over a level one. */
    readonly ticks?: { readonly every: number; readonly length: number; readonly width: number };
  };
}

export interface MarkedValue {
  readonly id: string;
  readonly side: Side;
  readonly template: string;
  /** The middle of the value's line. */
  readonly middle: number;
  /** The same from the top of the box that hugs the value, where a share of its width is drawn. */
  readonly reach: number;
  readonly size: number;
  readonly align: 'start' | 'center' | 'end';
  readonly visible: string;
  readonly opacity: string;
}

export interface ValueLook {
  /** The colour of the better value, where it is not the text's. */
  readonly best?: string;
  readonly strong: number;
  readonly weak: number;
  /** What a results card side by side draws under the better value. */
  readonly mark: (context: PartContext, value: MarkedValue) => StyleNode[];
}

export interface FigureSpec {
  readonly width: number;
  readonly height: number;
  /** An expression of the size of the figure while it stands alone. */
  readonly size: string;
  readonly smallSize: number;
  readonly counting: Timing;
  /** The difference is written here too: beside the figure, or under it beside the pp. */
  readonly withDifference?: true;
  /** The card says a tie itself, so neither figure writes it. */
  readonly tieApart?: true;
  /** On the card that stands the plays over each other. */
  readonly tall?: true;
}

/** The places a results card of two plays over each other gives a look's parts. */
export interface TallLook {
  /** The width a player's picture and name may fill, and the height of their row. */
  readonly head: { readonly width: number; readonly height: number };
  readonly grade: { readonly x: number; readonly size: number };
  readonly figure: { readonly x: number; readonly width: number };
  readonly table: {
    readonly x: number;
    readonly width: number;
    /** What the columns keep clear of the plate's sides, px each. */
    readonly inner?: number;
  };
  /** The widest a line of the song's title, and the line under it, get. */
  readonly title: {
    readonly room: number;
    readonly line: number;
    /** The line reaches the sides of a plate, and keeps clear of them. */
    readonly padded?: true;
  };
  /** Where the name and the line under it stand beside the picture, px from the top of the row. */
  readonly rows?: { readonly name: number; readonly mods: number };
  /** The gap between two parts of the card, where the look's title is too tall for the usual one. */
  readonly space?: string;
  /** The letter spacing of the table's labels in ems, where the theme's is too wide for the columns. */
  readonly labelSpacing?: number;
  /** How far under its usual top the column starts, px. */
  readonly drop?: number;
  /** The fixed step the parts are stacked at; without it the height is shared out between them. */
  readonly step?: number;
  /** What the mapper is written under the difficulty and the stars for, not beside them. */
  readonly mapperBelow?: true;
  readonly plates?: {
    readonly title: (width: number) => StyleNode[];
    /** `height` is an expression. */
    readonly head: (width: number, height: string) => StyleNode[];
    readonly credit?: (width: number) => StyleNode[];
  };
}

export interface PairResultsLook extends PairLook {
  /** What is written beside the song's title, where it is not as quiet as the rest. */
  readonly songColour?: string;
  /** The labels in a colour stand on a chip of it, in this ink. */
  readonly labelChip?: string;
  readonly labelWeight: number;
  readonly value: ValueLook;
  readonly grade: (
    context: PartContext,
    side: Side,
    size: number,
    /** On the card that stands the plays over each other. */
    tall?: true,
  ) => StyleNode[];
  readonly figure: (context: PartContext, side: Side, spec: FigureSpec) => StyleNode[];
  readonly wide: {
    readonly gradeY: number;
    readonly figureY: number;
    /** Where the left figure stands and how wide it is, where that is not the usual. */
    readonly figureAt?: { readonly x: number; readonly width: number };
    /** The difference is written with the leader's figure, not by `difference`. */
    readonly differenceInFigure?: true;
    /** The difference of the two figures, between or under them. */
    readonly difference: (context: PartContext, counting: Timing) => StyleNode[];
    /** What the table stands on or between, as large as it. */
    readonly table: (width: number, height: number) => StyleNode[];
    readonly rowRule: {
      readonly height: number;
      readonly fill: string;
      /** The rule is dashes this long, as far apart. */
      readonly dash?: number;
    };
    /** A plate behind the song, in a group as wide as the frame and as high as the song. */
    readonly titlePlate?: () => StyleNode[];
    /** The widest the line under the title gets, where the plate is narrower than the usual room. */
    readonly songLine?: number;
    /** The credit in the theme's capitals and letter spacing. */
    readonly creditCaption?: true;
  };
  readonly tall: TallLook & {
    readonly frame: (width: number, height: number) => StyleNode[];
  };
}
