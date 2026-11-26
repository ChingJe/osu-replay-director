/**
 * What the built-in thumbnail styles are made of: the fonts, the colours of the status and mod
 * badges, the beatmap's picture under everything, the player's avatar, the status badge, the
 * mod badges and texts that shrink to fit their width. Each style places them where its own
 * design wants them. A thumbnail reads only what a thumbnail may read (the tokens, the status
 * and the two pictures), so none of this follows the video's theme: the fonts are the ones the
 * application ships and the only colour that follows the theme is the accent.
 */

import type { StyleNode } from '../../types.ts';
import { PLACEHOLDER_TONES } from '../shared.ts';

export const CONDENSED = 'saira-semi-condensed';
export const ROUNDED = 'nunito';
/** The colours of the status badge by the kind of fact it says: its two ends, then its text. */
const STATUS: readonly (readonly [string, string, string, string])[] = [
  ['first', '#ffd76a', '#ffad33', '#3a2400'],
  ['topPlay', 'var(--accent)', 'var(--accent)', '#08131d'],
  ['fc', '#6be39a', '#3fbf74', '#062413'],
  ['miss', '#ff6b7a', '#e0485a', '#ffffff'],
];
/** The mod badges' colours by kind of mod. */
const MOD_COLOURS: readonly (readonly [readonly string[], string])[] = [
  [['HD'], '#ffd36e'],
  [['FL'], '#b9c0cc'],
  [['HR'], '#ff8a7a'],
  [['DT', 'NC'], '#c79bff'],
  [['EZ', 'NF', 'HT'], '#8fe3a5'],
  [['SO', 'RX', 'AP'], '#8ccfff'],
];
const OTHER_MOD = '#9aa1b1';
const NO_MOD = '#5b6374';
export const SHADOW = { y: 4, blur: 14, colour: 'alpha(#000000, 0.6)' } as const;
/** The distance from one line of a text to the next, in sizes of the text. */
const LINE_PITCH = 1.12;
/**
 * How far below the top of its box, in sizes of the text, a line of text that hangs from its top
 * starts in the renderer, compared with the Canvas 2D `top` baseline the thumbnails were drawn
 * with: the boxes are moved up by it so that the letters stay where they were drawn.
 * `ROUNDED_LINE_TOP` is the same for the rounded face.
 */
export const LINE_TOP = 0.155;
export const ROUNDED_LINE_TOP = 0.217;

export function text(spec: Record<string, unknown>): StyleNode {
  return { type: 'text', ...spec };
}

/** A token of a joined line: its name, and what is written before and after its text. */
export interface LinePart {
  readonly token: string;
  readonly before?: string;
  readonly after?: string;
}

/**
 * The text of a line made of tokens joined by `separator`, as a text template: a token the data
 * lacks leaves out its text and the separator next to it, so that no separator stands alone at an
 * end or twice in a row.
 */
export function joinedLine(parts: readonly LinePart[], separator: string): string {
  const has = (part: LinePart): string => `token.${part.token} != null`;
  const pieces = parts.map((part, index) => {
    const own = `(${has(part)} ? '${part.before ?? ''}' + token.${part.token} + '${part.after ?? ''}' : '')`;
    if (index === 0) return own;
    const earlier = parts.slice(0, index).map(has).join(' or ');
    return `(${has(part)} and (${earlier}) ? '${separator}' : '') + ${own}`;
  });
  return `{${pieces.join(' + ')}}`;
}

/**
 * A text that is made smaller, down to 35 % of its size, to fit `width`, and that breaks into
 * lines at `width` when even that is too wide.
 */
export function fitted(width: number): Record<string, unknown> {
  return {
    width,
    wrap: true,
    lineHeight: LINE_PITCH,
    maxWidth: width,
    shrink: 'both',
    minShrink: 0.35,
  };
}

/** `n` to a tenth, and to a hundredth: the sizes a badge takes from its height. */
const tenth = (n: number): number => Math.round(n * 10) / 10;
const hundredth = (n: number): number => Math.round(n * 100) / 100;

/** The top of a box of text in the face's own measure: where the renderer puts its first line. */
export function topOf(top: number, size: number, face: 'condensed' | 'rounded' = 'condensed') {
  return top - (face === 'rounded' ? ROUNDED_LINE_TOP : LINE_TOP) * size;
}

