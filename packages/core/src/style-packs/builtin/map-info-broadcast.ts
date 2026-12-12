import type { StyleNode } from '../types.ts';
import {
  ACCURACY_TEXT,
  FREE_TEXT_SHADOW,
  FREE_TEXT_VARS,
  PLACEHOLDER_TONES,
  READY,
  SECONDARY_TEXT,
  builtinManifest,
  cornerMarks,
  plateNodes,
  starPoints,
  themeLabel,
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
const rank = (name: string): string => `{${name} == null ? '—' : '#' + thousands(${name})}`;

/**
 * An information bar across the top of the frame, as a broadcast shows it. On a band of the
 * theme's plate, left of the middle the star rating so far (with a star in its colour) and the
 * BPM, then the player's global rank; right of the middle the play's place on the beatmap's
 * leaderboard, then the score, the accuracy and the grade. In the middle, over the band, a square
 * with the player's profile picture (their initial on a tone of their name while there is none),
 * framed by corner marks in the accent, and the name under it.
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
  ],
  vars: {
    ...FREE_TEXT_VARS,
    tone: `mod(hash(player.name ?? ''), ${PLACEHOLDER_TONES.length})`,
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
        label('Global', `box.width / 2 - ${BAR.middleGap}`, 'right'),
        value(
          'global',
          rank('player.globalRank'),
          `box.width / 2 - ${BAR.middleGap}`,
          'right',
          SECONDARY_TEXT,
        ),
        label('Map', `box.width / 2 + ${BAR.middleGap}`, 'left'),
        value(
          'map',
          rank('leaderboard.liveRank'),
          `box.width / 2 + ${BAR.middleGap}`,
          'left',
          SECONDARY_TEXT,
        ),
        label('Score', `box.width - ${BAR.second}`, 'right'),
        value('score', '{thousands(max(0, score))}', `box.width - ${BAR.second}`, 'right'),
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
