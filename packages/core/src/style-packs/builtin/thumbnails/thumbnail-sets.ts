/**
 * The thumbnail styles of the four sets of styles (Arc, Block, Hairline, Arcade): one layout and
 * four looks. The picture runs in two halves, a result in the upper left corner, the star
 * rating and the pp across the top, a rule with the combo, the difficulty and the BPM on it, the
 * title, a big grade, the accuracy and the place, the player's picture, name and mods, and a
 * caption at the foot whose words in `{…}` are in the accent. What a set changes is in
 * `thumbnail-set-looks.ts`.
 */

import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { ACCENT_PARAM, builtinManifest, oneLine } from '../shared.ts';
import { avatar } from './thumbnail-parts.ts';
import type { SetLook } from './thumbnail-set-looks.ts';
import { ARC_LOOK, ARCADE_LOOK, BLOCK_LOOK, HAIRLINE_LOOK } from './thumbnail-set-looks.ts';
import { halves, inRow, plateOf, setText } from './thumbnail-set-plates.ts';
import { MODS_SIZE_DEFAULT } from './mods-size.ts';

/**
 * The height of the mods row (`Mods size`): the text badges, the plate of `+N` and the icons of a
 * skin are all this high. 52 is what the thumbnails drew before the option was added, so a
 * thumbnail that does not store it is drawn as it was; the built-in layout presets and a new
 * project write 72, the height of the player's name plate.
 */
const MODS_SIZE_PARAM: StyleParam = {
  key: 'modsSize',
  kind: 'number',
  label: 'Mods size',
  default: MODS_SIZE_DEFAULT,
  min: 40,
  max: 96,
  step: 1,
  unit: 'px',
  help: 'How high the mods row is: the badges and the icons of a skin. Rows wider than the room they have are drawn smaller as a whole, never below 52.',
};

const PARAMS: StyleParam[] = [ACCENT_PARAM, MODS_SIZE_PARAM];

/** The share of its size that the second line of the result and of the pp take. */
const SUB_SHARE = 0.42;
const FC_PP_SHARE = 0.46;

/**
 * Where the star rating's number ends at the most (the tab, then a rating of two digits, in the
 * built-in fonts), and where the right-hand texts end (the pp and the bpm); the pp has the room
 * between the stars and that edge. A pp with more digits than a ranked play has is shrunk to fit
 * it and never runs into the stars.
 */
const STARS_END = 812;
const PP_RIGHT = 1238;
const PP_GAP = 8;
/** The least the pp is shrunk to (a share of its size). */
const PP_MIN_SHRINK = 0.5;

/**
 * The room the difficulty label has: it is centred on the thumbnail and this wide with its
 * padding, which leaves the combo label on its left and the BPM label on its right their room.
 * A longer name is shrunk to fit, and cut with an ellipsis where even the least shrink is too
 * wide.
 */
const DIFF_ROOM = 520;

/** The most badges the mods row shows; with more mods the last place says how many are left. */
const MOD_PLACES = 6;

/** Whether the last place of the mods row is the "+N" plate: there are more mods than places. */
const MORE_MODS = `index == ${MOD_PLACES - 1} and length(play.modList) > ${MOD_PLACES}`;

/** `match` on the kind of result: the colour of a full combo, a miss and slider breaks only. */
function byKind(fc: string, miss: string, sliderBreak: string): string {
  return `match(result.kind, 'miss', ${miss}, 'sb', ${sliderBreak}, ${fc})`;
}

