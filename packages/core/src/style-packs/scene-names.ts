/**
 * The names a scene's pack reads: the raw fields of the scene and their texts, the values only
 * scenes have (the clock, the colours, the lists behind the charts), which of the whole-play
 * values of a play a scene may also read, and what the application must prepare for each name.
 */

import type { SceneField } from '../scenes/scene-data.ts';
import type { StyleNeed } from '../styles/registry.ts';
import { dict, typesOf } from './catalogue.ts';
import { FORMAT_VERSION_5, FORMAT_VERSION_6 } from './types.ts';
import type { ExprType, NameInfo } from './catalogue.ts';

/** A name a scene pack reads, with what the application must prepare for it. */
export interface SceneNameInfo extends NameInfo {
  need?: StyleNeed | readonly StyleNeed[];
  /** The format version that added it; left out for what the first version had. */
  since?: number;
}

function sceneField(
  type: ExprType,
  description: string,
  options: Omit<SceneNameInfo, 'type' | 'description'> = {},
): SceneNameInfo {
  return { type, description, ...options };
}

/**
 * The values only scenes have besides the raw fields of the scene (`SCENE_FIELD_TYPES`) and their
 * texts (`<field>.text`): the scene clock, the colours the cards draw with and the lists behind
 * the charts. Those of the play are its result, or, in a results card whose clip counts on with
 * the replay, the play as it stands at that moment.
 */
export const SCENE_VALUE_INFO: Readonly<Record<string, SceneNameInfo>> = dict<SceneNameInfo>({
  'scene.time': sceneField(
    'number',
    'Time since the scene started, in the pack’s own time: a scene shorter than its natural length runs its time faster by natural ÷ length.',
    { unit: 'ms' },
  ),
  'scene.length': sceneField(
    'number',
    'How long the scene lasts, in the pack’s own time (the clip’s length times the speed-up).',
    { unit: 'ms' },
  ),
  'scene.finalTag': sceneField(
    'boolean',
    'True when the card says that its numbers are the final result: its clip has the “Final result” tag on, shows the result, and starts before the play is over. False in every other scene, and in thumbnails and previews of styles.',
    { since: FORMAT_VERSION_5 },
  ),
  'scene.online': sceneField(
    'boolean',
    'True when the website gave the play’s player, or this clip has a value typed for a profile figure that only the website gives (a rank, the profile’s pp, accuracy, level, play count or play time, a country, a cover, an added badge, a month of plays, a best score of its own); false otherwise, so without the osu! API, for Auto and for a player the website does not have. The beatmap’s website data does not depend on it (`beatmap.status.text` has no value when the website has no beatmap).',
    {
      need: 'online',
    },
  ),
  'player.flag': sceneField(
    'image',
    'The flag of the player’s country at its own shape; no value without the osu! API, or when the application has no flag for the code.',
    { need: 'online', since: FORMAT_VERSION_6 },
  ),
  'player.flag.ratio': sceneField(
    'number',
    'Width over height of the flag: 4:3 for most, 1 for Switzerland, narrower for Nepal; 1 when there is no flag.',
    { need: 'online', since: FORMAT_VERSION_6 },
  ),
  'online.topPlayIndex': sceneField(
    'number',
    'Where this play takes a place among the player’s best scores, from 0; no value when it takes none.',
    { need: 'online' },
  ),
  'online.previousFirst.name': sceneField(
    'text',
    'Not provided any more: the leaderboard is read now, not when the play was set, so no value.',
    { need: 'online' },
  ),
  'online.previousFirst.pp': sceneField('number', 'Not provided any more; no value.', {
    unit: 'pp',
    need: 'online',
  }),
  'online.previousFirst.accuracy.text': sceneField('text', 'Not provided any more; no value.', {
    need: 'online',
  }),
  'play.grade.colour': sceneField(
    'colour',
    'The colour of the play’s grade (silver and gold SS and S differ).',
  ),
  'beatmap.stars.colour': sceneField('colour', 'The colour of the star rating, osu!’s spectrum.', {
    need: 'performance',
  }),
  'beatmap.stars.textColour': sceneField(
    'colour',
    'The colour of text that stands on `beatmap.stars.colour`.',
    { need: 'performance' },
  ),
  'play.auto': sceneField(
    'boolean',
    'True when the play is Auto’s: no replay file, no player. A play of a player is never Auto, whatever its name.',
  ),
  'player.cover': sceneField(
    'image',
    'The picture on top of the player’s profile (their own cover, or the preset they chose); no value without the osu! API, or when it could not be had.',
    { need: 'online' },
  ),
  'player.badgeImages': sceneField(
    'list',
    'The pictures of the player’s badges, the first eight in the website’s order, one item each; badges whose picture could not be had are left out. `player.badges` counts all of them.',
    { need: 'online' },
  ),
  'play.modBadges': sceneField(
    'list',
    'The mods of the play as a card writes them, one item each: Classic left out, and `NM` for a play without mods (unless the clip hides `NM`). Unlike `play.modList`, empty only when the clip hides every mod of the play.',
  ),
  'player.monthlyPlays': sceneField(
    'list',
    'The player’s plays per month, oldest first: every month from the first with a count to the last, 0 for one without; empty for fewer than two months.',
    { need: 'online' },
  ),
  'player.monthlyPlays.ticks': sceneField(
    'list',
    'The ticks of the axis of `player.monthlyPlays`, from the bottom.',
    { need: 'online' },
  ),
  'player.monthlyPlays.years': sceneField(
    'list',
    'The years the axis of `player.monthlyPlays` writes under it, each at its January.',
    { need: 'online' },
  ),
  'player.monthlyPlays.span': sceneField('text', 'The years `player.monthlyPlays` covers.', {
    need: 'online',
  }),
  'beatmap.strainCurve': sceneField(
    'list',
    'The beatmap’s strain over time, one item per section; empty for fewer than two sections. A map of more than 600 sections is thinned to about 600 points (at most 602) spread over the whole map, each the highest section of its stretch (so the peaks stay), with the first and last section kept; `x` is where the point is along the map.',
    { need: 'performance' },
  ),
  'beatmap.strainCurve.flashlight': sceneField(
    'boolean',
    'True when the beatmap’s strain has a flashlight skill (the play has Flashlight), so that a legend lists it.',
    { need: 'performance' },
  ),
  'beatmap.strainCurve.ticks': sceneField(
    'list',
    'The ticks of the time axis under `beatmap.strainCurve`: every 15, 30, 60, 120, 300 or 600 seconds from the first strain section (not from time 0 of the play), the shortest step that makes at most six; empty without strain data.',
    { need: 'performance' },
  ),
  'play.judgements': sceneField(
    'list',
    'The four judgements of the play: 300, 100, 50 and miss, each with its share of all of them.',
  ),
  'play.judgements.total': sceneField(
    'number',
    'How many judgements the play has in all: the four counts added up.',
  ),
  'play.judgements.used': sceneField('number', 'How many of the judgements have a count.'),
  'online.topPlays': sceneField(
    'list',
    'The player’s best scores, best first, then this play (`live`) once it is over; empty without the osu! API.',
    { need: 'online' },
  ),
  'online.topPlays.first': sceneField(
    'number',
    'The row of `online.topPlays` a list of eight starts at so that this play is in it (three rows above it, kept within the list); 0 when this play takes no place among them.',
    { need: 'online' },
  ),
  'online.topPlays.mods': sceneField(
    'list',
    'The mods of all the rows of `online.topPlays`, one after the other (`modStart` and `modEnd` of a row say which are its).',
    { need: 'online' },
  ),
});

