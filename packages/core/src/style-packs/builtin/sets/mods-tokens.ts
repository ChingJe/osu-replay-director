/** What a set says about its mods element: the marks, the speed and the icons. */

/**
 * The mods element: each mod of the play is a mark, in a row from the left, with the speed
 * written after them when it is not the speed of the speed mod. Sizes are px of the box's
 * natural height, 40.
 */
export interface ModsTokens {
  /** The size and weight of a mod's acronym; the speed is written in the same size. */
  readonly size: number;
  readonly weight: number;
  /** The space between two marks. */
  readonly gap: number;
  /** The room at each side of an acronym inside its plate (the lean of a slanted plate comes on top). */
  readonly padding: number;
  readonly shape: ModsPlate | ModsLine | ModsBracket | ModsCut;
  readonly speed: ModsSpeed;
  /** What a mod is when the clip chose a skin: the icon's height and the badge of a mod without one. */
  readonly icons: ModsIcons;
}

/**
 * A mark on a plate: a colour, rounded corners, or leaning sides (`lean` px each end of a slanted
 * plate), and a frame round it when `stroke` is given.
 */
export interface ModsPlate {
  readonly kind: 'plate';
  readonly fill: string;
  readonly radius: number;
  readonly lean: number;
  readonly stroke?: { readonly width: number; readonly colour: string };
}

/**
 * A mark on a plate with its top left and bottom right corners cut `cut` px, `fill` in colour and
 * with the look's thin outline on a mod without an icon; the speed after the marks is a plate of the
 * same kind in the accent.
 */
export interface ModsCut {
  readonly kind: 'cut';
  readonly fill: string;
  readonly cut: number;
}

/** A mark that is the acronym alone, with a thin rule between two of them. */
export interface ModsLine {
  readonly kind: 'line';
  readonly rule: string;
}

/**
 * A mark that is the acronym in corner brackets (`arm` px long, `stroke` px thick, from `top`
 * down, `height` high), `side` px of room each side of the letters as measured. Marks are `gap`
 * apart and, in the row of icons, `iconGap`; the brackets, the letters and the badge of a mod
 * without an icon are in the colour of its kind: the first of `kinds` that lists the mod's
 * acronym, `neutral` for no mod and `other` for a mod none lists. The badge's brackets have an
 * arm of `badgeArm`.
 */
export interface ModsBracket {
  readonly kind: 'bracket';
  readonly arm: number;
  readonly stroke: number;
  readonly top: number;
  readonly height: number;
  readonly side: number;
  readonly gap: number;
  readonly iconGap: number;
  readonly badgeArm: number;
  readonly kinds: readonly { readonly mods: readonly string[]; readonly colour: string }[];
  readonly neutral: string;
  readonly other: string;
}

/**
 * The speed after its mod: `ink` writes it in the set's ink, `accent` in the accent colour,
 * `block` on a block in the accent. `lead` is the space before it; `weight` its weight.
 */
export interface ModsSpeed {
  readonly kind: 'ink' | 'accent' | 'block';
  readonly weight: number;
  readonly lead: number;
  /** The room at each side of the speed on its block (`block` only). */
  readonly padding: number;
  /** The colour of the speed on its block; the set's ink for its light plates when left out. */
  readonly ink?: string;
}

export interface ModsIcons {
  readonly height: number;
  /** The plate of a mod the skin has no icon for, and the ink and weight its acronym is written in. */
  readonly badge: {
    readonly fill: string;
    readonly ink: string;
    readonly weight: number;
  };
}