/** The result in the upper left corner: FC, the misses, or the slider breaks, with a second line. */
function result(look: SetLook): StyleNode {
  const plated = look.fcPlate !== null;
  const padX = plated ? 20 : 0;
  const padTop = plated ? 6 : 0;
  const sub = `${SUB_SHARE}`;
  const ink = (kind: 'text' | 'sub'): string =>
    plated
      ? look.miss.ink
      : kind === 'sub'
        ? look.sliderBreak.ink
        : byKind(look.fc, look.miss.ink, look.sliderBreak.ink);
  return {
    type: 'group',
    id: 'result',
    visible: 'result.text != null',
    x: 42 + padX,
    y: `var(--resTop) + ${padTop}`,
    hug: true,
    padding: [padTop, padX, 0, padX],
    children: [
      ...(plated
        ? [
            {
              type: 'rect',
              id: 'result-plate',
              width: '100%',
              height: '100%',
              fill: byKind(
                look.fcPlate!,
                look.miss.plate ?? '#ff3b30',
                look.sliderBreak.plate ?? '#f4f4f0',
              ),
            } as StyleNode,
          ]
        : []),
      {
        type: 'rect',
        id: 'result-rule',
        x: 0,
        y: 0,
        width: 0,
        height: `result.sub != null ? var(--resSize) - 6 + var(--resSize) * ${SUB_SHARE * 1.1} : var(--resSize)`,
      },
      setText(look, {
        id: 'result-text',
        text: '{result.text}',
        x: 0,
        y: 'var(--resSize) / 2',
        size: 'var(--resSize)',
        weight: look.weight.big,
        colour: ink('text'),
        shadow: look.shadow,
        extra: { letterSpacing: `${look.bigSpacing} * var(--resSize)` },
      }),
      setText(look, {
        id: 'result-sub',
        visible: 'result.sub != null',
        text: '{result.sub}',
        x: 0,
        y: `var(--resSize) - 6 + var(--resSize) * ${SUB_SHARE * 0.55}`,
        size: `var(--resSize) * ${sub}`,
        weight: look.weight.big,
        colour: look.sliderBreak.ink,
        shadow: look.shadow,
      }),
    ],
  };
}

/** The mark and the number of the star rating across the top. */
function stars(look: SetLook): StyleNode {
  const { tab } = look;
  const mark: StyleNode =
    tab.kind === 'word'
      ? setText(look, {
          id: 'stars-word',
          text: 'STARS',
          x: 0,
          y: 46.5,
          size: 22,
          weight: look.weight.pill,
          colour: tab.ink,
          spacing: 0.2,
        })
      : {
          type: 'group',
          id: 'stars-tab',
          width: 92,
          height: 64,
          children: [
            tab.kind === 'block'
              ? { type: 'rect', id: 'stars-plate', width: 92, height: 64, fill: tab.fill }
              : {
                  type: 'polygon',
                  id: 'stars-plate',
                  points:
                    tab.kind === 'arrow'
                      ? [
                          [0, 0],
                          [92, 0],
                          [92, 39.7],
                          [46, 64],
                          [0, 39.7],
                        ]
                      : [
                          [0, 0],
                          [92, 0],
                          [75.4, 64],
                          [16.6, 64],
                        ],
                  fill: tab.fill,
                },
            ...[19.5, 28.5].map((foot, index): StyleNode => ({
              type: 'polygon',
              id: `stars-chevron-${index + 1}`,
              x: 28,
              y: 11,
              points: [
                [9, foot],
                [18, foot - 9],
                [27, foot],
              ],
              stroke: { width: 3.9, colour: tab.ink, cap: 'round', join: 'round' },
            })),
          ],
        };
  return {
    type: 'group',
    id: 'stars',
    visible: 'token.stars != null',
    x: 470,
    y: 0,
    layout: { direction: 'row', gap: 16 },
    children: [
      mark,
      setText(look, {
        id: 'stars-value',
        text: '{token.stars}',
        x: 0,
        y: 50,
        size: 84,
        weight: look.weight.mid,
        colour: look.stars,
        shadow: look.numberShadow,
      }),
    ],
  };
}