export const SCENE_VALUES: Readonly<Record<string, ExprType>> = typesOf(SCENE_VALUE_INFO);

const TEXT_FIELDS: ReadonlySet<string> = new Set([
  'player.name',
  'player.playedAt',
  'player.country',
  'player.countryName',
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
  'online.leaderboardFilter',
]);

/** What each scene field is, in one line, and its unit (printed in the generated reference). */
export const SCENE_FIELD_NOTES: Readonly<
  Record<SceneField, { description: string; unit?: string }>
> = {
  'player.name': { description: 'Name of the player.' },
  'player.playedAt': { description: 'The date the play was set; no value for Auto.' },
  'player.country': { description: 'The player’s country code.' },
  'player.countryName': { description: 'The player’s country by name (`Finland`).' },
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
  'beatmap.base.cs': {
    description: 'Circle size as the beatmap file says it, without the play’s mods.',
  },
  'beatmap.base.ar': {
    description: 'Approach rate as the beatmap file says it, without the play’s mods.',
  },
  'beatmap.base.od': {
    description: 'Overall difficulty as the beatmap file says it, without the play’s mods.',
  },
  'beatmap.base.hp': {
    description: 'HP drain as the beatmap file says it, without the play’s mods.',
  },
  'beatmap.base.bpm': {
    description: 'Tempo as the beatmap file has it, the main one, without the play’s rate.',
    unit: 'BPM',
  },
  'beatmap.base.length': {
    description: 'Length from the first object to the end of the last, without the play’s rate.',
    unit: 'ms',
  },
  'beatmap.favourites': { description: 'Favourites of the beatmap on the website.' },
  'beatmap.playCount': { description: 'Play count of the beatmap on the website.' },
  'beatmap.passRate': { description: 'Share of plays of the beatmap on the website that passed.' },
  'beatmap.rankedDate': { description: 'The date the beatmap was ranked.' },
  'beatmap.status': { description: 'Ranked status of the beatmap on the website.' },
  'play.score': {
    description:
      'Score at the end of the play, or at the moment a results card that counts on with the replay is at.',
  },
  'play.accuracy': {
    description: 'Accuracy at the end of the play, or at that moment (see `play.score`).',
  },
  'play.maxCombo': {
    description: 'Highest combo of the play, or by that moment (see `play.score`).',
  },
  'play.grade': { description: 'Grade letter of the play, or at that moment (see `play.score`).' },
  'play.mods': { description: 'The mods as acronyms.' },
  'play.pp': { description: 'pp of the play, or at that moment (see `play.score`).', unit: 'pp' },
  'play.fcPp': {
    description: 'pp of the play if it were a full combo, or at that moment (see `play.score`).',
    unit: 'pp',
  },
  'play.ssPp': { description: 'pp of a perfect play with the same mods.', unit: 'pp' },
  'play.count300': { description: 'Number of 300s, or by that moment (see `play.score`).' },
  'play.count100': { description: 'Number of 100s, or by that moment (see `play.score`).' },
  'play.count50': { description: 'Number of 50s, or by that moment (see `play.score`).' },
  'play.countMiss': { description: 'Number of misses, or by that moment (see `play.score`).' },
  'play.unstableRate': {
    description:
      'Unstable rate of the play, or by that moment (see `play.score`); no value before the first hit, nor where the hits are not known.',
  },
  'play.failedAt': {
    description:
      'When health ran out of a failed play; no value otherwise, nor before it did (see `play.score`).',
    unit: 'ms',
  },
  'play.failedFraction': {
    description: 'How much of the beatmap a failed play got through, 0 to 1; no value otherwise.',
  },
  'play.calculator': { description: 'Version of the pp calculator.' },
  'online.leaderboardRank': {
    description:
      'Where the play’s row is on the card’s own board at the end of the play (or at the moment `play.score` is of), in the card’s Data order and mods filter; no value when the place is not known. Read `online.leaderboardFilter` to know whether it is a place among some mods only.',
  },
  'online.leaderboardFilter': {
    description:
      'The mods the card’s board is filtered by (`HDDT, HD`), so that `online.leaderboardRank` is a place among the scores of those mods only; no value for the global leaderboard.',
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
  'player.countryName',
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
  'online.leaderboardFilter',
  'online.totalPp',
]);

