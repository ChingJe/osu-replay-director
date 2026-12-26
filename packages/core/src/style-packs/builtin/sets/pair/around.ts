import type { StyleNode, StylePackManifest, StyleParam } from '../../../types.ts';
import { OWN_SPEED, SHOW_MODS_PARAM, onChip } from '../../shared.ts';
import { platePalette, setManifest, setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairTokens } from '../variant-token-types.ts';
import { fittedRow, onBaseline } from '../vertical/geometry.ts';
import { MISS_KEYFRAMES, known } from '../vertical/manifests.ts';
import {
  STARS_SHOWN,
  playerMods,
  playerName,
  playerPicture,
  songDifficulty,
  songStar,
  songStars,
  songTitle,
} from '../vertical/top-parts.ts';
import type { Side } from './compare-vars.ts';
import { PAIR_BOXES, centredOn, pairPlace, pairVariant, rowOf } from './geometry.ts';
import type { PairShape } from './geometry.ts';

const SIDES: readonly Side[] = ['left', 'right'];

/** The side of the frame a style of one play stands on: it is drawn out from there. */
const SIDE_PARAM: StyleParam = {
  key: 'side',
  kind: 'enum',
  label: 'Side',
  default: 'left',
  choices: [
    { value: 'left', label: 'Left' },
    { value: 'right', label: 'Right' },
  ],
};

const onSide = (side: Side): string => `var(--side) == '${side}'`;

/** `node` and what is in it under ids of their own, for a pack that draws it once for each side. */
function named(node: StyleNode, side: Side): StyleNode {
  const item = node.item as StyleNode | undefined;
  const children = node.children as readonly StyleNode[] | undefined;
  return {
    ...node,
    ...(node.id === undefined ? {} : { id: `${side}-${node.id as string}` }),
    ...(children === undefined ? {} : { children: children.map((child) => named(child, side)) }),
    ...(item === undefined ? {} : { item: named(item, side) }),
  };
}

const PLAYER_PARAMS: readonly StyleParam[] = [
  { key: 'avatar', kind: 'boolean', label: 'Profile picture', default: true },
  { key: 'name', kind: 'boolean', label: 'Name', default: true },
  SHOW_MODS_PARAM,
  { key: 'shake', kind: 'boolean', label: 'Shake on a miss', default: true },
];

interface ModSizes {
  readonly width: number;
  readonly height: number;
  readonly size: number;
}

const MOD_GAP = 5;
const SPEED = { lead: 6, width: 80 } as const;

const modsOf = (tokens: SetTokens, pair: PairTokens, sizes: ModSizes): StyleNode =>
  playerMods(tokens, {
    filled: true,
    ...sizes,
    gap: MOD_GAP,
    speed: SPEED,
    weight: 800,
    plate: {
      type: 'rect',
      width: sizes.width,
      height: sizes.height,
      radius: pair.modRadius,
      fill: platePalette(tokens).raised,
    },
  });

const CORNER = {
  /** What a picture that shakes needs round it. */
  inset: 8,
  picture: 100,
  gap: 16,
  name: { middle: 24, size: 46 },
  mods: { y: 54, width: 56, height: 42, size: 23 },
} as const;

/** The player in a corner: the picture at the edge of the frame, the name over the mods beside it. */
function cornerPlayer(tokens: SetTokens, pair: PairTokens): StyleNode[] {
  const { inset, picture, gap, name, mods } = CORNER;
  const width = PAIR_BOXES.horizontal.playerInfo.width - 2 * inset;
  const room = width - picture - gap;
  const beside = `(var(--avatar) ? ${picture + gap} : 0)`;
  const children: StyleNode[] = [
    {
      type: 'group',
      id: 'corner',
      x: `${onSide('left')} ? 0 : ${width - picture}`,
      children: [
        playerPicture(tokens, {
          x: 0,
          y: 0,
          side: picture,
          radius: pair.plateRadius,
          initial: { size: 54, weight: 900 },
          edge: 5,
        }),
      ],
    },
    ...SIDES.map((side): StyleNode => {
      const left = side === 'left';
      const texts: StyleNode = {
        type: 'group',
        id: 'texts',
        visible: onSide(side),
        x: left ? beside : 0,
        children: [
          playerName(tokens, {
            x: left ? 0 : `${width} - ${beside}`,
            y: centredOn(name.middle, name.size),
            ...(left ? {} : { align: 'right' }),
            size: name.size,
            weight: 700,
            room,
          }),
          fittedRow({
            id: 'line',
            fitId: 'line-fit',
            y: mods.y,
            width: left ? room : `${width} - ${beside}`,
            height: picture - mods.y,
            room,
            gap: 0,
            ...(left ? {} : { align: 'end' }),
            keeps: '50%',
            children: [modsOf(tokens, pair, mods)],
          }),
        ],
      };
      return named(texts, side);
    }),
  ];
  return [{ type: 'group', id: 'player', x: inset, y: inset, children }];
}

