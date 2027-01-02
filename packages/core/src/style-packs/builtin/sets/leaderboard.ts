import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { MODS_TEXT_FLOOR, NAME_TEXT, rankRoom } from '../leaderboard-shared.ts';
import { PLACEHOLDER_TONES, onChip, standInPicture } from '../shared.ts';
import { FIT_WIDTH } from './fit.ts';
import { boxAndPlace } from './geometry.ts';
import {
  GLIDING_PP,
  TOTAL_SCORE,
  boardParams,
  boardRows,
  boardVars,
  dimmedPart,
  endingPair,
  nameBeforePp,
  ppRoom,
  setBoardRoot,
  rowContent,
} from './leaderboard-board.ts';
import { FOLLOW_DECLARATION } from '../leaderboard-follow.ts';
import { leaderboardBrackets } from './leaderboard-brackets.ts';
import { leaderboardLines } from './leaderboard-lines.ts';
import { MODS_ON_ONE_LINE, ONE_LINE_OF_MODS, modLines } from './leaderboard-mods.ts';
import { modIconsGroup } from './mod-icons.ts';
import type { ModBadgeLook } from './mod-icons.ts';
import { leaderboardSlabs } from './leaderboard-slabs.ts';
import { leaderboardPaper } from './paper-leaderboard.ts';
import { CUT_COLOURS, cutPlate } from '../cut-draw.ts';
import { GEM_FACETS_PARAM, gemOr, gemRow, insetCut, settingTone, whenGem } from '../gem-draw.ts';
import {
  platePalette,
  readableOn,
  readableVars,
  rowInks,
  setLabel,
  setManifest,
  setText,
} from './tokens.ts';
import type { LeaderboardBlocks, LeaderboardCut, LeaderboardPlain } from './leaderboard-tokens.ts';
import type { SetTokens } from './token-types.ts';

/** The rows of a leaderboard that have a profile picture: plain, or on blocks. */
type Rows = LeaderboardPlain | LeaderboardBlocks | LeaderboardCut;

/**
 * How much higher the grade stands on the picture in the fonts whose capitals reach lower than
 * those of the looks' own, so that it does not hang off the picture.
 */
const GRADE_LIFT =
  "(theme.numbersFont == 'saira-semi-condensed' or theme.numbersFont == 'outfit' ? 0 : 1)";

/** How much higher the initial stands on the picture, clear of the lifted grade in the tallest font. */
const INITIAL_LIFT = "(theme.numbersFont == 'newsreader' ? 1 : 0)";

/** The least space between the misses and the texts beside them, px. */
const MISSES_APART = 2;
/**
 * The least space between the combo and fewer than five digits of misses, px: Facet's own font
 * leaves two tabular digits only 0.37 px, and a wider space would shrink them.
 */
const MISSES_CLEAR = 0.25;

/** A row whose accuracy is written as 100.00 and has misses. */
const PERFECT_BESIDE_MISSES = 'item.count.miss > 0 and length(item.accuracy.text) > 5';

/** The `Mods gap` option: the space between the pp column and the mods column. */
const MODS_GAP_KEY = 'modsGap';

/** The most the gap can be, px; there is no room for the name beyond it. */
const MODS_GAP_MAX = 20;

/** The variable that holds how far the option moves the columns from where the tokens put them. */
const GAP_SHIFT = 'var(--gapShift)';

/** The option, whose default is the gap the tokens' distances were made at. */
function modsGapParam(gap: number): StyleParam {
  return {
    key: MODS_GAP_KEY,
    kind: 'number',
    label: 'Mods gap',
    default: gap,
    min: 0,
    max: MODS_GAP_MAX,
    step: 1,
    unit: 'px',
    help: 'The space between the pp and the mods column.',
  };
}

/** A text of a row, vertically centred on `y` (an expression of the row's variables). */
function cell(
  tokens: SetTokens,
  spec: Omit<Parameters<typeof setText>[1], 'shadow' | 'weight'> & { readonly weight?: number },
): StyleNode {
  return setText(tokens, { ...spec, weight: spec.weight ?? 600 });
}

