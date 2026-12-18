/**
 * The tokens of a card look that prints on paper: plates of paper with a second ink slipped beside
 * them, over the shapes of a plain look (`CardTokens`). The parts read them where they draw the
 * piece a number belongs to; a look without these tokens draws as its plain tokens say.
 */

/**
 * The colours of a block bar (`BarTokens.kind` `block`): the label's block and its name, the track,
 * the fill, the tick of the base value, the detail written on the track, and the figure's block and
 * the figure. A colour is an expression; `null` is the bar's own colour (the name) or the ink that
 * reads on the accent (the figure).
 */
export interface BlockBarInks {
  readonly label: string;
  readonly name: string | null;
  readonly track: string;
  readonly fill: string;
  readonly base: string;
  readonly detail: string;
  readonly figureBlock: string;
  readonly figure: string | null;
}

/** A shadow of the second ink: where it falls, how soft it is and its colour (an expression). */
export interface PaperShadow {
  readonly x: number;
  readonly y: number;
  readonly blur: number;
  readonly colour: string;
}

/** The frame of paper round a banner: it reaches `reach` px past the banner, the second ink `ink` px from the banner's corner. */
export interface BannerFrame {
  readonly reach: number;
  readonly ink: { readonly x: number; readonly y: number };
}

/** The player card: its banner's frame, the picture's frame, the panel's shadow and the printed columns. */
export interface PlayerCardPaper {
  readonly frame: BannerFrame;
  /** The picture's frame is `frame` px wider than the picture each side; the second ink is `off` px in from it. */
  readonly avatar: { readonly frame: number; readonly off: number };
  /** The second ink's copy of the panel, `off` px right and down of it. */
  readonly panelShadow: { readonly off: number };
  /** The panel stands this many px below the banner, so the banner frame's foot and its second ink show. */
  readonly panelGap: number;
}

/** The beatmap card: the banner's frame, the picture's, the bars' second ink and the panel's edge. */
export interface BeatmapCardPaper {
  readonly frame: BannerFrame;
  /** The picture's frame is `frame` px wider than the picture each side. */
  readonly thumb: { readonly frame: number };
  /** The bars' track has the second ink `off` px right and down of it; the bars are in `inks`. */
  readonly bars: { readonly off: number; readonly inks: BlockBarInks };
  /** The panel's second ink runs `off` px along its right edge and under it. */
  readonly panel: { readonly off: number };
}

/**
 * The plate of paper the difficulty chart stands on: the plate (`x`, `y`, `width`, `height`: px
 * of the card, the height may be an expression), where the title, the key of the skills and the
 * chart stand on it, and the second ink `off` px beside the plate.
 */
export interface ChartPlate {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number | string;
  readonly titleY: number;
  readonly keyY: number;
  readonly chartY: number | string;
}

/** The results card: the plates the left column, the grade and the counts are printed on. */
export interface ResultsCardPaper {
  /** The second ink's copy of the star rating's plate, `off` px right and down of it. */
  readonly stars: { readonly off: number };
  /** The track of each difficulty meter: its corner radius and colour, and the second ink's copy of it, `off` px right and down. */
  readonly meters: { readonly off: number; readonly radius: number; readonly track: string };
  readonly avatar: { readonly frame: number; readonly off: number };
  /** The caption tags: `side` px of plate either side of the text, `height` high, the second ink `off` px beside them. */
  readonly tag: { readonly side: number; readonly height: number; readonly off: number };
  /** The difficulty chart's plate in the layout with the best scores and in the other one; `off` is the second ink's. */
  readonly chart: {
    readonly off: number;
    readonly scores: ChartPlate;
    readonly graph: ChartPlate;
    /** The title's size and weight, and the key's gap, swatch and names. */
    readonly title: { readonly size: number; readonly weight: number; readonly colour?: string };
    readonly key: {
      readonly gap: number;
      readonly swatch: {
        readonly width: number;
        readonly height: number;
        readonly y: number;
        readonly radius: number;
        /** A diamond as wide as `width` and `height`, in place of a rectangle. */
        readonly diamond?: true;
      };
      readonly name: {
        readonly size: number;
        readonly weight: number;
        readonly y: number;
        readonly colour: string;
      };
    };
  };
  /** The plate under the list of best scores: its left and top edges, its size and the second ink's offset. */
  readonly list: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly off: number;
  };
  /** The four counts: the second ink's offset and the room round the name on its plate. */
  readonly counts: { readonly off: number; readonly namePadding: number };
  /** The grade's frame: the second ink's offset, for the frame and for the letter. */
  readonly grade: { readonly off: number };
  /** The chips of the mods, the "Score" tag and the pp label: the second ink's offset. */
  readonly chips: { readonly off: number };
  readonly scoreTag: { readonly off: number };
  readonly ppLabel: { readonly off: number };
}

/**
 * The best scores of the results printed on paper: the play's own row is a plate of `row.fill`
 * with the second ink `row.off` px right and down of it; the text of that row is in `row.live`,
 * the grade of the others in `row.grade`; the mods of a row are `mods.gap` apart, each on a
 * plate `mods.height` high with `mods.padding` round its text.
 */
export interface TopPlayPaper {
  readonly kind: 'paper';
  readonly bar: number;
  readonly secondInk: string;
  readonly row: {
    readonly off: number;
    readonly fill: string;
    readonly live: string;
    readonly grade: string;
  };
  readonly mods: {
    readonly gap: number;
    readonly padding: readonly [number, number];
    readonly height: number;
  };
}

/** What a card look on paper adds to its plain tokens. */
export interface CardPaper {
  /** The size of the texts after the pp label in the results card and the gap before them. */
  readonly ppTrail: { readonly size: number; readonly gap: number };
  readonly secondInk: string;
  /** The inks of text drawn straight on the picture, which is dark whatever the theme's text colour is. */
  readonly picture: { readonly ink: string; readonly muted: string };
  /** The second ink's shadow beside text drawn on the picture and printed with it (`PictureText`). */
  readonly shadow: PaperShadow;
  /** The tint of the banners' picture. */
  readonly bannerTint: string;
  /** The second ink's copy of a chart of columns, `off` px right and down of it. */
  readonly columns: { readonly off: number };
  readonly player: PlayerCardPaper;
  readonly beatmap: BeatmapCardPaper;
  readonly results: ResultsCardPaper;
}
