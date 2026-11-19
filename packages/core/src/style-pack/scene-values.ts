import type { SceneField } from '../scenes/scene-data.ts';
import { dict } from './catalogue.ts';
import type { ExprType } from './catalogue.ts';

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
