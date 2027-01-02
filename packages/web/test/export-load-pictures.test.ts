/**
 * The pictures an export loads first: the first frame waits for those of the website too (the
 * covers and badges of the cards), one that is no longer kept is left out and told of, and what
 * was loaded is let go of when loading the rest fails, so that a failed export holds no pictures.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportJob, PictureRef } from '@ord/core';
import { sampleExportJob, sampleReplayJob } from '../../../test-support/export-job.ts';
import { sampleOnline, sampleSceneData } from '../../../test-support/scene-data.ts';
import { quietFor } from '../../../test-support/timing.ts';
import { loadExport } from '../src/export/export-load.ts';
import { windowAssetMedia } from '../src/render/media/asset-media.ts';
import type { Picture } from '../src/render/media/asset-media.ts';
import { flagKey } from '../src/render/media/flag-files.ts';
import { pictureKey } from '../src/render/media/pictures.ts';
import type { SceneDataInput } from '../src/scenes/build-scene-data.ts';
import { HORNS_PICTURES, LONG, servePictures, withHorns } from './character-pictures.ts';
import { timed } from './website-play.ts';

/** What the scene data was made from. */
const made = vi.hoisted(() => ({ pictures: null as SceneDataInput['pictures'] | null }));

vi.mock('../src/export/export-play.ts', () => ({
  loadExportPlay: async () => ({
    replayInfo: null,
    events: [],
    extent: { clockRate: 1.2 },
    play: {
      data: { parsed: {}, beatmap: {} },
      rules: { mods: [], client: 'stable' },
      replay: null,
      startTime: 0,
    },
  }),
  exportPlayFacts: () => ({}),
}));
vi.mock('../src/export/scene-play.ts', () => ({ playSceneInput: () => ({}) }));
vi.mock('../src/playback/widget-load.ts', () => ({
  loadWidgetSources: async () => ({ avatars: [] }),
}));
vi.mock('../src/scenes/build-scene-data.ts', () => ({
  sceneDataFor: (input: SceneDataInput) => {
    made.pictures = input.pictures;
    return () => sampleSceneData({ online: true, failed: false });
  },
}));

const COVER: PictureRef = {
  url: 'https://assets.ppy.sh/user-profile-covers/1/cover.jpeg',
  sha256: 'c'.repeat(64),
};
const BADGE: PictureRef = {
  url: 'https://assets.ppy.sh/profile-badges/badge.png',
  sha256: 'd'.repeat(64),
};

/** An Auto job whose cards show the website's pictures `pictures`. */
function jobWith(pictures: PictureRef[]): ExportJob {
  const job = sampleExportJob();
  job.online = { ...job.online, pictures };
  return job;
}

/** Stands in for the pictures of the window's media: each is loaded when `loading` says, ready unless it is in `gone`. */
function fakePictures(gone: readonly string[] = [], loading: Promise<void> = Promise.resolve()) {
  const held = new Map<string, number>();
  const media = windowAssetMedia();
  vi.spyOn(media, 'use').mockImplementation((key) => {
    held.set(key, (held.get(key) ?? 0) + 1);
    return {
      key,
      loaded: loading,
      status: gone.some((sha256) => pictureKey(sha256) === key) ? 'failed' : 'ready',
    } as unknown as Picture;
  });
  vi.spyOn(media, 'release').mockImplementation(({ key }) => {
    held.set(key, held.get(key)! - 1);
  });
  return held;
}

