import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { volumeGain } from '../src/audio/volume.ts';
import {
  FADE_IN_MS,
  FADE_OUT_MS,
  GAP_MS,
  PLAY_MS,
  PreviewPlayer,
  SETTLE_MS,
  levelAt,
  phaseAt,
} from '../src/shell/detail/preview-audio.ts';
import type { PreviewAudio, PreviewStatus } from '../src/shell/detail/preview-audio.ts';

describe('the curve of a round', () => {
  it('fades in, holds, fades out and rests', () => {
    expect(levelAt(0)).toBe(0);
    expect(levelAt(FADE_IN_MS / 2)).toBeCloseTo(0.5);
    expect(levelAt(FADE_IN_MS)).toBe(1);
    expect(levelAt(PLAY_MS - FADE_OUT_MS - 1)).toBe(1);
    expect(levelAt(PLAY_MS - FADE_OUT_MS / 2)).toBeCloseTo(0.5);
    expect(levelAt(PLAY_MS - 1)).toBeCloseTo(1 / FADE_OUT_MS);
    expect(levelAt(PLAY_MS)).toBe(0);
    expect(levelAt(PLAY_MS + GAP_MS - 1)).toBe(0);
  });

  it('names the phases', () => {
    expect([0, FADE_IN_MS, PLAY_MS - FADE_OUT_MS, PLAY_MS].map(phaseAt)).toEqual([
      'fade-in',
      'playing',
      'fade-out',
      'gap',
    ]);
  });

  it('uses the values the interface was agreed with', () => {
    expect([PLAY_MS, FADE_IN_MS, FADE_OUT_MS, GAP_MS]).toEqual([10_000, 800, 1_500, 700]);
  });
});

/** A stream that records what the player does to it. */
class FakeAudio implements PreviewAudio {
  volume = 1;
  currentTime = 0;
  duration = 120;
  playing = false;
  closed = false;
  plays = 0;
  url: string | null = null;
  private handlers: { ready(): void; failed(): void } | null = null;

  open(url: string, handlers: { ready(): void; failed(): void }): void {
    this.url = url;
    this.handlers = handlers;
  }
  async play(): Promise<void> {
    this.playing = true;
    this.plays += 1;
  }
  pause(): void {
    this.playing = false;
  }
  close(): void {
    this.closed = true;
    this.playing = false;
  }
  ready(): void {
    this.handlers?.ready();
  }
  fail(): void {
    this.handlers?.failed();
  }
}

