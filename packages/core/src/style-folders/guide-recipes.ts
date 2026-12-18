/**
 * The parts of `GUIDE.md` on placing things and the recipes: how shares, rows, groups that hug,
 * polygons, clips and strokes place what they draw, and worked answers to what a style often
 * needs that no one property does. `guide.ts` puts them in the page and runs every recipe
 * through the validator when the page is made; the recipes' test draws them.
 */

import { LAYOUT_BOXES } from '../style-packs/builtin/sets/geometry.ts';
import { LAYOUT_FILE_NAME } from './names.ts';

type Json = Record<string, unknown>;

/** A recipe: a part of a style, with what it does and why it is built so. */
export interface Recipe {
  readonly title: string;
  /** The paragraphs before the JSON. */
  readonly text: readonly string[];
  /** The type of the style the part is checked and drawn in, and that style's box. */
  readonly type: string;
  readonly box: { readonly width: number; readonly height: number };
  /** What the part puts in the style: its `root`, and `vars` when it reads any. */
  readonly parts: {
    readonly root: readonly Json[];
    readonly vars?: Readonly<Record<string, string>>;
  };
}

const code = (text: string): string => `\`${text}\``;

/** The pp, written as a whole number, with a smaller unit after it, both against the right edge. */
const NUMBER_AND_UNIT: Recipe = {
  title: 'A number with a smaller unit after it, against the right edge',
  text: [
    `A text has one size, so a big number and a small unit are two texts. Put them in a group with a ${code('layout')} row and ${code('align: "end"')}: the row measures both as drawn, so the number ends where the unit starts, whatever the number’s width, the font or the unit’s letter spacing, and the pair ends at the group’s right edge. Both texts have ${code('valign: "baseline"')} and the same ${code('y')}, so they stand on one line. No width has to be guessed.`,
    `Do not give the number ${code('tabular: true')} here: with some fonts a number with tabular figures may reach into the unit’s slot.`,
  ],
  type: 'pp',
  box: { width: 240, height: 64 },
  parts: {
    root: [
      {
        type: 'group',
        id: 'pp-row',
        x: 0,
        y: 0,
        width: 240,
        height: 64,
        layout: { direction: 'row', gap: 4, align: 'end' },
        children: [
          {
            type: 'text',
            id: 'pp-number',
            text: '{fixed(pp ?? 0, 0)}',
            y: 48,
            valign: 'baseline',
            size: 44,
            colour: 'theme.text',
          },
          {
            type: 'text',
            id: 'pp-unit',
            text: 'pp',
            y: 48,
            valign: 'baseline',
            size: 20,
            letterSpacing: '0.1em',
            colour: 'theme.muted',
          },
        ],
      },
    ],
  },
};

/** A chip with two cut corners round the combo, as wide as its text, against the right edge. */
const CUT_CORNERS: Recipe = {
  title: 'A plate with cut corners that fits its text',
  text: [
    `A polygon’s points are numbers, so a polygon cannot take the width of a text. Make the plate of three pieces in a row: a polygon for each end and, between them, a group that hugs the text with a rectangle of ${code('"100%"')} behind it. Each end has a ${code('width')}, which is its slot in the row (a polygon without one takes no room). The ${code('gap')} of -1 lays each end one pixel over the middle, so no seam shows between them; for that the fill must be solid (${code('theme.surfaceSolid')}, not the see-through ${code('theme.surface')}), or the overlap shows as a line. The rectangle of no width is a strut: it gives the middle the ends’ height, 24, whatever the text’s.`,
    `${code('align: "end"')} holds the plate against the group’s right edge as the text grows to the left; leave ${code('align')} out to start it at the left.`,
  ],
  type: 'combo',
  box: { width: 240, height: 32 },
  parts: {
    root: [
      {
        type: 'group',
        id: 'chip',
        x: 0,
        y: 4,
        width: 240,
        height: 24,
        layout: { direction: 'row', gap: -1, align: 'end' },
        children: [
          {
            type: 'polygon',
            id: 'chip-start',
            width: 7,
            points: [
              [6, 0],
              [7, 0],
              [7, 24],
              [0, 24],
              [0, 6],
            ],
            fill: 'theme.surfaceSolid',
          },
          {
            type: 'group',
            id: 'chip-middle',
            hug: true,
            padding: [0, 4, 0, 4],
            children: [
              {
                type: 'rect',
                id: 'chip-fill',
                x: 0,
                y: 0,
                width: '100%',
                height: '100%',
                fill: 'theme.surfaceSolid',
              },
              { type: 'rect', id: 'chip-strut', x: 0, y: 0, width: 0, height: 24 },
              {
                type: 'text',
                id: 'chip-text',
                text: '{combo}x',
                x: 0,
                y: 12,
                valign: 'middle',
                size: 16,
                colour: 'theme.text',
              },
            ],
          },
          {
            type: 'polygon',
            id: 'chip-end',
            width: 7,
            points: [
              [0, 0],
              [7, 0],
              [7, 18],
              [1, 24],
              [0, 24],
            ],
            fill: 'theme.surfaceSolid',
          },
        ],
      },
    ],
  },
};