/**
 * The picture under everything: the beatmap's (or `src`), dimmed by `dim` (an expression, 0 to
 * 1), blurred by `blur` px and drawn `scale` times as large (a blurred picture's edge fades to
 * nothing, so the picture is made larger to put the edge outside the frame), with a vignette.
 */
export function background(spec: {
  src: string;
  dim: string;
  blur: string;
  scale: string;
}): StyleNode {
  return {
    type: 'group',
    id: 'background',
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
    clip: true,
    children: [
      {
        type: 'rect',
        id: 'fallback',
        width: 1280,
        height: 720,
        fill: 'linear-gradient(180deg, #1d2333, #0b0e16)',
      },
      {
        type: 'image',
        id: 'picture',
        src: spec.src,
        fit: 'cover',
        x: `box.width / 2 - box.width * ${spec.scale} / 2`,
        y: `box.height / 2 - box.height * ${spec.scale} / 2`,
        width: `box.width * ${spec.scale}`,
        height: `box.height * ${spec.scale}`,
        blur: spec.blur,
      },
      {
        type: 'rect',
        id: 'dim',
        width: 1280,
        height: 720,
        fill: `alpha(#000000, ${spec.dim})`,
      },
      {
        type: 'rect',
        id: 'vignette',
        width: 1280,
        height: 720,
        fill: 'radial-gradient(circle, #00000000 34.3%, #0000008c 113.3%)',
      },
    ],
  };
}

/**
 * The player's picture in a frame (`radius` px at the corners; half the size is a circle) with a
 * ring `ring` px wide in the accent, or a disc with the name's initial in a tone of the name.
 */
export function avatar(spec: {
  visible: string;
  x: number | string;
  y: number | string;
  size: number;
  radius: number;
  ring: number;
  /** The ring's colour (the accent when left out) and where its line falls (centred when left out). */
  ringColour?: string;
  ringAlign?: 'center' | 'inside';
}): StyleNode {
  const { size, radius } = spec;
  const standIn = 'player.avatar == null';
  const tone = `pick(mod(hash(token.player ?? ''), ${PLACEHOLDER_TONES.length}), ${PLACEHOLDER_TONES.join(', ')})`;
  const round = radius >= size / 2;
  return {
    type: 'group',
    id: 'avatar',
    visible: spec.visible,
    x: spec.x,
    y: spec.y,
    width: size,
    height: size,
    children: [
      {
        type: round ? 'ellipse' : 'rect',
        id: 'avatar-disc',
        visible: standIn,
        width: size,
        height: size,
        ...(round ? {} : { radius }),
        fill: tone,
      },
      text({
        id: 'avatar-initial',
        visible: standIn,
        text: "{initials(token.player ?? '?', 2)}",
        x: 0,
        y: 0,
        width: size,
        height: size,
        align: 'center',
        valign: 'middle',
        font: ROUNDED,
        size: Math.floor(size * 0.34),
        weight: 800,
        colour: '#ffffff',
      }),
      {
        type: 'image',
        id: 'avatar-picture',
        src: 'player.avatar',
        fit: 'cover',
        width: size,
        height: size,
        radius,
      },
      ...(spec.ring > 0
        ? [
            {
              type: round ? 'ellipse' : 'rect',
              id: 'avatar-ring',
              width: size,
              height: size,
              ...(round ? {} : { radius }),
              stroke: {
                width: spec.ring,
                colour: spec.ringColour ?? 'var(--accent)',
                align: spec.ringAlign ?? 'center',
              },
            } as StyleNode,
          ]
        : []),
    ],
  };
}

/**
 * A pill as wide as its text, at a corner: a row puts it at its start (or middle), wherever the
 * pill's text puts its own origin (a group that hugs its children is placed by what they cover).
 */
function inRow(spec: {
  id: string;
  visible: string;
  x: number | string;
  y: number | string;
  width: number;
  height: number;
  align: 'start' | 'center';
  child: StyleNode;
}): StyleNode {
  return {
    type: 'group',
    id: spec.id,
    visible: spec.visible,
    x: spec.x,
    y: spec.y,
    width: spec.width,
    height: spec.height,
    layout: { direction: 'row', gap: 0, align: spec.align },
    children: [spec.child],
  };
}

