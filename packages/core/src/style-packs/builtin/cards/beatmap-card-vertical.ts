/** The beatmap card of a vertical video: one plate under the playfield, which stays in view. */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { ACCENT_PARAM, SECONDARY_TEXT, starPoints } from '../shared.ts';
import { cardPack } from './card-pack.ts';
import { ACCENT, inkOn, lengthOf, present } from './expr.ts';
import { cardText, modChips, placed, strut } from './parts/index.ts';
import type { PartContext } from './parts/index.ts';
import type { CardTokens } from './token-types.ts';

const PLATE = { x: 120, y: 1222, width: 840, height: 361 } as const;
/** The colour `theme.surface` has over black, opaque: the elements of the play stand behind the plate. */
const PLATE_FILL = 'mix(#000000, theme.surfaceSolid, theme.surfaceAlpha)';
const MARGIN = 32;
const ROOM = PLATE.width - 2 * MARGIN;
const RULE = 6;

const TITLE_SIZE = 92;
/** Leaves the rows under the title their height. */
const TITLE_HEIGHT = 162;
const TITLE_FLOOR = 0.6;
const VERSION_ROW = 56;
const CREDITS_ROW = 42;
/** The row of the stars, the mods and the tempo. */
const FOOT = { y: 284, height: 56, stars: 176, lean: 14, bpm: 190, gap: 18 } as const;

const CREDITS_SIZE = 34;
const MAPPED_BY = 236;
const MAPPER = `min(270, ${lengthOf('beatmap.creator.text')} * ${CREDITS_SIZE * 0.8})`;

function credits(context: PartContext): StyleNode {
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
      y: CREDITS_SIZE,
      valign: 'baseline',
      size: CREDITS_SIZE,
      weight: 700,
      colour: 'theme.muted',
      flat: true,
      ...fit,
    });
  const artist = present('beatmap.artist.text');
  const mapper = present('beatmap.creator.text');
  return placed('credits', { x: 0, y: 0, height: CREDITS_ROW }, [
    strut('credits-strut', 1, CREDITS_ROW),
    placed(
      'credits-line',
      { x: 0, y: 0, height: CREDITS_ROW },
      [
        text('artist', '{beatmap.artist.text}', artist, {
          cut: `${ROOM} - (${mapper} ? ${MAPPED_BY} + ${MAPPER} : 0)`,
        }),
        text('mapped-by', `{${artist} ? '· ' : ''}mapped by`, mapper, {
          evenFit: MAPPED_BY - 20,
        }),
        text('mapper', '{beatmap.creator.text}', mapper, { evenFit: MAPPER }),
      ],
      { extra: { layout: { direction: 'row', gap: 10 } } },
    ),
  ]);
}

/** The title and the two rows under it, centred in the height the row of the stars leaves. */
function heading(context: PartContext): StyleNode {
  return placed(
    'heading',
    { x: MARGIN, y: RULE, width: ROOM, height: FOOT.y - RULE },
    [
      placed(
        'heading-rows',
        { x: 0, y: 0 },
        [
          placed(
            'heading-title',
            { x: 0, y: 0 },
            [
              cardText(context, {
                id: 'title',
                visible: present('beatmap.title.text'),
                text: '{beatmap.title.text}',
                width: ROOM,
                size: TITLE_SIZE,
                weight: 800,
                colour: 'theme.text',
                font: 'display',
                flat: true,
                wrapped: { floor: TITLE_FLOOR, maxHeight: TITLE_HEIGHT },
              }),
            ],
            { extra: { hug: true } },
          ),
          placed('heading-version', { x: 0, y: 0, height: VERSION_ROW }, [
            strut('heading-version-strut', 1, VERSION_ROW),
            cardText(context, {
              id: 'version',
              visible: present('beatmap.version.text'),
              text: '[{beatmap.version.text}]',
              y: 46,
              valign: 'baseline',
              size: 48,
              weight: 800,
              colour: ACCENT,
              flat: true,
              cut: ROOM,
            }),
          ]),
          credits(context),
        ],
        { extra: { hug: true, layout: { direction: 'column', gap: 0 } } },
      ),
    ],
    { extra: { centerY: true } },
  );
}

function stars(context: PartContext): StyleNode {
  const ink = inkOn(ACCENT);
  const { stars: width, height, lean } = FOOT;
  return {
    type: 'group',
    id: 'stars',
    visible: 'beatmap.stars.text != null',
    width,
    height,
    children: [
      {
        type: 'polygon',
        id: 'stars-plate',
        points: [
          [lean, 0],
          [width, 0],
          [width - lean, height],
          [0, height],
        ],
        fill: ACCENT,
      },
      {
        type: 'polygon',
        id: 'stars-star',
        x: 40,
        y: 28,
        points: starPoints(17),
        fill: ink,
      },
      cardText(context, {
        id: 'stars-number',
        text: '{beatmap.stars.text}',
        x: 66,
        y: 43,
        valign: 'baseline',
        size: 42,
        weight: 800,
        colour: ink,
        font: 'numbers',
        flat: true,
        evenFit: 88,
      }),
    ],
  };
}

function foot(context: PartContext): StyleNode {
  const modsRoom = ROOM - FOOT.stars - FOOT.bpm - 2 * FOOT.gap;
  return placed('foot', { x: MARGIN, y: FOOT.y, width: ROOM, height: FOOT.height }, [
    placed(
      'foot-left',
      { x: 0, y: 0, height: FOOT.height },
      [
        stars(context),
        placed(
          'mods',
          { x: 0, y: 0, width: modsRoom, height: FOOT.height },
          modChips(context, {
            id: 'mod-chips',
            size: 40,
            width: modsRoom,
            align: 'start',
            fitsWidth: true,
          }),
          { visible: 'var(--showMods)' },
        ),
      ],
      { extra: { layout: { direction: 'row', gap: FOOT.gap } } },
    ),
    cardText(context, {
      id: 'bpm',
      text: '{beatmap.bpm.text} bpm',
      x: ROOM,
      y: 42,
      align: 'right',
      valign: 'baseline',
      size: 38,
      weight: 700,
      colour: SECONDARY_TEXT,
      font: 'numbers',
      flat: true,
      evenFit: FOOT.bpm,
    }),
  ]);
}

export function verticalBeatmapCard(tokens: CardTokens): StylePackManifest {
  return cardPack({
    tokens,
    type: 'beatmapCard',
    kind: 'beatmapCard',
    vertical: true,
    description:
      'The song, its difficulty, its artist and mapper, the stars, the mods and the tempo on one plate under the playfield.',
    params: [
      ACCENT_PARAM,
      {
        key: 'showMods',
        kind: 'boolean',
        label: 'Show mods',
        default: true,
        help: 'The mods of the play beside the star rating. NM when it has none.',
      },
    ],
    natural: 4500,
    centred: false,
    nodes: (context) => [
      placed(
        'plate',
        PLATE,
        [
          {
            type: 'rect',
            id: 'plate-fill',
            width: PLATE.width,
            height: PLATE.height,
            fill: PLATE_FILL,
          },
          {
            type: 'rect',
            id: 'plate-rule',
            ...context.motions.wipe(PLATE.width, { delay: 0, duration: 600 }),
            height: RULE,
            fill: ACCENT,
          },
          heading(context),
          foot(context),
        ],
        { motion: context.motions.from(-46, 0, { delay: 0, duration: 350 }) },
      ),
    ],
  });
}