/** The pp at the right edge, and under it the pp of a full combo when the play was not one. */
function pp(look: SetLook): StyleNode {
  const plated = look.ppPlate !== null;
  const padX = plated ? 18 : 0;
  const padTop = plated ? 6 : 0;
  const showFc = "result.kind != null and result.kind != 'fc' and token.fcpp != null";
  const fcSize = Math.round(110 * FC_PP_SHARE * 10) / 10;
  const room = PP_RIGHT - padX - STARS_END - PP_GAP - padX;
  const fit = { maxWidth: room, shrink: 'both', minShrink: PP_MIN_SHRINK };
  return {
    type: 'group',
    id: 'pp',
    visible: 'token.pp != null',
    x: PP_RIGHT - padX,
    y: (plated ? 20 : 22) + padTop,
    hug: true,
    padding: [padTop, padX, plated ? 2 : 0, padX],
    children: [
      ...(plated
        ? [
            {
              type: 'rect',
              id: 'pp-plate',
              width: '100%',
              height: '100%',
              fill: look.ppPlate!,
            } as StyleNode,
          ]
        : []),
      {
        type: 'rect',
        id: 'pp-rule',
        x: 0,
        y: 0,
        width: 0,
        height: `${showFc} ? ${110 + Math.round(fcSize * 1.15 * 10) / 10} : 110`,
      },
      setText(look, {
        id: 'pp-text',
        text: `{token.pp}${look.ppUnit}`,
        x: 0,
        y: 55,
        size: 110,
        weight: look.weight.mid,
        colour: look.ink,
        align: 'right',
        spacing: look.bigSpacing,
        shadow: look.numberShadow,
        extra: fit,
      }),
      setText(look, {
        id: 'pp-fc',
        visible: showFc,
        text: `{token.fcpp}${look.ppUnit}`,
        x: 0,
        y: 110 + (fcSize * 1.15) / 2,
        size: fcSize,
        weight: look.weight.mid,
        colour: look.fc,
        align: 'right',
        spacing: look.bigSpacing,
        shadow: look.numberShadow,
        extra: fit,
      }),
    ],
  };
}

/** The three labels on the rule: the combo, the difficulty and the BPM. */
function pills(look: SetLook): StyleNode[] {
  const { pill } = look;
  const padX = 20 + (pill.border?.width ?? 0);
  const label = (
    id: string,
    expression: string,
    visible: string,
    extra?: Record<string, unknown>,
  ): StyleNode =>
    plateOf({
      id,
      visible,
      plate: pill,
      padX,
      height: 52,
      children: [
        setText(look, {
          id: `${id}-text`,
          text: expression,
          x: 0,
          y: 26,
          size: 32,
          weight: look.weight.pill,
          colour: pill.ink,
          spacing: look.spacing,
          upper: look.upper,
          ...(extra === undefined ? {} : { extra }),
        }),
      ],
    });
  const row = (
    id: string,
    x: number,
    width: number,
    align: 'start' | 'center' | 'end',
    child: StyleNode,
  ) => inRow({ id, x, y: 240, width, height: 52, align, child });
  return [
    {
      type: 'rect',
      id: 'rule',
      x: 18,
      y: 264,
      width: 1244,
      height: look.rule.height,
      fill: look.rule.colour,
    },
    row(
      'combo-row',
      42,
      600,
      'start',
      label('combo', '{play.comboText}', 'play.comboText != null'),
    ),
    row(
      'diff-row',
      0,
      1280,
      'center',
      label('diff', '{token.diff}', 'token.diff != null', oneLine(DIFF_ROOM - 2 * padX)),
    ),
    row('bpm-row', 0, PP_RIGHT, 'end', label('bpm', '{token.bpm}bpm', 'token.bpm != null')),
  ];
}

/**
 * How far up, in sizes of the title, a face's lines are raised so that the first one sits where
 * a browser sets it in a line box of 1.1 (the renderer puts the first line lower).
 */
const TITLE_LIFT: Readonly<Record<string, number>> = {
  nunito: 0.14,
  newsreader: 0.17,
};

/** The top of the player row (the picture): the title and what is left of it stay above this. */
const PLAYER_TOP = 396;
/** The player's picture is this many pixels square. */
const AVATAR_SIZE = 150;
/** The room on each side of the country code inside its plate. */
const COUNTRY_PAD_X = 10;
/** The room kept between the title's last line and the player row. */
const TITLE_GAP = 10;
/**
 * The title's box is centred on the thumbnail (x 640, like the tag on the rule and the caption)
 * and as wide as it can be without entering the column of the big grade on the left.
 */
const TITLE_LEFT = 300;
const TITLE_WIDTH = 680;
/** The top of the title's box, before a face's lift. */
const TITLE_TOP = 306;
/** The size of the title at its largest, and the height of the box it fills. */
const TITLE_SIZE = 58;

/**
 * The title, centred under the rule: it breaks into lines at the box's width and is shrunk until
 * the lines fit between the rule and the player row (an ellipsis ends it when the least size is
 * not enough).
 */