/** The variables of the texts' colours on the plates (`rowInks`); `Live` is the play's row. */
function plateInks(tokens: SetTokens, shape: LeaderboardBlocks | LeaderboardCut) {
  const { onLight, raised } = platePalette(tokens);
  const cut = shape.kind === 'cut';
  const live = cut ? 'theme.accent' : 'theme.text';
  const miss = { colour: 'theme.judgement.miss', stays: 'theme.edited.judgement.miss' };
  const inks = rowInks(miss);
  return {
    ...inks,
    rank: cut ? inks.ink : readableOn(raised, 'theme.text', { stays: 'theme.edited.text' }),
    inkLive: readableOn(live, onLight),
    ...readableVars('mutedLive', live, shape.liveMuted, {
      least: shape.liveContrast.muted,
      keep: 0.3,
    }),
    ...(shape.kind === 'cut'
      ? {
          ...readableVars('missOnAccent', live, shape.liveMiss, {
            least: shape.liveContrast.miss,
            keep: 0.5,
          }),
          missLive: `(${miss.stays} ? ${miss.colour} : var(--missOnAccent))`,
        }
      : readableVars('missLive', live, miss.colour, {
          least: shape.liveContrast.miss,
          keep: 0.5,
          stays: miss.stays,
        })),
    rankLive: readableOn('theme.accent', onLight),
  };
}

const plateInkOf = (name: 'ink' | 'muted' | 'miss' | 'rank'): string =>
  `item.live ? var(--${name}Live) : var(--${name})`;

/** The grade of a row: its colour, at the place and the width the caller gives. */
function gradeCell(
  tokens: SetTokens,
  spec: {
    readonly id: string;
    readonly visible: string;
    readonly x: number;
    readonly y: number | string;
    readonly align: 'right' | 'center';
    readonly maxWidth: number;
  },
): StyleNode {
  return cell(tokens, {
    ...spec,
    text: '{item.grade}',
    size: 14,
    weight: 900,
    colour: '#ffffff',
    tint: 'item.grade.colour',
    shrink: 'both',
    minShrink: 0.4,
  });
}

/** The row's picture: a stand-in on a tone of the name, its initial, and the profile picture. */
function pictureNodes(tokens: SetTokens, shape: Rows): StyleNode {
  const { row } = tokens.leaderboard;
  const { avatar } = shape;
  const side = avatar.side;
  return {
    type: 'group',
    id: 'picture',
    visible: 'var(--avatars)',
    x: avatar.x,
    y: (row.height - side) / 2,
    width: side,
    height: side,
    children: standInPicture({
      avatar: 'item.avatar',
      side,
      radius: avatar.radius,
      fill: `pick(mod(hash(item.name), ${PLACEHOLDER_TONES.length}), ${PLACEHOLDER_TONES.join(', ')})`,
      initial: setText(tokens, {
        id: 'initial',
        visible: 'item.avatar == null',
        text: "{initial(item.name) ?? '?'}",
        x: side / 2,
        y:
          shape.kind === 'plain'
            ? side / 2 - avatar.initialLift
            : `${side / 2 - avatar.initialLift} - ${INITIAL_LIFT}`,
        align: 'center',
        size: 17,
        weight: 800,
        colour: platePalette(tokens).smallInk,
      }),
    }),
  };
}

const ROW_STONE_GAP = 1.5;
const ROW_RANK_SHIFT = 4;

function rowStone(cut: number, y: number, height: number): StyleNode[] {
  const inner = insetCut(cut, ROW_STONE_GAP);
  const box = {
    x0: ROW_STONE_GAP,
    y0: ROW_STONE_GAP,
    x1: `(var(--contentWidth)) - ${ROW_STONE_GAP}`,
    y1: height - ROW_STONE_GAP,
    cut: { tl: inner, br: inner },
  };
  const sizes = { bright: 22, bottom: 3, right: 6, dark: 13 };
  return gemRow('own', box, 'theme.accent', sizes).map((node) =>
    whenGem({ ...node, y, visible: 'item.live' }),
  );
}

