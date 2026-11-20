/**
 * The frames of a play for the tests of the HUD: a small map of circles, a slider and a spinner
 * played by a sloppy Auto (misses, broken combos, lost health), with the HUD state of every frame
 * as the playback gives it and the numbers the information widgets would show.
 */
import { autoKeyFrames, createGame, framesFromInputs, generateAutoInputs } from '@ord/core';
import type { GameInput, ProcessedBeatmap, RuleSet, WidgetFrame } from '@ord/core';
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
  const { packPlay, packBeatmap, ...rest } = hud;
  const copy: HudState = structuredClone(rest);
  if (packPlay !== undefined) copy.packPlay = packPlay;
  if (packBeatmap !== undefined) copy.packBeatmap = packBeatmap;
  return copy;
}

/** What the information widgets would show at `time`: numbers that move on every frame. */
function widgetsAt(time: number, hud: HudState): WidgetFrame {
  return {
    time,
    progress: {
      fraction: Math.min(1, time / 14_000),
      elapsedMs: time,
      totalMs: 14_000,
      intro: time < 0,
    },
    bpm: 150 + Math.floor(time / 4000),
    stars: 4.5 + time / 100_000,
    pp: { current: time / 50, fc: 310, ss: 330, fcNow: 320 - time / 400 },
    health: hud.health,
    grade: hud.accuracy > 0.9 ? 'S' : 'A',
    strainPosition: Math.min(1, time / 14_000),
    leaderboard: null,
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
    played.push({ time, hud: { ...hud, countdown, widgets: widgetsAt(time, hud) } });
  }
  return played;
}
