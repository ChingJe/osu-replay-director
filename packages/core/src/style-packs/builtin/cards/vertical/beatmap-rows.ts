import type { StyleNode } from '../../../types.ts';
import { CHIPS_SLACK, modChips, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import {
  TEMPO_ROOM,
  cardCredits,
  cardRow,
  cardTitle,
  cardVersion,
  mapperRowTempo,
} from './beatmap-parts.ts';

type Box = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};
type Row<Spec> = Omit<Spec, 'room' | 'width' | 'align'>;

export function cardHeading(
  context: PartContext,
  box: Box,
  spec: {
    readonly title: Row<Parameters<typeof cardTitle>[1]>;
    readonly version: Row<Parameters<typeof cardVersion>[1]> & { readonly height: number };
    readonly credits: Row<Parameters<typeof cardCredits>[1]>;
    readonly tempo: Omit<Parameters<typeof mapperRowTempo>[1], 'x' | 'y' | 'room'>;
  },
): StyleNode {
  const { width } = box;
  const { height, ...version } = spec.version;
  return placed(
    'heading',
    box,
    [
      placed(
        'heading-rows',
        { x: 0, y: 0 },
        [
          placed('heading-title', { x: 0, y: 0 }, [cardTitle(context, { width, ...spec.title })], {
            extra: { hug: true },
          }),
          cardRow('heading-version', height, [cardVersion(context, { ...version, room: width })]),
          ...cardCredits(context, {
            ...spec.credits,
            room: width,
            end: mapperRowTempo(context, {
              ...spec.tempo,
              x: width,
              y: spec.credits.size,
              room: TEMPO_ROOM,
            }),
          }),
        ],
        { extra: { hug: true, layout: { direction: 'column', gap: 0 } } },
      ),
    ],
    { extra: { centerY: true } },
  );
}

export function cardFoot(
  context: PartContext,
  box: Box,
  spec: {
    readonly stars: StyleNode;
    readonly starsWidth: number;
    readonly gap: number;
    readonly mods: Pick<Parameters<typeof modChips>[1], 'size' | 'brackets'>;
  },
): StyleNode {
  const { width, height } = box;
  const { gap } = spec;
  const modsRoom = Math.floor((width - spec.starsWidth - gap) / CHIPS_SLACK);
  return placed(
    'foot',
    box,
    [
      spec.stars,
      placed(
        'mods',
        { x: 0, y: 0, width: modsRoom, height },
        modChips(context, {
          id: 'mod-chips',
          ...spec.mods,
          width: modsRoom,
          align: 'start',
          fitsWidth: true,
        }),
        { visible: 'var(--showMods)' },
      ),
    ],
    { extra: { layout: { direction: 'row', gap } } },
  );
}
