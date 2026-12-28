/**
 * The playback is loaded only after its project is ready: until the project has started, the
 * loader asks nothing of the look it is to load (the options the project wants, the renderer's
 * settings) and mounts nothing, so the look a project shows before it starts never reaches the
 * player. The playback is set up with the look of the started project.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayFacts } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { loadPlayback } from '../src/play/playback-loader.ts';
import type { PlaybackSetupOptions } from '../src/playback/playback-setup.ts';
import type { PlayContext, PlaybackOptions } from '../src/play/playback-types.ts';
import { nextTurn } from '../../../test-support/timing.ts';
import { FACTS } from './project-fixtures.ts';

/** What the loader did, in order. */
const steps = vi.hoisted(() => [] as string[]);

// What the loader makes besides the project, which needs a browser: stood in for.
const showToast = vi.hoisted(() => vi.fn(() => ({ dismiss: () => {} })));
vi.mock('../src/ui/toast.ts', () => ({ showToast }));
const setUp = vi.hoisted(() => vi.fn());
vi.mock('../src/playback/playback-setup.ts', () => ({ setUpPlayback: setUp }));
vi.mock('../src/playback/auto-generator.ts', () => ({
  AutoGenerator: class {
    dispose(): void {}
  },
}));
vi.mock('../src/play/auto-options.ts', () => ({ AutoOptions: class {} }));
vi.mock('../src/play/mount-studio.ts', () => ({
  mountStudio: () => {
    steps.push('mount the studio');
    return {};
  },
}));
vi.mock('../src/play/player-sounds.ts', () => ({
  PlayerSounds: class {
    follow(): Promise<void> {
      return Promise.resolve();
    }
  },
}));
const loadOthers = vi.hoisted(() => vi.fn());
vi.mock('../src/play/other-plays.ts', () => ({ loadOtherPlays: loadOthers }));
vi.mock('../src/play/player-panel.ts', () => ({ PlayerPanel: class {} }));
vi.mock('../src/play/timeline-data.ts', () => ({ breakSpans: () => [], objectDensity: () => [] }));
vi.mock('../src/settings/settings-screen.ts', () => ({ openSettings: () => {} }));
const PLAY_FACTS: PlayFacts = FACTS;
vi.mock('../src/export/play-facts.ts', () => ({ playFactsOf: () => PLAY_FACTS }));
vi.mock('../src/ipc.ts', () => ({
  call: (channel: string) =>
    channel === 'library.listSkins'
      ? Promise.resolve([{ id: 'listed-skin' }, { id: 'started' }])
      : Promise.reject(new Error(`unexpected call: ${channel}`)),
  onEvent: () => () => {},
}));

/** The options of an Auto play whose project names the skin `skinId`. */
const optionsWith = (skinId: string): PlaybackOptions =>
  ({
    target: { setId: 's', filename: 'f.osu', skinId },
    replay: null,
    auto: DEFAULT_PREFS.auto,
    playback: DEFAULT_PREFS.playback,
    output: { context: {} },
    master: {},
    layoutPresets: {},
    onVolumeChange: () => {},
    onStudioLayoutChange: () => {},
  }) as unknown as PlaybackOptions;

/** What of the first play was let go of. */
const released: string[] = [];

beforeEach(() => {
  steps.length = 0;
  released.length = 0;
  showToast.mockClear();
  loadOthers.mockReset();
  loadOthers.mockResolvedValue([]);
  setUp.mockReset();
  setUp.mockImplementation((options: { target: { skinId: string } }) => {
    steps.push(`set up with ${options.target.skinId}`);
    return Promise.resolve({
      data: { beatmap: {}, parsed: { metadata: {} } },
      replay: null,
      playedAt: 1,
      rules: { mods: [] },
      notices: [],
      bank: { dispose: () => released.push('sounds') },
      hitSounds: {},
      routeHitSounds: () => {},
      range: { start: 0, end: 1000 },
      audioMissing: false,
      songLength: 60_000,
      session: { events: [], stop: () => released.push('session') },
      parts: () => ({ frames: [] }),
      renderer: { destroy: () => released.push('renderer') },
    });
  });
});

/**
 * A playback's context whose project starts when `start` is called: until then it shows the look
 * of the layout preset read before the start, and from then the started project's.
 */
