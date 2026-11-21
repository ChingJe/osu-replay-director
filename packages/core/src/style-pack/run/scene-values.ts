/**
 * The values a scene's pack reads, worked out from a play's `SceneData`: the raw value and the
 * written text of each of the scene's fields, the colours of a grade and of a star rating, the
 * lists behind the charts (plays per month, the strain curve, the judgements, the best scores),
 * and the few values of a play that do not change during it. A pure function of the data: the
 * same data gives the same values, whenever and however often it is asked. The figures come from
 * `scenes/scene-charts.ts`, which the scene's own renderer reads too.
 */

import { clockRate } from '../../mods.ts';
import { gradeColour } from '../../grade-colors.ts';
import {
  agoText,
  judgementItems,
  judgementTotal,
  monthlyPlays,
  scoreRow,
  strainPoints,
  thisPlayRow,
  topPlaysNow,
} from '../../scenes/scene-charts.ts';
import type { TopPlayRow } from '../../scenes/scene-charts.ts';
import { SCENE_FIELDS, sceneText } from '../../scenes/scene-data.ts';
import type { SceneData, SceneField } from '../../scenes/scene-data.ts';
import { formatAccuracy } from '../../grades.ts';
import { starColor, starTextColor } from '../../star-colors.ts';
import { STYLE_PACK_LIMITS } from '../limits.ts';
import { SCENE_FIELD_TYPES } from '../scene-names.ts';
import { colourOfHex, colourOfNumber } from './values.ts';
import type { Item, Value } from './values.ts';

/** The fields whose raw value is a number (the others are their own text). */
const NUMBERS: Readonly<Partial<Record<SceneField, (data: SceneData) => number | null>>> = {
  'player.globalRank': (d) => d.player.online?.globalRank ?? null,
  'player.countryRank': (d) => d.player.online?.countryRank ?? null,
  'player.pp': (d) => d.player.online?.pp ?? null,
  'player.accuracy': (d) => d.player.online?.accuracy ?? null,
  'player.playCount': (d) => d.player.online?.playCount ?? null,
  'player.playTime': (d) => d.player.online?.playTimeSeconds ?? null,
  'player.level': (d) => d.player.online?.level ?? null,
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
  'beatmap.favourites': (d) => d.beatmap.online?.favouriteCount ?? null,
  'beatmap.playCount': (d) => d.beatmap.online?.playCount ?? null,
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
  'play.failedAt': (d) => d.play.failed?.atMs ?? null,
  'play.failedFraction': (d) => d.play.failed?.fraction ?? null,
  'online.leaderboardRank': (d) => d.online?.leaderboardRank ?? null,
  'online.totalPp': (d) => d.online?.totalPpAfter ?? null,
};

/** The mods of a play as the items of `play.modList`: Classic is left out of a stable play. */
function modItems(data: SceneData): Item[] {
  const stable = data.play.client === 'stable';
  return data.play.mods
    .map((mod) => mod.acronym)
    .filter((acronym) => !(stable && acronym === 'CL'))
    .slice(0, STYLE_PACK_LIMITS.mods)
    .map((acronym): Item => ({ acronym }));
}

/** The mods of a play as a card writes them (`play.mods`): Classic left out, `NM` for none. */
function modBadgeItems(data: SceneData): Item[] {
  return (sceneText(data, 'play.mods') ?? 'NM')
    .split(' ')
    .slice(0, STYLE_PACK_LIMITS.mods)
    .map((acronym): Item => ({ acronym }));
}

/** The best scores of the player and this play among them, and the mods of every row. */
function topPlayLists(data: SceneData): { rows: Item[]; mods: Item[] } {
  const { online } = data;
  if (online === null) return { rows: [], mods: [] };
  const now = topPlaysNow(data);
  const index = online.topPlayIndex;
  const entries: { row: TopPlayRow; at: number; rank: number; live: boolean }[] = online.topPlays
    .slice(0, STYLE_PACK_LIMITS.sceneTopPlays - 1)
    .map((score, at) => ({
      row: scoreRow(data, score),
      at,
      // This play takes a place among them, which pushes every score from its place down by one.
      rank: at + 1 + (index !== null && at >= index ? 1 : 0),
      live: false,
    }));
  if (index !== null) {
    entries.push({ row: thisPlayRow(data), at: index, rank: index + 1, live: true });
  }
  const mods: Item[] = [];
  const rows = entries.map(({ row, at, rank, live }): Item => {
    const modStart = mods.length;
    for (const acronym of row.mods.slice(0, STYLE_PACK_LIMITS.mods)) mods.push({ acronym });
    return {
      at,
      rank,
      live,
      grade: sceneText({ ...data, play: { ...data.play, grade: row.grade } }, 'play.grade'),
      'grade.colour': colourOfNumber(gradeColour(row.grade)),
      'combo.max': row.maxCombo,
      'accuracy.text': `${formatAccuracy(row.accuracy, data.play.client)}%`,
      pp: row.pp,
      ago: row.endedAt === null ? 'this play' : agoText(row.endedAt, now),
      modStart,
      modEnd: mods.length,
    };
  });
  return { rows, mods };
}

/**
 * Every value a scene's pack can read of `data`, by name (the clock, `scene.time` and
 * `scene.length`, is the view's: it changes with the moment). A value whose data is missing has
 * no value (null); a list whose data is missing is empty.
 */
export function sceneValues(data: SceneData): Map<string, Value> {
  const values = new Map<string, Value>();
  for (const field of SCENE_FIELDS) {
    const text = sceneText(data, field);
    values.set(field, SCENE_FIELD_TYPES[field] === 'text' ? text : NUMBERS[field]!(data));
    values.set(`${field}.text`, text);
  }
  const user = data.player.online;
  const first = data.online?.previousFirst ?? null;
  const stars = data.beatmap.stars;
  const play = data.play;
  const months = monthlyPlays(
    (user?.monthlyPlayCounts ?? []).slice(-STYLE_PACK_LIMITS.sceneMonths),
  );
  const topPlays = topPlayLists(data);
  const set = (name: string, value: Value): void => {
    values.set(name, value);
  };
  set('client', play.client);
  set('rate', clockRate(play.mods));
  set(
    'player.avatar',
    user === null ? null : { kind: 'image', source: 'avatar', id: String(user.userId) },
  );
  set(
    'beatmap.background',
    data.beatmap.backgroundUrl === null
      ? null
      : { kind: 'image', source: 'beatmap', id: 'background' },
  );
  set('play.modList', modItems(data));
  set('play.modBadges', modBadgeItems(data));
  set('scene.online', data.online !== null);
  set('online.topPlayIndex', data.online?.topPlayIndex ?? null);
  set('online.previousFirst.name', first?.user.username ?? null);
  set('online.previousFirst.pp', first?.pp ?? null);
  set(
    'online.previousFirst.accuracy.text',
    first === null ? null : `${formatAccuracy(first.accuracy, play.client)}%`,
  );
  set('play.grade.colour', colourOfNumber(gradeColour(play.grade)));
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
  set(
    'beatmap.strainCurve',
    strainPoints(data.beatmap.strains)
      .slice(0, STYLE_PACK_LIMITS.strainSections)
      .map(({ x, value }): Item => ({ x, value })),
  );
  const judgements = judgementItems(data);
  set(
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
  set('play.judgements.total', judgementTotal(data));
  set('play.judgements.used', judgements.filter((item) => item.count > 0).length);
  set('online.topPlays', topPlays.rows);
  set('online.topPlays.mods', topPlays.mods.slice(0, STYLE_PACK_LIMITS.sceneTopPlayMods));
  return values;
}
