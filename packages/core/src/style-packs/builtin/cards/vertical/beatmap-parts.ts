import type { StyleNode } from '../../../types.ts';
import { starPoints } from '../../shared.ts';
import { present } from '../expr.ts';
import { cardText, placed, strut } from '../parts/index.ts';
import type { CardTextSpec, PartContext } from '../parts/index.ts';
import { cutFloor } from './drawing.ts';

/** The colour `theme.surface` has over black, opaque: the elements of the play stand behind the card. */
export const OPAQUE_SURFACE = 'mix(#000000, theme.surfaceSolid, theme.surfaceAlpha)';

export function cardTitle(
  context: PartContext,
  at: {
    readonly width: number;
    readonly size: number;
    readonly maxHeight: number;
    readonly floor: number;
    readonly align?: 'center';
    readonly colour?: string;
    readonly shadow?: CardTextSpec['shadow'];
  },
): StyleNode {
  return cardText(context, {
    id: 'title',
    visible: present('beatmap.title.text'),
    text: '{beatmap.title.text}',
    width: at.width,
    ...(at.align === undefined ? {} : { align: at.align }),
    size: at.size,
    weight: 800,
    colour: at.colour ?? 'theme.text',
    font: 'display',
    ...(at.shadow === undefined ? { flat: true } : { shadow: at.shadow }),
    wrapped: { floor: at.floor, maxHeight: at.maxHeight },
  });
}

/** A text that keeps its row's height open also when there is nothing to write. */
export function cardRow(
  id: string,
  height: number,
  children: readonly StyleNode[],
  motion: Record<string, unknown> = {},
): StyleNode {
  return placed(id, { x: 0, y: 0, height }, [strut(`${id}-strut`, 1, height), ...children], {
    motion,
  });
}

export function cardVersion(
  context: PartContext,
  at: Pick<CardTextSpec, 'x' | 'y' | 'align' | 'weight' | 'colour' | 'font'> & {
    readonly size: number;
    readonly room: number | string;
  },
): StyleNode {
  const { room, ...text } = at;
  return cardText(context, {
    id: 'version',
    visible: present('beatmap.version.text'),
    text: '[{beatmap.version.text}]',
    ...text,
    valign: 'baseline',
    flat: true,
    cut: room,
    extra: cutFloor(text.size),
  });
}

/** The artist over the mapper, each on a row of `height` px: one long name leaves the other its room. */
export function cardCredits(
  context: PartContext,
  at: {
    readonly height: number;
    readonly size: number;
    readonly room: number;
    /** What stands at the right of the mapper's row, which is there without a mapper then. */
    readonly end?: { readonly room: number; readonly node: StyleNode };
    readonly weight?: number;
    readonly colour?: string;
  },
): StyleNode[] {
  const { height, size, room, end } = at;
  const text = (id: string, template: string, extra: Partial<CardTextSpec> = {}): StyleNode =>
    cardText(context, {
      id,
      text: template,
      y: size,
      valign: 'baseline',
      size,
      weight: at.weight ?? 700,
      colour: at.colour ?? 'theme.muted',
      flat: true,
      ...extra,
    });
  const mapper = present('beatmap.creator.text');
  return [
    {
      ...cardRow('artist-row', height, [
        text('artist', '{beatmap.artist.text}', { cut: room, extra: cutFloor(size) }),
      ]),
      visible: present('beatmap.artist.text'),
    },
    {
      ...cardRow('mapper-row', height, [
        {
          type: 'group',
          id: 'mapper-line',
          visible: mapper,
          height,
          hug: true,
          fitWidth: end === undefined ? room : room - end.room,
          origin: [0, size],
          layout: { direction: 'row', gap: 10 },
          children: [text('mapped-by', 'mapped by'), text('mapper', '{beatmap.creator.text}')],
        },
        ...(end === undefined ? [] : [end.node]),
      ]),
      ...(end === undefined ? { visible: mapper } : {}),
    },
  ];
}

/** Holds a range of tempos with three digits on both sides at 28 px in every look's font. */
export const TEMPO_ROOM = 190;

/**
 * The tempo at the right of the mapper's row, for the `end` of `cardCredits`: a row of the mods
 * has no room for it beside four mods with a speed.
 */
export function mapperRowTempo(
  context: PartContext,
  at: Omit<Parameters<typeof cardTempo>[1], 'align'>,
): { readonly room: number; readonly node: StyleNode } {
  return { room: at.room + 28, node: cardTempo(context, { ...at, align: 'right' }) };
}

export function cardStars(
  context: PartContext,
  spec: {
    readonly width: number;
    readonly height: number;
    readonly plate: readonly StyleNode[];
    readonly ink: string;
    readonly star: { readonly x: number; readonly y: number; readonly radius: number };
    readonly number: {
      readonly x: number;
      readonly y: number;
      readonly size: number;
      readonly room: number;
    };
  },
): StyleNode {
  const { width, height, ink, star, number } = spec;
  return {
    type: 'group',
    id: 'stars',
    visible: 'beatmap.stars.text != null',
    width,
    height,
    children: [
      ...spec.plate,
      {
        type: 'polygon',
        id: 'stars-star',
        x: star.x,
        y: star.y,
        points: starPoints(star.radius),
        fill: ink,
      },
      cardText(context, {
        id: 'stars-number',
        text: '{beatmap.stars.text}',
        x: number.x,
        y: number.y,
        valign: 'baseline',
        size: number.size,
        weight: 800,
        colour: ink,
        font: 'numbers',
        flat: true,
        evenFit: number.room,
      }),
    ],
  };
}

export function cardTempo(
  context: PartContext,
  at: Pick<CardTextSpec, 'x' | 'y' | 'align' | 'size' | 'weight' | 'colour'> & {
    readonly room: number;
  },
): StyleNode {
  const { room, ...text } = at;
  return cardText(context, {
    id: 'bpm',
    text: '{beatmap.bpm.text} bpm',
    ...text,
    valign: 'baseline',
    font: 'numbers',
    flat: true,
    evenFit: room,
  });
}