/** The beatmap's background in a diamond 120 pixels from corner to corner. */
const DIAMOND: Recipe = {
  title: 'A picture clipped to a diamond',
  text: [
    `A group with ${code('clip')} cuts to its own box after its ${code('rotate')}, so a square group turned by 45 degrees clips to a diamond. For a diamond 120 pixels from corner to corner, the square’s side is 120 divided by the square root of 2, rounded down: 84. Inside it, a group turned back by -45 degrees about the same middle holds the picture straight; it is placed so that its middle is the square’s middle (x = (84 − 214) / 2, y = (84 − 120) / 2), and it is at least 120 by 120, so that the picture fills the whole diamond. It is 214 wide, the width of a 16:9 picture 120 high (120 × 16 / 9, rounded up), the shape of most backgrounds. Both groups turn about the middle of their own box, which is where a node without an ${code('origin')} turns. The square at 18, 18 puts the diamond in the box from 0 to 120.`,
    `The previews do not draw the beatmap’s background, so there the diamond is empty; the video shows it.`,
  ],
  type: 'playerInfo',
  box: { width: 120, height: 120 },
  parts: {
    root: [
      {
        type: 'group',
        id: 'diamond',
        x: 18,
        y: 18,
        width: 84,
        height: 84,
        rotate: 45,
        clip: true,
        children: [
          {
            type: 'group',
            id: 'diamond-picture',
            x: -65,
            y: -18,
            width: 214,
            height: 120,
            rotate: -45,
            children: [
              {
                type: 'image',
                id: 'diamond-image',
                src: 'beatmap.background',
                x: 0,
                y: 0,
                width: 214,
                height: 120,
                fit: 'cover',
              },
            ],
          },
        ],
      },
    ],
  },
};

/** The pp beside its label, or under it when it is too wide to stand beside it. */
const WIDE_VALUE: Recipe = {
  title: 'A value that goes to the next line when it is wide',
  text: [
    `A text that does not ${code('wrap')} stays on one line, and one with ${code('wrap')} breaks only at its width. To move a number that has grown too wide for its place, draw it twice and show one of the two: here the pp stands beside its label while it has at most 3 digits, and under it from 4. The two ${code('visible')} tests are each other’s opposite, and the variable writes the text once for both.`,
  ],
  type: 'pp',
  box: { width: 120, height: 64 },
  parts: {
    vars: { figure: 'fixed(pp ?? 0, 0)' },
    root: [
      {
        type: 'text',
        id: 'pp-label',
        text: 'PP',
        x: 0,
        y: 24,
        valign: 'baseline',
        size: 16,
        colour: 'theme.muted',
      },
      {
        type: 'text',
        id: 'pp-beside',
        text: '{var(--figure)}',
        visible: 'length(var(--figure)) <= 3',
        x: 120,
        y: 24,
        align: 'right',
        valign: 'baseline',
        size: 24,
        colour: 'theme.text',
      },
      {
        type: 'text',
        id: 'pp-under',
        text: '{var(--figure)}',
        visible: 'length(var(--figure)) > 3',
        x: 120,
        y: 52,
        align: 'right',
        valign: 'baseline',
        size: 24,
        colour: 'theme.text',
      },
    ],
  },
};

