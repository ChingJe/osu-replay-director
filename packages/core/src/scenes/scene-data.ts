/**
 * The scenes of a video (player card, beatmap card, results) as data: a template
 * places elements on a 1920x1080 card and binds each to a field of the play's `SceneData`; the
 * renderer draws a template at any instant of the scene (`sceneTime`). Templates are data so
 * that the layout editor can change them and style files can carry them later; for now there is
 * one built-in template per scene (the results show a failed play's too).
 *
 * Without the osu! API the online fields are null and the elements that need them are not
 * drawn (nothing shows an empty box); a hint to connect the API is shown by the application,
 * never in the video.
 */

import type { ReplayRank } from '../api-library.ts';
import type { OsuBeatmap, OsuRankStatus, OsuScore, OsuUser } from '../api-osu.ts';
import type { StrainPeaks } from '../api-performance.ts';
import { clampUnit } from '../math.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { AppliedMod } from '../mods.ts';
import { formatAccuracy, gradeLetter } from '../grades.ts';
import type { HitCounts } from '../rules/results.ts';
import { formatClockTime, localDateToken } from '../text.ts';
import type { RulesClient } from '../types.ts';

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

/**
 * Everything a scene can show about one play. Built once per play by the page (`sceneData` in
 * the renderer) from the replay, the beatmap, the engine's run, the pp and, with the API, the
 * website. Numbers are raw; templates format them (see {@link sceneText}).
 */
export interface SceneData {
  player: {
    /** As the replay names it; "Auto" for Auto. */
    name: string;
    /** When the play was set; null for Auto. */
    playedAt: number | null;
    online: OsuUser | null;
  };
  beatmap: {
    title: string;
    artist: string;
    version: string;
    creator: string;
    /**
     * The beatmap's own difficulty, as the file says it and before the play's mods (rate 1, no
     * EZ, HR or DA): what a card shows beside the values under the mods (`cs`, `ar`…).
     */
    base: {
      cs: number;
      ar: number;
      od: number;
      hp: number;
      bpm: { main: number; min: number; max: number };
      /** From the first object to the end of the last, ms. */
      lengthMs: number;
    };
    /** Under the play's mods (EZ, HR, DA…). */
    cs: number;
    ar: number;
    od: number;
    hp: number;
    /** What the values mean at the play's rate: approach time, 300 window (±), circle radius (osu! px). */
    arMs: number;
    odMs: number;
    csPx: number;
    /** BPM as heard (× clock rate): the main one, and the lowest and highest. */
    bpm: { main: number; min: number; max: number };
    /** Real time from the first object to the end of the last, ms (÷ clock rate). */
    lengthMs: number;
    /** Under the play's mods; null until computed. */
    stars: number | null;
    maxCombo: number | null;
    strains: StrainPeaks | null;
    /** The library's `ord://` URL of the background; null when it has none. */
    backgroundUrl: string | null;
    online: OsuBeatmap | null;
  };
  play: {
    client: RulesClient;
    mods: AppliedMod[];
    /** Whether the play is Auto's (the replay is Auto, not a replay file), not a player's. */
    auto: boolean;
    /** At the end of the play (or the fail). */
    score: number;
    accuracy: number;
    maxCombo: number;
    counts: HitCounts;
    grade: ReplayRank;
    /** null until computed (or for a failed play, which the website gives none; see `failed`). */
    pp: number | null;
    fcPp: number | null;
    ssPp: number | null;
    /** The calculator's version, for the "pp source" note. */
    calculator: string | null;
    /**
     * For a play marked failed (its grade is F; it stopped there, or went on as lazer's
     * multiplayer plays do): when health ran out (real ms into the play) and how much of the
     * beatmap that was (0–1).
     */
    failed: { atMs: number; fraction: number } | null;
  };
  /** null without the API. */
  online: {
    /** Where the play would place on the beatmap's leaderboard (by pp); null when it would not. */
    leaderboardRank: number | null;
    /** The score that was first before this one, when this one would be first. */
    previousFirst: OsuScore | null;
    /** The player's best scores, best first, and the index this play takes among them (null: none). */
    topPlays: OsuScore[];
    topPlayIndex: number | null;
    /**
     * The player's total pp before and with this play (the website's weighting: the n-th best
     * score counts 0.95^n). The ranks after are not estimated.
     */
    totalPpBefore: number | null;
    totalPpAfter: number | null;
  } | null;
  /**
   * The website's pictures the scene shows, by their address (`isWebsitePictureUrl`), with the
   * SHA-256 of the downloaded picture (`osuApi.pictures`): the player's cover and badges and the
   * covers of the best scores in view. An address not listed has no picture (not downloaded, or
   * not available), and what shows it is left out.
   */
  pictures: Readonly<Record<string, string>>;
}