function title(look: SetLook): StyleNode {
  const lift = (TITLE_LIFT[look.display] ?? 0) * TITLE_SIZE;
  return setText(look, {
    id: 'title',
    visible: 'token.title != null',
    text: '{token.title}',
    x: TITLE_LEFT,
    y: TITLE_TOP - lift,
    size: TITLE_SIZE,
    weight: look.weight.title,
    colour: look.ink,
    align: 'center',
    font: look.display,
    italic: look.displayItalic,
    spacing: look.titleSpacing,
    upper: look.titleUpper,
    shadow: look.shadow,
    line: null,
    extra: {
      valign: 'top',
      width: TITLE_WIDTH,
      wrap: true,
      lineHeight: 1.1,
      maxWidth: TITLE_WIDTH * 2,
      maxHeight: PLAYER_TOP - TITLE_GAP - (TITLE_TOP - lift),
      shrink: 'both',
      minShrink: 0.35,
    },
  });
}

/** The width of the column the big grade has: from its left edge to the widest accuracy (100.00%) at its right. */
const GRADE_COLUMN = 250;
/** The width of two letters or more: narrower, so that they keep a gap to the accuracy (a letter has its own room in the column). */
const GRADE_COLUMN_PAIR = 226;

/** The big grade, on a block of its own in Block. */
function grade(look: SetLook): StyleNode[] {
  const { block } = look.grade;
  const visible = 'token.grade != null';
  if (block === null) {
    return [
      setText(look, {
        id: 'grade',
        visible,
        text: '{token.grade}',
        x: 60,
        y: 465,
        size: 330,
        weight: look.weight.big,
        colour: look.grade.colour,
        shadow: look.shadow,
        // A grade of two letters is shrunk to the column left of the accuracy, never under it.
        extra: {
          maxWidth: `match(length(token.grade), 1, ${GRADE_COLUMN}, ${GRADE_COLUMN_PAIR})`,
          shrink: 'both',
        },
      }),
    ];
  }
  return [
    {
      type: 'rect',
      id: 'grade-plate',
      visible,
      x: block.x,
      y: block.y,
      width: block.width,
      height: block.height,
      fill: block.fill,
    },
    setText(look, {
      id: 'grade',
      visible,
      text: '{token.grade}',
      x: block.x + block.width / 2,
      y: block.y + block.height / 2,
      size: block.size,
      weight: look.weight.big,
      colour: look.grade.colour,
      align: 'center',
      // Two letters are shrunk to fit the block (with a margin), not drawn over its edges.
      extra: { maxWidth: block.width - 24, shrink: 'both' },
    }),
  ];
}

/** The accuracy and, under it, the place on the leaderboard. */
function accuracy(look: SetLook): StyleNode[] {
  const plated = look.rankPlate !== null;
  const padX = plated ? 12 : 0;
  return [
    setText(look, {
      id: 'acc',
      visible: 'token.acc != null',
      text: '{token.acc}%',
      x: 520,
      y: 435.3,
      size: 52,
      weight: look.weight.mid,
      colour: look.figure,
      align: 'right',
      shadow: look.shadow,
    }),
    plateOf({
      id: 'rank',
      visible: 'token.rank != null',
      plate: { fill: look.rankPlate, border: null, radius: 0, lean: 0 },
      padX,
      height: 48.3,
      children: [
        setText(look, {
          id: 'rank-text',
          text: '#{token.rank}',
          x: 0,
          y: 24.15,
          size: 46,
          weight: look.weight.mid,
          colour: look.rank,
          align: 'right',
          shadow: look.shadow,
        }),
      ],
    }),
  ].map((node, index) => (index === 1 ? { ...node, x: 520 - padX, y: 476.6 } : node));
}

