/** Loading an export of two plays: each with its own data, and messages that say whose they are. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playfieldClipsOf, playOf } from '@ord/core/edit';
import type { ExportJob, PictureRef } from '@ord/core';
import { sampleReplayJob } from '../../../test-support/export-job.ts';
import { sampleOnline, sampleSceneData } from '../../../test-support/scene-data.ts';
import { sampleTwoPlayJob } from '../../../test-support/two-play-job.ts';
import { exportAudio } from '../src/export/export-audio.ts';
import { loadExport } from '../src/export/export-load.ts';
import type { PlaySpec } from '../src/export/export-play.ts';
import { PlayLoadError, SkinLoadError } from '../src/playback/load.ts';
import { windowAssetMedia } from '../src/render/media/asset-media.ts';
import type { Picture } from '../src/render/media/asset-media.ts';
import { pictureKey } from '../src/render/media/pictures.ts';

const PLAYERS = new Map([
  ['stable:abc123', 'Fake One'],
  [`stable:${'b'.repeat(32)}`, 'Fake Two'],
]);
const SECOND = `stable:${'b'.repeat(32)}`;

const fakes = vi.hoisted(() => ({
  loads: [] as { spec: PlaySpec; beside: unknown; made: unknown }[],
  /** What loading the replay of this id throws. */
  failing: new Map<string, Error>(),
  rates: new Map<string, number>(),
  widgets: [] as Record<string, unknown>[],
  boards: [] as { boards: unknown; local: unknown }[],
}));

vi.mock('../src/export/export-play.ts', () => ({
  loadExportPlay: async (spec: PlaySpec, beside: unknown) => {
    const { replayId } = spec.source as { replayId: string };
    const error = fakes.failing.get(replayId);
    if (error !== undefined) throw error;
    const made = {
      replayInfo: { playerName: PLAYERS.get(replayId) },
      events: [],
      extent: { clockRate: fakes.rates.get(replayId) ?? 1.5 },
      play: {
        data: { parsed: {}, beatmap: {}, audioUrl: null },
        rules: { mods: [], client: 'stable' },
        replay: { timestamp: 1 },
        startTime: 0,
      },
    };
    fakes.loads.push({ spec, beside, made });
    return made;
  },
  exportPlayFacts: (play: unknown) => ({ of: play }),
}));
vi.mock('../src/export/scene-play.ts', () => ({ playSceneInput: () => ({}) }));
vi.mock('../src/playback/widget-load.ts', () => ({
  loadWidgetSources: async (input: Record<string, unknown>) => {
    fakes.widgets.push(input);
    return { avatars: [], of: input.playerName, skinNames: new Map() };
  },
}));
vi.mock('../src/playback/board-pool.ts', () => ({
  BoardPool: class {
    seed(boards: unknown, local: unknown): void {
      fakes.boards.push({ boards, local });
    }
  },
}));
vi.mock('../src/scenes/build-scene-data.ts', () => ({
  sceneDataFor: () => () => sampleSceneData({ online: true, failed: false }),
}));
vi.mock('../src/export/audio/audio-plan.ts', () => ({
  playSounds: () => ({
    ensureSkins: async (
      ids: string[],
      _load: unknown,
      onProblem: (skinId: string, error: unknown) => void,
    ) => {
      for (const id of ids) if (id === 'imported:lost') onProblem(id, new Error('gone'));
    },
  }),
}));

const picture = (letter: string): PictureRef => ({
  url: `https://assets.ppy.sh/profile-badges/${letter}.png`,
  sha256: letter.repeat(64),
});

let held: Map<string, number>;