const LINE = {
  picture: 48,
  gap: 12,
  name: { size: 40 },
  mods: { width: 54, height: 36, size: 28 },
} as const;

/** The player in one centred row: the picture, the name, the mods. */
function linePlayer(tokens: SetTokens, pair: PairTokens): StyleNode[] {
  const { width, height } = PAIR_BOXES.vertical.playerInfo;
  const { picture, gap, name, mods } = LINE;
  const middle = height / 2;
  const modsWidth = `(length(play.modList) ?? 0) * ${mods.width + MOD_GAP} + (${OWN_SPEED} ? ${SPEED.lead + SPEED.width} : 0)`;
  return [
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      width,
      height,
      room: width,
      gap,
      align: 'center',
      keeps: '50%',
      children: [
        playerPicture(tokens, {
          x: 0,
          y: middle - picture / 2,
          side: picture,
          radius: pair.plateRadius,
          initial: { size: 30, weight: 900 },
          edge: 4,
        }),
        playerName(tokens, {
          x: 0,
          y: centredOn(middle, name.size),
          size: name.size,
          weight: 700,
          room: `max(120, ${width - picture - 2 * gap} - (${modsWidth}))`,
        }),
        { ...modsOf(tokens, pair, mods), y: middle - mods.height / 2 },
      ],
    }),
  ];
}

export function pairPlayer(
  tokens: SetTokens,
  pair: PairTokens,
  shape: PairShape,
): StylePackManifest {
  const vertical = shape === 'vertical';
  return setManifest(
    tokens,
    'playerInfo',
    {
      description: vertical
        ? 'The player of one of two plays in a centred row: the profile picture, the name and the mods.'
        : 'The player of one of two plays in a corner: the profile picture, and the name over the mods.',
      ...pairPlace('playerInfo', shape),
      params: [...(vertical ? [] : [SIDE_PARAM]), ...PLAYER_PARAMS],
      keyframes: MISS_KEYFRAMES,
      root: known(vertical ? linePlayer(tokens, pair) : cornerPlayer(tokens, pair)),
    },
    pairVariant(shape, pair),
  );
}

const FIGURES = { size: 30, words: 21, grade: 9, count: 7.5 } as const;

function figures(tokens: SetTokens, height: number): StyleNode[] {
  const { size, grade, count } = FIGURES;
  const text = (id: string, value: string, colour?: string, visible?: string): StyleNode =>
    onBaseline(
      setText(tokens, {
        id,
        text: value,
        y: centredOn(height / 2, size),
        size,
        weight: tokens.numberWeight,
        ...(colour === undefined ? {} : { colour }),
        ...(visible === undefined ? {} : { visible }),
      }),
    );
  return [
    rowOf('accurate', height, grade, [
      text('accuracy', '{accuracy.text}%'),
      text('grade', '{grade}', 'grade.colour', 'grade != null'),
    ]),
    text('combo', `{thousands(combo)}${tokens.counters.comboMark}`),
    rowOf('missed', height, count, [
      text('miss-label', 'Miss', 'theme.judgement.miss'),
      text('misses', '{count.miss}'),
    ]),
  ];
}

export function pairFigures(
  tokens: SetTokens,
  pair: PairTokens,
  shape: PairShape,
): StylePackManifest {
  const { width, height } = PAIR_BOXES[shape].accuracy;
  const line = (align?: 'center' | 'end'): StyleNode =>
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      width,
      height,
      room: width,
      gap: FIGURES.words,
      ...(align === undefined ? {} : { align }),
      keeps: '50%',
      children: figures(tokens, height),
    });
  const vertical = shape === 'vertical';
  const sided = SIDES.map((side) =>
    named({ ...line(side === 'left' ? undefined : 'end'), visible: onSide(side) }, side),
  );
  return setManifest(
    tokens,
    'accuracy',
    {
      description: `The accuracy of one of two plays with its grade, the combo and the misses, in one ${vertical ? 'centred ' : ''}row.`,
      ...pairPlace('accuracy', shape),
      ...(vertical ? {} : { params: [SIDE_PARAM] }),
      root: known(vertical ? [line('center')] : sided),
    },
    pairVariant(shape, pair),
  );
}

