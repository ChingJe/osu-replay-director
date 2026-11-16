import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { replayFrames } from '../src/replay/frames.ts';
import { parseOsr } from '../src/replay/osr.ts';
import type { Replay } from '../src/replay/types.ts';

function read(file: string): Replay {
  return parseOsr(readFileSync(file));
}

/**
 * The frames the engine plays never go back in time, and the replay covers
 * the beatmap. A lazer replay's recorded frames are in order too; a stable
 * replay may keep frames that come back in time (`replayFrames` plays them at
 * the latest time so far).
 */
function expectPlayableFrames(replay: Replay): void {
  expect(replay.frames.length).toBeGreaterThan(1000);
  const played = replayFrames(replay);
  expect(played).toHaveLength(replay.frames.length);
  for (let i = 1; i < played.length; i++) {
    expect(played[i]!.time).toBeGreaterThanOrEqual(played[i - 1]!.time);
  }
  if (replay.client === 'lazer') {
    for (let i = 1; i < replay.frames.length; i++) {
      expect(replay.frames[i]!.time).toBeGreaterThanOrEqual(replay.frames[i - 1]!.time);
    }
  }
  expect(replay.frames.some((frame) => frame.x === 256 && frame.y === -500)).toBe(false);
}

/** A replay of the API sample manifest and the values it should parse to. */
interface SampleEntry {
  readonly expected: Record<string, unknown>;
  /** The first frame's time, after stable's start frames are removed and its time corrected. */
  readonly firstFrameTime: number;
}

function sample(key: 'stableSample' | 'lazerSample'): SampleEntry {
  const manifest = JSON.parse(readFileSync(localPath(LOCAL_FILES.apiSampleManifest), 'utf8')) as {
    replays: Record<string, SampleEntry>;
  };
  const entry = manifest.replays[key];
  if (entry === undefined) throw new Error(`The API sample manifest has no "${key}"`);
  return entry;
}

// The expected values (in the local manifest) are the score's as the osu! API reports it.
describeWithLocalData(
  'parseOsr: replays from the osu! API',
  [LOCAL_FILES.apiSampleManifest, LOCAL_FILES.apiStableOsr, LOCAL_FILES.apiLazerOsr],
  () => {
    it('reads a stable replay', () => {
      const replay = read(localPath(LOCAL_FILES.apiStableOsr));
      const { expected, firstFrameTime } = sample('stableSample');
      expect(replay.client).toBe('stable');
      expect(replay).toMatchObject(expected);
      expect(replay.rngSeed).not.toBeNull();
      // The first real frame comes long before the first object.
      expect(replay.frames[0]!.time).toBe(firstFrameTime);
      expectPlayableFrames(replay);
    });

    it('reads a lazer replay', () => {
      const replay = read(localPath(LOCAL_FILES.apiLazerOsr));
      const { expected, firstFrameTime } = sample('lazerSample');
      expect(replay.client).toBe('lazer');
      expect(replay).toMatchObject(expected);
      expect(replay.lazer).not.toBeNull();
      expect(replay.frames[0]!.time).toBe(firstFrameTime);
      expectPlayableFrames(replay);
    });

    it('reads both samples as played on the same beatmap', () => {
      const stable = read(localPath(LOCAL_FILES.apiStableOsr));
      const lazer = read(localPath(LOCAL_FILES.apiLazerOsr));
      expect(stable.beatmapMd5).toMatch(/^[0-9a-f]{32}$/);
      expect(lazer.beatmapMd5).toBe(stable.beatmapMd5);
    });
  },
);

/** One replay of the set, as its manifest describes it. */
interface ManifestEntry {
  readonly scoreId: number;
  readonly legacyScoreId?: number | null;
  readonly client: 'stable' | 'lazer';
  readonly beatmapMd5: string;
  readonly osrVersion: number;
  readonly osrModsBits: number;
  readonly mods: readonly { readonly acronym: string }[];
  readonly maxCombo: number;
  readonly statistics: Readonly<Record<string, number>>;
  readonly osr: {
    readonly n300: number;
    readonly n100: number;
    readonly n50: number;
    readonly geki: number;
    readonly katu: number;
    readonly miss: number;
    readonly score: number;
    readonly maxCombo: number;
    readonly perfect: number;
  };
  readonly replayFile: string;
}

describeWithLocalData(
  'parseOsr: a replay set from the osu! API',
  [LOCAL_FILES.replaySetManifest],
  () => {
    it('reads every replay as the API describes its score', () => {
      const manifestPath = localPath(LOCAL_FILES.replaySetManifest);
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
        replays: ManifestEntry[];
      };
      expect(manifest.replays.length).toBeGreaterThan(0);
      for (const entry of manifest.replays) {
        const replay = read(path.join(path.dirname(manifestPath), entry.replayFile));
        const { osr } = entry;
        const context = `replay ${entry.replayFile}`;
        expect(replay.client, context).toBe(entry.client);
        expect(replay.version, context).toBe(entry.osrVersion);
        expect(replay.beatmapMd5, context).toBe(entry.beatmapMd5);
        expect(replay.modsBits, context).toBe(entry.osrModsBits);
        expect(replay.counts, context).toEqual({
          n300: osr.n300,
          n100: osr.n100,
          n50: osr.n50,
          geki: osr.geki,
          katu: osr.katu,
          miss: osr.miss,
        });
        expect(replay.score, context).toBe(osr.score);
        expect(replay.maxCombo, context).toBe(entry.maxCombo);
        expect(replay.perfect, context).toBe(osr.perfect !== 0);
        // The API lists a stable score's mods with Classic, as `parseOsr` does.
        expect(replay.mods.map((mod) => mod.acronym).sort(), context).toEqual(
          entry.mods.map((mod) => mod.acronym.toUpperCase()).sort(),
        );
        if (entry.client === 'stable') {
          expect(replay.onlineScoreId, context).toBe(entry.legacyScoreId ?? null);
        } else {
          expect(replay.lazer?.onlineId, context).toBe(entry.scoreId);
          expect(replay.lazer?.statistics, context).toEqual(entry.statistics);
        }
        expect(replay.frames.length, context).toBeGreaterThan(0);
      }
    });
  },
);
