/**
 * The thumbnail styles of the looks (`LOOK_IDS`): one layout and a thumbnail look for each. The
 * picture runs in two halves, a result in the upper left corner, the star rating and the pp
 * across the top, a rule with the combo, the difficulty and the BPM on it, the title, a big
 * grade, the accuracy and the place, the player's picture, name and mods, and a caption at the
 * foot whose words in `{…}` are in the accent. What a set changes is in `thumbnail-set-looks.ts`.
 */

import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { ACCENT_PARAM, builtinManifest, oneLine } from '../shared.ts';
import { titleY } from './font-lifts.ts';
import { avatar } from './thumbnail-parts.ts';
import { STARS_END, stars } from './thumbnail-stars.ts';
import type { LookId } from '../../../theme/looks.ts';
import { LOOK_IDS } from '../../../theme/looks.ts';
import type { SetLook } from './thumbnail-set-looks.ts';
import { THUMBNAIL_LOOKS } from './thumbnail-set-looks.ts';
import { brackets, cornerBrackets } from '../bracket-draw.ts';
import { CUT_COLOURS, CUT_INSET, CUT_STROKE, cutPoints } from '../cut-draw.ts';
import { avatarBrackets, gradeBrackets, ruleTicks } from './thumbnail-bracket.ts';
import { halves, inRow, plateOf, setText } from './thumbnail-set-plates.ts';
import {
  avatarFrame,
  gradeOnPaper,
  namePlateOnPaper,
  ppOnPaper,
  ruleInk,
} from './thumbnail-paper.ts';
import { MODS_SIZE_PARAM, modsRows } from './thumbnail-set-mods.ts';

const PARAMS: StyleParam[] = [ACCENT_PARAM, MODS_SIZE_PARAM];

/** The share of its size that the second line of the result and of the pp take. */
const SUB_SHARE = 0.42;
const FC_PP_SHARE = 0.46;

/**
 * Where the right-hand texts end (the pp and the bpm); the pp has the room between the stars
 * (`STARS_END`) and that edge. A pp with more digits than a ranked play has is shrunk to fit it
 * and never runs into the stars.
 */
const PP_RIGHT = 1238;
const PP_GAP = 8;
/** The least the pp is shrunk to (a share of its size). */
const PP_MIN_SHRINK = 0.5;
/**
 * What a letter of the pp's unit takes, in sizes of the text: the widest advance of a letter in
 * any bundled font, at the weight and size the unit is drawn in, as the renderer measures it. A
 * theme may choose any bundled font, so the room is that of the widest. Only the look that sets
 * `ppUnitSize` has a unit of its own, and the number holds for the size and weight that look draws
 * it in; another size or weight has to be measured again. The measurer counts the distance of the
 * text's shadow in its width, so the unit's room adds it.
 */
const PP_UNIT_ADVANCE = 0.631;
/**
 * How far the pp's smaller unit stands below the number's baseline, as a share of the size they differ
 * by (the unit sits on the same baseline).
 */
const PP_UNIT_DROP = 0.22;

/**
 * The room the difficulty label has: it is centred on the thumbnail and this wide with its
 * padding, which leaves the combo label on its left and the BPM label on its right their room.
 * A longer name is shrunk to fit, and cut with an ellipsis where even the least shrink is too
 * wide.
 */