describe('the preview player', () => {
  const streams: FakeAudio[] = [];
  const statuses: (PreviewStatus | null)[] = [];
  let volume = { master: 100, music: 100, effects: 100, listen: 80 };

  function make(): PreviewPlayer {
    return new PreviewPlayer({
      volume: () => volume,
      onChange: (status) => statuses.push(status),
      createAudio: () => {
        const stream = new FakeAudio();
        streams.push(stream);
        return stream;
      },
      now: () => Date.now(),
    });
  }
  /** Lets `ms` of the player's time go by, the audio taking a moment to start as it does. */
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  /** The selection moves to a song and rests there. */
  const follow = async (player: PreviewPlayer, url: string | null, previewTime: number) => {
    player.follow(url, previewTime);
    await wait(SETTLE_MS);
  };
  const last = () => streams[streams.length - 1]!;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { setInterval, clearInterval, setTimeout, clearTimeout });
    streams.length = 0;
    statuses.length = 0;
    volume = { master: 100, music: 100, effects: 100, listen: 80 };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('plays nothing while it is switched off', async () => {
    const player = make();
    await follow(player, 'ord://song', 30_000);
    expect(streams).toEqual([]);
  });

  it('plays the selected song from its preview time once switched on', async () => {
    const player = make();
    player.setEnabled(true);
    await follow(player, 'ord://song', 30_000);
    expect(last().url).toBe('ord://song');
    last().ready();
    await wait(0);
    expect(last().currentTime).toBe(30);
    expect(last().playing).toBe(true);
  });

  it('starts 40 % into a song with no preview time, and not past its end', async () => {
    const player = make();
    player.setEnabled(true);
    await follow(player, 'ord://a', -1);
    last().ready();
    expect(last().currentTime).toBe(48);
    await follow(player, 'ord://b', 500_000);
    last().ready();
    expect(last().currentTime).toBe(119);
  });

  it('follows the curve with the volume, then rests, then starts again from the preview time', async () => {
    volume = { master: 50, music: 80, effects: 0, listen: 80 };
    const gain = volumeGain(50) * volumeGain(80);
    const player = make();
    player.setEnabled(true);
    await follow(player, 'ord://song', 30_000);
    last().ready();
    await wait(0);
    expect(last().volume).toBe(0);
    await wait(FADE_IN_MS / 2);
    expect(last().volume).toBeCloseTo(gain * 0.5, 1);
    await wait(FADE_IN_MS / 2 + 1000);
    expect(last().volume).toBeCloseTo(gain, 5);
    await wait(PLAY_MS - FADE_OUT_MS - FADE_IN_MS - 1000 + FADE_OUT_MS / 2);
    expect(last().volume).toBeCloseTo(gain * 0.5, 1);
    // The sound ends and the stream rests: paused, silent.
    await wait(FADE_OUT_MS / 2 + 100);
    expect(last().playing).toBe(false);
    expect(last().volume).toBe(0);
    expect(statuses.at(-1)).toEqual({ phase: 'gap', round: 1 });
    // The next round: back at the preview time, fading in again, as the same stream.
    last().currentTime = 41;
    await wait(GAP_MS);
    expect(streams).toHaveLength(1);
    expect(last().plays).toBe(2);
    expect(last().currentTime).toBe(30);
    expect(last().playing).toBe(true);
    expect(statuses.at(-1)).toEqual({ phase: 'fade-in', round: 2 });
    await wait(FADE_IN_MS);
    expect(statuses.at(-1)).toEqual({ phase: 'playing', round: 2 });
    expect(last().volume).toBeCloseTo(gain, 5);
  });

  it('goes on through the rounds until it is stopped', async () => {
    const player = make();
    player.setEnabled(true);
    await follow(player, 'ord://song', 0);
    last().ready();
    await wait(3 * (PLAY_MS + GAP_MS) + 5000);
    expect(statuses.filter((status) => status?.phase === 'fade-in').map((s) => s?.round)).toEqual([
      1, 2, 3, 4,
    ]);
    player.stop();
    expect(last().closed).toBe(true);
    expect(statuses.at(-1)).toBeNull();
    const rounds = statuses.length;
    await wait(PLAY_MS * 2);
    expect(statuses).toHaveLength(rounds);
  });

  it('keeps playing for another difficulty of the same song, and changes with the song', async () => {
    const player = make();
    player.setEnabled(true);
    await follow(player, 'ord://one', 1000);
    last().ready();
    await wait(2000);
    await follow(player, 'ord://one', 9000);
    expect(streams).toHaveLength(1);
    expect(last().currentTime).toBeCloseTo(1, 0);
    const first = last();
    await follow(player, 'ord://two', 5000);
    expect(first.closed).toBe(true);
    expect(streams).toHaveLength(2);
    expect(last().url).toBe('ord://two');
    last().ready();
    await wait(0);
    expect(last().currentTime).toBe(5);
  });

  it('stops when nothing is selected, and when it is switched off', async () => {
    const player = make();
    player.setEnabled(true);
    await follow(player, 'ord://song', 0);
    last().ready();
    await wait(1000);
    player.follow(null, -1);
    expect(last().closed).toBe(true);
    await follow(player, 'ord://song', 0);
    expect(streams).toHaveLength(2);
    player.setEnabled(false);
    expect(last().closed).toBe(true);
    // Switched off, selecting plays nothing.
    await follow(player, 'ord://other', 0);
    expect(streams).toHaveLength(2);
  });

  it('does not try a song again whose stream failed, until another is selected', async () => {
    const player = make();
    player.setEnabled(true);
    await follow(player, 'ord://broken', 0);
    last().fail();
    expect(last().closed).toBe(true);
    await follow(player, 'ord://broken', 0);
    expect(streams).toHaveLength(1);
    await follow(player, 'ord://fine', 0);
    expect(streams).toHaveLength(2);
    await follow(player, 'ord://broken', 0);
    expect(streams).toHaveLength(3);
  });

  it('ignores a stream that became ready after the song was changed', async () => {
    const player = make();
    player.setEnabled(true);
    await follow(player, 'ord://one', 0);
    const stale = last();
    await follow(player, 'ord://two', 0);
    stale.ready();
    await wait(0);
    expect(stale.plays).toBe(0);
  });

  it('tries a song whose stream failed again after being switched off and on', async () => {
    const player = make();
    player.setEnabled(true);
    await follow(player, 'ord://broken', 0);
    last().fail();
    await follow(player, 'ord://broken', 0);
    expect(streams).toHaveLength(1);
    player.setEnabled(false);
    player.setEnabled(true);
    await follow(player, 'ord://broken', 0);
    expect(streams).toHaveLength(2);
  });

  it('opens no stream for the songs the selection passes through', async () => {
    const player = make();
    player.setEnabled(true);
    // A key held down: a new song every 50 ms.
    for (const url of ['ord://a', 'ord://b', 'ord://c', 'ord://d']) {
      player.follow(url, 0);
      await wait(50);
    }
    expect(streams).toHaveLength(0);
    await wait(SETTLE_MS);
    expect(streams.map((stream) => stream.url)).toEqual(['ord://d']);
  });

  it('lets go of the song that played as soon as the selection moves on', async () => {
    const player = make();
    player.setEnabled(true);
    await follow(player, 'ord://one', 0);
    last().ready();
    await wait(1000);
    const playing = last();
    player.follow('ord://two', 0);
    expect(playing.closed).toBe(true);
    expect(streams).toHaveLength(1);
    // Back on the first before the second began: only the first starts.
    await wait(SETTLE_MS - 50);
    player.follow('ord://one', 0);
    await wait(SETTLE_MS * 2);
    expect(streams.map((stream) => stream.url)).toEqual(['ord://one', 'ord://one']);
  });

  it('goes on without a gap for another difficulty of the song that plays', async () => {
    const player = make();
    player.setEnabled(true);
    await follow(player, 'ord://one', 0);
    last().ready();
    await wait(1000);
    const before = last().plays;
    player.follow('ord://one', 5000);
    expect(last().closed).toBe(false);
    await wait(SETTLE_MS * 3);
    expect(streams).toHaveLength(1);
    expect(last().plays).toBe(before);
    expect(last().playing).toBe(true);
  });

  it('follows a volume change within a moment', async () => {
    const player = make();
    player.setEnabled(true);
    await follow(player, 'ord://song', 0);
    last().ready();
    await wait(FADE_IN_MS + 500);
    expect(last().volume).toBeCloseTo(1, 5);
    volume = { master: 20, music: 100, effects: 100, listen: 80 };
    await wait(100);
    expect(last().volume).toBeCloseTo(0.2, 5);
  });
});
