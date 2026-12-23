import type { StyleNode } from '../../../types.ts';
import { modChips, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { cardCredits, cardRow, cardTempo, cardTitle, cardVersion } from './beatmap-parts.ts';

type Box = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};
type Row<Spec> = Omit<Spec, 'room' | 'width' | 'align'>;

/** The title, the difficulty and the credits one under the other, centred down the box. */
export function cardHeading(
  context: PartContext,
  box: Box,
  spec: {
    readonly title: Row<Parameters<typeof cardTitle>[1]>;
    readonly version: Row<Parameters<typeof cardVersion>[1]> & { readonly height: number };
    readonly credits: Row<Parameters<typeof cardCredits>[1]>;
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
          cardCredits(context, { ...spec.credits, room: width }),
        ],
        { extra: { hug: true, layout: { direction: 'column', gap: 0 } } },
      ),
    ],
    { extra: { centerY: true } },
  );
}

/** The star rating and the mods at the left of a row, the tempo at its right. */
export function cardFoot(
  context: PartContext,
  box: Box,
  spec: {
    readonly stars: StyleNode;
    readonly starsWidth: number;
    readonly gap: number;
    readonly mods: Pick<Parameters<typeof modChips>[1], 'size' | 'brackets'>;
    readonly tempo: Omit<Parameters<typeof cardTempo>[1], 'x' | 'align'>;
  },
): StyleNode {
  const { width, height } = box;
  const { gap, tempo } = spec;
  const modsRoom = width - spec.starsWidth - tempo.room - 2 * gap;
  return placed('foot', box, [
    placed(
      'foot-left',
      { x: 0, y: 0, height },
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
    ),
    cardTempo(context, { x: width, align: 'right', ...tempo }),
  ]);
}
