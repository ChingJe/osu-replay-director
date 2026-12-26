/**
 * The names a thumbnail's pack reads: the tokens of the thumbnail's text (`token.player`…), the
 * status of the play, and which of the general values it may also read. A thumbnail is a still
 * picture of a finished play, so what changes during a play (`hp`, `combo`, `time`…) and every
 * event of it is refused there, as are the clock and the fields of a scene.
 */

import { tokensFor } from '../text-template.ts';
import { dict, typesOf } from './catalogue.ts';
import { FORMAT_VERSION_6 } from './types.ts';
import type { ExprType, NameInfo } from './catalogue.ts';
import type { StyleNeed } from '../styles/registry.ts';

function info(type: ExprType, description: string): NameInfo {
  return { type, description };
}

/** What each short token of the thumbnail's text is, for the reference. */
const TOKEN_NOTES: Readonly<Record<string, string>> = {
  player: 'Player name (`Auto` for Auto).',
  artist: 'The song’s artist.',
  title: 'The song’s title.',
  diff: 'Difficulty name.',
  mapper: 'The difficulty’s creator.',
  stars: 'Star rating under the mods, rounded down to two decimals.',
  mods: 'Mod acronyms run together (`HDDT`), `NM` without any.',
  acc: 'Accuracy, two decimals, without `%`.',
  pp: 'pp, rounded, without `pp`.',
  combo: 'Highest combo of the play.',
  maxcombo: 'The beatmap’s maximum combo.',
  misses: 'Number of misses.',
  rank: 'Place on the beatmap’s leaderboard, without `#`.',
  fcpp: 'pp of the play as a full combo, rounded, without `pp`.',
  sliderbreaks: 'Number of slider breaks.',
  bpm: 'The beatmap’s main BPM at the play’s speed, rounded.',
  country: 'The player’s country code (`NO`).',
  caption:
    'The sentence at the bottom of a thumbnail: place, mods and result unless it was typed; words in `{…}` are the accent colour.',
  status:
    'The least notable fact of the play’s status (`FC`, `FAILED` or the misses), or what was typed.',
  grade: 'Grade letter (`SS`, `S`, `A`…).',
  skin: 'The skin’s name.',
  date: 'Date of the play, `YYYY-MM-DD`.',
  beatmap_url: 'The difficulty’s page on the osu! website.',
};

/** The names only a thumbnail has: the tokens and the status of the play. */
export const THUMBNAIL_VALUE_INFO: Readonly<Record<string, NameInfo>> = dict<NameInfo>({
  ...Object.fromEntries(
    tokensFor('thumbnail').map((token) => [
      `token.${token}`,
      info(
        'text',
        `${TOKEN_NOTES[token] ?? token} The text of the \`{${token}}\` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty.`,
      ),
    ]),
  ),
  'token.flag': {
    ...info(
      'image',
      'The flag of the country `token.country` writes; no value when the application has no flag for it.',
    ),
    since: FORMAT_VERSION_6,
  },
  'token.flag.ratio': {
    ...info(
      'number',
      'Width over height of the flag: 4:3 for most, 1 for Switzerland, narrower for Nepal; 1 when there is no flag.',
    ),
    since: FORMAT_VERSION_6,
  },
  'status.top': info(
    'text',
    'The most notable fact of the play’s status (`#1`, `NEW TOP PLAY`, `FC`, `FAILED` or the misses), the text an automatic badge shows; no value when nothing is known.',
  ),
  'status.topKind': info(
    'text',
    'What kind of fact `status.top` is: `first`, `topPlay`, `fc` or `miss`; no value when it is none of them.',
  ),
  'status.misses': info(
    'text',
    '`FC` or the misses (`2 MISSES`); no value when they are not known.',
  ),
  'status.list': info('list', 'The facts of the play’s status, most notable first, at most three.'),
  'result.kind': info(
    'text',
    'How the play went: `fc`, `miss` (it has misses) or `sb` (only slider breaks); no value without a result.',
  ),
  'result.text': info(
    'text',
    'The main line of the result: `FC`, the misses (`3x`) or the slider breaks (`2xSB`); no value without a result.',
  ),
  'result.sub': info(
    'text',
    'The second line of the result: the slider breaks (`2xSB`) of a play that also has misses; no value for none.',
  ),
  'play.comboText': info(
    'text',
    'The label of the combo: `9288x` for a full combo, `2.4K / 9.3K` (reached / possible) for a play that broke; no value without a combo.',
  ),
  'caption.parts': info(
    'list',
    'The caption cut into runs, in order: the words inside `{…}` are accent runs.',
  ),
});

export const THUMBNAIL_VALUES: Readonly<Record<string, ExprType>> = typesOf(THUMBNAIL_VALUE_INFO);

/**
 * The general values a thumbnail may read too: the play’s mods (and whether the skin the thumbnail chose has an icon for one of them) and the two pictures. The rest of
 * the play (its name, its clock, its health…) is not a thumbnail’s: the texts are the tokens.
 */
export const THUMBNAIL_GENERAL_VALUES: ReadonlySet<string> = new Set([
  'play.modList',
  'play.hasModIcons',
  'player.avatar',
  'beatmap.background',
]);

/**
 * What reading a name asks of the application, as the pack's "Needs" says: the figures come from
 * the pp calculator, the place on the beatmap's leaderboard from the osu! API. The status
 * (`#1`, a new top play, `FC`) is made of both.
 */
const THUMBNAIL_NEEDS: Readonly<Record<string, readonly StyleNeed[]>> = dict<readonly StyleNeed[]>({
  'token.acc': ['performance'],
  'token.pp': ['performance'],
  'token.combo': ['performance'],
  'token.maxcombo': ['performance'],
  'token.misses': ['performance'],
  'token.stars': ['performance'],
  'token.grade': ['performance'],
  'token.rank': ['online', 'board'],
  'token.fcpp': ['performance'],
  'token.sliderbreaks': ['performance'],
  'token.country': ['online'],
  'token.flag': ['online'],
  'token.flag.ratio': ['online'],
  'result.kind': ['performance'],
  'result.text': ['performance'],
  'result.sub': ['performance'],
  'play.comboText': ['performance'],
  'caption.parts': ['online', 'performance'],
  'status.top': ['online', 'performance'],
  'status.topKind': ['online', 'performance'],
  'status.misses': ['performance'],
  'status.list': ['online', 'performance'],
});

/**
 * What a thumbnail reads by `name` that only thumbnails have: its type and what it needs;
 * undefined for others.
 */
export function thumbnailName(
  name: string,
): { type: ExprType; need?: readonly StyleNeed[]; since?: number } | undefined {
  const type = THUMBNAIL_VALUES[name];
  if (type === undefined) return undefined;
  const need = THUMBNAIL_NEEDS[name];
  const since = THUMBNAIL_VALUE_INFO[name]?.since;
  return {
    type,
    ...(need === undefined ? {} : { need }),
    ...(since === undefined ? {} : { since }),
  };
}
