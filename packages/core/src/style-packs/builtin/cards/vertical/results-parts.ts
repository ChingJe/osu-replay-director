import type { StyleNode } from '../../../types.ts';
import { SECONDARY_TEXT } from '../../shared.ts';
import { ACCENT, fitSize, lengthOf, present } from '../expr.ts';
import { lookFigures } from '../look-faces.ts';
import { cardText, label, placed } from '../parts/index.ts';
import type { CardTextSpec, PartContext } from '../parts/index.ts';

export const DANGER = 'theme.judgement.miss';
export const FAILED = 'play.failedAt != null';
export const RANKED = 'online.leaderboardRank != null and not play.auto';

/** The numbers of the card run up together. */
const COUNTING = { delay: 600, duration: 700 } as const;

/** Rises into place `delay` ms after the card starts. */
export function rise(context: PartContext, delay: number): Record<string, unknown> {
  return context.motions.from(0, 26, { delay, duration: 450 });
}

/** The tag of a whole play's result, centred in the box; it comes in with the grade under it. */
export function finalTag(
  context: PartContext,
  at: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly size: number;
    readonly fill?: string;
    readonly ink?: string;
  },
): StyleNode {
  const { x, y, width, height, size } = at;
  return placed(
    'final-tag-at',
    { x, y, width, height },
    [
      label(context, {
        id: 'final-tag',
        value: "'Final result'",
        size,
        weight: 800,
        height: height / size,
        fill: at.fill ?? 'theme.surfaceSolid',
        ink: at.ink ?? 'theme.text',
        caption: true,
        quiet: true,
      }),
    ],
    {
      visible: 'scene.finalTag',
      motion: { opacity: context.motions.progress({ delay: 100, duration: 400 }) },
      extra: { centerX: true },
    },
  );
}

/** The beatmap's picture under a dark cover, red for a failed play. */
export function gradePicture(box: {
  readonly width: number;
  readonly height: number;
  readonly radius?: number;
}): StyleNode[] {
  return [
    { type: 'rect', id: 'grade-base', ...box, fill: 'theme.surfaceSolid' },
    { type: 'image', id: 'grade-picture', src: 'beatmap.background', fit: 'cover', ...box },
    {
      type: 'rect',
      id: 'grade-cover',
      width: box.width,
      height: box.height,
      fill: `${FAILED} ? alpha(#3c080c, 0.75) : alpha(#080a10, 0.58)`,
    },
  ];
}

/** The picture of the grade in a circle of `radius` px, its box's corner at (`at`, `at`). */
export function gradeDisc(at: number, radius: number): StyleNode {
  const disc = { width: 2 * radius, height: 2 * radius, radius };
  return {
    type: 'group',
    id: 'grade-inside',
    x: at,
    y: at,
    ...disc,
    clip: true,
    children: gradePicture(disc),
  };
}

/** The grade's letter, which grows into place; `SS` is wider than the other grades and smaller. */
export function gradeLetter(
  context: PartContext,
  at: { readonly x: number; readonly y: number; readonly size: number; readonly ssSize: number },
): StyleNode {
  const enter = context.motions.progress({ delay: 350, duration: 300 });
  return cardText(context, {
    id: 'grade-letter',
    text: '{play.grade}',
    x: at.x,
    y: at.y,
    align: 'center',
    valign: 'middle',
    size: `play.grade == 'SS' ? ${at.ssSize} : ${at.size}`,
    weight: 900,
    colour: context.tokens.inks.gradeLetter,
    font: 'display',
    extra: { textEdge: 'cap', opacity: enter, scale: `1.5 - 0.5 * ${enter}` },
  });
}

/** The title of the song, or the name of its difficulty. */
export function songText(
  context: PartContext,
  id: 'title' | 'version',
  at: Pick<CardTextSpec, 'x' | 'y' | 'align' | 'size' | 'weight' | 'colour' | 'flat' | 'font'> & {
    readonly room: number | string;
  },
): StyleNode {
  const { room, ...text } = at;
  return cardText(context, {
    id,
    visible: present(`beatmap.${id}.text`),
    text: id === 'title' ? '{beatmap.title.text}' : '[{beatmap.version.text}]',
    ...text,
    valign: 'baseline',
    cut: room,
  });
}

const PP_TEXT = 'thousands(play.pp ?? 0)';

