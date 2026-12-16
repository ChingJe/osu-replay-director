/** The token shapes of the sets that print on paper: plates of paper with a second ink slipped beside them. */

/**
 * The colours of a set of paper plates that no theme role names: the second ink that is slipped
 * beside every plate, the flat paper of the rows that are not the play's, and the two inks that
 * text drawn on the picture is written in.
 */
export interface PaperPalette {
  readonly secondInk: string;
  readonly flat: string;
  readonly picture: { readonly ink: string; readonly muted: string };
}

/**
 * Each number on a paper plate with the second ink `off` px beside it (the stars' plate in the
 * accent): the star is `star.radius` px in a slot `star.slot` wide, `star.gap` before the number;
 * the unit after the tempo is `unit.size` px, `unit.gap` after it and `unit.drop` below the
 * number's middle; the grade is `gradeGap` after the accuracy, `gradeWidth` px for each letter.
 */
export interface TopRowPaper {
  readonly kind: 'paper';
  readonly off: number;
  readonly star: { readonly radius: number; readonly slot: number; readonly gap: number };
  readonly unit: { readonly size: number; readonly gap: number; readonly drop: number };
  readonly gradeGap: number;
  readonly gradeWidth: number;
  /** How far the grade's second ink stands beside the letter. */
  readonly gradeOff: number;
}

/**
 * The bar of the bands on a plate of paper: the mean is a triangle in the accent above the bar,
 * the counts are labels on plates in their judgement's colour with thin rules between, and the
 * unstable rate and the mean error stand in the plate's header. `off` is the second ink's offset
 * (the plate is that much smaller than the box); the numbers are px of the module's box.
 */
export interface HitErrorPaper {
  readonly kind: 'paper';
  readonly off: number;
  /** The middle lines of the unstable rate's number and its label, with the panel on and with it off. */
  readonly ur: {
    readonly panel: { readonly value: number; readonly label: number };
    readonly free: { readonly value: number; readonly label: number };
  };
  /** The middle line of the mean error in the header. */
  readonly meanY: number;
  readonly urValueSize: number;
  readonly urLabelSize: number;
  readonly meanSize: number;
  /** The colour of the mark of each recent hit. */
  readonly mark: string;
  /** The mean's triangle: its width and height, and how far above the bar it stands. */
  readonly meanTick: { readonly width: number; readonly height: number; readonly lift: number };
  /** The count row: the label's size, the number's size, the room each label keeps. */
  readonly count: {
    readonly labelSize: number;
    readonly valueSize: number;
    readonly labelRoom: Readonly<Record<'ok' | 'meh' | 'miss' | 'break', number>>;
    readonly labelDrop: number;
    readonly rule: {
      readonly y: number;
      readonly height: number;
      readonly width: number;
      readonly colour: string;
    };
  };
  /** The neutral count's label plate (the slider break). */
  readonly neutral: string;
}

/**
 * A row of two plates of paper with the second ink `off` px beside each: the speed's, along the
 * trail's blocks (in the accent, `trail.inset` px in from the plate's left end, `trail.y` from the
 * row's top, `trail.height` high), and the key's, `key.width` wide and `key.gap` px from the
 * speed's, which turns to the accent while the key is down. The speed is `speed.width` wide, its
 * number `speed.size` px and its unit `speed.unitSize` px, `speed.gap` apart; the key's name is
 * `key.labelSize` px, `key.labelX` px from the plate's left, and the count `key.countSize` px,
 * `key.countInset` px from the plate's right end. `natural` is the width of the row's natural box.
 */
export interface KeysPaper {
  readonly kind: 'paper';
  readonly off: number;
  readonly natural: number;
  readonly plate: { readonly y: number; readonly height: number };
  readonly trail: { readonly inset: number; readonly y: number; readonly height: number };
  readonly speed: {
    readonly width: number;
    readonly size: number;
    readonly unitSize: number;
    readonly gap: number;
    readonly y: number;
    readonly unitY: number;
    /** The width the unit may take before it is drawn smaller, so that the number is not pushed into the trail. */
    readonly unitRoom: number;
    /** How far the speed's right end is from the speed plate's end, less the second ink. */
    readonly inset: number;
  };
  readonly key: {
    readonly width: number;
    readonly gap: number;
    readonly labelSize: number;
    readonly labelX: number;
    readonly countSize: number;
    readonly countInset: number;
    readonly countRoom: number;
  };
}