/** The player: the picture with the country under it, and the name and the mods beside it. */
function player(look: SetLook): StyleNode[] {
  const { nameBox: name, avatar: face, country } = look;
  const barWidth = name.bar?.width ?? 0;
  const textX = 718 + barWidth + 22;
  return [
    avatar({
      visible: 'true',
      x: 544,
      y: PLAYER_TOP,
      size: AVATAR_SIZE,
      radius: face.radius,
      ring: face.ring?.width ?? 0,
      ...(face.ring === null ? {} : { ringColour: face.ring.colour, ringAlign: 'inside' }),
    }),
    {
      ...plateOf({
        id: 'country',
        visible: 'token.country != null',
        plate: { fill: country.fill, border: null, radius: 4, lean: 0 },
        padX: COUNTRY_PAD_X,
        height: 34,
        children: [
          setText(look, {
            id: 'country-text',
            text: '{token.country}',
            x: 0,
            y: 17,
            size: 22,
            weight: 700,
            colour: country.ink,
            spacing: 0.06,
          }),
        ],
      }),
      // On a plate the code overlaps the picture's foot; a set without one (Hairline) puts it just
      // under the picture, where it is not drawn on a picture that may be light.
      ...(country.fill === null ? { x: 544, y: PLAYER_TOP + AVATAR_SIZE + 6 } : { x: 594, y: 528 }),
    },
    ...(name.lean > 0
      ? [
          {
            type: 'polygon',
            id: 'name-plate',
            visible: 'token.player != null',
            x: 718,
            y: 398,
            points: [
              [name.lean, 0],
              [470, 0],
              [470 - name.lean, 72],
              [0, 72],
            ],
            fill: name.fill ?? '#111111',
          } as StyleNode,
        ]
      : name.fill === null
        ? []
        : [
            {
              type: 'rect',
              id: 'name-plate',
              visible: 'token.player != null',
              x: 718,
              y: 398,
              width: 470,
              height: 72,
              fill: name.fill,
            } as StyleNode,
          ]),
    ...(name.bar === null
      ? []
      : [
          {
            type: 'rect',
            id: 'name-bar',
            visible: 'token.player != null',
            x: 718,
            y: 398,
            width: name.bar.width,
            height: 72,
            fill: name.bar.colour,
          } as StyleNode,
        ]),
    setText(look, {
      id: 'name',
      visible: 'token.player != null',
      text: '{token.player}',
      x: textX,
      y: 434,
      size: 46,
      weight: look.weight.name,
      colour: look.ink,
      font: look.display,
      italic: look.displayItalic,
      shadow: look.shadow,
      extra: { maxWidth: 470 - barWidth - 22 - 14, shrink: 'both', minShrink: 0.4 },
    }),
    ...modsRows(look),
  ];
}

/** The mods row's option, as an expression. */
const MODS_SIZE = 'var(--modsSize)';

/** `size` (a length at the height `MODS_SIZE_DEFAULT`) as it is at the row's height, in whole pixels. */
function scaled(size: number): string {
  return `floor(${MODS_SIZE} * ${size} / ${MODS_SIZE_DEFAULT} + 0.5)`;
}

/** The text a mod plate says: the mod, or `+N` for the last place of a row with more mods than places. */
const MOD_TEXT = `{${MORE_MODS} ? '+' + fixed(length(play.modList) - ${MOD_PLACES - 1}, 0) : item.acronym}`;

/** The badge of one mod, or the `+N` plate: written on the look's plate, as high as the row. */
function modPlate(look: SetLook, id: string, visible?: string): StyleNode {
  return plateOf({
    id,
    ...(visible === undefined ? {} : { visible }),
    plate: look.mod,
    padX: scaled(14),
    height: MODS_SIZE,
    children: [
      setText(look, {
        id: `${id}-text`,
        text: MOD_TEXT,
        x: 0,
        y: `${MODS_SIZE} / 2`,
        size: scaled(30),
        weight: 800,
        colour: look.mod.ink,
      }),
    ],
  });
}

/** Where the mods row is: under the name plate, from its left edge, in the room of 520. */
const MODS_BOX = { x: 718, y: 490, width: 520 } as const;

/**
 * The mods row of the player block, in the form that suits the data: with the options at their
 * old height (52) and no icon in it, the badges stand in a row as they always did; otherwise
 * (a larger row, or a skin's icons) each mod is its icon, as wide as its picture, or its badge,
 * and the row as a whole is drawn smaller about its left edge when it is wider than 520.
 */
