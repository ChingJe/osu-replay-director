/**
 * The tokens of a card look that prints on paper: plates of paper with a second ink slipped beside
 * them, over the shapes of a plain look (`CardTokens`). The parts read them where they draw the
 * piece a number belongs to; a look without these tokens draws as its plain tokens say.
 */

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
}

/** The beatmap card: the banner's frame, the picture's, the bars' second ink, the panel's edge and the stars' plate. */
export interface BeatmapCardPaper {
  readonly frame: BannerFrame;
  /** The picture's frame is `frame` px wider than the picture each side. */
  readonly thumb: { readonly frame: number };
  /** The bars' track has the second ink `off` px right and down of it. */
  readonly bars: { readonly off: number };
  /** The panel's second ink runs `off` px along its right edge and under it. */
  readonly panel: { readonly off: number };
  /** The stars' plate and the text on it. */
  readonly stars: { readonly fill: string; readonly ink: string };
}

/** What a card look on paper adds to its plain tokens. */
export interface CardPaper {
  /** The size of the texts after the pp label in the results card and the gap before them. */
  readonly ppTrail: { readonly size: number; readonly gap: number };
  readonly secondInk: string;
  /** The inks of text drawn straight on the picture, which is dark whatever the theme's text colour is. */
  readonly onVideo: string;
  readonly onVideoMuted: string;
  /** The second ink's shadow beside text drawn on the picture. */
  readonly shadow: PaperShadow;
  /** The tint of the banners' picture. */
  readonly bannerTint: string;
  /** The second ink's copy of a chart of columns, `off` px right and down of it. */
  readonly columns: { readonly off: number };
  readonly player: PlayerCardPaper;
  readonly beatmap: BeatmapCardPaper;
}
