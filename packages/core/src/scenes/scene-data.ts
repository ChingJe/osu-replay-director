/**
 * The scenes of a video (player card, beatmap card, results, failure card) as data: a template
 * places elements on a 1920x1080 card and binds each to a field of the play's `SceneData`; the
 * renderer draws a template at any instant of the scene (`sceneTime`). Templates are data so
 * that the layout editor can change them and style files can carry them later; for now there is
 * one built-in template per scene (two for the failure card, one per failure style).
 *
 * Without the osu! API the online fields are null and the elements that need them are not
 * drawn (nothing shows an empty box); a hint to connect the API is shown by the application,
 * never in the video.
 */

import type { ReplayRank } from '../api.ts';
import type { OsuBeatmap, OsuScore, OsuUser } from '../api-osu.ts';
import type { StrainPeaks } from '../api-performance.ts';
import type { FailureStyle, SceneKind } from '../export/program.ts';
import type { AppliedMod } from '../mods.ts';
import type { HitCounts } from '../rules/results.ts';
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
    /** For a failed play: when (real ms into the play) and how much of it was played (0–1). */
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
}

/**
 * The fields a template element can show, by path into {@link SceneData}. Fields that are null
 * (missing data) make their element hidden.
 */
export const SCENE_FIELDS = [
  'player.name',
  'player.playedAt',
  'player.country',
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
  void data;
  void field;
  throw new Error('not implemented');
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
 * - `avatar`: the player's picture (from the API), else the initial of their name.
 * - `country`: the country code in a pill (no flag images).
 * - `statGrid`: `fields` as label/value pairs in a grid.
 * - `difficultyBars`: CS, AR, OD, HP as bars with their values (and `arMs`, `odMs`, `csPx`).
 * - `modBadges`: the play's mods as badges (our own design, coloured by kind).
 * - `grade`: the grade letter in its colour (silver for XH and SH), large.
 * - `judgementCounts`: 300, 100, 50 and miss with their colours.
 * - `playCountGraph`: the player's plays per month.
 * - `strainGraph`: the beatmap's strain over time.
 * - `topPlays`: the player's best scores with this play inserted at its place and highlighted.
 * - `leaderboardPlace`: where the play places on the beatmap's leaderboard (and who was first).
 * - `progressBar`: how much of the beatmap a failed play got through.
 * - `stamp`: a FAILED stamp.
 */
export const SCENE_ELEMENT_TYPES = [
  'text',
  'panel',
  'avatar',
  'country',
  'statGrid',
  'difficultyBars',
  'modBadges',
  'grade',
  'judgementCounts',
  'playCountGraph',
  'strainGraph',
  'topPlays',
  'leaderboardPlace',
  'progressBar',
  'stamp',
] as const;
export type SceneElementType = (typeof SCENE_ELEMENT_TYPES)[number];

/** How an element appears: after `delayMs` from the scene's start, over `durationMs`. */
export interface SceneMotion {
  delayMs: number;
  durationMs: number;
  effect: 'fade' | 'rise' | 'scale' | 'slide';
  /** Numbers count up from 0 while it appears (scores, accuracy, pp). */
  countUp?: boolean;
}

export interface SceneTextStyle {
  /** Pixels at 1920x1080. */
  size: number;
  weight: 400 | 500 | 600 | 700 | 800;
  /** `accent` is `SceneStyle.accent`. */
  colour: 'text' | 'muted' | 'accent' | 'judgement';
  align: 'left' | 'center' | 'right';
  font: 'display' | 'body' | 'mono';
}

/** The data an element needs to be drawn: `online` (the API), `pp`, a `failed` or `passed` play. */
export type SceneRequirement = 'online' | 'pp' | 'failed' | 'passed';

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
}

/**
 * A scene's look over time: the background (the beatmap's, blurred and dimmed, or a colour),
 * the elements, and the scene's own entrance and exit (the whole card fades and scales in over
 * `inMs` and fades out over the last `outMs`). When the scene is shorter than `idealMs`, every
 * element's delay and duration are scaled by `duration / idealMs`, so that everything still
 * appears.
 */
export interface SceneTemplate {
  /** e.g. `player-card`; stable, so that style files can refer to it. */
  id: string;
  kind: SceneKind;
  /** For `failCard` templates: the failure style it belongs to. */
  failureStyle?: FailureStyle;
  name: string;
  background: { kind: 'beatmap' | 'solid'; blur: number; dim: number; colour: string };
  inMs: number;
  outMs: number;
  idealMs: number;
  elements: SceneElement[];
}

/**
 * The built-in template of a scene (for `failCard`, of a failure style): the layouts of the
 * scenes demo (player card, beatmap card, results with top plays) and the failed-replay demo
 * (FAILED card for `classic`, partial result card for `freeze`). `align: 'left'` of
 * `SceneStyle` moves the intro cards' content to the left third.
 */
export function builtinSceneTemplate(
  kind: SceneKind,
  options: { failureStyle?: FailureStyle; align: 'center' | 'left' },
): SceneTemplate {
  void kind;
  void options;
  throw new Error('not implemented');
}