/**
 * The picture in a paper frame `frame` px wide with the second ink `frameOff` px less than that
 * beside it, the name and each rank on a paper chip (a plate that fits its writing: `chip.height`
 * high, `chip.padX` at each side, the second ink `chip.off` beside it). The name's chip is on the
 * line `name.y`; the ranks' on `rank.y`, the country rank's ending `rank.gap` before the picture's
 * frame and the global rank's starting there (`rank.globalX` from the box's left, `rank.width` of
 * room each); the country's tag is a plate of the second ink `tag.height` high.
 */
export interface PlayerPaper {
  readonly kind: 'paper';
  readonly frame: number;
  readonly frameOff: number;
  readonly chip: { readonly off: number; readonly padX: number };
  readonly name: {
    readonly y: number;
    readonly height: number;
    readonly size: number;
    readonly weight: number;
    readonly maxWidth: number;
  };
  readonly rank: {
    readonly y: number;
    readonly height: number;
    readonly width: number;
    readonly globalX: number;
    readonly size: number;
    readonly countryRoom: number;
    readonly globalRoom: number;
  };
  readonly tag: {
    readonly height: number;
    readonly padX: number;
    readonly y: number;
    readonly size: number;
    /** The share of the label letter spacing the code keeps: it is a short word on a narrow plate. */
    readonly spacingShare: number;
  };
  readonly globe: {
    readonly slot: number;
    readonly ringY: number;
    readonly dotX: number;
    readonly dotY: number;
  };
}

/**
 * Rows of paper: each row is a plate `plate.height` high from `plate.y` (the play's in the accent
 * with the second ink `plate.off` px beside it, the others flat in `flat`), the rank in the
 * display face at `rank.x`, a square picture at `avatar.x`, the name from `nameX`, the pp and the
 * accuracy ending `fromRight.pp` from the content's right edge, the score line (score, combo and
 * misses on a plate in the miss colour) under the name and the mods' column at `fromRight.mods`.
 * `footerChip` is the chip under the list, centred in the footer's strip: its height with the
 * second ink, its padding along the label, the second ink's offset and its label's size.
 */
export interface LeaderboardPaper {
  readonly kind: 'paper';
  readonly flat: string;
  readonly plate: { readonly y: number; readonly height: number; readonly off: number };
  readonly rank: {
    readonly x: number;
    readonly y: number;
    readonly size: number;
    readonly maxWidth: number;
    readonly tightWidth: number;
  };
  readonly avatar: {
    readonly x: number;
    readonly y: number;
    readonly side: number;
    readonly initialY: number;
    readonly initialSize: number;
  };
  readonly nameX: { readonly withAvatar: number; readonly without: number };
  readonly name: {
    readonly y: number;
    readonly size: number;
    readonly weight: number;
    /** What the name leaves to the pp (the pp's room and the margin), px from the content's right edge. */
    readonly keepRight: number;
  };
  readonly pp: { readonly size: number; readonly right: number };
  readonly details: {
    readonly y: number;
    readonly size: number;
    readonly gap: number;
    /** The shares of the score line's room (0–1) the score and the combo are squeezed to; the misses keep the rest. */
    readonly scoreShare: number;
    readonly comboShare: number;
    readonly right: number;
  };
  readonly mods: {
    readonly fromRight: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly size: number;
  };
  readonly footerChip: {
    readonly height: number;
    readonly padX: number;
    readonly off: number;
    readonly size: number;
  };
}

/**
 * Aim and speed as areas printed over each other (`multiply`) on a plate of paper with the second
 * ink `off` px beside it, reading as a line of `reading`'s colour, the part not played covered
 * with the paper at `cover` strength and a line where the play is; the title and the legend
 * (a swatch and a name for each skill) are written in the plate's top strip. The chart starts
 * `chart.x`, `chart.y` px in and is `chart.height` high; the line is `line` px wide.
 */
export interface StrainPaper {
  readonly kind: 'paper';
  readonly off: number;
  readonly aim: string;
  readonly speed: string;
  readonly reading: string;
  readonly chart: { readonly x: number; readonly y: number; readonly height: number };
  readonly line: number;
  readonly cover: number;
  /** The speed area's strength (0–1): the aim shows through it. */
  readonly speedStrength: number;
  /** The title; `maxWidth` is the room before the legend (a wider title is drawn smaller). */
  readonly title: {
    readonly x: number;
    readonly y: number;
    readonly size: number;
    readonly maxWidth: number;
  };
  /**
   * The legend: where it starts, its row of entries' gap, the swatch's size, the name's size and
   * the room of each name (a wider one is drawn smaller, so the row never reaches the title).
   */
  readonly legend: {
    readonly x: number;
    readonly y: number;
    readonly gap: number;
    readonly size: number;
    readonly swatch: { readonly width: number; readonly height: number; readonly y: number };
    readonly room: { readonly aim: number; readonly speed: number; readonly reading: number };
  };
}