/** A name on a plate inside a frame, with a notch under the frame, all following the name. */
const FOLLOWING: Recipe = {
  title: 'A frame and a mark that follow a box that grows',
  text: [
    `${code('"100% - 6"')} is not a share (see Placing things), so a frame a few pixels outside a plate that fits its text is made of two groups that hug, one inside the other, each with a rectangle of ${code('"100%"')} behind what it holds: the outer group’s padding, 3, is the frame’s width.`,
    `A share places a child of a group that hugs at the fitted box, so ${code('y: "100%"')} is its bottom edge, wherever what it holds puts that. Put the share on a group and the offset on what is inside it: the notch is 12 pixels in from the left, at the bottom edge, and stays there when the name gets longer. The name’s ${code('maxWidth')} keeps the frame inside the box.`,
  ],
  type: 'playerInfo',
  box: { width: 240, height: 64 },
  parts: {
    root: [
      {
        type: 'group',
        id: 'frame',
        x: 20,
        y: 14,
        hug: true,
        padding: [3, 3, 3, 3],
        children: [
          {
            type: 'rect',
            id: 'frame-edge',
            x: 0,
            y: 0,
            width: '100%',
            height: '100%',
            fill: 'theme.accent',
          },
          {
            type: 'group',
            id: 'frame-plate',
            x: 0,
            y: 0,
            hug: true,
            padding: [6, 10, 6, 10],
            children: [
              {
                type: 'rect',
                id: 'frame-fill',
                x: 0,
                y: 0,
                width: '100%',
                height: '100%',
                fill: 'theme.surfaceSolid',
              },
              {
                type: 'text',
                id: 'frame-name',
                text: '{player.name}',
                x: 0,
                y: 0,
                valign: 'top',
                size: 20,
                maxWidth: 200,
                colour: 'theme.text',
              },
            ],
          },
          {
            type: 'group',
            id: 'frame-mark',
            x: 0,
            y: '100%',
            children: [
              {
                type: 'polygon',
                id: 'frame-notch',
                x: 12,
                y: 0,
                points: [
                  [0, 0],
                  [16, 0],
                  [8, 8],
                ],
                fill: 'theme.accent',
              },
            ],
          },
        ],
      },
    ],
  },
};

/** The recipes of the page, in its order. */
export const RECIPES: readonly Recipe[] = [
  NUMBER_AND_UNIT,
  CUT_CORNERS,
  DIAMOND,
  WIDE_VALUE,
  FOLLOWING,
];

/** The section on how nodes are placed, and the things the check cannot see. */
export function placingLines(): string[] {
  return [
    '## Placing things',
    '',
    `- **Shares.** ${code('"50%"')} written alone as a node’s ${code('x')}, ${code('y')}, ${code('width')} or ${code('height')}, or as one of these in a step of its ${code('keyframes')}, is a share of the parent’s box (in ${code('origin')}, of the node’s own box). Inside an expression ${code('%')} is only a unit (${code('50%')} is 0.5), so ${code('"100% - 8"')} is 1 − 8 = −7 pixels (as a height it draws nothing) and ${code('"100% + 8"')} is 9 pixels. To be a few pixels from a share, put the share on a group and the offset on a child of it (see Recipes). ${code('box.width')} and ${code('box.height')} are the style’s box, not the parent’s.`,
    `- **Rows and columns.** In a group with ${code('layout')}, the layout sets each child’s ${code('x')} (its ${code('y')} in a column): an ${code('x')} written on a child does nothing, and its ${code('y')} stays as written. The one exception is a group with ${code('hug')}, ${code('centerX')} or ${code('centerY')}: a child of it whose ${code('x')}, ${code('y')}, ${code('width')} or ${code('height')} is a share takes no slot, and is placed by its own ${code('x')} and ${code('y')} in the group’s box. A text takes as much room as it draws; any other child takes its ${code('width')} (${code('height')} in a column), so a group in a row needs a ${code('width')} or ${code('hug')}, and a polygon a ${code('width')}, or they take no room and the next child is drawn over them. ${code('gap')} may be below 0.`,
    `- **Groups that hug.** A group with ${code('hug')} keeps its children where they are written, measured from its own ${code('x')} and ${code('y')}, and grows its box round them: the box starts ${code('padding')} left of where the children reach furthest left and above where they reach highest, so the padding moves the box’s corner out, it does not move the children in. A child with a share in any of its ${code('x')}, ${code('y')}, ${code('width')} or ${code('height')} is placed in that box, padding included: its 0 is the box’s left (top) edge and ${code('"100%"')} its right (bottom) edge, and every number of that child counts from there too. Any other child stays where it is written, so where the children start at ${code('x: 0')} and the left padding is 40, a child at ${code('x: 0')} stands 40 pixels right of a child at ${code('x: 0')} with a ${code('height')} of ${code('"100%"')}. To put a mark on a corner of the content rather than of the padded box, give it numbers, not shares. The box fits where the children are written, not where ${code('translate')}, ${code('scale')} and ${code('rotate')} draw them: a line hanging from the bottom edge of the content and moved up into it with ${code('translate')} still makes the box taller by its length.`,
    `- **Polygons.** The points are pixels from the polygon’s ${code('x')} and ${code('y')}; a share there is a plain number (${code('"100%"')} is 1). Points below 0 are drawn where they are written, left of or above the polygon’s ${code('x')} and ${code('y')}: in a row that is outside the slot the polygon’s ${code('width')} gives it, over the child before it. So keep the points at 0 or more and move the shape with ${code('x')}, ${code('y')} or ${code('translate')}. Its ${code('stroke')} is centred on the line, so half of it is outside the points, and more at a sharp corner: the default ${code('join')}, ${code('"miter"')}, runs the line out to a point, half its width divided by sin(a / 2) past a corner of angle a (1.4 times half the width at a right angle, twice at 60 degrees). To keep a line of 2 pixels inside a box, give it ${code('join: "round"')} or ${code('"bevel"')} and keep the points 1 pixel in from the box’s edges, or keep a mitred line’s points further in. A shape such as a diamond is written out as its points every time (${code('[[5, 0], [10, 5], [5, 10], [0, 5]]')}).`,
    `- **Lines through a list.** A polygon with ${code('each')} draws a point for each item; ${code('stepped')} (format version 3) draws it as steps. In ${code('before')} and ${code('after')}, ${code('first')} and ${code('last')} are the line’s first and last points in pixels, and ${code('item')} is the item of the repeat round the polygon, if there is one. A list can be built only in a variable or in ${code('each')}, so to take the ${code('length()')} of a ${code('slice()')}, put the slice in a variable.`,
    `- **Strokes.** A rectangle’s, an ellipse’s and a picture’s ${code('stroke')} is ${code('{ width, colour, align }')}, ${code('align')} saying where it sits on the edge; a polygon’s is ${code('{ width, colour, cap, join }')}, centred on the line; a text plate’s is ${code('plate.stroke')}, ${code('{ width, colour }')}, inside the plate.`,
    `- **Clipping.** A group with ${code('clip')} cuts everything outside its box, also a copy of a plate drawn a few pixels off it (a shadow, a second colour printed out of register): make the clipping box large enough for the copy.`,
    `- **Ids.** A node’s ${code('id')} is unique in the whole style, not only among its neighbours: name a part after what it belongs to (${code('name-shadow')}, ${code('rank-shadow')}). An id is a lower-case letter, then up to 31 lower-case letters, digits and dashes.`,
    `- **Variables** are expressions written as texts: ${code('"graphHeight": "118"')}, not ${code('"graphHeight": 118')}. A text’s ${code('weight')} is 100 to 900.`,
    `- **Text on a picture.** ${code('theme.text')} is the colour of text on the theme’s plates. A text drawn straight on a picture (a background, a cover) may need another colour, above all with a light theme: give those texts a colour option or a variable of their own (${code('"ink": "#ffffff"')} in ${code('vars')}, read as ${code('var(--ink)')}), so that one change reaches all of them.`,
    `- **Widths worked out from a font.** A style made from a built-in one may hold estimates of its fonts written as plain numbers, such as ${code('length(beatmap.creator.text) * 16.12')} for the width of a name. They belong to the fonts and sizes of the look it came from and do not follow a change of font: when you change the fonts, look for such numbers and measure them again in the previews.`,
    '',
  ];
}