/**
 * The fields a template element can show, by path into {@link SceneData}. Fields that are null
 * (missing data) make their element hidden.
 */
export const SCENE_FIELDS = [
  'player.name',
  'player.playedAt',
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
  'beatmap.title',
  'beatmap.artist',
  'beatmap.version',
  'beatmap.creator',
  'beatmap.stars',
  'beatmap.bpm',
  'beatmap.length',
  'beatmap.maxCombo',
  'beatmap.cs',
  'beatmap.ar',
  'beatmap.od',
  'beatmap.hp',
  'beatmap.arMs',
  'beatmap.odMs',
  'beatmap.csPx',
  'beatmap.base.cs',
  'beatmap.base.ar',
  'beatmap.base.od',
  'beatmap.base.hp',
  'beatmap.base.bpm',
  'beatmap.base.length',
  'beatmap.favourites',
  'beatmap.playCount',
  'beatmap.passRate',
  'beatmap.rankedDate',
  'beatmap.status',
  'play.score',
  'play.accuracy',
  'play.maxCombo',
  'play.grade',
  'play.mods',
  'play.pp',
  'play.fcPp',
  'play.ssPp',
  'play.count300',
  'play.count100',
  'play.count50',
  'play.countMiss',
  'play.failedAt',
  'play.failedFraction',
  'play.calculator',
  'online.leaderboardRank',
  'online.totalPp',
] as const;
export type SceneField = (typeof SCENE_FIELDS)[number];

/**
 * A field as text, the way every template writes it: thousands separators (`1,284`), accuracy
 * with two decimals and `%`, pp rounded with `pp`, stars with two decimals, lengths as `m:ss`,
 * ranks as `#1,251`, dates as `YYYY-MM-DD`, combos with `x`, mods as acronyms (`HD DT`, `NM`
 * when none), BPM as `180` or `180–270`, `online.totalPp` as `9,872 → 9,901pp`. Null when the
 * field's data is missing.
 */
