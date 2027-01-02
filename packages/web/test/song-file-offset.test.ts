import { describe, expect, it } from 'vitest';
import { MusicPlayer } from '../src/audio/music-player.ts';
import { songFileOffset } from '../src/play/song-file-offset.ts';
import { FakeContext, buffer } from './fake-audio.ts';

const SPEEDS = [
  { play: 'the normal speed', clockRate: 1, inFile: 60 },
  { play: 'DT', clockRate: 1.5, inFile: 90 },
  { play: 'HT', clockRate: 0.75, inFile: 45 },
];

describe.each(SPEEDS)('an online offset of 60 ms in the player, with $play', (speed) => {
  const { clockRate, inFile } = speed;

  /** Where in its file the song starts for the beatmap time 3000, s. */
  function startOf(songOffsetMs: number | undefined, playerSpeed: number): number {
    const context = new FakeContext();
    const music = new MusicPlayer(context, {
      now: context.now,
      fileOffset: () => songFileOffset({ project: { songOffsetMs }, timeline: { clockRate } }),
    });
    music.setBuffer(buffer(10));
    music.setRate(clockRate * playerSpeed);
    music.start(3000);
    return context.sources.at(-1)!.started!.offset;
  }

  it.each([1, 0.5, 2])('is 60 ms of the play when the player plays at %d×', (playerSpeed) => {
    const moved = startOf(60, playerSpeed) - startOf(undefined, playerSpeed);
    expect(moved * 1000).toBeCloseTo(inFile, 6);
  });
});

it('is none before there is a project', () => {
  expect(songFileOffset(null)).toBe(0);
});
