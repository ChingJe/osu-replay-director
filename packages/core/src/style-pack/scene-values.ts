import type { SceneField } from '../scenes/scene-data.ts';
import type { StyleNeed } from '../styles/registry.ts';
import { SCENE_VALUE_INFO, dict } from './catalogue.ts';
import type { ExprType, NameInfo, SceneNameInfo } from './catalogue.ts';

const TEXT_FIELDS: ReadonlySet<string> = new Set([
  'player.name',
  'player.playedAt',
  'player.country',
  'player.badges',
  'beatmap.title',
  'beatmap.artist',
  'beatmap.version',
  'beatmap.creator',
  'beatmap.status',
  'beatmap.rankedDate',
  'play.grade',
  'play.mods',
  'play.calculator',
]);

/** What each scene field is, in one line, and its unit (printed in the generated reference). */
export const SCENE_FIELD_NOTES: Readonly<
  Record<SceneField, { description: string; unit?: string }>
> = {
  'player.name': { description: 'Name of the player.' },
  'player.playedAt': { description: 'The date the play was set; no value for Auto.' },
  'player.country': { description: 'The player’s country code.' },
  'player.globalRank': { description: 'Global rank of the player.' },
  'player.countryRank': { description: 'Country rank of the player.' },
  'player.pp': { description: 'Total pp of the player.', unit: 'pp' },
  'player.accuracy': { description: 'Ranked accuracy of the player.' },
  'player.playCount': { description: 'Play count of the player.' },
  'player.playTime': { description: 'Time the player has played.' },
  'player.level': { description: 'Level of the player.' },
  'player.badges': { description: 'Number of badges of the player.' },
  'beatmap.title': { description: 'Title of the beatmap.' },
  'beatmap.artist': { description: 'Artist of the beatmap.' },
  'beatmap.version': { description: 'Difficulty name of the beatmap.' },
  'beatmap.creator': { description: 'Mapper of the beatmap.' },
  'beatmap.stars': {
    description:
      'Star rating under the play’s mods. Not the `stars` of a play pack, which follows the play.',
  },
  'beatmap.bpm': {
    description: 'Tempo as heard, the main one. Fixed for the scene, unlike `beat.bpm` of a play.',
    unit: 'BPM',
  },
  'beatmap.length': {
    description: 'Length from the first object to the end of the last, in real time.',
    unit: 'ms',
  },
  'beatmap.maxCombo': { description: 'Combo of a full combo.' },
  'beatmap.cs': { description: 'Circle size under the play’s mods.' },
  'beatmap.ar': { description: 'Approach rate under the play’s mods.' },
  'beatmap.od': { description: 'Overall difficulty under the play’s mods.' },
  'beatmap.hp': { description: 'HP drain under the play’s mods.' },
  'beatmap.arMs': { description: 'Approach time at the play’s rate.', unit: 'ms' },
  'beatmap.odMs': { description: 'Half-width of the 300 window at the play’s rate.', unit: 'ms' },
  'beatmap.csPx': { description: 'Circle radius at the play’s mods.', unit: 'osu! px' },
  'beatmap.favourites': { description: 'Favourites of the beatmap on the website.' },
  'beatmap.playCount': { description: 'Play count of the beatmap on the website.' },
  'beatmap.passRate': { description: 'Share of plays of the beatmap on the website that passed.' },
  'beatmap.rankedDate': { description: 'The date the beatmap was ranked.' },
  'beatmap.status': { description: 'Ranked status of the beatmap on the website.' },
  'play.score': { description: 'Score at the end of the play.' },
  'play.accuracy': { description: 'Accuracy at the end of the play.' },
  'play.maxCombo': { description: 'Highest combo of the play.' },
  'play.grade': { description: 'Grade letter of the play.' },
  'play.mods': { description: 'The mods as acronyms.' },
  'play.pp': { description: 'pp of the play.', unit: 'pp' },
  'play.fcPp': { description: 'pp of the play if it were a full combo.', unit: 'pp' },
  'play.ssPp': { description: 'pp of a perfect play with the same mods.', unit: 'pp' },
  'play.count300': { description: 'Number of 300s.' },
  'play.count100': { description: 'Number of 100s.' },
  'play.count50': { description: 'Number of 50s.' },
  'play.countMiss': { description: 'Number of misses.' },
  'play.failedAt': {
    description: 'When health ran out of a failed play; no value otherwise.',
    unit: 'ms',
  },
  'play.failedFraction': {
    description: 'How much of the beatmap a failed play got through, 0 to 1; no value otherwise.',
  },
  'play.calculator': { description: 'Version of the pp calculator.' },
  'online.leaderboardRank': {
    description: 'Where the play would place on the beatmap’s leaderboard.',
  },
  'online.totalPp': { description: 'The player’s total pp with this play.', unit: 'pp' },
};