afterEach(() => {
  made.pictures = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the pictures of an export', () => {
  it('are let go of when the profile pictures fail to load', async () => {
    const media = windowAssetMedia();
    const releaseAssets = vi.fn();
    vi.spyOn(media, 'load').mockResolvedValue(releaseAssets);
    vi.spyOn(media, 'loadWebsite').mockRejectedValue(new Error('the pictures broke'));
    await expect(loadExport(sampleReplayJob())).rejects.toThrow('the pictures broke');
    expect(releaseAssets).toHaveBeenCalledOnce();
  });

  it('are waited for, the covers and badges of the cards too, and held until the export ends', async () => {
    vi.stubGlobal('window', {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let arrive = (): void => {};
    const held = fakePictures(
      [],
      new Promise((resolve) => {
        arrive = resolve;
      }),
    );
    let loaded = false;
    const loading = loadExport(jobWith([COVER, BADGE])).then((result) => {
      loaded = true;
      return result;
    });
    await quietFor(50);
    expect(loaded).toBe(false);
    arrive();
    const result = await loading;
    expect(made.pictures).toEqual([COVER, BADGE]);
    expect(result.warnings).toEqual([]);
    const keys = [COVER, BADGE].map(({ sha256 }) => pictureKey(sha256));
    expect(keys.map((key) => held.get(key))).toEqual([1, 1]);
    result.releasePictures();
    expect(keys.map((key) => held.get(key))).toEqual([0, 0]);
  });

  it('wait for the flag of the player’s country before any frame', async () => {
    vi.stubGlobal('window', {});
    let arrive = (): void => {};
    const loading = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    const media = windowAssetMedia();
    const used: string[] = [];
    const released: string[] = [];
    vi.spyOn(media, 'use').mockImplementation((key) => {
      used.push(key);
      const flag = { key, loaded: loading, status: 'loading', textureAt: () => null };
      return flag as unknown as Picture;
    });
    vi.spyOn(media, 'release').mockImplementation(({ key }) => void released.push(key));
    const job = sampleExportJob();
    job.online = { ...job.online, player: { ...sampleOnline().player!, countryCode: 'FI' } };
    let loaded = false;
    const load = loadExport(job).then((result) => {
      loaded = true;
      return result;
    });
    await quietFor(50);
    expect(used).toEqual([flagKey('FI')]);
    expect(loaded).toBe(false);
    arrive();
    (await load).releasePictures();
    expect(released).toEqual([flagKey('FI')]);
  });

  it('are left out of the cards when they are no longer kept, and the export tells of it', async () => {
    vi.stubGlobal('window', {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const held = fakePictures([COVER.sha256]);
    const one = await loadExport(jobWith([COVER, BADGE]));
    expect(made.pictures).toEqual([BADGE]);
    expect(one.warnings).toEqual([
      'A cover or badge was no longer kept (the osu! API cache was cleared): the cards are drawn without it.',
    ]);
    expect(held.get(pictureKey(COVER.sha256))).toBe(0);
    fakePictures([COVER.sha256, BADGE.sha256]);
    const both = await loadExport(jobWith([COVER, BADGE]));
    expect(made.pictures).toEqual([]);
    expect(both.warnings).toEqual([
      '2 covers and badges were no longer kept (the osu! API cache was cleared): the cards are drawn without them.',
    ]);
  });
});

describe('the pictures of a built-in style that an export draws', () => {
  const hornsJob = (): ExportJob => {
    const job = sampleExportJob();
    return { ...job, timeline: withHorns(job.timeline, 30_000) };
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    vi.stubGlobal('window', {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('are waited for, and held until the export ends', async () => {
    let arrive = (): void => {};
    const served = servePictures({ arrived: new Promise((resolve) => (arrive = resolve)) });
    let loaded = false;
    const loading = loadExport(hornsJob()).finally(() => (loaded = true));
    await vi.advanceTimersByTimeAsync(LONG);
    expect(served.asked[0]).toMatch(/^ord:\/\/builtin\/styles\/character\.horns\/images\//);
    expect(loaded).toBe(false);
    arrive();
    const { value } = await timed(loading);
    expect(value.warnings).toEqual([]);
    await vi.advanceTimersByTimeAsync(LONG);
    expect(served.open()).toBe(HORNS_PICTURES);
    value.releasePictures();
    await vi.advanceTimersByTimeAsync(LONG);
    expect(served.open()).toBe(0);
  });

  it('fail the export when they are not there', async () => {
    servePictures({ status: 404 });
    await expect(timed(loadExport(hornsJob()))).rejects.toThrow(
      /^The files of a style are no longer kept \(builtin:character\.horns: .+\)\. Install the application again\.$/,
    );
    await vi.advanceTimersByTimeAsync(LONG);
  });
});
