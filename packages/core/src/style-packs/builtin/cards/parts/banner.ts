/**
 * The banner at the top of a card: a picture under a tint of the surface colour, with a rule in
 * the accent colour along its foot. It is a clipped group that grows from the left (`wipe`), so
 * the picture, the tint and the rule are all uncovered together.
 */

import { ACCENT, cornerRadius, num } from '../expr.ts';
import type { Timing } from '../motion.ts';
import type { StyleNode } from '../../../types.ts';
import { brackets, cornerBrackets } from '../../bracket-draw.ts';
import { inkRect } from '../../paper-draw.ts';
import { unhandled } from './common.ts';
import type { PartContext } from './common.ts';

export interface BannerSpec {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  /**
   * The height in px, or `fill`: as high as the box the banner is a backdrop of (a group that
   * hugs its content), whatever that grows to. A banner that fills is placed at the box's
   * origin and is not counted in the box's content.
   */
  readonly height: number | 'fill';
  /** An expression that gives the picture (an image value); no value leaves the base colour. */
  readonly image: string;
  readonly wipe: Timing;
  /** Laid over the look's tint. */
  readonly shade?: string;
  /** A frame round the picture stands as far from it over it as under it. */
  readonly even?: true;
}

/** How the frame of paper round a banner comes in, as the sheet under the banner of two plays does. */
const FRAME_FADE: Timing = { delay: 0, duration: 320 };

/** A triangle in the colour of the background, laid over a corner of a plate to cut it. */
function cornerCut(
  context: PartContext,
  spec: {
    readonly id: string;
    readonly x: number | string;
    readonly y: number | string;
    readonly size: number;
    readonly corner: 'top-left' | 'bottom-right';
  },
): StyleNode {
  const { size } = spec;
  const points =
    spec.corner === 'top-left'
      ? [
          [0, 0],
          [size, 0],
          [0, size],
        ]
      : [
          [num(-size), 0],
          [0, 0],
          [0, num(-size)],
        ];
  return {
    type: 'polygon',
    id: spec.id,
    x: spec.x,
    y: spec.y,
    points,
    fill: context.tokens.background.colour,
  };
}

/** The banner of `spec`. */
export function banner(context: PartContext, spec: BannerSpec): StyleNode {
  const { tokens, motions } = context;
  const { id, width } = spec;
  const fill = spec.height === 'fill';
  // A banner that fills is as high as its box: a share of it.
  const height: number | string = fill ? '100%' : (spec.height as number);
  const style = tokens.banner;
  const radius = cornerRadius(tokens);
  const upper = style.kind === 'plate' ? [radius, radius, 0, 0] : 0;
  const picture: StyleNode[] = [
    { type: 'rect', id: `${id}-base`, width, height, radius: upper, fill: 'theme.surfaceSolid' },
    {
      type: 'image',
      id: `${id}-image`,
      src: spec.image,
      fit: 'cover',
      width,
      height,
      radius: upper,
    },
    {
      type: 'rect',
      id: `${id}-tint`,
      width,
      height,
      radius: upper,
      fill: style.tint,
    },
    ...(spec.shade === undefined
      ? []
      : [
          {
            type: 'rect',
            id: `${id}-shade`,
            width,
            height,
            radius: upper,
            fill: spec.shade,
          } satisfies StyleNode,
        ]),
  ];
  // What holds the banner and what is drawn over it: a group as large as the box a banner that
  // fills is a backdrop of, else a group with no box of its own.
  const around = (children: StyleNode[]): StyleNode => ({
    type: 'group',
    id: fill ? `${id}-fill` : `${id}-cut`,
    x: 0,
    y: 0,
    width: fill ? '100%' : 0,
    height: fill ? '100%' : 0,
    children,
  });
  switch (style.kind) {
    case 'plate':
    case 'cut': {
      const rule: StyleNode[] =
        style.rule > 0
          ? [
              {
                type: 'rect',
                id: `${id}-rule`,
                // At the foot: the whole height down, less the rule's own.
                ...(fill
                  ? { y: '100%', translate: [0, -style.rule] }
                  : { y: num((height as number) - style.rule) }),
                width,
                height: style.rule,
                fill: ACCENT,
              },
            ]
          : [];
      const node: StyleNode = {
        type: 'group',
        id,
        x: spec.x,
        y: spec.y,
        height,
        clip: true,
        ...motions.wipe(width, spec.wipe),
        children: [...picture, ...rule],
      };
      if (style.kind === 'plate') return fill ? around([node]) : node;
      // The corner is cut in the wiped group, so it comes in with the picture.
      const corner = cornerCut(context, {
        id: `${id}-corner`,
        x: 0,
        y: 0,
        size: style.cut,
        corner: 'top-left',
      });
      return around([{ ...node, children: [...picture, ...rule, corner] }]);
    }
    case 'frame': {
      const { reach, arm, stroke } = style.frame;
      if (fill) {
        // The picture alone, with the brackets at the corners of the box it backs.
        return around([
          {
            type: 'group',
            id,
            x: 0,
            y: 0,
            height,
            clip: true,
            ...motions.wipe(width, spec.wipe),
            children: picture,
          },
          ...cornerBrackets(`${id}-frame`, { arm, stroke }).map((bracket) => ({
            ...bracket,
            opacity: motions.progress(spec.wipe),
          })),
        ]);
      }
      // The group reaches above the picture, as the line style's does, and the brackets stand
      // round the group's whole box, fading in as the picture is wiped in.
      const above = spec.even === true ? 0 : 20;
      const top = Number(spec.y) - above;
      const high = (height as number) + above;
      return {
        type: 'group',
        id: `${id}-framed`,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        children: [
          {
            type: 'group',
            id,
            x: spec.x,
            y: num(top),
            height: high,
            clip: true,
            ...motions.wipe(width, spec.wipe),
            children: [
              {
                type: 'group',
                id: `${id}-at`,
                x: 0,
                y: above,
                width: 0,
                height: 0,
                children: picture,
              },
            ],
          },
          {
            ...brackets(`${id}-frame`, {
              x: spec.x - reach,
              y: top - reach,
              width: width + 2 * reach,
              height: high + 2 * reach,
              arm,
              stroke,
            }),
            opacity: motions.progress(spec.wipe),
          },
        ],
      };
    }
    case 'lines': {
      if (fill) {
        // The line over the picture is outside it, so it is not clipped; it is wiped in with it.
        return around([
          {
            type: 'group',
            id,
            x: 0,
            y: 0,
            height,
            clip: true,
            ...motions.wipe(width, spec.wipe),
            children: picture,
          },
          {
            type: 'rect',
            id: `${id}-rule`,
            y: -14,
            height: 1,
            fill: 'theme.text',
            ...motions.wipe(width, spec.wipe),
          },
        ]);
      }
      // The picture between a line over it and the panel's line under it; the group reaches above
      // the picture so that the line over it is not clipped.
      const above = 20;
      return {
        type: 'group',
        id,
        x: spec.x,
        y: num(Number(spec.y) - above),
        height: (height as number) + above,
        clip: true,
        ...motions.wipe(width, spec.wipe),
        children: [
          {
            type: 'group',
            id: `${id}-at`,
            x: 0,
            y: above,
            width: 0,
            height: 0,
            children: [
              ...picture,
              { type: 'rect', id: `${id}-rule`, y: -14, width, height: 1, fill: 'theme.text' },
            ],
          },
        ],
      };
    }
    default:
      return unhandled('banner', style);
  }
}

