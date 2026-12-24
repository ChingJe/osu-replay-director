import type { StyleNode } from '../types.ts';
import { STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';
import { modIconsGroup } from './sets/mod-icons.ts';
import {
  ACCURACY_TEXT,
  FREE_TEXT_SHADOW,
  FREE_TEXT_VARS,
  OWN_SPEED,
  PLACEHOLDER_TONES,
  READY,
  SECONDARY_TEXT,
  SHOW_MODS_PARAM,
  SPEED_TEXT,
  builtinManifest,
  cornerMarks,
  plateNodes,
  starPoints,
  themeLabel,
  withSpeed,
} from './shared.ts';

/** The layout in pixels: the band, the items' labels and values, the picture in the middle. */
const BAR = {
  band: 66,
  labelY: 18,
  valueY: 46,
  value: 28,
  edge: 40,
  second: 190,
  middleGap: 70,
  picture: 88,
  pictureY: 6,
  nameSize: 22,
} as const;

/**
 * The room of the grade, as an expression: a letter of the value's size has the room of three
 * quarters of its size; the two letters of SS the room they take in the widest font, so that the
 * accuracy keeps the rest.
 */
const GRADE_ROOM = `match(length(grade ?? ''), 1, ${BAR.value * 0.75}, 32)`;
/**
 * The room of the accuracy: what is left between the score, which ends `BAR.second` from the
 * right edge, and the grade, after a gap of 4 px to the score and 10 px to the grade. A full
 * "100.00%" with a two-letter grade is drawn smaller only where a font is wider than the room,
 * instead of running into the score.
 */
const ACCURACY_ROOM = `${BAR.second - BAR.edge - 4 - 10} - ${GRADE_ROOM}`;

/** A small label above an item, held by its left (`left`) or right edge at `x`. */
function label(text: string, x: number | string, align: 'left' | 'right'): StyleNode {
  return {
    ...themeLabel({ id: `label-${text.toLowerCase()}`, text, y: BAR.labelY, size: 11 }),
    x,
    align,
  };
}

/** An item's value in the theme's numbers font, held by its left or right edge at `x`. */
function value(
  id: string,
  text: string,
  x: number | string,
  align: 'left' | 'right',
  colour = 'theme.text',
  fit?: string,
): StyleNode {
  return {
    type: 'text',
    id,
    text,
    x,
    y: BAR.valueY,
    align,
    valign: 'middle',
    font: 'theme.numbers',
    size: BAR.value,
    weight: 600,
    colour,
    // A value that has less room than its text is drawn smaller in both directions.
    ...(fit === undefined ? {} : { maxWidth: fit, shrink: 'both' as const }),
  };
}

/** A rank as the bar shows it: `#1,234`, or `—` when it is not known. */
const rankText = (name: string): string => `${name} == null ? '—' : '#' + thousands(${name})`;
const rank = (name: string): string => `{${rankText(name)}}`;
const PLACE_TEXT = rankText('leaderboard.liveRank');

/**
 * The mods' column, right of the BPM: its label and its values start `x` px from the left edge;
 * the acronyms are `size` px, `gap` apart; the column ends `before` px before the global rank.
 * Icons (the clip chose a skin for them) are `icon` px high.
 */
const MODS = { x: BAR.second + 78, size: 20, gap: 6, before: 16, icon: 22 } as const;

/**
 * Two lines: the middle of the mods and of the speed under them, the speed's letter size, and the
 * height of the icons, which leaves 2 px both to the label over them and to the speed.
 */
const TWO_LINES = { mods: 35.5, speed: 54, speedSize: 15, icon: 20 } as const;

/** Whether the bar draws the mods: `Show mods` on and the play has any. */
const MODS_SHOWN = 'var(--showMods) and (length(play.modList) ?? 0) > 0';

/**
 * The room the mods and the global rank share: from the mods' start to `before` px before the end
 * of the rank.
 */
const SHARED_ROOM = `box.width / 2 - ${BAR.middleGap + MODS.before + MODS.x}`;

/**
 * The widths the mods and the global rank are reckoned to want at full size, in the numbers font
 * both are written in: an acronym of two capitals with its gap (an icon is about as wide), the
 * speed after its mod, and a letter of the rank (its digits, `#` and commas). Only their ratio counts.
 * The rank keeps at least `rankLeast` of what it wants, so that it stays readable beside many mods.
 */
const WANTS = { acronym: 29, speed: 48, rankLetter: 13.5, rankLeast: 0.75 } as const;

/**
 * The room of the score: up to 8 px after the place on the leaderboard, whose letters are 17 px
 * wide in the widest font.
 */
const SCORE_ROOM = `box.width / 2 - ${BAR.middleGap + BAR.second + 8} - 17 * length(${PLACE_TEXT})`;

/** What the mods want: their acronyms (or icons) and the speed when it is the play's own. */
const MODS_WANT = `(length(play.modList) ?? 0) * ${WANTS.acronym} + (${OWN_SPEED} ? ${WANTS.speed} : 0)`;

/** What the global rank wants. */
const RANK_WANT = `length(${rankText('player.globalRank')}) * ${WANTS.rankLetter}`;

/**
 * The width of the mods' column: the share of the room they and the global rank share that is
 * theirs by what each wants, so both are drawn at full size when the room holds them both, and
 * smaller by the same share when it does not, down to the least the rank keeps (then the mods are
 * drawn smaller still). The rank is given the rest (`GLOBAL_ROOM`), so the two never meet whatever
 * the font, and a rank is drawn smaller only while the bar shows mods. Held in the variable
 * `modsColumn` (`MODS_COLUMN`), which the icons repeat many times.
 */
const MODS_ROOM = `max(1, min((${SHARED_ROOM}) * (${MODS_WANT}) / (${MODS_WANT} + ${RANK_WANT}), ${SHARED_ROOM} - ${RANK_WANT} * ${WANTS.rankLeast}))`;

/** A square icon of the bar and the gap after it, px: most skins' mod icons are about square. */
const ICON_AND_GAP = MODS.icon + 2;

/** The width of an acronym of two capitals and of a speed, at `MODS.size` in each numbers font. */
const ACRONYM_WIDTH = `match(theme.numbersFont, 'saira-semi-condensed', 22, 'jetbrains-mono', 24, 27)`;
const SPEED_WIDTH = `match(theme.numbersFont, 'saira-semi-condensed', 39, 'outfit', 43, 'jetbrains-mono', 60, 53)`;

/** How wide the mods and the speed are in one line; the speed stands `MODS.gap` from its mod. */
const ONE_LINE_WIDTH = `(play.hasModIcons ? (length(play.modList) ?? 0) * ${ICON_AND_GAP} + ${MODS.gap} : (length(play.modList) ?? 0) * (${ACRONYM_WIDTH} + ${MODS.gap})) + ${SPEED_WIDTH}`;

/**
 * Whether the speed goes on a line of its own under the mods: in one line with them it would be
 * drawn under 0.95 of its size. Held in the variable `twoLines`.
 */
const TWO_LINES_SHOWN = `${MODS_SHOWN} and ${OWN_SPEED} and (${ONE_LINE_WIDTH}) * 0.95 > var(--oneLine)`;

/** What the mods want on their own line: at least what two want, so that two keep their size. */
const LINE_WANT = `max(length(play.modList) ?? 0, 2) * ${WANTS.acronym}`;

/** The width of the speed on its own line. */
const SPEED_LINE_WIDTH = `${SPEED_WIDTH} * ${TWO_LINES.speedSize / MODS.size}`;

/** The column of two lines: the mods' share, more for the speed while the rank keeps its least. */
const TWO_LINES_ROOM = `max(1, min(max((${SHARED_ROOM}) * ${LINE_WANT} / (${LINE_WANT} + ${RANK_WANT}), ${SPEED_LINE_WIDTH}), ${SHARED_ROOM} - ${RANK_WANT} * ${WANTS.rankLeast}))`;

/** Where the speed is written in the mods' own line: it has one. */
const SPEED_IN_LINE = `${OWN_SPEED} and not var(--twoLines)`;

/** The mods' column, as the nodes read it. */
const MODS_COLUMN = 'var(--modsColumn)';

/**
 * The room of the global rank: the rest of the shared room while the bar shows mods; all it needs
 * otherwise.
 */
const GLOBAL_ROOM = `${MODS_SHOWN} ? ${SHARED_ROOM} - ${MODS_COLUMN} : box.width`;

/** The speed after the mod that sets it, as the bar writes it, `height` high from the top of the row. */
function speedText(id: string, height: number): StyleNode {
  return {
    type: 'text',
    id,
    text: SPEED_TEXT,
    x: 0,
    y: height / 2,
    valign: 'middle',
    font: 'theme.numbers',
    size: MODS.size,
    weight: 600,
    colour: SECONDARY_TEXT,
  };
}

/** The skin's icons of the mods, and the badges of those it has none for, `height` high. */
function iconsOfBar(spec: {
  readonly suffix: string;
  readonly height: number;
  readonly y: number;
  readonly visible: string;
  readonly speed?: Parameters<typeof modIconsGroup>[0]['speed'];
}): StyleNode {
  return modIconsGroup({
    x: 0,
    y: spec.y,
    column: MODS_COLUMN,
    height: spec.height,
    iconHeight: spec.height,
    gap: ICON_AND_GAP - MODS.icon,
    visible: spec.visible,
    each: 'play.modList',
    max: STYLE_PACK_LIMITS.mods,
    suffix: spec.suffix,
    badgeLetter: 9,
    badgeRoom: 8,
    badge: {
      fill: 'alpha(theme.text, 0.18)',
      text: (text) => ({
        type: 'text',
        id: text.id,
        text: text.text,
        x: text.x,
        y: text.y,
        align: 'center',
        valign: 'middle',
        font: 'theme.numbers',
        size: 13,
        weight: 700,
        maxWidth: text.maxWidth,
        shrink: 'both',
        colour: 'theme.text',
      }),
    },
    ...(spec.speed === undefined ? {} : { speed: spec.speed }),
  });
}

/**
 * The mods of the play right of the BPM: a label, then the acronyms (or the skin's icons), with the
 * speed after the mod that sets it when it is the play's own, in a row drawn smaller as a whole when
 * it is wider than its column, or with the speed on a line under them (`TWO_LINES_SHOWN`). Not drawn at all when the play has no mods, so there is no empty column.
 */
function modsColumn(): StyleNode {
  const high = MODS.size;
  return {
    type: 'group',
    id: 'mods',
    visible: MODS_SHOWN,
    x: MODS.x,
    children: [
      label('Mods', 0, 'left'),
      {
        type: 'group',
        id: 'mods-text',
        visible: 'play.hasModIcons != true',
        y: `var(--twoLines) ? ${TWO_LINES.mods - high / 2} : ${BAR.valueY - high / 2}`,
        hug: true,
        height: high,
        fitWidth: MODS_COLUMN,
        origin: [0, '50%'],
        layout: { direction: 'row', gap: MODS.gap },
        children: [
          {
            type: 'group',
            id: 'mods-run',
            hug: true,
            height: high,
            children: withSpeed(
              {
                type: 'repeat',
                id: 'mods-list',
                each: 'play.modList',
                max: STYLE_PACK_LIMITS.mods,
                layout: { direction: 'row', gap: MODS.gap },
                x: 0,
                y: 0,
                width: 0,
                height: high,
                item: {
                  type: 'text',
                  id: 'mod-acronym',
                  text: '{item.acronym}',
                  y: high / 2,
                  valign: 'middle',
                  font: 'theme.numbers',
                  size: MODS.size,
                  weight: 600,
                  colour: 'theme.text',
                },
              },
              {
                shown: SPEED_IN_LINE,
                gap: MODS.gap,
                height: high,
                speed: speedText('mods-speed', high),
              },
            ),
          },
        ],
      },
      iconsOfBar({
        suffix: '-bar',
        height: MODS.icon,
        y: BAR.valueY - MODS.icon / 2,
        visible: 'play.hasModIcons and not var(--twoLines)',
        speed: {
          shown: SPEED_IN_LINE,
          gap: MODS.gap,
          node: speedText('mods-speed-icons', MODS.icon),
        },
      }),
      iconsOfBar({
        suffix: '-bar-two',
        height: TWO_LINES.icon,
        y: TWO_LINES.mods - TWO_LINES.icon / 2,
        visible: 'play.hasModIcons and var(--twoLines)',
      }),
      {
        ...speedText('mods-speed-line', high),
        visible: 'var(--twoLines)',
        y: TWO_LINES.speed,
        size: TWO_LINES.speedSize,
        maxWidth: MODS_COLUMN,
        shrink: 'both',
      },
    ],
  };
}

/**
 * An information bar across the top of the frame, as a broadcast shows it. On a band of the theme's
 * plate, left of the middle the star rating so far (with a star in its colour) and the BPM, the
 * mods (`Show mods`; no column when the play has none), then the player's global rank; right of the
 * middle the play's place on the beatmap's leaderboard, then the score, the accuracy and the grade.
 * In the middle, over the band, a square with the player's profile picture (their initial on a tone
 * of their name while there is none), framed by corner marks in the accent, and the name under it.
 *
 * What is not known shows as `—`: the stars and the BPM without the pp calculator or timing
 * points, the ranks without the osu! API (or for Auto, or an unranked beatmap).
 */
export const MAP_INFO_BROADCAST = builtinManifest({
  styleId: 'mapInfo.broadcast',
  type: 'mapInfo',
  name: 'Broadcast bar',
  description: 'An information bar across the top with the stars, BPM, ranks, score and grade.',
  box: { width: 1000, height: 120 },
  place: { x: 460, y: 0 },
  params: [
    { key: 'corners', kind: 'boolean', label: 'Frame corners', default: true },
    { key: 'player', kind: 'boolean', label: 'Player name', default: true },
    SHOW_MODS_PARAM,
  ],
  vars: {
    ...FREE_TEXT_VARS,
    tone: `mod(hash(player.name ?? ''), ${PLACEHOLDER_TONES.length})`,
    oneLine: MODS_ROOM,
    twoLines: TWO_LINES_SHOWN,
    modsColumn: `var(--twoLines) ? ${TWO_LINES_ROOM} : var(--oneLine)`,
  },
  root: [
    {
      type: 'group',
      // Nothing shows until the play's values are known, as the old bar did.
      id: 'known',
      visible: READY,
      width: 'box.width',
      height: 'box.height',
      children: [
        ...plateNodes(undefined, { width: 'box.width', height: BAR.band }),
        label('Stars', BAR.edge, 'left'),
        value('stars', "{stars.text ?? '—'}", BAR.edge + 26, 'left'),
        {
          type: 'polygon',
          id: 'star',
          x: BAR.edge + 10,
          y: BAR.valueY,
          fill: 'stars.colour ?? theme.muted',
          points: starPoints(10),
        },
        label('BPM', BAR.second, 'left'),
        value(
          'bpm',
          "{beatmap.bpm == null ? '—' : fixed(round(beatmap.bpm), 0)}",
          BAR.second,
          'left',
        ),
        modsColumn(),
        label('Global', `box.width / 2 - ${BAR.middleGap}`, 'right'),
        value(
          'global',
          rank('player.globalRank'),
          `box.width / 2 - ${BAR.middleGap}`,
          'right',
          SECONDARY_TEXT,
          GLOBAL_ROOM,
        ),
        label('Map', `box.width / 2 + ${BAR.middleGap}`, 'left'),
        value('map', `{${PLACE_TEXT}}`, `box.width / 2 + ${BAR.middleGap}`, 'left', SECONDARY_TEXT),
        label('Score', `box.width - ${BAR.second}`, 'right'),
        value(
          'score',
          '{thousands(max(0, score))}',
          `box.width - ${BAR.second}`,
          'right',
          'theme.text',
          SCORE_ROOM,
        ),
        label('Acc', `box.width - ${BAR.edge}`, 'right'),
        {
          // The accuracy ends 10 px before the grade, whatever width the grade has.
          type: 'group',
          id: 'result',
          width: `box.width - ${BAR.edge}`,
          layout: { direction: 'row', gap: 10, align: 'end' },
          children: [
            value('accuracy', ACCURACY_TEXT, 0, 'right', 'theme.text', ACCURACY_ROOM),
            {
              ...value('grade', '{grade}', 0, 'right', '#ffffff', GRADE_ROOM),
              tint: 'grade.colour',
            },
          ],
        },
        {
          type: 'group',
          id: 'picture',
          x: `box.width / 2 - ${BAR.picture / 2}`,
          y: BAR.pictureY,
          width: BAR.picture,
          height: BAR.picture,
          children: [
            {
              type: 'rect',
              id: 'stand-in',
              width: BAR.picture,
              height: BAR.picture,
              radius: 2,
              fill: `pick(var(--tone), ${PLACEHOLDER_TONES.join(', ')})`,
            },
            {
              type: 'image',
              id: 'avatar',
              width: BAR.picture,
              height: BAR.picture,
              src: 'player.avatar',
              fit: 'cover',
              radius: 2,
            },
            {
              // The rule is drawn inside its node, half its width in: the old drawing ruled the
              // path inset by that half pixel from the picture's edge.
              type: 'rect',
              id: 'frame',
              width: BAR.picture,
              height: BAR.picture,
              radius: 2.5,
              stroke: { width: 1, colour: 'theme.border' },
            },
            {
              type: 'group',
              id: 'corners',
              visible: 'var(--corners)',
              x: -7,
              y: -7,
              children: cornerMarks({
                width: BAR.picture + 14,
                height: BAR.picture + 14,
                length: 16,
                stroke: 2,
                colour: 'theme.accent',
              }),
            },
            {
              type: 'text',
              onChip: true,
              id: 'initial',
              visible: 'player.avatar == null',
              text: "{initial(player.name) ?? '?'}",
              x: BAR.picture / 2,
              y: BAR.picture / 2,
              align: 'center',
              valign: 'middle',
              font: 'theme.numbers',
              size: 40,
              weight: 600,
              colour: 'theme.text',
              opacity: 0.8,
            },
          ],
        },
        {
          type: 'text',
          id: 'name',
          visible: 'var(--player)',
          text: "{player.name ?? ''}",
          x: 'box.width / 2 - var(--grow) / 2',
          y: `${BAR.pictureY + BAR.picture + 14} - var(--grow) / 2`,
          align: 'center',
          valign: 'middle',
          font: 'theme.numbers',
          size: BAR.nameSize,
          weight: 600,
          colour: 'theme.text',
          shadow: FREE_TEXT_SHADOW,
        },
      ],
    },
  ],
});
