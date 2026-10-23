/**
 * How the export keeps what its sessions draw: the shakes a frame reports survive until the
 * frame is drawn (the session empties its list at once), and a renderer shot starts its cursor
 * trail and shakes over when it moves to another session, another part of the play, or back.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_TRANSITION,
  autoKeyFrames,
  buildProgram,
  createGame,
  createRules,
} from '@ord/core';
import type { GameFrame } from '@ord/core';
import { ManualMusic, SILENT_HIT_SOUNDS } from '../src/export/manual-music.ts';
import {
  ShotTracker,
  capturedFrame,
  capturingRenderer,
  playPartAt,
} from '../src/export/shot-capture.ts';
import { PlaybackSession } from '../src/playback/session.ts';
import { CIRCLE, makeMap } from './play-helpers.ts';

describe('capturingRenderer', () => {
  it('keeps the shakes of a frame for when it is drawn', () => {
    const beatmap = makeMap([CIRCLE]);
    const rules = createRules({ client: 'stable', mods: [] });
    // On the circle all along, clicking far too early: the circle shakes.
    const frames: GameFrame[] = [
      { time: 0, position: { x: 100, y: 100 }, keys: [] },
      { time: 600, position: { x: 100, y: 100 }, keys: ['K1'] },
      { time: 650, position: { x: 100, y: 100 }, keys: [] },
    ];
    const music = new ManualMusic();
    let resets = 0;
    const { renderer, captured } = capturingRenderer(() => resets++);
    const session = new PlaybackSession({
      beatmap,
      frames,
      keyFrames: autoKeyFrames(frames),
      createGame: () => createGame(beatmap, { rules }),
      introStart: 0,
      renderer,
      music,
      hitSounds: SILENT_HIT_SOUNDS,
    });
    session.prepare(500);
    session.begin();
    expect(resets).toBe(1);
    music.set(700);
    session.update();
    const frame = capturedFrame(captured, 1234);
    expect(frame.wallTime).toBe(1234);
    expect(frame.notifications).toEqual([{ type: 'shake', objectIndex: 0, time: 600 }]);
    // The next update with nothing new brings none.
    music.set(710);
    session.update();
    expect(capturedFrame(captured, 1240).notifications).toEqual([]);
  });
});

describe('ShotTracker', () => {
  it('starts a shot over on another session, part or an earlier time', () => {
    const tracker = new ShotTracker();
    expect(tracker.moved(0, 0, 1, 100)).toBe(true);
    expect(tracker.moved(0, 0, 1, 200)).toBe(false);
    // A cut to the next segment, with the same session.
    expect(tracker.moved(0, 0, 3, 5000)).toBe(true);
    expect(tracker.moved(0, 0, 3, 5100)).toBe(false);
    // The other shot is followed apart: a second crossfade drawing the old session in shot 1.
    expect(tracker.moved(1, 0, 3, 5100)).toBe(true);
    expect(tracker.moved(1, 1, 3, 5150)).toBe(true);
    expect(tracker.moved(1, 1, 3, 5200)).toBe(false);
    // Back in time within the same part.
    expect(tracker.moved(0, 0, 3, 5000)).toBe(true);
  });

  it('finds the part of the play a time is in', () => {
    const timeline = buildProgram(
      {
        ...DEFAULT_PROGRAM_SETTINGS,
        segments: [
          { start: 1000, end: 3000, transition: { ...DEFAULT_TRANSITION } },
          { start: 6000, end: 9000, transition: { ...DEFAULT_TRANSITION } },
        ],
      },
      { start: 0, end: 20_000, failTime: null, clockRate: 1 },
    );
    const parts = timeline.clips.flatMap((clip, i) => (clip.kind === 'gameplay' ? [i] : []));
    expect(playPartAt(timeline, 2000)).toBe(parts[0]);
    expect(playPartAt(timeline, 7000)).toBe(parts[1]);
    expect(playPartAt(timeline, 4000)).toBe(-1);
  });
});