/** The pp and its unit in a row in a box, at most `room` px wide, while the play has not failed. */
export function ppLine(
  context: PartContext,
  at: {
    readonly x?: number;
    readonly width: number;
    readonly height: number;
    /** Where the row stands in the box: at its left when left out. */
    readonly align?: 'center' | 'end';
    readonly y: number;
    readonly size: number;
    readonly unitSize: number;
    readonly gap: number;
    readonly room: number;
    readonly numberRoom: number;
    readonly weight: number;
    readonly colour: string;
    readonly unitColour?: string;
    readonly flat?: boolean;
    /** The unit follows the digits, and moves with them while they run up. */
    readonly close?: true;
  },
): StyleNode {
  const { motions, tokens } = context;
  const { width, height, align, colour } = at;
  const text = { y: at.y, valign: 'baseline', weight: at.weight, font: 'numbers' } as const;
  const flat = at.flat === false ? {} : { flat: true };
  return {
    type: 'group',
    id: 'pp-line',
    visible: `not (${FAILED})`,
    ...(at.x === undefined ? {} : { x: at.x }),
    width,
    height,
    ...(align === undefined ? {} : { layout: { direction: 'row', gap: 0, align } }),
    children: [
      {
        type: 'group',
        id: 'pp-fit',
        hug: true,
        height,
        fitWidth: at.room,
        origin: [align === undefined ? 0 : align === 'end' ? '100%' : '50%', '50%'],
        layout: { direction: 'row', gap: at.gap },
        children: [
          cardText(context, {
            id: 'pp',
            text: `{play.pp == null ? '—' : countUp(${PP_TEXT}, ${motions.progress(COUNTING)})}`,
            ...text,
            size: fitSize(at.size, at.numberRoom, {
              widths: lookFigures(tokens),
              lengths: [`length(${PP_TEXT})`],
            }),
            colour,
            ...flat,
            ...(at.close === undefined ? { extra: { tabular: true } } : {}),
          }),
          cardText(context, {
            id: 'pp-unit',
            visible: 'play.pp != null',
            text: "{play.auto ? 'SS pp' : 'pp'}",
            ...text,
            size: at.unitSize,
            colour: at.unitColour ?? colour,
            ...flat,
          }),
        ],
      },
    ],
  };
}

/** `FAILED` and when, in place of the pp of a failed play. */
export function failedTexts(
  context: PartContext,
  at: {
    readonly x: number;
    readonly align?: 'center' | 'right';
    readonly y: number;
    readonly size: number;
    readonly weight: number;
    readonly timeY: number;
    readonly timeSize: number;
    readonly room: number;
    readonly colour: string;
    readonly flat?: boolean;
  },
): StyleNode[] {
  const shared = {
    visible: FAILED,
    x: at.x,
    ...(at.align === undefined ? {} : { align: at.align }),
    valign: 'baseline',
    colour: at.colour,
    ...(at.flat === false ? {} : { flat: true }),
    evenFit: at.room,
  } as const;
  return [
    cardText(context, {
      id: 'failed',
      text: 'FAILED',
      ...shared,
      y: at.y,
      size: at.size,
      weight: at.weight,
      font: 'numbers',
    }),
    cardText(context, {
      id: 'failed-at',
      text: 'at {play.failedAt.text}',
      ...shared,
      y: at.timeY,
      size: at.timeSize,
      weight: 700,
    }),
  ];
}

/** The accuracy, which runs up, in at most `room` px. */
export function accuracyText(
  context: PartContext,
  at: Pick<CardTextSpec, 'x' | 'y' | 'align' | 'size' | 'weight' | 'colour' | 'flat'> & {
    readonly room: number;
  },
): StyleNode {
  const { room, ...text } = at;
  return cardText(context, {
    id: 'accuracy',
    text: context.motions.count('play.accuracy.text', COUNTING),
    ...text,
    valign: 'baseline',
    font: 'numbers',
    evenFit: room,
    extra: { tabular: true },
  });
}

const FIGURES = {
  combo: { name: 'Combo', value: 'play.maxCombo.text' },
  score: { name: 'Score', value: 'play.score.text' },
} as const;

type Figure = keyof typeof FIGURES;

/** The small name of a figure. */
export function figureName(
  context: PartContext,
  id: Figure,
  at: Pick<CardTextSpec, 'x' | 'y' | 'align' | 'size' | 'flat' | 'colour'>,
): StyleNode {
  return cardText(context, {
    id: `${id}-label`,
    text: FIGURES[id].name,
    valign: 'baseline',
    weight: 800,
    caption: true,
    fitsSpacing: true,
    ...at,
  });
}

/** The highest combo or the score, which runs up, drawn smaller when it is long. */
export function figure(
  context: PartContext,
  id: Figure,
  at: Pick<CardTextSpec, 'x' | 'y' | 'align' | 'weight' | 'colour' | 'flat'> & {
    readonly size: number;
    readonly room: number;
  },
): StyleNode {
  const { size, room, ...text } = at;
  const { value } = FIGURES[id];
  return cardText(context, {
    id,
    text: context.motions.count(value, COUNTING),
    ...text,
    valign: 'baseline',
    size: fitSize(size, room, {
      widths: lookFigures(context.tokens),
      lengths: [lengthOf(value)],
    }),
    evenFit: room + 10,
    font: 'numbers',
  });
}

/** The four judgements, a cell each `step` px from the last. */
export function judgementCells(
  at: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly cell: number;
    readonly step: number;
  },
  motion: Record<string, unknown>,
  cell: readonly StyleNode[],
): StyleNode {
  const { height } = at;
  return placed(
    'counts',
    { x: at.x, y: at.y, width: at.width, height },
    [
      {
        type: 'repeat',
        id: 'counts-cells',
        each: 'play.judgements',
        max: 4,
        item: {
          type: 'group',
          id: 'counts-cell',
          x: `index * ${at.step}`,
          width: at.cell,
          height,
          children: [...cell],
        },
      },
    ],
    { motion },
  );
}