beforeEach(() => {
  for (const list of [fakes.loads, fakes.widgets, fakes.boards]) list.length = 0;
  fakes.failing.clear();
  fakes.rates.clear();
  held = new Map();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('window', {
    ord: {
      invoke: async (channel: string) => ({
        ok: true,
        value:
          channel === 'library.listReplays'
            ? [...PLAYERS].map(([id, playerName]) => ({ id, playerName }))
            : [],
      }),
    },
  });
  const media = windowAssetMedia();
  vi.spyOn(media, 'use').mockImplementation((key) => {
    held.set(key, (held.get(key) ?? 0) + 1);
    const status = key === pictureKey('f'.repeat(64)) ? 'failed' : 'ready';
    return { key, loaded: Promise.resolve(), status, textureAt: () => null } as unknown as Picture;
  });
  vi.spyOn(media, 'release').mockImplementation(({ key }) => {
    held.set(key, held.get(key)! - 1);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function jobOf(change: (job: ExportJob, second: ExportJob) => void = () => {}): ExportJob {
  const job = structuredClone(sampleTwoPlayJob());
  // The timeline of the sample is at the speed of its play.
  for (const id of PLAYERS.keys()) fakes.rates.set(id, job.timeline.clockRate);
  change(job, job.others![0] as unknown as ExportJob);
  return job;
}

const messageOf = async (job: ExportJob): Promise<string> =>
  loadExport(job).then(
    () => 'loaded',
    (error: unknown) => (error as Error).message,
  );

describe('an export of two plays', () => {
  it('loads each play from its own replay, look, website data and boards', async () => {
    const online = { ...sampleOnline(), avatars: [], pictures: [] };
    const local = { rows: [] };
    const job = jobOf((job, second) => {
      second.online = online;
      second.local = local as unknown as NonNullable<ExportJob['local']>;
      for (const clip of playfieldClipsOf(job.timeline)) {
        if (playOf(clip) === 2) clip.look.skinId = 'imported:two';
      }
    });
    const loaded = await loadExport(job);
    const [first, second] = fakes.loads;
    expect(first!.spec.source).toEqual(job.source);
    expect(second!.spec.source).toEqual(job.others![0]!.source);
    expect(second!.spec.look.skinId).toBe('imported:two');
    expect(first!.spec.look.skinId).not.toBe('imported:two');
    // The second is loaded beside the first: what they share is not loaded again.
    expect(first!.beside).toBeUndefined();
    expect(second!.beside).toBe(first!.made);
    expect(fakes.widgets.map(({ playerName }) => playerName)).toEqual(['Fake One', 'Fake Two']);
    expect(fakes.widgets.map((input) => input.online)).toEqual([job.online, online]);
    expect(fakes.boards).toEqual([
      { boards: job.online.boards, local: job.local ?? null },
      { boards: online.boards, local },
    ]);
    expect(loaded.plays.of(2)).toMatchObject({
      play: second!.made,
      facts: { of: second!.made },
      widgets: { of: 'Fake Two' },
    });
    expect(loaded.plays.first.play).toBe(first!.made);
  });

  it('holds the pictures of both, and tells whose are lost', async () => {
    const lost = picture('f');
    const job = jobOf((job, second) => {
      job.online = { ...job.online, pictures: [picture('1'), lost] };
      second.online = { ...second.online, pictures: [picture('2'), lost] };
    });
    const loaded = await loadExport(job);
    const cleared =
      'A cover or badge was no longer kept (the osu! API cache was cleared): the cards are drawn without it.';
    expect(loaded.warnings).toEqual([
      `First play (Fake One): ${cleared}`,
      `Second play (Fake Two): ${cleared}`,
    ]);
    const keys = ['1', '2'].map((letter) => pictureKey(letter.repeat(64)));
    expect(keys.map((key) => held.get(key))).toEqual([1, 1]);
    expect((fakes.widgets[1]!.online as ExportJob['online']).pictures).toEqual([picture('2')]);
    loaded.releasePictures();
    expect([...held.values()].every((count) => count === 0)).toBe(true);
  });

  it('tells whose leaderboard is missing', async () => {
    const job = jobOf((_, second) => {
      const online = sampleOnline();
      const boards = online.boards.map((board) => ({ ...board, scores: null, incomplete: true }));
      second.online = { ...online, avatars: [], pictures: [], boards } as typeof online;
    });
    const { warnings } = await loadExport(job);
    expect(warnings).toEqual([
      'Second play (Fake Two): The leaderboard is missing: its requests to the osu! website failed.',
    ]);
  });

  it('says whose replay, skin or speed stops it', async () => {
    const damaged = 'This replay file is damaged and cannot be read.';
    const job = jobOf();
    fakes.failing.set(SECOND, new PlayLoadError(damaged));
    expect(await messageOf(job)).toBe(`Second play (Fake Two): ${damaged}`);
    expect([...held.values()].every((count) => count === 0)).toBe(true);
    fakes.failing.set(SECOND, new SkinLoadError('gone'));
    expect(await messageOf(job)).toMatch(
      /^Second play \(Fake Two\): A skin of this video could not/,
    );
    fakes.failing.clear();
    fakes.failing.set('stable:abc123', new PlayLoadError(damaged));
    expect(await messageOf(job)).toBe(`First play (Fake One): ${damaged}`);
    fakes.failing.clear();
    fakes.rates.set(SECOND, 1);
    expect(await messageOf(job)).toMatch(/^Second play \(Fake Two\): The time line of this export/);
  });

  it('says whose sound cannot be loaded', async () => {
    const job = jobOf((job) => {
      for (const track of job.timeline.audio) {
        for (const clip of track.clips) {
          if (clip.kind === 'gameplayAudio') {
            clip.skinId = playOf(clip) === 2 ? 'imported:lost' : 'builtin:clean';
          }
        }
      }
    });
    const loaded = await loadExport(job);
    await expect(exportAudio(loaded, async () => {})).rejects.toThrow(
      /^Second play \(Fake Two\): A skin of this video could not be loaded/,
    );
  });
});

it('says of one play what it always said', async () => {
  const job = structuredClone(sampleReplayJob());
  fakes.failing.set('stable:abc123', new PlayLoadError('The replay file could not be read.'));
  expect(await messageOf(job)).toBe('The replay file could not be read.');
  fakes.failing.clear();
  fakes.rates.set('stable:abc123', job.timeline.clockRate);
  expect(await messageOf(job)).toBe('loaded');
  expect(fakes.loads).toHaveLength(1);
  expect(fakes.boards).toHaveLength(1);
});