/** The fields that read the play's place on the card's own board. */
const BOARD_FIELDS: ReadonlySet<string> = new Set([
  'online.leaderboardRank',
  'online.leaderboardFilter',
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
function fieldNeed(field: string): StyleNeed | readonly StyleNeed[] | undefined {
  if (BOARD_FIELDS.has(field)) return ['online', 'board'];
  if (ONLINE_FIELDS.has(field)) return 'online';
  return PERFORMANCE_FIELDS.has(field) ? 'performance' : undefined;
}

/** The fields a later version added, each with its text. */
const FIELD_SINCE: Readonly<Record<string, number>> = { 'play.unstableRate': FORMAT_VERSION_6 };

const sinceOf = (field: string): Pick<SceneNameInfo, 'since'> => {
  const since = FIELD_SINCE[field];
  return since === undefined ? {} : { since };
};

/** The text of each scene field (`<field>.text`), as a card writes it. */
export const SCENE_TEXT_INFO: Readonly<Record<string, SceneNameInfo>> = dict(
  Object.fromEntries(
    Object.keys(SCENE_FIELD_NOTES).map((field) => {
      const need = fieldNeed(field);
      const info: SceneNameInfo = {
        type: 'text',
        description: `The text of \`${field}\` as the cards write it, its unit and signs included; no value when the data is missing.`,
        ...(need === undefined ? {} : { need }),
        ...sinceOf(field),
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
  'play.hasModIcons',
]);

/** What a scene reads by `name` that only scenes have: its type and what it needs; undefined for others. */
export function sceneName(
  name: string,
): Pick<SceneNameInfo, 'type' | 'need' | 'since'> | undefined {
  const fixed = SCENE_VALUE_INFO[name] ?? SCENE_TEXT_INFO[name];
  if (fixed !== undefined) return fixed;
  const type = SCENE_FIELD_TYPES[name];
  if (type === undefined) return undefined;
  const need = fieldNeed(name);
  return { type, ...(need === undefined ? {} : { need }), ...sinceOf(name) };
}