function modsRows(look: SetLook): StyleNode[] {
  return [
    {
      type: 'repeat',
      id: 'mods',
      visible: `play.hasModIcons != true and ${MODS_SIZE} <= ${MODS_SIZE_DEFAULT}`,
      each: 'play.modList',
      max: MOD_PLACES,
      x: MODS_BOX.x,
      y: MODS_BOX.y,
      width: MODS_BOX.width,
      height: MODS_SIZE,
      layout: { direction: 'row', gap: 10, align: 'start' },
      item: modPlate(look, 'mod'),
    },
    {
      type: 'group',
      id: 'mods-fit',
      visible: `play.hasModIcons or ${MODS_SIZE} > ${MODS_SIZE_DEFAULT}`,
      x: MODS_BOX.x,
      y: MODS_BOX.y,
      hug: true,
      // Only a row larger than the old one is drawn smaller: at the old height it is left as it is.
      fitWidth: `${MODS_SIZE} > ${MODS_SIZE_DEFAULT} ? ${MODS_BOX.width} : 0`,
      origin: [0, '50%'],
      children: [
        {
          type: 'repeat',
          id: 'mods-list',
          each: 'play.modList',
          max: MOD_PLACES,
          x: 0,
          y: 0,
          width: 0,
          height: MODS_SIZE,
          layout: { direction: 'row', gap: 10, align: 'start' },
          item: {
            type: 'group',
            id: 'mod-slot',
            hug: true,
            children: [
              {
                type: 'image',
                id: 'mod-icon',
                visible: `item.icon != null and not (${MORE_MODS})`,
                src: 'item.icon',
                width: `${MODS_SIZE} * item.icon.aspect`,
                height: MODS_SIZE,
                fit: 'contain',
              },
              modPlate(look, 'mod-badge', `item.icon == null or ${MORE_MODS}`),
            ],
          },
        },
      ],
    },
  ];
}

/** The caption at the foot: its runs in a row, centred, the whole row smaller when it is too wide. */
function caption(look: SetLook): StyleNode {
  const size = 66;
  const plain = look.captionAccentPlain;
  const word = (id: string, accent: boolean): StyleNode =>
    setText(look, {
      id,
      visible: accent ? 'item.accent' : 'not item.accent',
      text: '{item.text}',
      x: 0,
      y: 0,
      size,
      weight: look.weight.caption,
      colour: accent ? 'var(--accent)' : look.ink,
      font: accent && plain ? look.display : look.font,
      italic: accent && plain,
      spacing: accent && plain ? 0 : look.spacing,
      upper: accent && plain ? false : look.upper,
      shadow: look.shadow,
    });
  return inRow({
    id: 'caption-row',
    x: 0,
    y: 636.5 - look.captionLift,
    width: 1280,
    height: 0,
    align: 'center',
    child: {
      type: 'group',
      id: 'caption',
      hug: true,
      fitWidth: 1200,
      children: [
        {
          type: 'repeat',
          id: 'caption-parts',
          each: 'caption.parts',
          max: 24,
          layout: { direction: 'row', gap: 0 },
          item: {
            type: 'group',
            id: 'caption-part',
            hug: true,
            layout: { direction: 'row', gap: 0 },
            children: [
              {
                type: 'rect',
                id: 'caption-space',
                x: 0,
                y: 0,
                width: `item.space ? ${Math.round(size * (0.26 + look.spacing))} : 0`,
                height: 1,
              },
              word('caption-plain', false),
              word('caption-accent', true),
            ],
          },
        },
      ],
    },
  });
}

/** The pack of a set's thumbnail. */
function setThumbnail(look: SetLook): StylePackManifest {
  const big = look.fcPlate === null ? 152 : 132;
  const top = look.fcPlate === null ? 8 : 14;
  return builtinManifest({
    styleId: `thumbnail.${look.id}`,
    type: 'thumbnail',
    name: look.name,
    description: look.description,
    box: { width: 1280, height: 720, resize: 'scale' },
    place: { x: 0, y: 0 },
    params: PARAMS,
    vars: {
      resSize: `result.kind == 'sb' ? 110 : ${big}`,
      resTop: `result.kind == 'sb' ? 30 : ${top}`,
    },
    root: [
      ...halves(look),
      result(look),
      stars(look),
      pp(look),
      ...pills(look),
      title(look),
      ...grade(look),
      ...accuracy(look),
      ...player(look),
      caption(look),
    ],
  });
}

export const THUMBNAIL_ARC = setThumbnail(ARC_LOOK);
export const THUMBNAIL_BLOCK = setThumbnail(BLOCK_LOOK);
export const THUMBNAIL_HAIRLINE = setThumbnail(HAIRLINE_LOOK);
export const THUMBNAIL_ARCADE = setThumbnail(ARCADE_LOOK);