const DIFF_ROOM = 520;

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
      setText({
        outline: look.outline,
        id: 'result-text',
        role: 'numbers',
        text: '{result.text}',
        x: 0,
        y: 'var(--resSize) / 2',
        size: 'var(--resSize)',
        weight: look.weight.big,
        colour: ink('text'),
        shadow: look.shadow,
        extra: { letterSpacing: `${look.bigSpacing} * var(--resSize)` },
      }),
      setText({
        outline: look.outline,
        id: 'result-sub',
        role: 'numbers',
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

/** The pp at the right edge, and under it the pp of a full combo when the play was not one. */
function pp(look: SetLook): StyleNode {
  const plated = look.ppPlate !== null;
  const padX = plated ? 18 : 0;
  const padTop = plated ? 6 : 0;
  const showFc = "result.kind != null and result.kind != 'fc' and token.fcpp != null";
  const fcSize = Math.round(110 * FC_PP_SHARE * 10) / 10;
  const room = PP_RIGHT - padX - STARS_END - PP_GAP - padX;
  const fit = { maxWidth: room, shrink: 'both', minShrink: PP_MIN_SHRINK };
  // A unit of its own is a text at the right end on the number's baseline; the number ends before it.
  const unitSize =
    look.ppUnitSize === undefined ? null : Math.round(110 * look.ppUnitSize * 10) / 10;
  // The renderer counts the distance of a text's shadow in its width.
  const shadow =
    look.numberShadow === null ? 0 : Math.hypot(look.numberShadow.x, look.numberShadow.y);
  const unitWidth =
    unitSize === null ? 0 : Math.ceil(unitSize * look.ppUnit.length * PP_UNIT_ADVANCE + shadow);
  const text = setText({
    outline: look.outline,
    id: 'pp-text',
    role: 'numbers',
    text: unitSize === null ? `{token.pp}${look.ppUnit}` : '{token.pp}',
    x: -unitWidth,
    y: 55,
    size: 110,
    weight: look.weight.mid,
    colour: look.ink,
    align: 'right',
    spacing: look.bigSpacing,
    shadow: look.numberShadow,
    extra: { ...fit, maxWidth: room - unitWidth },
  });
  const unit =
    unitSize === null
      ? []
      : [
          setText({
            outline: look.outline,
            id: 'pp-unit',
            role: 'numbers',
            text: look.ppUnit,
            x: 0,
            y: 55 + Math.round((110 - unitSize) * PP_UNIT_DROP * 10) / 10,
            size: unitSize,
            weight: look.weight.mid,
            colour: look.ink,
            align: 'right',
            shadow: look.numberShadow,
          }),
        ];
  const fcText = setText({
    outline: look.outline,
    id: 'pp-fc',
    role: 'numbers',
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
  });
  const { paper } = look;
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
      ...(paper === undefined
        ? [text, ...unit, fcText]
        : [...ppOnPaper(paper, text, 'pp'), ...ppOnPaper(paper, fcText, 'fc')]),
    ],
  };
}

/** The three labels on the rule: the combo, the difficulty and the BPM. */
function pills(look: SetLook): StyleNode[] {
  const { pill, paper } = look;
  const padX = paper === undefined ? 20 + (pill.border?.width ?? 0) : paper.pill.padX;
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
      ...(paper === undefined
        ? {}
        : { ink: { id: `${id}-plate-ink`, off: paper.pill.off, fill: paper.secondInk } }),
      children: [
        setText({
          outline: look.outline,
          id: `${id}-text`,
          role: 'body',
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
        ...(look.bracket === undefined
          ? []
          : cornerBrackets(`${id}-br`, { ...look.bracket.label, padLeft: padX, height: 52 })),
      ],
    });
  const row = (
    id: string,
    x: number,
    width: number,
    align: 'start' | 'center' | 'end',
    child: StyleNode,
  ) => inRow({ id, x, y: 240, width, height: 52, align, child });
  const rule: StyleNode = {
    type: 'rect',
    id: 'rule',
    x: 18,
    y: 264,
    width: 1244,
    height: look.rule.height,
    fill: look.rule.colour,
  };
  return [
    ...(paper === undefined ? [] : [ruleInk(paper, rule)]),
    rule,
    ...(look.bracket === undefined
      ? []
      : [ruleTicks(look.bracket, { x: rule.x as number, y: rule.y as number })]),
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
    row(
      'bpm-row',
      0,
      PP_RIGHT,
      'end',
      label('bpm', `{token.bpm}${look.bpmUnit}`, 'token.bpm != null'),
    ),
  ];
}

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
/** The top of the title's box, before its font's lift. */
const TITLE_TOP = 306;
/** The size of the title at its largest, and the height of the box it fills. */
const TITLE_SIZE = 58;

/**
 * The title, centred under the rule: it breaks into lines at the box's width and is shrunk until
 * the lines fit between the rule and the player row (an ellipsis ends it when the least size is
 * not enough).
 */
function title(look: SetLook): StyleNode {
  const node = setText({
    outline: look.outline,
    id: 'title',
    visible: 'token.title != null',
    text: '{token.title}',
    x: TITLE_LEFT,
    y: TITLE_TOP,
    size: TITLE_SIZE,
    weight: look.weight.title,
    colour: look.ink,
    align: 'center',
    role: 'display',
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
      maxHeight: PLAYER_TOP - TITLE_GAP - TITLE_TOP,
      shrink: 'both',
      minShrink: 0.35,
    },
  });
  // Its font raises it and gives it the room it is raised by.
  return { ...node, ...titleY('display', TITLE_TOP, TITLE_SIZE, PLAYER_TOP - TITLE_GAP) };
}

/** Where the big grade's letters start. */
const GRADE_X = 60;
/** The width of the column the big grade has: from its left edge to the widest accuracy (100.00%) at its right. */
const GRADE_COLUMN = 250;
/** The width of two letters or more: narrower, so that they keep a gap to the accuracy (a letter has its own room in the column). */
const GRADE_COLUMN_PAIR = 226;