export function sceneText(data: SceneData, field: SceneField): string | null {
  const { player, beatmap, play, online } = data;
  const user = player.online;
  const website = beatmap.online;
  switch (field) {
    case 'player.name':
      return player.name;
    case 'player.playedAt':
      return player.playedAt === null ? null : localDateToken(player.playedAt);
    case 'player.country':
      return user?.countryCode ?? null;
    case 'player.countryName':
      return user?.countryName ?? null;
    case 'player.globalRank':
      return formatRank(user?.globalRank ?? null);
    case 'player.countryRank':
      return formatRank(user?.countryRank ?? null);
    case 'player.pp':
      return user ? formatPp(user.pp) : null;
    case 'player.accuracy':
      return user ? `${formatAccuracy(user.accuracy, play.client)}%` : null;
    case 'player.playCount':
      return user ? formatCount(user.playCount) : null;
    case 'player.playTime':
      return user ? `${formatCount(Math.floor(user.playTimeSeconds / 3600))} h` : null;
    case 'player.level':
      return user ? formatCount(Math.floor(user.level)) : null;
    case 'player.badges':
      return user ? formatCount(user.badges) : null;
    case 'beatmap.title':
      return beatmap.title;
    case 'beatmap.artist':
      return beatmap.artist;
    case 'beatmap.version':
      return beatmap.version;
    case 'beatmap.creator':
      return beatmap.creator;
    case 'beatmap.stars':
      return beatmap.stars === null ? null : beatmap.stars.toFixed(2);
    case 'beatmap.bpm':
      return formatBpm(beatmap.bpm);
    case 'beatmap.length':
      return formatDuration(beatmap.lengthMs);
    case 'beatmap.maxCombo':
      return beatmap.maxCombo === null ? null : formatCombo(beatmap.maxCombo);
    case 'beatmap.cs':
      return formatDifficulty(beatmap.cs);
    case 'beatmap.ar':
      return formatDifficulty(beatmap.ar);
    case 'beatmap.od':
      return formatDifficulty(beatmap.od);
    case 'beatmap.hp':
      return formatDifficulty(beatmap.hp);
    case 'beatmap.arMs':
      return `${formatCount(beatmap.arMs)} ms`;
    case 'beatmap.odMs':
      return `±${formatCount(beatmap.odMs)} ms`;
    case 'beatmap.csPx':
      return `${formatCount(beatmap.csPx)} px`;
    case 'beatmap.base.cs':
      return formatDifficulty(beatmap.base.cs);
    case 'beatmap.base.ar':
      return formatDifficulty(beatmap.base.ar);
    case 'beatmap.base.od':
      return formatDifficulty(beatmap.base.od);
    case 'beatmap.base.hp':
      return formatDifficulty(beatmap.base.hp);
    case 'beatmap.base.bpm':
      return formatBpm(beatmap.base.bpm);
    case 'beatmap.base.length':
      return formatDuration(beatmap.base.lengthMs);
    case 'beatmap.favourites':
      return website ? formatCount(website.favouriteCount) : null;
    case 'beatmap.playCount':
      return website ? formatCount(website.playCount) : null;
    case 'beatmap.passRate':
      return website && website.playCount > 0
        ? formatPercent(website.passCount / website.playCount)
        : null;
    case 'beatmap.rankedDate':
      return website?.rankedDate == null ? null : localDateToken(website.rankedDate);
    case 'beatmap.status':
      return website ? RANK_STATUS_NAMES[website.status] : null;
    case 'play.score':
      return formatCount(play.score);
    case 'play.accuracy':
      return `${formatAccuracy(play.accuracy, play.client)}%`;
    case 'play.maxCombo':
      return formatCombo(play.maxCombo);
    case 'play.grade':
      return gradeLetter(play.grade);
    case 'play.mods':
      return modAcronyms(play.mods).join(' ');
    case 'play.pp':
      return play.pp === null ? null : formatPp(play.pp);
    case 'play.fcPp':
      return play.fcPp === null ? null : formatPp(play.fcPp);
    case 'play.ssPp':
      return play.ssPp === null ? null : formatPp(play.ssPp);
    case 'play.count300':
      return formatCount(play.counts.count300);
    case 'play.count100':
      return formatCount(play.counts.count100);
    case 'play.count50':
      return formatCount(play.counts.count50);
    case 'play.countMiss':
      return formatCount(play.counts.countMiss);
    case 'play.failedAt':
      return play.failed ? formatDuration(play.failed.atMs) : null;
    case 'play.failedFraction':
      return play.failed ? `${Math.floor(clampUnit(play.failed.fraction) * 100)}%` : null;
    case 'play.calculator':
      return play.calculator;
    case 'online.leaderboardRank':
      return formatRank(online?.leaderboardRank ?? null);
    case 'online.totalPp':
      return online?.totalPpBefore == null || online.totalPpAfter == null
        ? null
        : `${formatCount(online.totalPpBefore)} → ${formatPp(online.totalPpAfter)}`;
  }
}

const RANK_STATUS_NAMES: Readonly<Record<OsuRankStatus, string>> = {
  graveyard: 'Graveyard',
  wip: 'WIP',
  pending: 'Pending',
  ranked: 'Ranked',
  approved: 'Approved',
  qualified: 'Qualified',
  loved: 'Loved',
};