/** One row's content at full size, in a group the row shrinks when many rows are shown. */
function content(tokens: SetTokens, shape: Rows): StyleNode {
  const { row, upper, lower } = tokens.leaderboard;
  const { fromRight, comboGives, mods, rank } = shape;
  // The columns left of the mods (the pp, the accuracy, the combo, the misses) keep their distance
  // from the mods, so that they move with the option that sets the space between them (plain rows).
  const apart = (from: number): string =>
    shape.kind === 'plain' ? `(${from} + ${GAP_SHIFT})` : String(from);
  const right = (from: number): string => `var(--contentWidth) - ${apart(from)}`;
  const misses = '(item.count.miss ?? 0)';
  const tenThousands = 2 * comboGives.thousands - comboGives.hundreds;
  const comboGivesNow = `(${misses} >= 10000 ? ${tenThousands} : ${misses} >= 1000 ? ${comboGives.thousands} : ${misses} >= 100 ? ${comboGives.hundreds} : 0)`;
  const comboRight = `${right(fromRight.combo)} - ${comboGivesNow}`;
  // On blocks the play's row turns them over: its ink goes dark where the others' is light.
  const plain = shape.kind === 'plain';
  const text = plain ? 'theme.text' : plateInkOf('ink');
  const muted = plain ? 'theme.muted' : plateInkOf('muted');
  const plates: StyleNode[] =
    shape.kind === 'plain'
      ? []
      : shape.kind === 'cut'
        ? [
            cutPlate('body-block', {
              y: (row.height - shape.height) / 2,
              width: 'var(--contentWidth)',
              height: shape.height,
              cut: shape.cut,
              fill: 'item.live ? theme.accent : theme.surface',
              line: `item.live ? (${gemOr(settingTone('theme.accent'), 'theme.accent')}) : ${CUT_COLOURS.dark}`,
            }),
            ...rowStone(shape.cut, (row.height - shape.height) / 2, shape.height),
          ]
        : [
            {
              type: 'rect',
              id: 'rank-block',
              y: (row.height - shape.height) / 2,
              width: shape.rankCell,
              height: shape.height,
              fill: `item.live ? theme.accent : ${platePalette(tokens).raised}`,
            },
            {
              type: 'rect',
              id: 'body-block',
              x: shape.rankCell,
              y: (row.height - shape.height) / 2,
              width: `var(--contentWidth) - ${shape.rankCell}`,
              height: shape.height,
              fill: 'item.live ? theme.text : theme.surface',
            },
          ];
  // Blocks have a block of their own colour where the rank stands.
  const onRankBlock = (node: StyleNode): StyleNode =>
    shape.kind === 'plain' || shape.kind === 'cut' ? node : onChip(node);
  const modBadge: ModBadgeLook = {
    fill: platePalette(tokens).raised,
    text: (spec) =>
      onChip(
        setText(tokens, {
          ...spec,
          align: 'center',
          size: 10,
          weight: 800,
          shrink: 'both',
          colour: tokens.palette.neutral,
        }),
      ),
  };
  return rowContent(tokens, [
    ...plates,
    dimmedPart([
      onRankBlock(
        cell(tokens, {
          id: 'rank',
          text: '{item.rank.text}',
          // In a gem the play's rank stands clear of the lit corner.
          x:
            shape.kind === 'cut'
              ? `item.live ? (${gemOr(rank.x + ROW_RANK_SHIFT, rank.x)}) : ${rank.x}`
              : rank.x,
          y: 'var(--rankY)',
          align: 'center',
          size: rank.size,
          weight: 800,
          colour: plain ? 'theme.muted' : plateInkOf('rank'),
          maxWidth: rankRoom(rank.maxWidth, rank.tightWidth),
        }),
      ),
      pictureNodes(tokens, shape),
      // On the picture's corner the grade ends at its right edge and is squeezed to the picture's
      // width, so that the widest one stays on the picture; without pictures it sits under the
      // rank, squeezed to the rank's room.
      // Without a profile picture the grade stands on the stand-in's tone.
      onChip(
        gradeCell(tokens, {
          id: 'grade',
          visible: 'var(--avatars)',
          x: shape.grade.withAvatar.x,
          y:
            shape.kind === 'plain'
              ? shape.grade.withAvatar.y
              : `${shape.grade.withAvatar.y} - ${GRADE_LIFT}`,
          align: 'right',
          maxWidth: shape.avatar.side - 8,
        }),
        'item.avatar == null',
      ),
      gradeCell(tokens, {
        id: 'grade-bare',
        visible: 'not var(--avatars)',
        x: shape.grade.without.x,
        y: shape.grade.without.y,
        align: 'center',
        maxWidth: shape.grade.without.maxWidth,
      }),
      endingPair('name-line', [
        cell(tokens, {
          id: 'name',
          text: NAME_TEXT,
          x: 'var(--nameX)',
          y: upper,
          size: 17,
          weight: 700,
          colour: text,
          ...nameBeforePp('var(--nameX)', `${apart(fromRight.pp)} + ${ppRoom(18, true)}`),
          ...(tokens.capitals ? { uppercase: true } : {}),
        }),
        cell(tokens, {
          id: 'pp',
          // The play's row writes the gliding pp of the pp element.
          text: `{item.pp == null ? '—' : thousands(${GLIDING_PP})}pp`,
          x: right(fromRight.pp),
          y: upper,
          align: 'right',
          size: 18,
          weight: 800,
          colour: text,
          tabular: true,
        }),
      ]),
      endingPair('score-line', [
        cell(tokens, {
          id: 'score',
          text: TOTAL_SCORE,
          x: 'var(--nameX)',
          y: lower,
          size: 14,
          colour: muted,
          tabular: true,
          endBefore: { node: 'combo', gap: 5 },
          shrink: 'both',
        }),
        cell(tokens, {
          id: 'combo',
          text: "{thousands(item.combo.max) + 'x'}",
          x: comboRight,
          y: lower,
          align: 'right',
          size: 14,
          colour: muted,
          tabular: true,
        }),
      ]),
      cell(tokens, {
        id: 'misses',
        visible: 'item.count.miss > 0',
        text: '{item.count.miss}',
        x: right(fromRight.miss),
        y: lower,
        align: 'right',
        size: 14,
        weight: 700,
        colour: plain ? 'theme.judgement.miss' : plateInkOf('miss'),
        tabular: true,
        maxWidth: `${misses} >= 10000 ? ${fromRight.combo + tenThousands - fromRight.miss - MISSES_APART} : ${fromRight.combo - fromRight.miss - MISSES_CLEAR} + ${comboGivesNow}`,
        shrink: 'both',
      }),
      cell(tokens, {
        id: 'accuracy',
        text: '{item.accuracy.text}%',
        x: right(fromRight.pp),
        y: lower,
        align: 'right',
        size: 14,
        colour: muted,
        tabular: true,
        // 0 is no limit: only a perfect accuracy beside misses shrinks, the others keep their size.
        maxWidth: `${PERFECT_BESIDE_MISSES} ? ${fromRight.miss - fromRight.pp - MISSES_APART} : 0`,
        shrink: 'both',
      }),
      modIconsGroup({
        x: `var(--contentWidth) - ${fromRight.mods}`,
        y: (row.height - mods.height) / 2,
        column: mods.width,
        height: mods.height,
        visible: `item.hasModIcons and ${ONE_LINE_OF_MODS}`,
        max: MODS_ON_ONE_LINE,
        badge: modBadge,
      }),
      onChip({
        type: 'group',
        id: 'mods',
        visible: `item.mods != '' and item.hasModIcons != true and ${ONE_LINE_OF_MODS}`,
        x: `var(--contentWidth) - ${fromRight.mods}`,
        y: (row.height - mods.height) / 2,
        width: mods.width,
        height: mods.height,
        children: [
          {
            type: 'rect',
            id: 'mods-plate',
            width: mods.width,
            height: mods.height,
            fill: platePalette(tokens).raised,
          },
          setText(tokens, {
            id: 'mods-text',
            // A long combination is shrunk evenly to the plate, then cut with an ellipsis.
            text: '{item.mods}',
            x: mods.width / 2,
            y: mods.height / 2 + 0.5,
            align: 'center',
            size: 10,
            weight: 800,
            maxWidth: mods.width - 2 * mods.padding,
            shrink: 'x',
            minShrink: MODS_TEXT_FLOOR,
            overflow: 'ellipsis',
            colour: tokens.palette.neutral,
          }),
        ],
      }),
      ...modLines({
        x: `var(--contentWidth) - ${fromRight.mods}`,
        width: mods.width,
        inner: mods.width - 2 * mods.padding,
        align: 'center',
        lines: 4,
        middle: 23,
        size: 10,
        text: (spec) => setText(tokens, { ...spec, weight: 800, colour: tokens.palette.neutral }),
        plate: (spec) => ({
          type: 'rect',
          id: 'mod-lines-plate',
          ...spec,
          width: mods.width,
          fill: platePalette(tokens).raised,
        }),
        plateHeight: plain ? 43 : 40,
        iconsHeight: 41,
        badge: modBadge,
        speedInk: muted,
      }),
    ]),
  ]);
}

