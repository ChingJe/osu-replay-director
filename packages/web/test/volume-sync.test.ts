/** The shared mutes and followers of the volumes. */
import { afterEach, describe, expect, it } from 'vitest';
import {
  currentMutes,
  currentVolume,
  followVolume,
  noteVolume,
  setMuted,
  setStudioOpen,
  setVolumeHost,
} from '../src/audio/volume-sync.ts';
import { DEFAULT_VOLUME } from '../src/audio/volume.ts';

afterEach(() => {
  setVolumeHost(null);
  setMuted('master', false);
  setMuted('listen', false);
  setStudioOpen(false);
});

describe('the volumes', () => {
  it('are the host’s, or the defaults without one', () => {
    expect(currentVolume()).toBe(DEFAULT_VOLUME);
    const volume = { ...DEFAULT_VOLUME, music: 5 };
    setVolumeHost({ volume: () => volume });
    expect(currentVolume()).toBe(volume);
  });

  it('tell a follower of every change until its signal aborts', () => {
    const control = new AbortController();
    let calls = 0;
    followVolume(() => calls++, control.signal);
    noteVolume(DEFAULT_VOLUME, { ...DEFAULT_VOLUME, music: 1 });
    control.abort();
    noteVolume(DEFAULT_VOLUME, { ...DEFAULT_VOLUME, music: 2 });
    expect(calls).toBe(1);
  });
});

describe('the mutes', () => {
  it('end when the muted volume is raised, but not when it is lowered or another one is raised', () => {
    const before = { ...DEFAULT_VOLUME, master: 50, listen: 50 };
    setMuted('master', true);
    setMuted('listen', true);
    noteVolume(before, { ...before, master: 40, music: 90 });
    expect(currentMutes()).toEqual({ master: true, listen: true });
    noteVolume(before, { ...before, master: 51 });
    expect(currentMutes()).toEqual({ master: false, listen: true });
    noteVolume(before, { ...before, listen: 51 });
    expect(currentMutes()).toEqual({ master: false, listen: false });
  });

  it('tell the followers when they change, and only then', () => {
    let calls = 0;
    followVolume(() => calls++);
    setMuted('master', true);
    setMuted('master', true);
    setMuted('master', false);
    expect(calls).toBe(2);
  });
});

describe('the studio', () => {
  it('tells the followers when it opens and closes', () => {
    let calls = 0;
    followVolume(() => calls++);
    setStudioOpen(true);
    setStudioOpen(true);
    setStudioOpen(false);
    expect(calls).toBe(2);
  });
});