/**
 * The right edge of what the big grade may take: the column of its letters (and the second ink's
 * copy of them, the brackets round them), or its block.
 */
function gradeEnd(look: SetLook): number {
  const { block, pairWidth } = look.grade;
  if (block !== null) {
    const { diamond } = block;
    return diamond === undefined
      ? block.x + block.width
      : block.x + block.width / 2 + diamond.side / 2;
  }
  const letters = GRADE_X + Math.max(GRADE_COLUMN, pairWidth ?? GRADE_COLUMN_PAIR);
  const frame = look.bracket === undefined ? 0 : look.bracket.grade.x + look.bracket.grade.width;
  return Math.max(letters + (look.paper?.grade.off ?? 0), frame);
}

/** The big grade, on a block of its own in Block. */
function grade(look: SetLook): StyleNode[] {
  const { block } = look.grade;
  const visible = 'token.grade != null';
  if (block === null) {
    const letters = setText({
      outline: look.outline,
      id: 'grade',
      role: 'numbers',
      visible,
      text: '{token.grade}',
      x: GRADE_X,
      y: 465,
      // Two letters may have a size of their own, the one that fills their column (see the look).
      size:
        look.grade.pairSize === null
          ? 330
          : `match(length(token.grade), 1, 330, ${look.grade.pairSize})`,
      weight: look.weight.big,
      colour: look.grade.colour,
      shadow: look.shadow,
      // A grade of two letters is shrunk to the column left of the accuracy, never under it.
      extra: {
        maxWidth: `match(length(token.grade), 1, ${GRADE_COLUMN}, ${look.grade.pairWidth ?? GRADE_COLUMN_PAIR})`,
        shrink: 'both',
      },
    });
    if (look.bracket !== undefined) return [letters, gradeBrackets(look.bracket)];
    return look.paper === undefined ? [letters] : gradeOnPaper(look.paper, letters);
  }
  const { diamond } = block;
  return [
    diamond === undefined
      ? {
          type: 'rect',
          id: 'grade-plate',
          visible,
          x: block.x,
          y: block.y,
          width: block.width,
          height: block.height,
          fill: block.fill,
        }
      : {
          type: 'polygon',
          id: 'grade-plate',
          visible,
          x: block.x + block.width / 2 - diamond.side / 2,
          y: block.y + block.height / 2 - diamond.side / 2,
          points: [
            [diamond.side / 2, 0],
            [diamond.side, diamond.side / 2],
            [diamond.side / 2, diamond.side],
            [0, diamond.side / 2],
          ],
          fill: block.fill,
          stroke: { width: diamond.line, colour: diamond.colour, join: 'miter' },
        },
    setText({
      outline: look.outline,
      id: 'grade',
      role: 'numbers',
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
    setText({
      outline: look.outline,
      id: 'acc',
      role: 'numbers',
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
        setText({
          outline: look.outline,
          id: 'rank-text',
          role: 'numbers',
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

/** The plate behind the player's name, with the bar at its left; the plate of paper has the second ink beside it. */
function namePlate(look: SetLook, name: SetLook['nameBox']): StyleNode[] {
  const place = { x: 718, y: 398, width: 470, height: 72 };
  if (look.paper !== undefined) return namePlateOnPaper(look.paper, place);
  const visible = 'token.player != null';
  const plate: StyleNode[] =
    name.cut !== undefined
      ? [
          {
            type: 'polygon',
            id: 'name-plate',
            visible,
            x: 718,
            y: 398,
            points: cutPoints(470, 72, name.cut, 'br', CUT_INSET),
            fill: name.fill ?? '#111111',
            stroke: { width: CUT_STROKE, colour: CUT_COLOURS.outline, join: 'miter' },
          },
        ]
      : name.lean > 0
        ? [
            {
              type: 'polygon',
              id: 'name-plate',
              visible,
              x: 718,
              y: 398,
              points: [
                [name.lean, 0],
                [470, 0],
                [470 - name.lean, 72],
                [0, 72],
              ],
              fill: name.fill ?? '#111111',
            },
          ]
        : name.fill === null
          ? []
          : [{ type: 'rect', id: 'name-plate', visible, ...place, fill: name.fill }];
  const bar: StyleNode[] =
    name.bar === null
      ? []
      : name.cut !== undefined
        ? [
            {
              type: 'polygon',
              id: 'name-bar',
              visible,
              x: 718,
              y: 398,
              points: [
                [0, 0],
                [name.cut + 4, 0],
                [0, name.cut + 4],
              ],
              fill: name.bar.colour,
            },
          ]
        : [
            {
              type: 'rect',
              id: 'name-bar',
              visible,
              x: 718,
              y: 398,
              width: name.bar.width,
              height: 72,
              fill: name.bar.colour,
            },
          ];
  const frame: StyleNode[] =
    look.bracket === undefined
      ? []
      : [brackets('name-br', { ...place, ...look.bracket.name, visible })];
  return [...plate, ...bar, ...frame];
}

/** The player: the picture with the country under it, and the name and the mods beside it. */
function player(look: SetLook): StyleNode[] {
  const { nameBox: name, avatar: face, country } = look;
  const barWidth = name.bar?.width ?? name.reserve ?? 0;
  const { paper } = look;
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
      ...(face.cut === undefined ? {} : { cut: face.cut }),
      ...(paper === undefined ? {} : { under: avatarFrame(paper, AVATAR_SIZE) }),
      ...(look.bracket === undefined
        ? {}
        : { over: [avatarBrackets(look.bracket.avatar, AVATAR_SIZE)] }),
    }),
    {
      ...plateOf({
        id: 'country',
        visible: 'token.country != null',
        plate: { fill: country.fill, border: null, radius: country.radius ?? 4, lean: 0 },
        padX: COUNTRY_PAD_X,
        height: 34,
        children: [
          setText({
            outline: look.outline,
            id: 'country-text',
            role: 'body',
            text: '{token.country}',
            x: 0,
            y: 17,
            size: 22,
            weight: country.weight ?? 700,
            colour: country.ink,
            spacing: 0.06,
          }),
        ],
      }),
      // On a plate the code overlaps the picture's foot; a set without one (Hairline) puts it just
      // under the picture, where it is not drawn on a picture that may be light.
      ...(country.fill === null || country.below === true
        ? { x: 544, y: PLAYER_TOP + AVATAR_SIZE + 6 }
        : { x: 594, y: 528 }),
    },
    ...namePlate(look, name),
    setText({
      outline: look.outline,
      id: 'name',
      visible: 'token.player != null',
      text: '{token.player}',
      x: textX,
      y: 434,
      size: 46,
      weight: look.weight.name,
      colour: paper === undefined ? look.ink : 'theme.text',
      role: 'display',
      italic: look.displayItalic,
      shadow: paper === undefined ? look.shadow : null,
      extra: {
        maxWidth: 470 - barWidth - 22 - 14,
        shrink: 'both',
        minShrink: 0.4,
        // On paper the name is set in the body font; its line is still placed by the display
        // font's vertical offset (`role`).
        ...(paper === undefined ? {} : { font: 'theme.body' }),
      },
    }),
    ...modsRows(look),
  ];
}

/** The middle of the thumbnail, which the caption is centred on, and the most the caption takes. */
const CAPTION_MIDDLE = 640;
const CAPTION_WIDTH = 1200;
/** The space between the grade and a caption beside it. */
const CAPTION_GRADE_GAP = 24;

/**
 * How wide the caption may be drawn: with a grade, centred and clear of the grade's room (its
 * bottom stands beside the caption's row), so that a long list of mods is drawn smaller rather
 * than into the grade.
 */
function captionRoom(look: SetLook): string {
  const beside = 2 * (CAPTION_MIDDLE - gradeEnd(look) - CAPTION_GRADE_GAP);
  return `token.grade == null ? ${CAPTION_WIDTH} : ${Math.min(CAPTION_WIDTH, beside)}`;
}

/** The caption at the foot: its runs in a row, centred, the whole row smaller when it is too wide. */
function caption(look: SetLook): StyleNode {
  const size = 66;
  const plain = look.captionAccentPlain;
  const word = (id: string, accent: boolean): StyleNode =>
    setText({
      outline: look.outline,
      id,
      visible: accent ? 'item.accent' : 'not item.accent',
      text: '{item.text}',
      x: 0,
      y: 0,
      size,
      weight: look.weight.caption,
      colour: accent ? 'var(--accent)' : look.ink,
      role: accent && plain ? 'display' : 'body',
      italic: accent && plain && look.displayItalic,
      spacing: accent && plain ? 0 : look.spacing,
      upper: accent && plain ? false : look.captionUpper,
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
      fitWidth: captionRoom(look),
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
  const root = [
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
  ];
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
    root,
  });
}

/** The thumbnail pack of each look, by look id. */
export const THUMBNAIL_BY_LOOK: Readonly<Record<LookId, StylePackManifest>> = Object.fromEntries(
  LOOK_IDS.map((id) => [id, setThumbnail(THUMBNAIL_LOOKS[id])]),
) as Record<LookId, StylePackManifest>;