function contextOfProjectNotStarted(
  origin = 'kept',
  notes: string[] = [],
): { ctx: PlayContext; start: () => void } {
  let started = false;
  let start!: () => void;
  const ready = new Promise<void>((resolve) => {
    start = () => {
      started = true;
      steps.push('project ready');
      resolve();
    };
  });
  const project = {
    ready: () => ready,
    step: null,
    disposed: false,
    state: null,
    file: {},
    play: { kind: 'auto', md5: 'b'.repeat(32) },
    frameMs: () => 1000 / 60,
    attach: () => {
      steps.push('attach the time line');
      return { origin, instead: null, notes, state: {}, videoMap: new Map() };
    },
  };
  const ctx = {
    options: optionsWith('listed-skin'),
    project,
    controller: { speed: 1, current: undefined },
    chrome: { screen: {}, view: {}, stage: {}, top: {}, exportButton: {}, controlsAnchor: {} },
    music: {},
    startSeed: {},
    skins: { look: () => Promise.resolve() },
    look: DEFAULT_PREFS.playback,
    volume: DEFAULT_PREFS.volume,
    disposed: false,
    get rendererSettings() {
      steps.push('read the renderer settings');
      return {};
    },
    wanted: () => {
      steps.push('ask for the wanted look');
      return optionsWith(started ? 'started' : 'listed-skin');
    },
  } as unknown as PlayContext;
  return { ctx, start: () => start() };
}

/** Lets every pending promise and timer of the load run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await nextTurn();
}

describe('loading the playback of a project that has not started', () => {
  it('asks for no look and mounts nothing until the project is ready, then loads the started look', async () => {
    const { ctx, start } = contextOfProjectNotStarted();
    const loading = loadPlayback(ctx, false);
    await settle();
    // Before the start: nothing of the look is read, nothing is set up and nothing is mounted.
    expect(steps).toEqual([]);
    expect(setUp).not.toHaveBeenCalled();

    start();
    const { look } = await loading;
    // The project is ready first, and only then is the look asked for and the playback set up.
    expect(steps.slice(0, 4)).toEqual([
      'project ready',
      'ask for the wanted look',
      'read the renderer settings',
      'set up with started',
    ]);
    expect(steps).toContain('mount the studio');
    // The look from before the start never reached the player.
    expect(steps).not.toContain('set up with listed-skin');
    expect(look.skinId).toBe('started');
  });

  it('shows what was changed of the time line in the page, long enough to be read', async () => {
    const { ctx, start } = contextOfProjectNotStarted('fitted', ['One note', 'another']);
    start();
    await loadPlayback(ctx, false);
    const long = { inPage: true, durationMs: 8000 };
    expect(showToast.mock.calls).toEqual([
      ['The timeline had parts outside this play; they were cut to fit it.', 'warning', long],
      ['One note · another', 'warning', long],
    ]);
  });
});

describe('what the set-up tells of a very long song', () => {
  it('is shown at the bottom of the page for as long as a long text, and names the studio when that opens', async () => {
    for (const opensStudio of [false, true]) {
      const { ctx, start } = contextOfProjectNotStarted();
      start();
      await loadPlayback(ctx, opensStudio);
      const options = setUp.mock.lastCall![0] as PlaybackSetupOptions;
      expect(options.opensStudio).toBe(opensStudio);
      showToast.mockClear();
      options.songNotice!('It is long.');
      expect(showToast.mock.calls).toEqual([
        ['It is long.', 'warning', { inPage: true, durationMs: 8000 }],
      ]);
    }
  });
});

describe('the first play, set up before the others are loaded', () => {
  it.each<[string, (ctx: { disposed: boolean }) => Promise<unknown[]>, string]>([
    ['another cannot be loaded', () => Promise.reject(new Error('No such replay.')), 'No such'],
    [
      'the playback is left while another loads',
      async (ctx) => {
        ctx.disposed = true;
        return [];
      },
      'The playback was replaced while it loaded.',
    ],
  ])('is let go of when %s', async (_name, loadsOthers, message) => {
    const { ctx, start } = contextOfProjectNotStarted();
    start();
    loadOthers.mockImplementation(() => loadsOthers(ctx));
    await expect(loadPlayback(ctx, false)).rejects.toThrow(message);
    expect(released.sort()).toEqual(['renderer', 'session', 'sounds']);
    expect(steps).not.toContain('attach the time line');
  });

  it('is kept once they are', async () => {
    const { ctx, start } = contextOfProjectNotStarted();
    start();
    await loadPlayback(ctx, false);
    expect(released).toEqual([]);
  });
});