/**
 * The live leaderboard as plain rows with no plate: the rank, a square picture with the grade at
 * its corner, the name with the score and combo under it, the pp and accuracy, the mods. The
 * play being shown has a bar at its left and the full colour; the others are dimmed. Rows glide
 * when a rank changes, and the footer says how the board is sorted.
 */
export function leaderboardSet(tokens: SetTokens): StylePackManifest {
  const { footer, row, shape } = tokens.leaderboard;
  if (shape.kind === 'lines') return leaderboardLines(tokens, shape);
  if (shape.kind === 'bracket') return leaderboardBrackets(tokens, shape);
  if (shape.kind === 'slabs') return leaderboardSlabs(tokens, shape);
  if (shape.kind === 'paper') return leaderboardPaper(tokens, shape);
  const { nameX, rank, footerItalic } = shape;
  return setManifest(tokens, 'leaderboard', {
    follow: FOLLOW_DECLARATION,
    description: 'Plain rows with a profile picture, the grade, the pp and the accuracy.',
    ...boxAndPlace('leaderboard'),
    params: boardParams(
      true,
      tokens.leaderboard.otherRows,
      shape.kind === 'plain'
        ? [modsGapParam(shape.modsGap)]
        : shape.kind === 'cut'
          ? [GEM_FACETS_PARAM]
          : [],
    ),
    vars: {
      ...boardVars(tokens),
      ...(shape.kind === 'plain'
        ? { gapShift: `var(--${MODS_GAP_KEY}) - ${shape.modsGap}` }
        : plateInks(tokens, shape)),
      nameX: `var(--avatars) ? ${nameX.withAvatar} : ${nameX.without}`,
      // Without pictures the rank moves up and the grade sits under it.
      rankY: `var(--avatars) ? ${rank.withAvatarY} : ${rank.withoutY}`,
    },
    root: setBoardRoot([
      ...boardRows(
        [
          ...(shape.kind === 'plain'
            ? [
                {
                  type: 'rect',
                  id: 'mark',
                  visible: 'item.live',
                  y: `(var(--rowHeight) - ${shape.markHeight} * var(--shrink)) / 2`,
                  width: shape.mark,
                  height: `${shape.markHeight} * var(--shrink)`,
                  fill: 'theme.accent',
                } satisfies StyleNode,
              ]
            : []),
          // On blocks and cut plates the play's row is filled with another colour.
          shape.kind === 'plain'
            ? content(tokens, shape)
            : onChip(content(tokens, shape), 'item.live'),
        ],
        {
          left: row.left,
          height: row.height,
          // The break stands in the column of the pictures: where the pictures are not shown, at the names.
          x: `var(--avatars) ? ${shape.avatar.x + shape.avatar.side / 2} : ${nameX.without}`,
          colour: 'theme.muted',
        },
      ),
      ...(shape.kind === 'plain'
        ? []
        : [
            {
              type: 'rect',
              id: 'footer-block',
              visible: 'var(--footer) and leaderboard.order != null',
              y: 'var(--listRows) * var(--rowHeight)',
              width: FIT_WIDTH,
              height: footer,
              fill: 'theme.surface',
            } satisfies StyleNode,
          ]),
      setLabel(tokens, {
        id: 'footer',
        visible: 'var(--footer) and leaderboard.order != null',
        text: 'Sorted by {leaderboard.order}',
        x: `${FIT_WIDTH} / 2`,
        y: `var(--listRows) * var(--rowHeight) + ${footer / 2}`,
        align: 'center',
        size: 14,
        ...(shape.kind === 'plain' ? {} : { colour: 'var(--muted)' }),
        italic: footerItalic,
      }),
    ]),
  });
}
