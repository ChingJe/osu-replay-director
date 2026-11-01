/**
 * How the export keeps what its sessions draw: the shakes a frame reports survive until the
 * frame is drawn (the session empties its list at once).
 */
import { describe, expect, it } from 'vitest';
import { autoKeyFrames, createGame, createRules } from '@ord/core';
import type { GameFrame } from '@ord/core';
import { ManualMusic, SILENT_HIT_SOUNDS } from '../src/export/manual-music.ts';
import { capturedFrame, capturingRenderer } from '../src/export/shot-capture.ts';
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
