import type { StyledType } from '../styles/element-types.ts';
import type { StyleNeed } from '../styles/registry.ts';
import { dict } from './catalogue.ts';
import type { ExprType, ValueInfo } from './catalogue.ts';
import { FOLLOW_VALUES } from './follow-names.ts';
import { FORMAT_VERSION_3, FORMAT_VERSION_4, FORMAT_VERSION_5, FORMAT_VERSION_6 } from './types.ts';

/** The part of a value's definition that is not its type: its note, unit and needs. */
interface ValueOptions {
  need?: StyleNeed | readonly StyleNeed[];
  unit?: string;
}

function general(type: ExprType, description: string, options: ValueOptions = {}): ValueInfo {
  return { type, scope: 'general', description, ...options };
}

function only(
  scope: StyledType,
  type: ExprType,
  description: string,
  options: ValueOptions = {},
): ValueInfo {
  return { type, scope, description, ...options };
}

function sinceKey(what: string): ValueInfo {
  return {
    ...general(
      'number',
      `${what} (as \`since()\` measures it, of one key); no value before the first time, nor without key data.`,
      { need: 'keys', unit: 'ms' },
    ),
    since: FORMAT_VERSION_6,
  };
}

function sidePp(side: string, inVertical: string): ValueInfo {
  const description = `The pp so far of the play on the ${side} (${inVertical} in a vertical video). A value without a side is the first play’s, whichever side that is on.`;
  return {
    ...only('comparison', 'number', description, { need: 'performance', unit: 'pp' }),
    since: FORMAT_VERSION_6,
  };
}

function sideScore(side: string, inVertical: string): ValueInfo {
  const description = `The score so far of the play on the ${side} (${inVertical} in a vertical video) out of a million, as osu!lazer scores: a lazer replay’s judgements, and a stable replay’s counted by lazer’s formula, which is not the score osu!stable showed. Both get today’s mod multipliers, as on the website, so a lazer replay of an older release may have shown another total. Mods can take it above a million.`;
  return {
    ...only('comparison', 'number', description, { need: 'hits' }),
    since: FORMAT_VERSION_6,
  };
}

function sideFailedTime(side: string, inVertical: string): ValueInfo {
  const description = `\`failed.time\` of the play on the ${side} (${inVertical} in a vertical video).`;
  return { ...only('comparison', 'number', description, { unit: 'ms' }), since: FORMAT_VERSION_6 };
}