/** A whole number with thousands separators: `1,284` (rounded; `-0` is `0`). */
function formatCount(value: number): string {
  const rounded = Math.round(value);
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return rounded < 0 ? `-${digits}` : digits;
}

function formatPp(pp: number): string {
  return `${formatCount(pp)}pp`;
}

function formatCombo(combo: number): string {
  return `${formatCount(combo)}x`;
}

function formatRank(rank: number | null): string | null {
  return rank === null ? null : `#${formatCount(rank)}`;
}

/** A 0–1 ratio as a percentage with two decimals, rounded. */
function formatPercent(ratio: number): string {
  return `${(clampUnit(ratio) * 100).toFixed(2)}%`;
}

/** `m:ss` of a duration in ms (whole seconds, rounded down). */
function formatDuration(ms: number): string {
  return formatClockTime(ms / 1000, 'floor');
}

/** A difficulty value with up to two decimals and at least one: `4.0`, `9.5`, `10.33`. */
function formatDifficulty(value: number): string {
  const text = (Math.round(value * 100) / 100).toFixed(2);
  return text.endsWith('0') ? text.slice(0, -1) : text;
}

function formatBpm(bpm: SceneData['beatmap']['bpm']): string {
  const min = Math.round(bpm.min);
  const max = Math.round(bpm.max);
  return min === max ? String(Math.round(bpm.main)) : `${min}–${max}`;
}

/**
 * The acronyms shown for a play's mods: Classic (`CL`), which only marks a stable replay, left
 * out; `NM` when nothing else is left.
 */