/**
 * The raw fields of a scene a pack for a scene can read (the same names the scene templates
 * use), by type; text fields come ready to show, the others as plain numbers to format with
 * `fixed`, `thousands` and `pad`.
 */
export const SCENE_FIELD_TYPES: Readonly<Record<string, ExprType>> = dict(
  Object.fromEntries(
    Object.keys(SCENE_FIELD_NOTES).map((field) => [
      field,
      TEXT_FIELDS.has(field) ? 'text' : 'number',
    ]),
  ),
);

/** The fields that come from the osu! API (the player's profile, the website's beatmap). */
const ONLINE_FIELDS: ReadonlySet<string> = new Set([
  'player.country',
  'player.globalRank',
  'player.countryRank',
  'player.pp',
  'player.accuracy',
  'player.playCount',
  'player.playTime',
  'player.level',
  'player.badges',
  'beatmap.favourites',
  'beatmap.playCount',
  'beatmap.passRate',
  'beatmap.rankedDate',
  'beatmap.status',
  'online.leaderboardRank',
  'online.totalPp',
]);

/** The fields that come from the pp calculator. */
const PERFORMANCE_FIELDS: ReadonlySet<string> = new Set([
  'beatmap.stars',
  'beatmap.maxCombo',
  'play.pp',
  'play.fcPp',
  'play.ssPp',
  'play.calculator',
]);

/** What the application must prepare for a scene field, by the data it comes from. */
function fieldNeed(field: string): StyleNeed | undefined {
  if (ONLINE_FIELDS.has(field)) return 'online';
  return PERFORMANCE_FIELDS.has(field) ? 'performance' : undefined;
}

/** The text of each scene field (`<field>.text`), as a card writes it. */
export const SCENE_TEXT_INFO: Readonly<Record<string, SceneNameInfo>> = dict(
  Object.fromEntries(
    Object.entries(SCENE_FIELD_NOTES).map(([field, note]) => {
      const need = fieldNeed(field);
      const info: SceneNameInfo = {
        type: 'text',
        description: `The text of \`${field}\` as the cards write it (thousands separators, \`%\`, \`m:ss\`…); no value when the data is missing.`,
        ...(need === undefined ? {} : { need }),
      };
      return [`${field}.text`, info];
    }),
  ),
);

/**
 * The values of a play that a scene may read too: the ones that do not change during it. Every
 * other value of the play (`hp`, `combo`, `time`…) and every event of it belongs to the play.
 */
export const SCENE_GENERAL_VALUES: ReadonlySet<string> = new Set([
  'client',
  'rate',
  'player.name',
  'player.avatar',
  'player.country',
  'beatmap.background',
  'play.modList',
]);

/** What a scene reads by `name` that only scenes have: its type and what it needs; undefined for others. */
export function sceneName(
  name: string,
): { type: ExprType; need?: StyleNeed | readonly StyleNeed[] } | undefined {
  const fixed = SCENE_VALUE_INFO[name] ?? SCENE_TEXT_INFO[name];
  if (fixed !== undefined)
    return fixed.need === undefined ? { type: fixed.type } : { type: fixed.type, need: fixed.need };
  const type = SCENE_FIELD_TYPES[name];
  if (type === undefined) return undefined;
  const need = fieldNeed(name);
  return need === undefined ? { type } : { type, need };
}

/** The notes of every name only scenes have, by name (the generated reference lists them). */
export const SCENE_NAME_NOTES: Readonly<Record<string, NameInfo>> = dict({
  ...SCENE_VALUE_INFO,
  ...SCENE_TEXT_INFO,
});
