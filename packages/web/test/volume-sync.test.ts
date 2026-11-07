/** The shared volumes: one change shows everywhere, and a raised volume ends its mute. */
import { afterEach, describe, expect, it } from 'vitest';
import {
  currentMutes,
  currentVolume,
  followVolume,
  setMuted,
  setStudioOpen,
  setVolume,
  setVolumeHost,
} from '../src/audio/volume-sync.ts';
import { DEFAULT_VOLUME } from '../src/audio/volume.ts';
import type { VolumeSettings } from '../src/audio/volume.ts';

/** Installs a host that keeps the volumes in a variable; returns a reader of them. */
function install(start: VolumeSettings = DEFAULT_VOLUME): () => VolumeSettings {
  let volume = start;
  setVolumeHost({
    volume: () => volume,
    apply: (next) => {
      volume = next;
    },
  });
  return () => volume;
}

afterEach(() => {
  setVolumeHost(null);
  setMuted('master', false);
  setMuted('listen', false);
  setStudioOpen(false);
});

describe('setVolume', () => {
  it('keeps one volume, rounded and within 0-100, and tells the followers after the host has it', () => {
    const read = install();
    const seen: number[] = [];
    followVolume(() => seen.push(read().music));
    setVolume('music', 61.4);
    setVolume('music', 250);
    setVolume('music', -4);
    expect(seen).toEqual([61, 100, 0]);
    expect(read()).toEqual({ ...DEFAULT_VOLUME, music: 0 });
    expect(currentVolume()).toBe(read());
  });

  it('ignores a value that is not a number', () => {
    const read = install();
    setVolume('master', Number.NaN);
    expect(read()).toEqual(DEFAULT_VOLUME);
  });

  it('stops telling a follower whose signal aborted', () => {
    install();
    const control = new AbortController();
    let calls = 0;
    followVolume(() => calls++, control.signal);
    setVolume('master', 10);
    control.abort();
    setVolume('master', 11);
    expect(calls).toBe(1);
  });
});

describe('the mutes', () => {
  it('end when the muted volume is raised, but not when it is lowered or another one is raised', () => {
    install({ ...DEFAULT_VOLUME, master: 50, listen: 50 });
    setMuted('master', true);
    setMuted('listen', true);
    setVolume('master', 40);
    setVolume('music', 90);
    expect(currentMutes()).toEqual({ master: true, listen: true });
    setVolume('master', 41);
    expect(currentMutes()).toEqual({ master: false, listen: true });
    setVolume('listen', 51);
    expect(currentMutes()).toEqual({ master: false, listen: false });
  });

  it('tell the followers when they change, and only then', () => {
    install();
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
