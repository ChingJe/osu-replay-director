/**
 * The frames of a play for the tests of the HUD, as the playback gives them: a small map of
 * circles, a slider and a spinner played by a sloppy Auto (misses, broken combos, lost health).
 */
import { autoKeyFrames, createGame, framesFromInputs, generateAutoInputs } from '@ord/core';
import type { GameInput, ProcessedBeatmap, RuleSet, WidgetSources } from '@ord/core';
import { TEST_SAMPLE_SCENE_DATA, sampleScore } from '../../../test-support/sample-play.ts';
import { PlaybackSession } from '../src/playback/session.ts';
import { playStartTime } from '../src/playback/start-time.ts';
import { ManualMusic, SILENT_HIT_SOUNDS } from '../src/export/manual-music.ts';
import { capturingRenderer } from '../src/export/shot-capture.ts';
import type { HudState } from '../src/render/types.ts';
import { SLIDER, SPINNER, makeMap } from './play-helpers.ts';

/** What an element is given of a frame. */
export interface Frame {
  readonly time: number;
  readonly hud: HudState;
}

/** A frame's state, a copy that later frames do not change (the history is shared: it is built once). */
function snapshot(hud: HudState): HudState {
  const { packPlay, packBeatmap, widgets, widgetSources, standardisedScores, ...rest } = hud;
  const copy: HudState = structuredClone(rest);
  if (widgets !== undefined) copy.widgets = widgets;
  if (widgetSources !== undefined) copy.widgetSources = widgetSources;
  if (packPlay !== undefined) copy.packPlay = packPlay;
  if (packBeatmap !== undefined) copy.packBeatmap = packBeatmap;
  if (standardisedScores !== undefined) copy.standardisedScores = standardisedScores;
  return copy;
}

const PLAY_END = 14_000;
/** The play passes Delta at 5400 ms, so that a row is on its way when `checkpoints` looks. */
const RIVALS = [
  { username: 'Alpha', pp: 400 },
  { username: 'Bravo', pp: 290 },
  { username: 'Charlie', pp: 225 },
  { username: 'Delta', pp: 165 },
];

export function playSources(client: WidgetSources['client']): WidgetSources {
  const moments = Array.from({ length: 33 }, (_, k) => 1000 + k * 400);
  const scores = RIVALS.map(({ username, pp }, index) => ({
    ...sampleScore(pp, { username, userId: index + 1 }),
    totalScore: 900_000 - index * 100_000,
    legacyTotalScore: 40_000 - index * 4500,
  }));
  const board = { scores, order: 'pp' as const };
  const byScore = { scores, order: 'score' as const };
  const calculatorVersion = 'sample';
  return {
    client,
    mods: [
      { acronym: 'HD' },
      { acronym: 'DT' },
      ...(client === 'stable' ? [{ acronym: 'CL' }] : []),
    ],
    clockRate: 1,
    firstObjectTime: 1000,
    lastObjectEnd: PLAY_END,
    introStart: -1500,
    bpm: [0, 4000, 8000].map((time, index) => ({ time, value: 150 + index * 10 })),
    difficulty: {
      starRating: 6,
      maxCombo: 24,
      ssPp: 450,
      timedStars: moments.map((time) => ({ time, value: 4 + time / 7000 })),
      strains: {
        sectionMs: 400,
        startTime: 1000,
        skills: {
          aim: Array.from({ length: 33 }, (_, k) => 2 + Math.sin(k / 3)),
          speed: Array.from({ length: 33 }, (_, k) => 1.5 + Math.cos(k / 5)),
        },
      },
      calculatorVersion,
    },
    performance: {
      points: moments.map((time) => ({
        time,
        starRating: 4 + time / 7000,
        pp: time / 32,
        fcPp: 450 - time / 400,
      })),
      finalPp: 430,
      fcPp: 440,
      ssPp: 450,
      calculatorVersion,
    },
    boards: (query) => (query.order === 'score' ? byScore : board),
    player: TEST_SAMPLE_SCENE_DATA.player.online,
    playerName: 'Sample Player',
    avatars: [1, 3].map((userId) => ({ userId, sha256: String(userId).repeat(64) })),
    playText: {
      player: 'Sample Player',
      artist: 'Sample Artist',
      title: 'Sample Beatmap',
      diff: 'Sample Difficulty',
      mapper: 'Sample Mapper',
      mods: 'HDDT',
    },
    markedFailTime: null,
    sliderBreakTimes: [7300],
  };
}

/** A map of circles, a slider and a spinner, long enough for combos to build and break. */
function theMap(): ProcessedBeatmap {
  const circles = Array.from({ length: 18 }, (_, k) => {
    const x = 80 + ((k * 97) % 360);
    const y = 60 + ((k * 61) % 260);
    return `${x},${y},${1000 + k * 330},1,${k % 3 === 0 ? 2 : 0},0:0:0:0:`;
  });
  return makeMap([
    ...circles,
    SLIDER.replace(',2000,', ',7200,'),
    SPINNER.replace(',6000,', ',9500,'),
  ]);
}

/** Auto's inputs without the clicks on every fourth object: misses, broken combos, lost health. */
function sloppyInputs(map: ProcessedBeatmap): GameInput[] {
  const skipped = map.hitObjects.filter((_, k) => k % 4 === 3).map((object) => object.time);
  return generateAutoInputs(map).filter(
    (input) => input.type !== 'press' || !skipped.some((time) => Math.abs(input.time - time) < 100),
  );
}

/** A play of the map, played frame by frame from its start; its HUD at every frame. */
export function playedFrames(rules: RuleSet, stepMs: number, untilMs: number): Frame[] {
  const beatmap = theMap();
  const frames = framesFromInputs(sloppyInputs(beatmap));
  const music = new ManualMusic();
  const { renderer, captured } = capturingRenderer(() => {});
  const session = new PlaybackSession({
    beatmap,
    frames,
    keyFrames: autoKeyFrames(frames),
    createGame: () => createGame(beatmap, { rules }),
    introStart: playStartTime(beatmap, 0),
    renderer,
    music,
    hitSounds: SILENT_HIT_SOUNDS,
    widgets: { sources: playSources(rules.client) },
  });
  session.prepare(-1500);
  session.begin();
  const played: Frame[] = [];
  for (let time = -1500; time <= untilMs; time += stepMs) {
    music.set(time);
    session.update();
    const hud = snapshot(captured.frame!.hud);
    // The countdown of an intro that is long enough for one (the session's map has none).
    const countdown =
      time < 1000
        ? {
            remainingSeconds: Math.ceil((1000 - time) / 1000),
            progress: (time + 1500) / 2500,
            alpha: 1,
          }
        : null;
    played.push({ time, hud: { ...hud, countdown } });
  }
  return played;
}
