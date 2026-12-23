import type { StyleNode } from '../../../types.ts';
import { starPoints } from '../../shared.ts';
import { lengthOf, present } from '../expr.ts';
import { cardText, placed, strut } from '../parts/index.ts';
import type { CardTextSpec, PartContext } from '../parts/index.ts';

/** The colour `theme.surface` has over black, opaque: the elements of the play stand behind the card. */
export const OPAQUE_SURFACE = 'mix(#000000, theme.surfaceSolid, theme.surfaceAlpha)';

/** The title, which wraps to a second line before it is drawn smaller than `floor`. */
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
  at: Pick<CardTextSpec, 'x' | 'y' | 'align' | 'size' | 'weight' | 'colour' | 'font'> & {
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
  });
}

/**
 * "Artist · mapped by mapper" in `room` px: a long artist is cut, the mapper is drawn smaller.
 * `mappedBy` is the room of the words between the two with the gaps.
 */
export function cardCredits(
  context: PartContext,
  at: {
    readonly height: number;
    readonly size: number;
    readonly room: number;
    readonly mappedBy: number;
    readonly mapper: number;
    readonly weight?: number;
    readonly colour?: string;
  },
): StyleNode {
  const { height, size, room, mappedBy } = at;
  const mapperRoom = `min(${at.mapper}, ${lengthOf('beatmap.creator.text')} * ${size * 0.8})`;
  const text = (
    id: string,
    template: string,
    visible: string,
    fit: { cut?: string; evenFit?: string | number },
  ) =>
    cardText(context, {
      id,
      visible,
      text: template,
      y: size,
      valign: 'baseline',
      size,
      weight: at.weight ?? 700,
      colour: at.colour ?? 'theme.muted',
      flat: true,
      ...fit,
    });
  const artist = present('beatmap.artist.text');
  const mapper = present('beatmap.creator.text');
  return cardRow('credits', height, [
    placed(
      'credits-line',
      { x: 0, y: 0, height },
      [
        text('artist', '{beatmap.artist.text}', artist, {
          cut: `${room} - (${mapper} ? ${mappedBy} + ${mapperRoom} : 0)`,
        }),
        text('mapped-by', `{${artist} ? '· ' : ''}mapped by`, mapper, {
          evenFit: mappedBy - 20,
        }),
        text('mapper', '{beatmap.creator.text}', mapper, { evenFit: mapperRoom }),
      ],
      { extra: { layout: { direction: 'row', gap: 10 } } },
    ),
  ]);
}

/** The star and the star rating in `ink` on `plate`, `width` × `height` px. */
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