/** The name of the judgement of a cell, or its count. */
export function judgementText(
  context: PartContext,
  id: 'name' | 'count',
  at: Pick<CardTextSpec, 'x' | 'y' | 'align' | 'size' | 'weight' | 'colour' | 'flat' | 'font'> & {
    readonly room?: number;
    readonly caption?: boolean;
  },
): StyleNode {
  const { room, caption, ...text } = at;
  return cardText(context, {
    id: `counts-${id}`,
    text: id === 'name' ? '{item.name}' : '{item.text}',
    ...text,
    ...(caption === true ? { caption, fitsSpacing: true } : {}),
    valign: 'baseline',
    ...(room === undefined ? {} : { evenFit: room }),
  });
}

/** The room of the name of the player: what the place leaves when the play has one. */
export function besidePlace(width: number, placeRoom: number): string {
  return `(${RANKED} ? ${width - placeRoom} : ${width})`;
}

/**
 * The name of the player, and under it the global rank after a ring with a dot; when the play was
 * without the website's data, or that Auto played, in its place.
 */
export function playerTexts(
  context: PartContext,
  at: {
    readonly x: number;
    /** The baselines of the name and of the line under it. */
    readonly y: number;
    readonly secondY: number;
    readonly size: number;
    readonly secondSize: number;
    readonly room: string;
    readonly colour?: string;
    readonly secondColour?: string;
    readonly flat?: boolean;
  },
): StyleNode[] {
  const rank = 'scene.online and player.globalRank.text != null';
  const flat = at.flat === true ? { flat: true } : {};
  const colour = at.colour ?? 'theme.text';
  const second = (id: string, visible: string, text: string, dx: number): StyleNode =>
    cardText(context, {
      id,
      visible,
      text,
      x: at.x + dx,
      y: at.secondY,
      valign: 'baseline',
      size: at.secondSize,
      weight: 700,
      colour: at.secondColour ?? SECONDARY_TEXT,
      evenFit: `${at.room} - ${dx}`,
      ...flat,
    });
  const globe = 12;
  return [
    cardText(context, {
      id: 'player-name',
      text: '{player.name}',
      x: at.x,
      y: at.y,
      valign: 'baseline',
      size: at.size,
      weight: 800,
      colour,
      font: 'display',
      evenFit: at.room,
      ...flat,
    }),
    {
      type: 'group',
      id: 'player-globe',
      visible: rank,
      x: at.x + 1,
      y: at.secondY - 12 - globe,
      width: 2 * globe,
      height: 2 * globe,
      children: [
        {
          type: 'ellipse',
          id: 'globe-ring',
          width: 2 * globe,
          height: 2 * globe,
          stroke: { width: 4, colour },
        },
        {
          type: 'ellipse',
          id: 'globe-dot',
          x: globe - 4,
          y: globe - 4,
          width: 8,
          height: 8,
          fill: colour,
        },
      ],
    },
    second('player-rank', rank, '{player.globalRank.text}', 36),
    second(
      'player-played',
      'not scene.online and not play.auto',
      'played {player.playedAt.text}',
      0,
    ),
    second(
      'player-auto',
      `play.auto and not (${rank})`,
      "{play.mods.text != null ? 'Auto · ' + play.mods.text : 'Auto'}",
      0,
    ),
  ];
}

/** The play's place among the website's scores, and whose they are. */
export function placeTexts(
  context: PartContext,
  at: {
    readonly x: number;
    readonly align: 'center' | 'right';
    readonly y: number;
    readonly labelY: number;
    readonly size: number;
    readonly labelSize: number;
    readonly room: number;
    readonly colour?: string;
    readonly labelColour?: string;
    readonly flat?: boolean;
  },
): StyleNode[] {
  const flat = at.flat === true ? { flat: true } : {};
  const shared = { visible: RANKED, x: at.x, align: at.align, valign: 'baseline' } as const;
  return [
    cardText(context, {
      id: 'place',
      ...shared,
      text: '{online.leaderboardRank.text}',
      y: at.y,
      size: at.size,
      weight: 900,
      colour: at.colour ?? ACCENT,
      font: 'numbers',
      evenFit: at.room,
      ...flat,
    }),
    cardText(context, {
      id: 'place-label',
      ...shared,
      text: "on this map{online.leaderboardFilter != null ? ' · ' + online.leaderboardFilter.text : ''}",
      y: at.labelY,
      size: at.labelSize,
      weight: 700,
      colour: at.labelColour ?? SECONDARY_TEXT,
      cut: at.room,
      ...flat,
    }),
  ];
}

export function creditLine(
  context: PartContext,
  at: Pick<CardTextSpec, 'x' | 'y' | 'align' | 'flat' | 'colour'>,
): StyleNode {
  return cardText(context, {
    id: 'credit',
    visible: 'var(--credit)',
    text: 'made with osu-replay-director',
    valign: 'baseline',
    size: 28,
    weight: 700,
    ...at,
    extra: { opacity: context.motions.progress({ delay: 1100, duration: 600 }) },
  });
}
