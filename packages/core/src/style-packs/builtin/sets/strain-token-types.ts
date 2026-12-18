/** The tokens of the strain graph: drawn as areas, lines or bars. Part of `SetTokens`. */

import type { StrainPaper } from './paper-token-types.ts';

/** The strain graph: drawn as areas or as bars, as `shape` says. */
export interface StrainGraphTokens {
  readonly shape: StrainAreas | StrainBars | StrainPaper | StrainLines | StrainShard;
}

/** Aim, speed and reading as filled areas, the part not played yet dimmed, with a legend under them. */
export interface StrainAreas {
  readonly kind: 'areas';
  /** The default colours of the three skills. */
  readonly aim: string;
  readonly speed: string;
  readonly reading: string;
  /** The colour drawn over the part of the graph not played yet. */
  readonly dim: string;
  /** The line that marks where the play is. */
  readonly playhead: string;
  /** The height of the strip under the graph that holds the legend, in px. */
  readonly legendHeight: number;
}

/**
 * The three skills as lines over the sections of the beatmap, in brackets, with a scale of ticks
 * under the chart. The chart stands `inset.x` px from the left and `inset.y` from the top, `height`
 * high; the lines are `aimWidth`, `speedWidth` and `readingWidth` px thick, and the part not played
 * is drawn again at `unplayedOpacity`. A legend in the top right of the brackets (`arm` px long)
 * names the skills by the short names in `names`; the title is `title.size` px high on the line
 * `title.y`. Three lines divide the chart in four, `grid` in colour; the scale has `scaleTicks`
 * ticks, a long one every `scaleEvery`. The playhead is `playhead.width` px wide and `playhead.overhang`
 * px longer than the chart each way, with a triangle `playhead.tip` px wide above it.
 * The colours are the options' defaults: roles of the theme.
 */
export interface StrainLines {
  readonly kind: 'lines';
  readonly aim: string;
  readonly speed: string;
  readonly reading: string;
  readonly inset: { readonly x: number; readonly y: number };
  readonly height: number;
  readonly arm: number;
  readonly aimWidth: number;
  readonly speedWidth: number;
  readonly readingWidth: number;
  readonly unplayedOpacity: number;
  readonly grid: string;
  readonly scaleTicks: number;
  readonly scaleEvery: number;
  readonly title: { readonly size: number; readonly y: number };
  readonly legend: {
    readonly y: number;
    readonly height: number;
    readonly gap: number;
    readonly swatch: { readonly width: number; readonly height: number; readonly drop: number };
    readonly nameSize: number;
    readonly nameGap: number;
    readonly nameY: number;
    readonly names: readonly [string, string, string];
  };
  readonly playhead: { readonly width: number; readonly overhang: number; readonly tip: number };
}

/**
 * The strain cut into bars: `count` of them (the option's default), `inset` px in from the edges,
 * `gap` apart, the played ones in `fill`, with a `title` strip above (the legend), the bars not
 * played yet in `unplayed` and a line in `playheadFill` (its width and reach are `playhead`)
 * where the play is. The top of each bar is the part of it that reading makes up, in `reading`
 * (the option's default). The colours are colour expressions (the ink, the accent, a `#rrggbb`).
 */
export interface StrainBars {
  readonly kind: 'bars';
  readonly count: number;
  readonly inset: { readonly x: number; readonly y: number };
  readonly gap: number;
  /**
   * The title strip's height, where its words start and their size, the side of the square in
   * the accent between the two words (null: none), and whether the skills after it are always in
   * capitals like the name (otherwise they follow the theme's letter case).
   */
  readonly title: {
    readonly height: number;
    readonly x: number;
    readonly size: number;
    /** The size of the skills written after the name. */
    readonly skillsSize: number;
    readonly swatch: number | null;
    readonly capitalSkills: boolean;
  };
  /** The playhead's width, and how far it stops short of the chart's top and bottom. */
  readonly playhead: { readonly width: number; readonly inset: number };
  readonly fill: string;
  readonly unplayed: string;
  /** The default colour of the reading segment; a theme role or a `#rrggbb`, as an option takes it. */
  readonly reading: string;
  readonly playheadFill: string;
  /**
   * Whether the chart and the title stand on plates of the surface, the title with a mark in the
   * accent before it; without them the bars stand on nothing.
   */
  readonly plates: boolean;
}

/**
 * The strain cut into `count` bars with pointed tops (`tip` px deep) on a plate with two cut
 * corners (`cut` px) under a title strip: each bar is two layers, the whole of it (`back`) and
 * the part aim makes up of it in front (`front`), each in a colour for the part played and one
 * for the part not played; `inset` px in from the edges and `gap` apart. A line in
 * `playheadFill` with a diamond (`diamond` px from its middle) in `diamondFill` marks where the
 * play is. The title (`title`: the strip's height, where it starts, the sizes and weights of
 * its name and of the legend that follows at `legendX`, whose entries have a diamond `keySize` px
 * wide and a name kept within `skillsRoom` px) names the layers.
 */
export interface StrainShard {
  readonly kind: 'shard';
  readonly count: number;
  readonly inset: { readonly x: number; readonly y: number };
  readonly gap: number;
  readonly cut: number;
  readonly tip: number;
  readonly title: {
    readonly height: number;
    readonly x: number;
    readonly legendX: number;
    readonly size: number;
    readonly weight: number;
    readonly skillsSize: number;
    readonly skillsWeight: number;
    readonly skillsRoom: number;
    readonly keySize: number;
  };
  readonly playhead: { readonly width: number; readonly inset: number; readonly diamond: number };
  readonly back: { readonly played: string; readonly unplayed: string };
  readonly front: { readonly played: string; readonly unplayed: string };
  readonly playheadFill: string;
  readonly diamondFill: string;
}