/** The steps that give a look folder a `mods` element. */
function modsSteps(): string[] {
  const box = LAYOUT_BOXES.mods;
  return [
    '### Add the mods element to a look folder',
    '',
    `A folder made from a built-in look has no ${code('mods')} element, because none of the built-in looks places one. To draw one:`,
    '',
    `1. Make a folder of the look’s mods style beside this one: ${code('osu-replay-director --style-new <spare folder> --from builtin:mods.arc')} (any look’s name in place of ${code('arc')}).`,
    `2. Copy its ${code('style.json')} to ${code('styles/mods/style.json')} in this folder (and, if you like, change its ${code('$schema')} to ${code('../../schema/style.schema.json')}).`,
    `3. Give it a place in ${code(LAYOUT_FILE_NAME)}, under ${code('elements')}: ${code(`"mods": { "box": { "x": ${box.x}, "y": ${box.y}, "width": ${box.width}, "height": ${box.height} } }`)}.`,
    `4. Check the folder; ${code('--only mods')} draws it.`,
    '',
  ];
}

/** The section of recipes; `json` writes a recipe’s part as the page shows it. */
export function recipeLines(kind: 'style' | 'look', json: (recipe: Recipe) => string): string[] {
  const lines = [
    '## Recipes',
    '',
    `Each recipe is a part of a style, checked when this page was made: put its ${code('root')} nodes (and its ${code('vars')}) into a style of its type and change what you need. The sizes are those of the example.`,
    '',
  ];
  for (const recipe of RECIPES) {
    lines.push(
      `### ${recipe.title}`,
      '',
      ...recipe.text.flatMap((paragraph) => [paragraph, '']),
      `In a style of type ${code(recipe.type)} with a ${code('box')} of ${recipe.box.width} × ${recipe.box.height}:`,
      '',
      '```json',
      json(recipe),
      '```',
      '',
    );
  }
  if (kind === 'look') lines.push(...modsSteps());
  return lines;
}