/** `text` taking up no more height than its capitals, so that it does not stretch a plate. */
const cap = (text: StyleNode): StyleNode => ({ ...text, textEdge: 'cap' });

/** The star and the rating beside it, both centred on `middle`. */
function rating(tokens: SetTokens, height: number, middle: number, size: number): StyleNode {
  const radius = size * 0.44;
  return {
    ...rowOf('rating', height, 0, [
      {
        type: 'group',
        id: 'rated',
        hug: true,
        children: [
          songStar(radius, middle, radius, 'theme.accent'),
          cap(songStars(tokens, { x: size * 1.05, y: centredOn(middle, size), size })),
        ],
      },
    ]),
    visible: STARS_SHOWN,
  };
}

const HEAD = {
  title: { middle: 30, size: 40 },
  line: { middle: 70.8, size: 26.4, gap: 22, stars: 100 },
} as const;

function headSong(tokens: SetTokens): StyleNode[] {
  const { width, height } = PAIR_BOXES.horizontal.mapInfo;
  const { title, line } = HEAD;
  return [
    songTitle(tokens, {
      x: width / 2,
      y: centredOn(title.middle, title.size),
      align: 'center',
      size: title.size,
      weight: 800,
      room: width,
      floor: 0.68,
    }),
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      width,
      height,
      room: width,
      gap: line.gap,
      align: 'center',
      keeps: '77%',
      children: [
        songDifficulty(tokens, {
          x: 0,
          y: centredOn(line.middle, line.size),
          size: line.size,
          weight: 700,
          colour: 'theme.muted',
          room: width - line.gap - line.stars,
          floor: 0.8,
        }),
        rating(tokens, height, line.middle, line.size),
      ],
    }),
  ];
}

const STRIP = {
  padding: 22,
  gap: 16,
  title: { middle: 19, size: 32, room: 528 },
  /** Of the difficulty and the stars. */
  small: { middle: 20, size: 28 },
  difficulty: 240,
} as const;

function stripSong(tokens: SetTokens, pair: PairTokens): StyleNode[] {
  const { width, height } = PAIR_BOXES.vertical.mapInfo;
  const { padding, gap, title, small, difficulty } = STRIP;
  return [
    {
      type: 'group',
      id: 'strip',
      width,
      height,
      layout: { direction: 'row', gap: 0, align: 'center' },
      children: [
        {
          type: 'group',
          id: 'plate',
          hug: true,
          height,
          padding: [0, padding, 0, padding],
          children: [
            {
              type: 'rect',
              id: 'surface',
              width: '100%',
              height: '100%',
              radius: pair.plateRadius,
              fill: 'theme.surface',
            },
            { type: 'rect', id: 'strut', width: 0, height },
            rowOf('words', height, gap, [
              cap(
                songTitle(tokens, {
                  y: centredOn(title.middle, title.size),
                  size: title.size,
                  weight: 800,
                  room: title.room,
                  floor: small.size / title.size,
                }),
              ),
              cap(
                songDifficulty(tokens, {
                  x: 0,
                  y: centredOn(small.middle, small.size),
                  size: small.size,
                  weight: 700,
                  colour: 'theme.muted',
                  room: difficulty,
                  floor: 1,
                }),
              ),
              rating(tokens, height, small.middle, small.size),
            ]),
          ],
        },
      ],
    },
  ];
}

export function pairSong(tokens: SetTokens, pair: PairTokens, shape: PairShape): StylePackManifest {
  const vertical = shape === 'vertical';
  const { id, name, edge } = pairVariant(shape, pair);
  return setManifest(
    tokens,
    'mapInfo',
    {
      description: vertical
        ? 'The title, the difficulty and the star rating in one centred row on a plate.'
        : 'The title over the difficulty and the star rating, centred between two players.',
      ...pairPlace('mapInfo', shape),
      params: [
        { key: 'difficulty', kind: 'boolean', label: 'Difficulty name', default: true },
        { key: 'stars', kind: 'boolean', label: 'Star rating', default: true },
      ],
      root: known(
        vertical ? stripSong(tokens, pair).map((node) => onChip(node)) : headSong(tokens),
      ),
    },
    // On its plate it needs no edges.
    { id, name, ...(vertical ? {} : { edge }) },
  );
}
