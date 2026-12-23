/**
 * The warnings the check of a folder of styles is known to give for the built-in styles, and
 * lets pass: each a shape drawn a little past the style's box on purpose. The checks assert this
 * list exactly, both for every built-in pack and for every built-in look written as a folder, so
 * an entry that no longer turns up fails as well: fixing a shape deletes its entry.
 */

export interface KnownWarning {
  /** The built-in pack's id. */
  readonly pack: string;
  /** The warning as the check gives it, without the file it is about. */
  readonly message: string;
  readonly reason: string;
  /** The option that leaves the room, so that a look that turns it on is not warned. */
  readonly unlessOption?: string;
}

/** The warning of a shape drawn `by` px past `edge` of a box `box` in the state "start". */
function pastEdge(shape: string, by: number, edge: string, box: string, line = ''): string {
  return `${shape} is drawn ${by} px past the ${edge} edge of the style's box (${box}) in the state "start", where it can cover what is next to it${line}. Move it in or make it smaller by ${by} px or more`;
}

const CORNER_REASON = "corner marks reach 1 px past the picture's frame; drawn as designed";

export const KNOWN_STYLE_WARNINGS: readonly KnownWarning[] = [
  ...['corner-top-left-h', 'corner-top-left-v', 'corner-top-right-h', 'corner-top-right-v'].map(
    (id): KnownWarning => ({
      pack: 'builtin:mapInfo.broadcast',
      message: pastEdge(`the rect "${id}"`, 1, 'top', '1000 × 120'),
      reason: CORNER_REASON,
    }),
  ),
  {
    pack: 'builtin:strainGraph.classic',
    message: pastEdge(
      'the polygon "all"',
      0.75,
      'left',
      '800 × 60',
      ': its points are inside, but half the width of its line (0.75 px) lies outside them',
    ),
    reason: "the curve's outline starts on the box's left edge, so half its line is outside",
  },
  ...(['left', 'right'] as const).map((side): KnownWarning => ({
    pack: 'builtin:health.visor',
    message: pastEdge(`the rect "edge-${side}"`, 1, side, '1000 × 64'),
    reason: 'at full health the dark edge of each half of the bar starts 1 px outside the box',
    unlessOption: 'edge',
  })),
];