/** The status badge: a rounded plate in the colours of the kind of fact, glowing in its colour. */
export function statusBadge(spec: {
  visible: string;
  x: number | string;
  y: number | string;
  h: number;
}): StyleNode {
  const { h } = spec;
  const by = (index: 1 | 2 | 3): string =>
    `match(status.topKind, ${STATUS.map((row) => `'${row[0]}', ${row[index]}`).join(', ')}, ${STATUS[3]![index]})`;
  const pill: StyleNode = {
    type: 'group',
    id: 'badge-pill',
    hug: true,
    padding: [0, hundredth(h * 0.45), 0, hundredth(h * 0.45)],
    centerX: true,
    children: [
      {
        type: 'rect',
        id: 'badge-plate',
        width: '100%',
        height: h,
        radius: 10,
        fill: `linear-gradient(135deg, ${by(1)}, ${by(2)})`,
        shadow: { blur: 16, colour: by(1) },
      },
      // Holds the height of the pill, which the text alone would not.
      { type: 'rect', id: 'badge-rule', x: 0, y: 0, width: 0, height: h },
      text({
        id: 'badge-text',
        text: '{status.top}',
        x: 0,
        y: tenth(h * 0.465),
        align: 'center',
        valign: 'middle',
        font: CONDENSED,
        size: tenth(h * 0.52),
        weight: 900,
        letterSpacing: hundredth(h * 0.02),
        colour: by(3),
      }),
    ],
  };
  return inRow({
    id: 'badge',
    visible: spec.visible,
    x: spec.x,
    y: spec.y,
    width: 600,
    height: h,
    align: 'start',
    child: pill,
  });
}

/**
 * The mod badges, `h` high, in a box `width` wide at `x`, `y`: filled in the colour of their kind
 * where `filled` (an expression) is true, outlined in it otherwise; `NM` when there is no mod.
 * `visible` says whether they are shown at all.
 */
export function modBadges(spec: {
  visible: string;
  filled: string;
  x: number | string;
  y: number | string;
  width: number;
  h: number;
  align: 'start' | 'center';
}): StyleNode[] {
  const { h } = spec;
  const pairs = MOD_COLOURS.flatMap(([acronyms, colour]) =>
    acronyms.map((acronym) => `'${acronym}', ${colour}`),
  );
  const colour = `match(item.acronym, 'NM', ${NO_MOD}, ${pairs.join(', ')}, ${OTHER_MOD})`;
  const badgeOf = (id: string, acronym: string, own: string): StyleNode => ({
    type: 'group',
    id,
    hug: true,
    padding: [0, hundredth(h * 0.35), 0, hundredth(h * 0.35)],
    minWidth: hundredth(h * 0.7),
    centerX: true,
    children: [
      {
        type: 'rect',
        id: `${id}-plate`,
        width: '100%',
        height: h,
        radius: tenth(h * 0.28),
        fill: `${spec.filled} ? ${own} : #0a0c128c`,
        stroke: { width: `${spec.filled} ? 0 : ${hundredth(h * 0.07)}`, colour: own },
      },
      { type: 'rect', id: `${id}-rule`, x: 0, y: 0, width: 0, height: h },
      text({
        id: `${id}-text`,
        text: acronym,
        x: 0,
        y: tenth(h * 0.465),
        align: 'center',
        valign: 'middle',
        font: CONDENSED,
        size: tenth(h * 0.5),
        weight: 800,
        colour: `${spec.filled} ? ${acronym === '{item.acronym}' ? '#10131a' : '#e8eaf0'} : ${own}`,
      }),
    ],
  });
  return [
    {
      type: 'repeat',
      id: 'mods',
      visible: spec.visible,
      each: 'play.modList',
      max: 15,
      x: spec.x,
      y: spec.y,
      width: spec.width,
      height: h,
      layout: { direction: 'row', gap: hundredth(h * 0.18), align: spec.align },
      item: badgeOf('mod', '{item.acronym}', colour),
    },
    inRow({
      id: 'nomods',
      visible: `${spec.visible} and token.mods == 'NM'`,
      x: spec.x,
      y: spec.y,
      width: spec.width,
      height: h,
      align: spec.align,
      child: badgeOf('nomod', 'NM', NO_MOD),
    }),
  ];
}