function modAcronyms(mods: readonly AppliedMod[]): string[] {
  const acronyms = mods.map((mod) => mod.acronym.toUpperCase()).filter((a) => a !== 'CL');
  return acronyms.length > 0 ? acronyms : ['NM'];
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

/** A rectangle in the pixels of a 1920x1080 frame (other sizes scale with the frame). */
export interface SceneRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * What an element draws.
 * - `text`: `text` with `{field}` placeholders filled in by {@link sceneText}.
 * - `panel`: a rounded panel (the card's surface) behind other elements.
 * - `statGrid`: `fields` as label/value pairs in a grid.
 * - `modBadges`: the play's mods as badges (our own design, coloured by kind).
 * - `grade`: the grade letter in its colour (silver for XH and SH), large.
 * - `judgementCounts`: 300, 100, 50 and miss with their colours.
 * - `strainGraph`: the beatmap's strain over time.
 * - `topPlays`: under a heading, the player's best scores with this play inserted at its place
 *   and highlighted.
 * - `leaderboardPlace`: where the play places on the beatmap's leaderboard (and who was first).
 * - `progressBar`: how much of the beatmap a failed play got through.
 * - `stamp`: a FAILED stamp.
 * - `gradeRing`: the grade letter, upright, inside a ring on the card's plate.
 * - `corners`: corner marks in the accent colour framing the element's rectangle, each arm
 *   `style.size` long.
 * - `judgementTiles`: 300, 100, 50 and miss as tiles on the card's plate, each topped by a rule
 *   of its colour.
 */
export const SCENE_ELEMENT_TYPES = [
  'text',
  'panel',
  'statGrid',
  'modBadges',
  'grade',
  'judgementCounts',
  'strainGraph',
  'topPlays',
  'leaderboardPlace',
  'progressBar',
  'stamp',
  'gradeRing',
  'corners',
  'judgementTiles',
] as const;
export type SceneElementType = (typeof SCENE_ELEMENT_TYPES)[number];

/** How an element enters: fading, rising, growing or sliding in. */
export const SCENE_MOTION_EFFECTS = ['fade', 'rise', 'scale', 'slide'] as const;
/** The font weights of scene text. */
export const SCENE_TEXT_WEIGHTS = [400, 500, 600, 700, 800] as const;
/** The colours of scene text (see `SceneTextStyle.colour`). */
export const SCENE_TEXT_COLOURS = ['text', 'muted', 'accent', 'judgement', 'stars'] as const;
export const SCENE_TEXT_ALIGNS = ['left', 'center', 'right'] as const;
/** The fonts of scene text (see `SceneTextStyle.font`). */
export const SCENE_TEXT_FONTS = ['display', 'body', 'numbers'] as const;
/** The data an element can need (see `SceneRequirement`). */
export const SCENE_REQUIREMENTS = [
  'online',
  'offline',
  'pp',
  'failed',
  'passed',
  'strains',
  'noStrains',
] as const;

/** How an element appears: after `delayMs` from the scene's start, over `durationMs`. */
export interface SceneMotion {
  delayMs: number;
  durationMs: number;
  effect: (typeof SCENE_MOTION_EFFECTS)[number];
  /** Numbers count up from 0 while it appears (scores, accuracy, pp). */
  countUp?: boolean;
}

export interface SceneTextStyle {
  /** Pixels at 1920x1080. */
  size: number;
  weight: (typeof SCENE_TEXT_WEIGHTS)[number];
  /**
   * `text`, `muted` and `accent` are the component theme's colours; `judgement` its miss colour
   * (the failure red); `stars` the colour of the beatmap's star rating (osu!'s difficulty
   * spectrum). A text in `stars` is drawn on a pill of that colour, as osu! shows a star rating.
   */
  colour: (typeof SCENE_TEXT_COLOURS)[number];
  align: (typeof SCENE_TEXT_ALIGNS)[number];
  /**
   * The component theme's font of that role: `display` for titles, `body` for labels and text,
   * `numbers` for scores and counters (all shipped with the program).
   */
  font: (typeof SCENE_TEXT_FONTS)[number];
}

/**
 * The data an element needs to be drawn: `online` (the API's data), `offline` (no API data: what
 * stands in for it, such as when the replay was recorded), `pp`, a `failed` or `passed` play, the
 * beatmap's difficulty over time (`strains`) or the lack of it (`noStrains`).
 */
export type SceneRequirement = (typeof SCENE_REQUIREMENTS)[number];

export interface SceneElement {
  /** Unique within the template (the layout editor names elements by it). */
  id: string;
  type: SceneElementType;
  rect: SceneRect;
  /** `text` elements: the text with `{field}` placeholders. */
  text?: string;
  /** `statGrid` elements: the fields, each with its label. */
  fields?: { label: string; field: SceneField }[];
  style: SceneTextStyle;
  enter: SceneMotion;
  /** Hidden when any of these is missing (and while a `{field}` of its text is null). */
  requires: SceneRequirement[];
  /**
   * `strainGraph` elements: mark where a failed play failed. The curve is drawn in the failure
   * colour up to that point and dimmed after it, with a line at the point. A passed play has
   * no point, so its curve is drawn as usual.
   */
  failPoint?: boolean;
  /**
   * `strainGraph` elements: draw the graph on a tile of its own, the curve in the lower part, so
   * that texts of the scene can stand above it inside the tile.
   */
  plate?: boolean;
  /**
   * The key of a switch of the scene's style that shows or hides the element (a part of the card
   * the user can leave out): hidden while that option is off, and then left out like an element
   * without its data. Without it the element is always there.
   */
  option?: string;
}

/**
 * A scene's look over time: the elements, and the scene's own entrance and exit (the whole card
 * fades and scales in over `inMs` and fades out over the last `outMs`). The card is transparent;
 * `background` is what the beatmap's background clip under the card starts with: the blur
 * (1080 high reference pixels), the dimming (0–1) and the colour drawn when the beatmap has no
 * picture. When the scene is shorter than `idealMs`, every element's delay and duration are
 * scaled by `duration / idealMs`, so that everything still appears.
 */
export interface SceneTemplate {
  /** e.g. `player-card`; stable, so that style files can refer to it. */
  id: string;
  kind: SceneKind;
  name: string;
  background: { blur: number; dim: number; colour: string };
  inMs: number;
  outMs: number;
  idealMs: number;
  elements: SceneElement[];
}
