/**
 * The values a scene's pack reads, worked out from a play's `SceneData`: the raw value and the
 * written text of each of the scene's fields, the colours of a grade and of a star rating, the
 * lists behind the charts (plays per month, the strain curve, the judgements, the best scores),
 * and the few values of a play that do not change during it. A pure function of the data: the
 * same data gives the same values, whenever and however often it is asked. The figures come from
 * `scenes/scene-charts.ts`, which the scene's own renderer reads too.
 */

import { changedRateAcronyms, clockRate } from '../../mods.ts';
import type { AppliedMod } from '../../mods.ts';
import { gradeColour } from '../../grade-colors.ts';
import {
  agoText,
  hasFlashlightStrain,
  judgementItems,
  judgementTotal,
  everyMonth,
  monthlyPlays,
  strainPoints,
  strainRangeMs,
  strainTicks,
  thinnedPoints,
  thisPlayRow,
  TOP_PLAYS_PICTURE_ROWS,
  topPlayWindow,
  topPlaysNow,
} from '../../scenes/scene-charts.ts';
import { shownMods } from '../../scenes/hidden-mods.ts';
import { finishedTopPlays, shownTopPlays } from '../../scenes/top-plays-shown.ts';
import type { ShownTopPlay } from '../../scenes/top-plays-shown.ts';
import type { TopPlayRow } from '../../scenes/scene-charts.ts';
import { beatmapValues } from '../../scenes/beatmap-values.ts';
import type { BeatmapValues } from '../../scenes/beatmap-values.ts';
import { playerValues, shownPlace, typedWebsiteValues } from '../../scenes/player-values.ts';
import type { PlayerValues } from '../../scenes/player-values.ts';
import { flagRatio, flagValue } from './flags.ts';
import { playerPictureValue } from './player-picture.ts';
import { topPlayRank } from '../../scenes/scene-pictures.ts';
import { SCENE_FIELDS, sceneText } from '../../scenes/scene-data.ts';
import type { SceneData, SceneField } from '../../scenes/scene-data.ts';
import { formatAccuracy } from '../../grades.ts';
import { starColor, starTextColor } from '../../star-colors.ts';
import { STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';
import { SCENE_FIELD_TYPES } from '../scene-names.ts';
import type { SideName } from '../sided-names.ts';
import { SIDED_SCENE_NAMES } from '../sided-scene-names.ts';
import { modItem, withoutIconsFor } from './mod-icon-items.ts';
import type { ModIconLookup } from './mod-icon-items.ts';
import { colourOfHex, colourOfNumber } from './values.ts';
import type { Item, Value } from './values.ts';

/** The fields whose raw value is a number (the others are their own text). */
const NUMBERS: Readonly<Partial<Record<SceneField, (data: SceneData) => number | null>>> = {
  'player.globalRank': (d) => shownPlayer(d).globalRank,
  'player.countryRank': (d) => shownPlayer(d).countryRank,
  'player.pp': (d) => shownPlayer(d).pp,
  'player.accuracy': (d) => shownPlayer(d).accuracy,
  'player.playCount': (d) => shownPlayer(d).playCount,
  'player.playTime': (d) => shownPlayer(d).playTimeSeconds,
  'player.level': (d) => shownPlayer(d).level,
  'beatmap.stars': (d) => d.beatmap.stars,
  'beatmap.bpm': (d) => d.beatmap.bpm.main,
  'beatmap.length': (d) => d.beatmap.lengthMs,
  'beatmap.maxCombo': (d) => d.beatmap.maxCombo,
  'beatmap.cs': (d) => d.beatmap.cs,
  'beatmap.ar': (d) => d.beatmap.ar,
  'beatmap.od': (d) => d.beatmap.od,
  'beatmap.hp': (d) => d.beatmap.hp,
  'beatmap.arMs': (d) => d.beatmap.arMs,
  'beatmap.odMs': (d) => d.beatmap.odMs,
  'beatmap.csPx': (d) => d.beatmap.csPx,
  'beatmap.base.cs': (d) => d.beatmap.base.cs,
  'beatmap.base.ar': (d) => d.beatmap.base.ar,
  'beatmap.base.od': (d) => d.beatmap.base.od,
  'beatmap.base.hp': (d) => d.beatmap.base.hp,
  'beatmap.base.bpm': (d) => d.beatmap.base.bpm.main,
  'beatmap.base.length': (d) => d.beatmap.base.lengthMs,
  'beatmap.favourites': (d) => shownBeatmap(d).favourites,
  'beatmap.playCount': (d) => shownBeatmap(d).playCount,
  'beatmap.passRate': (d) => {
    const website = d.beatmap.online;
    return website !== null && website.playCount > 0 ? website.passCount / website.playCount : null;
  },
  'play.score': (d) => d.play.score,
  'play.accuracy': (d) => d.play.accuracy,
  'play.maxCombo': (d) => d.play.maxCombo,
  'play.pp': (d) => d.play.pp,
  'play.fcPp': (d) => d.play.fcPp,
  'play.ssPp': (d) => d.play.ssPp,
  'play.count300': (d) => d.play.counts.count300,
  'play.count100': (d) => d.play.counts.count100,
  'play.count50': (d) => d.play.counts.count50,
  'play.countMiss': (d) => d.play.counts.countMiss,
  'play.unstableRate': (d) => d.play.unstableRate ?? null,
  'play.failedAt': (d) => d.play.failed?.atMs ?? null,
  'play.failedFraction': (d) => d.play.failed?.fraction ?? null,
  'online.leaderboardRank': (d) => shownPlace(d).rank,
  'online.totalPp': (d) => shownTopPlays(d).totalAfter,
};

const shownBeatmap = ({ beatmap }: SceneData): BeatmapValues =>
  beatmapValues(beatmap.overrides, beatmap.online);

/** The player as the card shows them: the data's values with the card's own on top. */
function shownPlayer(data: SceneData): PlayerValues {
  return playerValues(data.player.overrides, {
    name: data.player.name,
    online: data.player.online,
  });
}

/** The mods of a play as the items of `play.modList`: Classic is left out of a stable play. */
function modItems(
  data: SceneData,
  icons: ModIconLookup | null,
  shown: readonly AppliedMod[],
): Item[] {
  const stable = data.play.client === 'stable';
  // A mod set to a rate of its own has no icon, hidden mods or not: the rate is of the play.
  const withIcons = withoutIconsFor(icons, changedRateAcronyms(data.play.mods));
  return shown
    .map((mod) => mod.acronym)
    .filter((acronym) => !(stable && acronym === 'CL'))
    .slice(0, STYLE_PACK_LIMITS.mods)
    .map((acronym): Item => modItem(acronym, withIcons));
}

/** The mods of a play as a card writes them (`play.mods`), as the items of `play.modBadges`. */
function modBadgeItems(labels: readonly string[], icons: ModIconLookup | null): Item[] {
  return labels.slice(0, STYLE_PACK_LIMITS.mods).map((acronym): Item => modItem(acronym, icons));
}

/**
 * The picture of the website at `url` as a value: the downloaded picture the scene data has of
 * it; null when `url` is null or the picture was not had.
 */
function websitePicture(data: SceneData, url: string | null | undefined): Value {
  if (url == null || !Object.hasOwn(data.pictures, url)) return null;
  return { kind: 'image', source: 'picture', id: data.pictures[url]! };
}

/**
 * The cover of the best score `score`: the picture typed for it in its frame (none when it was
 * switched off), else the website's, which only the rows in view have (the others were not
 * downloaded). `row` counts from the first in view.
 */
function coverOf(data: SceneData, score: ShownTopPlay, row: number): Value {
  if (score.cover !== undefined) {
    const { asset, frame } = score.cover;
    return asset === null ? null : { kind: 'image', source: 'library', id: asset.sha256, frame };
  }
  const inView = row >= 0 && row < TOP_PLAYS_PICTURE_ROWS;
  return inView ? websitePicture(data, score.coverUrl) : null;
}

const colourOfGrade = (grade: SceneData['play']['grade']): Value =>
  grade === null ? null : colourOfNumber(gradeColour(grade));

/** The picture of the play's own beatmap. */
function ownPicture(data: SceneData): Value {
  return data.beatmap.backgroundUrl === null
    ? null
    : { kind: 'image', source: 'beatmap', id: 'background' };
}

/** The best scores of the player and this play among them, and the mods of every row. */
function topPlayLists(
  data: SceneData,
  icons: ModIconLookup | null,
): { rows: Item[]; mods: Item[]; first: number } {
  const shown = shownTopPlays(data);
  if (data.online === null && shown.rows.length === 0) return { rows: [], mods: [], first: 0 };
  const now = topPlaysNow(data);
  const index = shown.index;
  const most = STYLE_PACK_LIMITS.sceneTopPlays - 1;
  // The rows in view are those around the place this play takes once it is over, whose covers are
  // had: the list does not jump when its own row comes in.
  const over = finishedTopPlays(data);
  const place = over.index;
  const first = topPlayWindow(place, Math.min(over.rows.length, most) + (place === null ? 0 : 1));
  const scores = shown.rows.slice(0, most);
  const entries: {
    row: TopPlayRow;
    at: number;
    rank: number;
    live: boolean;
    title: string | null;
    version: string | null;
    cover: Value;
  }[] = scores.map((score, at) => ({
    row: score,
    at,
    // This play takes a place among them, which pushes every score from its place down by one.
    rank: topPlayRank(at, index) + 1,
    live: false,
    title: score.title,
    version: score.version,
    cover:
      // Of this beatmap, whose picture is there; its cover is not downloaded.
      score.score !== null && score.score === data.online?.replaced?.score && !score.cover
        ? ownPicture(data)
        : coverOf(data, score, topPlayRank(at, index) - first),
  }));
  if (index !== null) {
    entries.push({
      row: thisPlayRow(data),
      at: index,
      rank: index + 1,
      live: true,
      title: data.beatmap.title,
      version: data.beatmap.version,
      cover: ownPicture(data),
    });
  }
  const mods: Item[] = [];
  const rows = entries.map(({ row, at, rank, live, title, version, cover }): Item => {
    const modStart = mods.length;
    for (const acronym of row.mods.slice(0, STYLE_PACK_LIMITS.mods))
      mods.push(modItem(acronym, icons));
    const hasModIcons = mods.slice(modStart).some((mod) => mod.icon !== undefined);
    return {
      at,
      rank,
      live,
      grade: sceneText({ ...data, play: { ...data.play, grade: row.grade } }, 'play.grade'),
      'grade.colour': colourOfGrade(row.grade),
      'combo.max': row.maxCombo,
      'accuracy.text': `${formatAccuracy(row.accuracy, data.play.client)}%`,
      pp: row.pp,
      title,
      version,
      cover,
      // A score the user added was set at no time until a date is typed for it: it says nothing
      // of when.
      ago: live ? 'this play' : row.endedAt === null ? '' : agoText(row.endedAt, now),
      modStart,
      modEnd: mods.length,
      // Only a row with an icon says so: a row of a clip with no skin is what it always was.
      ...(hasModIcons ? { hasModIcons } : {}),
    };
  });
  return { rows, mods, first };
}

function setField(values: Map<string, Value>, data: SceneData, field: SceneField): void {
  const text = sceneText(data, field);
  values.set(field, SCENE_FIELD_TYPES[field] === 'text' ? text : NUMBERS[field]!(data));
  values.set(`${field}.text`, text);
}

/** The fields that change while a play goes on. */
const PLAY_FIELDS: readonly SceneField[] = [
  'play.score',
  'play.accuracy',
  'play.maxCombo',
  'play.grade',
  'play.pp',
  'play.fcPp',
  'play.count300',
  'play.count100',
  'play.count50',
  'play.countMiss',
  'play.unstableRate',
  'play.failedAt',
  'play.failedFraction',
  'online.leaderboardRank',
  'online.leaderboardFilter',
];

/** What is worked out from the fields of `PLAY_FIELDS`. */
function setPlayLists(values: Map<string, Value>, data: SceneData): void {
  const judgements = judgementItems(data);
  values.set('play.grade.colour', colourOfGrade(data.play.grade));
  values.set(
    'play.judgements',
    judgements.map(({ name, kind, count, text, share, countBefore, usedBefore }): Item => ({
      name,
      kind,
      count,
      text,
      share,
      countBefore,
      usedBefore,
    })),
  );
  values.set('play.judgements.total', judgementTotal(data));
  values.set('play.judgements.used', judgements.filter((item) => item.count > 0).length);
}

/**
 * Brings `values`, made by {@link sceneValues} of a play that is not over, to another moment of
 * that play (`data`); everything that does not change during a play is left as it is.
 */
export function movePlayValues(values: Map<string, Value>, data: SceneData): void {
  for (const field of PLAY_FIELDS) setField(values, data, field);
  setPlayLists(values, data);
}

/**
 * Every value a scene's pack can read of `data`, by name (the clock, `scene.time` and
 * `scene.length`, is the view's: it changes with the moment). A value whose data is missing has
 * no value (null); a list whose data is missing is empty.
 */
export function sceneValues(
  data: SceneData,
  icons: ModIconLookup | null = null,
  hiddenMods: readonly string[] = [],
): Map<string, Value> {
  const values = new Map<string, Value>();
  for (const field of SCENE_FIELDS) setField(values, data, field);
  const user = data.player.online;
  const first = data.online?.previousFirst ?? null;
  const stars = data.beatmap.stars;
  const play = data.play;
  const months = monthlyPlays(everyMonth(shownPlayer(data).monthly, STYLE_PACK_LIMITS.sceneMonths));
  const topPlays = topPlayLists(data, icons);
  const set = (name: string, value: Value): void => {
    values.set(name, value);
  };
  set('client', play.client);
  set('rate', clockRate(play.mods));
  const shown = shownPlayer(data);
  set(
    'player.avatar',
    playerPictureValue(shown.avatar, () =>
      user === null ? null : { kind: 'image', source: 'avatar', id: String(user.userId) },
    ),
  );
  const country = shownPlayer(data).country;
  set('player.flag', flagValue(country));
  set('player.flag.ratio', flagRatio(country));
  set(
    'beatmap.background',
    data.beatmap.backgroundUrl === null
      ? null
      : { kind: 'image', source: 'beatmap', id: 'background' },
  );
  set('play.auto', play.auto);
  set(
    'player.cover',
    playerPictureValue(shown.cover, () => websitePicture(data, user?.coverUrl)),
  );
  const badgeList = shownPlayer(data).badges?.list ?? [];
  set(
    'player.badgeImages',
    badgeList.flatMap((badge): Item[] => {
      const image: Value =
        badge.own === null
          ? websitePicture(data, badge.key)
          : { kind: 'image', source: 'library', id: badge.own.sha256 };
      return image === null ? [] : [{ image, description: badge.description }];
    }),
  );
  // The mods the clip does not hide: what it reads as `play.mods`, `play.modList`, `play.modBadges`
  // and `play.hasModIcons`. The rate and everything else of the play are the play's own.
  const shownOfPlay = shownMods(play.mods, hiddenMods);
  const modsText = shownOfPlay.labels.length === 0 ? null : shownOfPlay.labels.join(' ');
  set('play.mods', modsText);
  set('play.mods.text', modsText);
  const listed = modItems(data, icons, shownOfPlay.mods);
  set('play.modList', listed);
  set(
    'play.hasModIcons',
    listed.some((mod) => mod.icon !== undefined),
  );
  set('play.modBadges', modBadgeItems(shownOfPlay.labels, icons));
  set(
    'scene.online',
    data.online !== null || typedWebsiteValues(data.player.overrides, data.topPlays),
  );
  set('online.topPlayIndex', data.online === null ? null : shownTopPlays(data).index);
  set('online.previousFirst.name', first?.user.username ?? null);
  set('online.previousFirst.pp', first?.pp ?? null);
  set(
    'online.previousFirst.accuracy.text',
    first === null ? null : `${formatAccuracy(first.accuracy, play.client)}%`,
  );
  set('beatmap.stars.colour', stars === null ? null : colourOfHex(starColor(stars)));
  set('beatmap.stars.textColour', stars === null ? null : colourOfHex(starTextColor(stars)));
  set(
    'player.monthlyPlays',
    months.points.map(({ x, y, count, month, year, yearLabel, peak }): Item => ({
      x,
      y,
      count,
      month,
      year,
      yearLabel,
      peak,
    })),
  );
  set(
    'player.monthlyPlays.ticks',
    months.ticks.map(({ y, label }): Item => ({ y, label })),
  );
  set(
    'player.monthlyPlays.years',
    months.points
      .flatMap(({ x, yearLabel }): Item[] => (yearLabel === null ? [] : [{ x, label: yearLabel }]))
      .slice(0, STYLE_PACK_LIMITS.sceneYears),
  );
  set('player.monthlyPlays.span', months.points.length === 0 ? null : months.span);
  const { strains } = data.beatmap;
  set(
    'beatmap.strainCurve',
    thinnedPoints(strainPoints(strains), STYLE_PACK_LIMITS.strainCurvePoints).map(
      ({ x, value, aim, speed, reading, flashlight }): Item => ({
        x,
        value,
        aim,
        speed,
        reading,
        flashlight,
      }),
    ),
  );
  set('beatmap.strainCurve.flashlight', hasFlashlightStrain(strains));
  set(
    'beatmap.strainCurve.ticks',
    strainTicks(strainRangeMs(strains, clockRate(play.mods)))
      .slice(0, STYLE_PACK_LIMITS.sceneTicks)
      .map(({ x, label }): Item => ({ x, label })),
  );
  setPlayLists(values, data);
  set('scene.finalTag', false);
  set('online.topPlays', topPlays.rows);
  set(
    'online.topPlays.first',
    data.online === null && topPlays.rows.length === 0 ? null : topPlays.first,
  );
  set('online.topPlays.mods', topPlays.mods.slice(0, STYLE_PACK_LIMITS.sceneTopPlayMods));
  return values;
}

/** What two plays are compared by: the pp up to a failure, the score out of a million, and when it failed. */
export interface ComparedPlay {
  readonly pp: number | null;
  readonly score: number | null;
  /** Beatmap ms; null for a play that has not failed. */
  readonly failedAt: number | null;
}

/**
 * Gives a card of two plays (`values`) what it reads of the one on `side`: the values that play
 * has on a card of its own (`own`), and what the two are compared by.
 */
export function setSidedValues(
  values: Map<string, Value>,
  side: SideName,
  own: ReadonlyMap<string, Value>,
  compared: ComparedPlay,
): void {
  for (const name of SIDED_SCENE_NAMES) values.set(`${side}.${name}`, own.get(name) ?? null);
  values.set(`${side}.pp`, compared.pp);
  values.set(`${side}.score`, compared.score);
  values.set(`${side}.failed.time`, compared.failedAt);
}