/**
 * The frame of paper round the banner of the player card at `place`: the paper reaching past the
 * banner all round and the second ink beside it. A group named `id` with no box of its own, drawn
 * before the banner.
 */
export function playerBannerFrame(
  context: PartContext,
  id: string,
  place: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
): StyleNode | null {
  const { paper } = context.tokens;
  if (paper.kind === 'none') return null;
  const { reach, ink } = paper.player.frame;
  const wide = place.width + 2 * reach;
  const high = place.height + 2 * reach;
  return {
    type: 'group',
    id,
    opacity: context.motions.progress(FRAME_FADE),
    children: [
      inkRect(
        `${id}-ink`,
        { x: place.x - reach, y: place.y - reach, width: wide, height: high },
        paper.secondInk,
        [ink.x + reach, ink.y + reach],
      ),
      {
        type: 'rect',
        id: `${id}-paper`,
        x: place.x - reach,
        y: place.y - reach,
        width: wide,
        height: high,
        fill: 'theme.surfaceSolid',
      },
    ],
  };
}

/**
 * The frame of paper round the banner of the beatmap card, as high as the banner box it is drawn
 * in and `reach` px past it all round: each rectangle is drawn in two pieces, one as high as the
 * box and a tail under it (the box grows with the title, and the rectangles with it).
 */
export function beatmapBannerFrame(context: PartContext, width: number): StyleNode | null {
  const { paper } = context.tokens;
  if (paper.kind === 'none') return null;
  const { reach, ink } = paper.beatmap.frame;
  const wide = width + 2 * reach;
  const piece = (id: string, at: number, fill: string): StyleNode[] => [
    { type: 'rect', id, x: at, y: at, width: wide, height: '100%', fill },
    {
      type: 'group',
      id: `${id}-tail`,
      x: 0,
      y: '100%',
      width: 0,
      height: 0,
      children: [
        { type: 'rect', id: `${id}-tail-rect`, x: at, y: at, width: wide, height: 2 * reach, fill },
      ],
    },
  ];
  return {
    type: 'group',
    id: 'banner-frame',
    x: 0,
    y: 0,
    width: '100%',
    height: '100%',
    opacity: context.motions.progress(FRAME_FADE),
    children: [
      ...piece('banner-frame-ink', ink.x, paper.secondInk),
      ...piece('banner-frame-paper', -reach, 'theme.surfaceSolid'),
    ],
  };
}
