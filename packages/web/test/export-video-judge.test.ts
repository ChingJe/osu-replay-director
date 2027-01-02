/**
 * What the player's export button makes a job of and says of it, and that an export the user does
 * not want without a skin leaves nothing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { youtubeFilesOf } from '../src/thumbnail/youtube-files.ts';
import { withSecondPlay } from './clip-independence-world.ts';
import { newTimeline } from './project-fixtures.ts';

const calls = vi.hoisted(() => ({
  previewJobOnline: vi.fn(),
  openProjectExport: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('../src/export/play-online.ts', () => ({ previewJobOnline: calls.previewJobOnline }));
vi.mock('../src/export-ui/export-host.ts', () => ({ openProjectExport: calls.openProjectExport }));
vi.mock('../src/export/export-source.ts', () => ({ exportSourceOf: () => Promise.resolve({}) }));
vi.mock('../src/thumbnail/youtube-files.ts', () => ({ youtubeFilesOf: vi.fn() }));
vi.mock('../src/ui/toast.ts', () => ({ showToast: calls.toast }));
vi.mock('../src/prefs/prefs-store.ts', () => ({ loadPrefs: () => ({}) }));

const { ExportOnLoad, exportVideoOf } = await import('../src/play/export-video.ts');
type Ctx = Parameters<typeof exportVideoOf>[0];

const FEED = {};
const PRESS = {};
const LATER = { pressed: () => PRESS, ask: vi.fn() };
const TOLD = { online: { boards: [] }, local: null, drawsPlace: () => false, lacks: [] };

function contextOf(timeline = newTimeline(), others: readonly object[] = []) {
  const studio = {
    exportProblem: () => null,
    cardPlaces: () => undefined,
    showMixer: () => {},
  };
  return {
    options: { onPrefsChange: () => {}, replay: { playerName: 'Ann' } },
    project: { state: { committed: { timeline, auto: {} } } },
    controller: { pause: () => {}, current: { session: { widgetFeed: FEED } } },
    loaded: { studio, playedAt: 1, others },
    disposed: false,
    volume: {},
    skins: { hold: () => () => {}, beforeExport: () => Promise.resolve(new Set()) },
  } as unknown as Ctx;
}

beforeEach(() => {
  vi.stubGlobal('window', { ord: {} });
  calls.previewJobOnline.mockReset().mockResolvedValue(TOLD);
  calls.openProjectExport.mockReset().mockResolvedValue(undefined);
  calls.toast.mockReset();
  LATER.ask.mockReset();
});

describe('the export of the playback on screen', () => {
  it('makes the job of what the website told of the playback, for the project as it was when asked', async () => {
    const timeline = newTimeline();
    const ctx = contextOf(timeline);
    const pressed = ctx.project.state!.committed;
    calls.previewJobOnline.mockImplementation(async () => {
      Object.assign(ctx.project.state!, { committed: { timeline: newTimeline(), auto: {} } });
      return TOLD;
    });
    await exportVideoOf(ctx, LATER)();
    const [feed, wait] = calls.previewJobOnline.mock.calls[0]!;
    expect(feed).toBe(FEED);
    expect((wait as { timeline: EditTimeline }).timeline).toBe(timeline);
    const { online, local, drawsPlace } = TOLD;
    const job = calls.openProjectExport.mock.calls[0]![0];
    expect(job).toMatchObject({ online, local });
    expect(job.project).toBe(pressed);
    expect(job.drawsPlace).toBe(drawsPlace);
    expect(calls.toast).not.toHaveBeenCalled();
  });

  it('has its thumbnail and texts made of the project as it was when asked', async () => {
    const ctx = contextOf();
    const saveThumbnail = vi.fn();
    Object.assign(ctx.skins, { saveThumbnail });
    const project = (name: string) =>
      ({ timeline: newTimeline(), auto: {}, thumbnail: { name }, youtube: { name } }) as never;
    const state = ctx.project.state as unknown as { committed: object };
    state.committed = project('Asked');
    calls.previewJobOnline.mockImplementation(async () => {
      state.committed = project('Edited');
      return TOLD;
    });
    await exportVideoOf(ctx, LATER)();
    const source = vi.mocked(youtubeFilesOf).mock.calls.at(-1)![0];
    expect([source.design(), source.templates()]).toEqual([{ name: 'Asked' }, { name: 'Asked' }]);
    const draw = vi.fn();
    await source.save(draw);
    expect(saveThumbnail).toHaveBeenCalledWith(draw, { name: 'Asked' });
  });

  it('has a skin that is gone replaced in the project before that', async () => {
    const ctx = contextOf();
    const replaced = { timeline: newTimeline(), auto: {} };
    const beforeExport = async () => {
      Object.assign(ctx.project.state!, { committed: replaced });
      return new Set<string>();
    };
    Object.assign(ctx.skins, { beforeExport });
    await exportVideoOf(ctx, LATER)();
    expect(calls.previewJobOnline.mock.calls[0]![1].timeline).toBe(replaced.timeline);
    expect(calls.openProjectExport.mock.calls[0]![0].project).toBe(replaced);
  });

  it('says what the job lacks, in one message, before the dialog opens', async () => {
    calls.previewJobOnline.mockResolvedValue({
      ...TOLD,
      lacks: ['One is missing.', 'So is another.'],
    });
    calls.openProjectExport.mockImplementation(async () => {
      expect(calls.toast).toHaveBeenCalledOnce();
    });
    await exportVideoOf(contextOf(), LATER)();
    expect(calls.openProjectExport).toHaveBeenCalledOnce();
    expect(calls.toast).toHaveBeenCalledWith(
      'One is missing. So is another.',
      'warning',
      expect.objectContaining({ inPage: true }),
    );
  });

  describe('of two plays', () => {
    const SECOND = { play: 2, player: 'Bo', source: { replayId: 'second' } };
    const theirFeed = {};
    const both = () => {
      const timeline = withSecondPlay(newTimeline());
      const [board] = elementClipsOf(timeline);
      board!.play = 2;
      const context = contextOf(timeline, [{ ...SECOND, session: { widgetFeed: theirFeed } }]);
      return { context, clip: board!.id };
    };

    it('asks for each play what its own clips draw, and says whose is missing', async () => {
      const { context, clip } = both();
      calls.previewJobOnline.mockImplementation(async (feed: object, { waiting }) => {
        (waiting as () => void)();
        const lacks = ['The leaderboard is missing.'];
        return feed === theirFeed
          ? { ...TOLD, online: { of: 'Bo' }, unsetScoresFrom: 'local', lacks }
          : { ...TOLD, lacks };
      });
      await exportVideoOf(context, LATER)();
      const asked = calls.previewJobOnline.mock.calls.map(([feed, { timeline }]) => [
        feed === theirFeed,
        elementClipsOf(timeline as EditTimeline).some(({ id }) => id === clip),
      ]);
      expect(asked).toEqual([
        [false, false],
        [true, true],
      ]);
      const job = calls.openProjectExport.mock.calls[0]![0];
      expect(job.online).toBe(TOLD.online);
      expect(job.others).toEqual([
        {
          play: 2,
          source: SECOND.source,
          online: { of: 'Bo' },
          local: null,
          unsetScoresFrom: 'local',
        },
      ]);
      expect(calls.toast.mock.calls.map(([text]) => text)).toEqual([
        'Preparing online data…',
        'First play (Ann): The leaderboard is missing. Second play (Bo): The leaderboard is missing.',
      ]);
    });

    it.each(['loading', 'closed'] as const)('makes none while the second is %s', async (state) => {
      calls.previewJobOnline.mockImplementation(async (feed: object) =>
        feed === theirFeed ? state : TOLD,
      );
      await exportVideoOf(both().context, LATER)();
      expect(calls.openProjectExport).not.toHaveBeenCalled();
      const said = 'The values of this play are still being worked out: export again in a moment.';
      expect(calls.toast.mock.calls.map(([text]) => text)).toEqual(
        state === 'loading' ? [said] : [],
      );
    });
  });

  it('says that the values of the play are not ready when the wait gives up, and leaves the button usable', async () => {
    calls.previewJobOnline.mockResolvedValueOnce('loading');
    const ctx = contextOf();
    const exportVideo = exportVideoOf(ctx, LATER);
    await exportVideo();
    expect(calls.openProjectExport).not.toHaveBeenCalled();
    expect(calls.toast).toHaveBeenCalledWith(
      'The values of this play are still being worked out: export again in a moment.',
      'warning',
    );
    // Asked again: the first one is over.
    await exportVideo();
    expect(calls.previewJobOnline).toHaveBeenCalledTimes(2);
  });

  it('makes no job of another version opened meanwhile', async () => {
    const ctx = contextOf();
    const state = ctx.project.state as unknown as { lineage: object };
    state.lineage = {};
    await exportVideoOf(ctx, LATER)();
    const { stillOpen } = calls.openProjectExport.mock.calls[0]![0] as { stillOpen(): boolean };
    expect(stillOpen()).toBe(true);
    state.lineage = {};
    expect(stillOpen()).toBe(false);
  });

  it('makes no job and holds nothing back when the user cancels over a skin', async () => {
    const ctx = contextOf();
    const release = vi.fn();
    const beforeExport = vi.fn<Ctx['skins']['beforeExport']>().mockResolvedValueOnce(null);
    Object.assign(ctx.skins, { hold: () => release, beforeExport });
    const exportVideo = exportVideoOf(ctx, LATER);
    await exportVideo();
    expect(calls.openProjectExport).not.toHaveBeenCalled();
    expect(calls.toast).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
    // The next try can go through.
    const without = new Set(['stable:Far']);
    beforeExport.mockResolvedValueOnce(without);
    await exportVideo();
    expect(calls.openProjectExport.mock.calls[0]![0].without).toBe(without);
    expect(release).toHaveBeenCalledTimes(2);
  });

  describe('asked while the playback is mounted again', () => {
    it('is asked of the playback that loads next when none has loaded yet', async () => {
      const ctx = contextOf();
      const lineage = {};
      Object.assign(ctx, { loaded: null });
      Object.assign(ctx.project.state!, { lineage });
      await exportVideoOf(ctx, LATER)();
      expect(LATER.ask.mock.calls).toEqual([[lineage, PRESS]]);
      expect(calls.previewJobOnline).not.toHaveBeenCalled();
      expect(calls.openProjectExport).not.toHaveBeenCalled();
      expect(calls.toast).not.toHaveBeenCalled();
    });

    it('is asked again when the playback is mounted again while the website is waited for', async () => {
      const ctx = contextOf();
      const lineage = {};
      Object.assign(ctx.project.state!, { lineage });
      calls.previewJobOnline.mockImplementation(async (_feed, { open }) => {
        Object.assign(ctx, { disposed: true });
        return (open as () => boolean)() ? TOLD : 'closed';
      });
      await exportVideoOf(ctx, LATER)();
      expect(LATER.ask.mock.calls).toEqual([[lineage, PRESS]]);
      expect(calls.openProjectExport).not.toHaveBeenCalled();
    });

    it('is asked again when the playback is mounted again before the dialog opens', async () => {
      const ctx = contextOf();
      calls.openProjectExport.mockImplementation(async ({ stillOpen }) => {
        Object.assign(ctx, { loaded: { ...ctx.loaded } });
        expect(stillOpen()).toBe(false);
      });
      await exportVideoOf(ctx, LATER)();
      expect(LATER.ask).toHaveBeenCalledOnce();
    });

    it('is not asked again for another version opened meanwhile, or while the dialog is open', async () => {
      const ctx = contextOf();
      const state = ctx.project.state as unknown as { lineage: object };
      state.lineage = {};
      calls.openProjectExport.mockImplementation(async ({ stillOpen }) => {
        expect(stillOpen()).toBe(true);
        state.lineage = {};
        Object.assign(ctx, { disposed: true });
        expect(stillOpen()).toBe(false);
      });
      await exportVideoOf(ctx, LATER)();
      expect(LATER.ask).not.toHaveBeenCalled();
    });
  });
});

describe('the export asked of the next playback that loads', () => {
  const setUp = () => {
    let lineage: object | undefined = {};
    const pending = new ExportOnLoad(
      () => lineage,
      () => false,
    );
    return { pending, lineage: () => lineage, other: () => (lineage = {}) };
  };

  it('opens once, when a playback of the same version has loaded', () => {
    const { pending, lineage } = setUp();
    const run = vi.fn();
    pending.ask(lineage(), pending.pressed());
    expect(run).not.toHaveBeenCalled();
    pending.loaded(run);
    pending.loaded(run);
    expect(run).toHaveBeenCalledOnce();
  });

  it('opens at once when the playback of the same version has loaded already', () => {
    const { pending, lineage } = setUp();
    const run = vi.fn();
    pending.loaded(run);
    pending.ask(lineage(), pending.pressed());
    expect(run).toHaveBeenCalledOnce();
  });

  it('does not open after a load that failed, for another version, or once the user has left', () => {
    const failed = setUp();
    const run = vi.fn();
    failed.pending.ask(failed.lineage(), failed.pending.pressed());
    failed.pending.failed();
    failed.pending.loaded(run);
    const other = setUp();
    other.pending.ask(other.lineage(), other.pending.pressed());
    other.other();
    other.pending.loaded(run);
    const left = setUp();
    left.pending.ask(left.lineage(), left.pending.pressed());
    left.pending.dispose();
    left.pending.loaded(run);
    left.pending.ask(left.lineage(), left.pending.pressed());
    expect(run).not.toHaveBeenCalled();
  });

  it('is not opened by a playback that was let go of', () => {
    const { pending, lineage } = setUp();
    const gone = vi.fn();
    const next = vi.fn();
    pending.loaded(gone);
    pending.unloaded(gone);
    pending.ask(lineage(), pending.pressed());
    pending.loaded(next);
    pending.unloaded(gone);
    pending.ask(lineage(), pending.pressed());
    expect(gone).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(2);
  });
});

describe('an export asked while the website is waited for, with the skin changed meanwhile', () => {
  const lineage = {};
  const mountOf = () => {
    const ctx = contextOf();
    Object.assign(ctx.project.state!, { lineage });
    return ctx;
  };
  /** Presses export on `ctx` and leaves it waiting for the website until the answer is given. */
  async function waiting(ctx: Ctx, pending: InstanceType<typeof ExportOnLoad>) {
    let answer!: (told: unknown) => void;
    calls.previewJobOnline.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const asked = exportVideoOf(ctx, pending)();
    await vi.waitFor(() => expect(calls.previewJobOnline).toHaveBeenCalled());
    Object.assign(ctx, { disposed: true });
    return async (told: unknown) => {
      answer(told);
      await asked;
    };
  }

  it('does not open once a load after it failed, when the next one loads', async () => {
    const pending = new ExportOnLoad(
      () => lineage,
      () => false,
    );
    const answer = await waiting(mountOf(), pending);
    pending.failed();
    await answer('closed');
    const run = vi.fn();
    pending.loaded(run);
    expect(run).not.toHaveBeenCalled();
  });

  it('does not open again after export was pressed on the playback that loaded meanwhile', async () => {
    const pending = new ExportOnLoad(
      () => lineage,
      () => false,
    );
    const answer = await waiting(mountOf(), pending);
    const exportNext = exportVideoOf(mountOf(), pending);
    const run = vi.fn(() => void exportNext());
    pending.loaded(run);
    await exportNext();
    expect(calls.openProjectExport).toHaveBeenCalledOnce();
    await answer('closed');
    expect(run).not.toHaveBeenCalled();
    expect(calls.openProjectExport).toHaveBeenCalledOnce();
  });

  it('does not open over another dialog that is open when the playback loads', async () => {
    const pending = new ExportOnLoad(
      () => lineage,
      () => true,
    );
    const ctx = mountOf();
    Object.assign(ctx, { loaded: null });
    await exportVideoOf(ctx, pending)();
    const run = vi.fn();
    pending.loaded(run);
    expect(run).not.toHaveBeenCalled();
  });
});