/** Every value a pack can read in play, by name. */
export const VALUES: Readonly<Record<string, ValueInfo>> = dict<ValueInfo>({
  time: general(
    'number',
    'Time of the play in real time (the beatmap time divided by the clock rate).',
    {
      unit: 'ms',
    },
  ),
  beatmapTime: general('number', 'Time in the beatmap (real time times the clock rate).', {
    unit: 'ms',
  }),
  rate: general('number', 'Clock rate of the play: 1.5 with DT, 0.75 with HT, 1 otherwise.'),
  'rate.normal': {
    ...general(
      'number',
      'The clock rate the play’s speed mod has when it is not set to a rate of its own: 1.5 with DT or NC, 0.75 with HT or DC, 1 without one. `rate` is different from it exactly when the speed is a custom one (`rate` 1.3 with DT).',
    ),
    since: FORMAT_VERSION_3,
  },
  client: general('text', 'The game the play is judged by: `stable` or `lazer`.'),
  failed: general('boolean', 'True once the play has failed.'),
  'failed.time': {
    ...general(
      'number',
      'The time in the beatmap at which the play failed and stopped, from then on: compare it with `beatmapTime`. No value before, for a play that did not stop, and for one that goes on after failing.',
      { unit: 'ms' },
    ),
    since: FORMAT_VERSION_6,
  },
  inBreak: general('boolean', 'True inside a break of the beatmap.'),
  'beat.index': general(
    'number',
    'Whole beats since the red line in effect (counts again from 0 at a tempo change); no value before the first red line.',
  ),
  'beat.phase': general(
    'number',
    'Where the time is inside the beat, from 0 up to (not including) 1; no value before the first red line.',
  ),
  'beat.length': general(
    'number',
    'Length of one beat as heard: the red line’s divided by the clock rate. Before the first red line, the first one’s.',
    { unit: 'ms' },
  ),
  'beat.inMeasure': general(
    'number',
    'Beat of the measure, from 0 (the red line’s meter); no value before the first red line.',
  ),
  'beat.bpm': general(
    'number',
    'Tempo as heard: the tempo of the red line in effect times the clock rate (a line of 120 at rate 1.5 is 180), from the same line as `beat.length`. `beatmap.bpm` is the value of the BPM widget instead; without timing points it has no value, and this gives the default of 60.',
    { unit: 'BPM' },
  ),
  kiai: general('boolean', 'True while the timing point in effect has kiai time on.'),
  'player.name': general('text', 'Name of the player of the replay (Auto’s name for Auto).'),
  'player.avatar': general('image', 'The player’s avatar; no value without the osu! API.', {
    need: 'online',
  }),
  'player.country': general('text', 'The player’s country code (`JP`), from the osu! API.', {
    need: 'online',
  }),
  'player.flag': {
    ...general(
      'image',
      'The flag of the player’s country at its own shape; no value without the osu! API, or when the application has no flag for the code.',
      { need: 'online' },
    ),
    since: FORMAT_VERSION_6,
  },
  'player.flag.ratio': {
    ...general(
      'number',
      'Width over height of the flag: 4:3 for most, 1 for Switzerland, narrower for Nepal; 1 when there is no flag.',
      { need: 'online' },
    ),
    since: FORMAT_VERSION_6,
  },
  hp: general('number', 'Health, from 0 (empty) to 1 (full).'),
  combo: general('number', 'Current combo.', { need: 'hits' }),
  'combo.max': general('number', 'Highest combo of the play so far.', { need: 'hits' }),
  'beatmap.maxCombo': general('number', 'Combo of a full combo on this beatmap.'),
  score: general('number', 'Score so far.'),
  accuracy: general('number', 'Accuracy so far, from 0 to 1.'),
  'accuracy.text': general(
    'text',
    'Accuracy written as the client writes it, without the percent sign (`98.76`; write `{accuracy.text}%` to show one): stable rounds to the nearest hundredth, lazer down.',
  ),
  // The letter the play shows (`SS`, `S`, `A`…, `F`): silver and gold SS and S are one letter;
  // `grade.colour` tells them apart.
  grade: general(
    'text',
    'Grade so far as a letter (`SS`, `S`, `A`, `B`, `C`, `D`, `F`); silver and gold are one letter.',
  ),
  'grade.colour': general(
    'colour',
    'The colour the grade is drawn in (tells silver and gold apart).',
  ),
  'hitError.unstableRate': general(
    'number',
    'Unstable rate of the hits so far; no value before the first hit.',
    {
      need: 'hits',
    },
  ),
  'hitWindow.great': general('number', 'Half-width of the window of a 300 under the play’s mods.', {
    unit: 'ms',
  }),
  'hitWindow.ok': general('number', 'Half-width of the window of a 100 under the play’s mods.', {
    unit: 'ms',
  }),
  'hitWindow.meh': general('number', 'Half-width of the window of a 50 under the play’s mods.', {
    unit: 'ms',
  }),
  'count.great': general('number', 'Number of 300s so far.', { need: 'hits' }),
  'count.ok': general('number', 'Number of 100s so far.', { need: 'hits' }),
  'count.meh': general('number', 'Number of 50s so far.', { need: 'hits' }),
  'count.miss': general('number', 'Number of misses so far.', { need: 'hits' }),
  'count.sliderBreak': general('number', 'Number of slider breaks so far.', { need: 'hits' }),
  pp: general('number', 'The pp of the play so far.', { need: 'performance', unit: 'pp' }),
  'pp.fc': general(
    'number',
    'The pp of the play if it were a full combo with its accuracy, as one figure for the whole play: the end-of-play figure, which does not change while the play goes on (`pp.fcNow` is the live one).',
    { need: 'performance', unit: 'pp' },
  ),
  'pp.fcNow': general(
    'number',
    'The pp the play would get if it were a full combo from here on, with the 100s and 50s so far: a miss counts as a 300, so only a 100 or a 50 lowers it; the SS pp before the first hit.',
    { need: 'performance', unit: 'pp' },
  ),
  'pp.ss': general('number', 'The pp of a perfect play of the beatmap with the same mods.', {
    need: 'performance',
    unit: 'pp',
  }),
  stars: general('number', 'Star rating of the beatmap under the play’s mods, so far.', {
    need: 'performance',
  }),
  // The rating as written, rounded down to two decimals; `stars.colour` is the colour of this number.
  'stars.text': general(
    'text',
    'The star rating as written, rounded down to two decimals, with no star (`5.99` for 5.996).',
    {
      need: 'performance',
    },
  ),
  'stars.colour': general(
    'colour',
    'The colour of the star rating, from the number `stars.text` shows.',
    {
      need: 'performance',
    },
  ),
  'k1.pressed': general('boolean', 'True while the first key is down.', { need: 'keys' }),
  'k2.pressed': general('boolean', 'True while the second key is down.', { need: 'keys' }),
  'k1.count': general('number', 'Presses of the first key so far.', { need: 'keys' }),
  'k2.count': general('number', 'Presses of the second key so far.', { need: 'keys' }),
  'k1.bpm': general(
    'number',
    'How fast the first key is pressed, in half-beat BPM: the presses per minute (60000 divided by the mean of the last 4 intervals between its presses, in real ms, so a speed mod shows the speed heard), halved. It is 0 with fewer than 2 presses in a run (presses more than 1,000 ms apart start a new run) and once the key has been idle for more than 1,000 ms; before that it falls continuously, the time since the last press counting as the interval once it is longer than the usual one. Two keys alternating 1/4 notes at 200 BPM show 200 each, as does one key tapping 1/2 notes at 200 BPM.',
    { unit: 'BPM', need: 'keys' },
  ),
  'k2.bpm': general('number', 'How fast the second key is pressed (see `k1.bpm`).', {
    unit: 'BPM',
    need: 'keys',
  }),
  'k1.sinceDown': sinceKey('Real ms since the first key last went down, counted or not'),
  'k2.sinceDown': sinceKey('Real ms since the second key last went down, counted or not'),
  'k1.sinceUp': sinceKey('Real ms since the first key last came up'),
  'k2.sinceUp': sinceKey('Real ms since the second key last came up'),
  'k1.label': general('text', 'Label of the first key (`K1`).', { need: 'keys' }),
  'k2.label': general('text', 'Label of the second key (`K2`).', { need: 'keys' }),
  progress: general(
    'number',
    'Song progress from the first object to the end of the last, 0 to 1.',
  ),
  'progress.elapsed': general('number', 'Time since the first object, in real time.', {
    unit: 'ms',
  }),
  'progress.total': general(
    'number',
    'Time from the first object to the end of the last, in real time.',
    {
      unit: 'ms',
    },
  ),
  'progress.intro': general('boolean', 'True before the first object.'),
  'leaderboard.liveRank': general(
    'number',
    'Rank of the play on the leaderboard right now, among the first 50 or 100 scores the osu! API gave; no value where it is not known (below all of them, when the API had more).',
    {
      need: ['online', 'performance', 'board'],
    },
  ),
  // How the clip's own board ranks the play, `pp` or `score`; no value without a leaderboard.
  'leaderboard.order': general(
    'text',
    'How the leaderboard ranks: `pp` or `score` (by score when the scores or the play have no pp, whatever was asked); no value without a leaderboard.',
    {
      need: ['online', 'performance', 'board'],
    },
  ),
  // What the mods filter names: the combinations joined by ", " (NM written out), empty for the
  // global leaderboard; no value without a leaderboard.
  'leaderboard.filter': general(
    'text',
    'The mods the leaderboard lists, as combinations joined by `, ` (`NM` for none); empty for all scores; no value without a leaderboard.',
    {
      need: ['online', 'performance', 'board'],
    },
  ),
  'player.globalRank': general('number', 'Global rank of the player, from the osu! API.', {
    need: 'online',
  }),
  'player.countryRank': general('number', 'Country rank of the player, from the osu! API.', {
    need: 'online',
  }),
  'player.pp': general('number', 'Total pp of the player, from the osu! API.', {
    need: 'online',
    unit: 'pp',
  }),
  'player.accuracy': general('number', 'Ranked accuracy of the player, from the osu! API.', {
    need: 'online',
  }),
  'player.playCount': general('number', 'Play count of the player, from the osu! API.', {
    need: 'online',
  }),
  'player.level': general('number', 'Level of the player, from the osu! API.', { need: 'online' }),
  'beatmap.title': general('text', 'Title of the beatmap.'),
  'beatmap.artist': general('text', 'Artist of the beatmap.'),
  'beatmap.version': general('text', 'Difficulty name of the beatmap.'),
  'beatmap.creator': general('text', 'Mapper of the beatmap.'),
  'beatmap.stars': {
    ...general(
      'number',
      'Star rating of the whole beatmap under the play’s mods, the same all through the play (`stars` follows the play).',
      { need: 'performance' },
    ),
    since: FORMAT_VERSION_5,
  },
  'beatmap.stars.text': {
    ...general(
      'text',
      '`beatmap.stars` as written, rounded down to two decimals, with no star (`5.99` for 5.996).',
      { need: 'performance' },
    ),
    since: FORMAT_VERSION_5,
  },
  'beatmap.bpm': general(
    'number',
    'Tempo as heard, as the BPM widget shows it (it ignores a line with a beat length of 0 or less); no value without timing points. In a scene the name is the scene field of the same name (see Scenes).',
    { unit: 'BPM' },
  ),
  'beatmap.length': general(
    'number',
    'Length from the first object to the end of the last, in real time.',
    {
      unit: 'ms',
    },
  ),
  'beatmap.cs': general('number', 'Circle size under the play’s mods.'),
  'beatmap.ar': general(
    'number',
    'Approach rate under the play’s mods, as the clock rate makes it feel.',
  ),
  'beatmap.od': general(
    'number',
    'Overall difficulty under the play’s mods, as the clock rate makes it feel.',
  ),
  'beatmap.hp': general('number', 'HP drain under the play’s mods.'),
  'beatmap.background': general('image', 'The beatmap’s background picture; no value without one.'),
  'play.mods': general(
    'text',
    'The mods as acronyms in the order players write them (`HDDTHR`); `NM` for a play without mods; empty when the clip hides every mod of the play.',
  ),
  'play.modList': general(
    'list',
    'The mods of the play, one item each, in the order players write them; empty for a play without mods and when the clip hides every mod of the play.',
  ),
  'play.hasModIcons': {
    ...general(
      'boolean',
      'True when the skin the clip chose has an icon for at least one of `play.modList` (not merely when a skin is chosen).',
    ),
    since: FORMAT_VERSION_3,
  },
  'countdown.active': general('boolean', 'True while an intro or break countdown shows.'),
  'countdown.seconds': general('number', 'Whole seconds left of the countdown, at least 1.', {
    unit: 's',
  }),
  'countdown.progress': general(
    'number',
    'Fraction of the countdown that is left, from 1 down to 0.',
  ),
  'countdown.opacity': general('number', 'Opacity the countdown is drawn with, 0 to 1.'),
  'skip.visible': general('boolean', 'True while the skip button shows.'),
  'cursor.x': {
    ...general(
      'number',
      'Where the cursor is across the playfield: -1 at its left edge, 0 in the middle, 1 at its right, held at the edge outside it. It is where the replay’s cursor is at that moment, between its records, also in a failure effect; no value without a cursor (an element that shows the result of the play, a play with no cursor).',
    ),
    since: FORMAT_VERSION_6,
  },
  'cursor.y': {
    ...general(
      'number',
      'Where the cursor is down the playfield: -1 at its top edge, 0 in the middle, 1 at its bottom, held at the edge outside it; no value without a cursor (see `cursor.x`).',
    ),
    since: FORMAT_VERSION_6,
  },
  // Specific: lists and an element's own smoothed or laid-out data.
  'hitError.average': only('hitError', 'number', 'Mean hit error, smoothed.', {
    need: 'hits',
    unit: 'ms',
  }),
  'hitError.marks': only('hitError', 'list', 'The recent hits as marks, oldest first.', {
    need: 'hits',
  }),
  'hitError.bins': {
    ...only(
      'hitError',
      'list',
      'The distribution of every hit so far over the 50 window: 21 bins, early to late.',
      { need: 'hits' },
    ),
    since: FORMAT_VERSION_4,
  },
  'keys.presses': only('keys', 'list', 'The key presses of the last 10 seconds, oldest first.', {
    need: 'keys',
  }),
  'keys.used': {
    ...only(
      'keys',
      'list',
      'The keys the play uses, one to four: the left and the right key, then the mouse buttons of a play on the keyboard. A key is in it when the game counts a press of it anywhere in the play; when it counts none, the left and the right key are.',
      { need: 'keys' },
    ),
    since: FORMAT_VERSION_5,
  },
  'keys.usedPresses': {
    ...only(
      'keys',
      'list',
      'The presses of the last 10 seconds of every key in `keys.used`, oldest first.',
      { need: 'keys' },
    ),
    since: FORMAT_VERSION_5,
  },
  strains: only('strainGraph', 'list', 'The strain graph, one item per section.', {
    need: 'performance',
  }),
  'strains.position': only(
    'strainGraph',
    'number',
    'Where the time is on the strain graph, 0 to 1 of its width.',
    {
      need: 'performance',
    },
  ),
  'strains.readingPeak': only(
    'strainGraph',
    'number',
    'The highest reading strain on the strain graph, 0 to 1 of its height.',
    {
      need: 'performance',
    },
  ),
  'leaderboard.rows': only('leaderboard', 'list', 'The rows of the live leaderboard, best first.', {
    need: ['online', 'performance'],
  }),
  'leaderboard.rowMods': {
    ...only(
      'leaderboard',
      'list',
      'The mods of all the rows of `leaderboard.rows`, one after the other (`modStart` and `modEnd` of a row say which are its).',
      { need: ['online', 'performance'] },
    ),
    since: FORMAT_VERSION_3,
  },
  'left.pp': sidePp('left', 'above'),
  'right.pp': sidePp('right', 'below'),
  'left.score': sideScore('left', 'above'),
  'right.score': sideScore('right', 'below'),
  'left.failed.time': sideFailedTime('left', 'above'),
  'right.failed.time': sideFailedTime('right', 'below'),
  ...FOLLOW_VALUES,
});
