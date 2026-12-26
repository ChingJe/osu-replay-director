import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkExportJob } from '@ord/core';
import type {
  BeatmapSetInfo,
  ExportBeatmap,
  ExportJob,
  ImportResult,
  LayoutPreset,
  ReplayInfo,
  SkinInfo,
} from '@ord/core';
import { cardClipsOf, elementClipsOf, playfieldClipsOf } from '@ord/core/edit';
import { ExportQueue, NotInLibraryError, OrdError } from '@ord/server';
import { CLI_EXIT_CODES } from '../src/cli/cli.ts';
import type { CliOverrides } from '../src/cli/cli.ts';
import {
  CANCEL_GRACE_MS,
  CliExport,
  applyOverrides,
  interruptListener,
  progressLine,
} from '../src/cli/cli-export.ts';
import { SAMPLE_BEATMAP, sampleExportJob } from '../../../test-support/export-job.ts';
import { SAMPLE_ACCENT, sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { until } from '../../../test-support/timing.ts';

const VALUES = {
  player: 'somebody',
  artist: 'A',
  title: 'T',
  diff: 'D',
  mods: 'NM',
  acc: '99.00',
  pp: '',
  date: '2026-10-22',
  range: '',
};

const REPLAY = {
  id: 'imported:abc',
  beatmapMd5: SAMPLE_BEATMAP.md5,
} as ReplayInfo;
const SET = {
  id: SAMPLE_BEATMAP.setId,
  difficulties: [{ md5: SAMPLE_BEATMAP.md5 }],
} as BeatmapSetInfo;

let root: string;
let files: Record<string, string>;
let out: string[];
let err: string[];
/** What the fake render window does with a job: write and finish it, or fail it. */
let render: 'finish' | 'fail' | 'hang';
/** Called as the queue describes a job (while the job is being queued). */
let onDescribe: (() => void) | null;
/** The layout presets `--layout-preset` finds, by name. */
let layoutPresets: Record<string, LayoutPreset>;
/** The layout presets looked up, and those accepted (whose files a layout preset file would add). */
let lookedUp: string[];
let added: string[];
/** The layout presets the harness's page was asked to make replay jobs in. */
let layoutPresetsAsked: LayoutPreset[];
/** The frame rate the harness's page makes jobs at; null: the layout preset's, as the real page does. */
let pageFps: number | null;
/** The frame rate each replay job was asked at (undefined: the settings'). */
let fpsAsked: (number | undefined)[];
/** Whether the project the harness's page makes a job of is vertical. */
let pageVertical: boolean;
/** What the project the harness's page makes a job of has besides (skins of its clips, say). */
let pageChange: ((job: ExportJob) => void) | null;
/** The skins of the library. */
let skins: SkinInfo[];
/** Why the harness's page cannot make a job; null: it makes them. */
let pageFailure: string | null;
/** What the harness's page tells of how it made each job (the beatmap's video left out, say). */
let pageNotes: string[];
/** The lines the queue wrote to the log, with the job id. */
let logLines: string[];
/** The warnings the harness's render window finishes each job with. */
let drawnWarnings: string[];

interface Harness {
  run: CliExport;
  queue: ExportQueue;
  /** Jobs the fake render window was handed. */
  rendered: string[];
  /** The jobs queued, in order: the queue drops a job when its item ends, so they are kept here. */
  jobs(): ExportJob[];
}

async function harness(
  inputs: string[],
  overrides: CliOverrides = {},
  json = false,
  startRenderer?: () => Promise<void>,
  refuseNewFolder?: () => Promise<void>,
): Promise<Harness> {
  let run: CliExport | null = null;
  let rendering = false;
  const rendered: string[] = [];
  const queuedJobs = new Map<string, ExportJob>();
  let worker: (() => Promise<void>) | null = null;
  const queue: ExportQueue = await ExportQueue.open({
    file: path.join(root, 'queue.json'),
    defaultFolder: path.join(root, 'videos'),
    tempFolder: path.join(root, 'temp'),
    describe: async (job) => {
      onDescribe?.();
      if (job.source.beatmap.md5 === 'f'.repeat(32)) throw new NotInLibraryError('beatmap');
      if (playfieldClipsOf(job.timeline).some((clip) => clip.look.skinId === 'imported:gone'))
        throw new NotInLibraryError('skin');
      return { title: 'somebody – T [D]', fileNameValues: VALUES };
    },
    ffmpeg: async () => {
      throw new Error('not used');
    },
    onChange: (state) => {
      for (const item of state.items) {
        if ('job' in item && !queuedJobs.has(item.id)) queuedJobs.set(item.id, item.job);
      }
      run?.changed(state);
    },
    onProgress: (id, progress) => run?.progress(id, progress),
    wake: () => void worker?.(),
    note: (line) => logLines.push(line),
  });
  let started = false;
  const report = (id: string) =>
    queue.progress(id, { phase: 'video', frame: 5, frames: 10, renderFps: 60, etaSeconds: 65 });
  // The render window: once started, takes jobs while the command line allows it; it learns of
  // a cancel from its progress reports.
  worker = async () => {
    if (!started || rendering) return;
    rendering = true;
    try {
      while (run?.allowsNext()) {
        const work = await queue.next();
        if (!work) break;
        rendered.push(work.id);
        try {
          report(work.id);
          if (render === 'hang') {
            await until(() => report(work.id).cancelled, {
              intervalMs: 5,
              what: 'the cancel to reach the renderer',
            });
            throw new Error('Cancelled.');
          }
          if (render === 'fail') throw new Error('The renderer crashed.');
          await queue.writeFile(work.id, 0, new Uint8Array(3));
          await queue.finish(work.id, drawnWarnings);
        } catch (error) {
          await queue.fail(work.id, (error as Error).message);
        }
      }
    } finally {
      rendering = false;
    }
  };
  run = new CliExport(
    { inputs, overrides, json },
    {
      ...(refuseNewFolder ? { refuseNewFolder } : {}),
      library: {
        importPaths: async ([input]) => [
          // By the file's own name: the folder it is in has random characters in its name.
          path.basename(input!) === 'bad.osr'
            ? ({
                path: input!,
                ok: false,
                error: { code: 'INVALID_REPLAY', message: 'Not a replay.' },
              } as ImportResult)
            : ({
                path: input!,
                ok: true,
                type: 'replay',
                id: REPLAY.id,
                change: 'added',
              } as ImportResult),
        ],
        listReplays: async () => [files.noMap ? { ...REPLAY, beatmapMd5: 'e'.repeat(32) } : REPLAY],
        listBeatmapSets: async () => [SET],
        listSkins: async () => skins,
      },
      layoutPresets: {
        forCommandLine: async (wanted, accept) => {
          lookedUp.push(wanted);
          const found = layoutPresets[wanted];
          if (found === undefined) throw new OrdError('NOT_FOUND', `No layout preset "${wanted}".`);
          await accept?.(found);
          // As the service does: a layout preset file's files are added once it was accepted.
          added.push(wanted);
          return found;
        },
      },
      exports: queue,
      readFile: async (file) => {
        const text = files[path.basename(file)];
        if (text === undefined) throw new Error('ENOENT');
        return text;
      },
      replayJob: async (replay, beatmap, layoutPreset, fps) => {
        fpsAsked.push(fps);
        if (layoutPreset !== undefined) layoutPresetsAsked.push(layoutPreset);
        if (pageFailure !== null) return { error: pageFailure };
        const job = replayJob(replay.id, beatmap);
        if (pageVertical) {
          job.timeline.shape = 'vertical';
          Object.assign(job.video, { width: 1080, height: 1920 });
        }
        pageChange?.(job);
        // The page makes the job with the layout preset's video settings, so its time line is cut at
        // their frame rate.
        const madeAt = pageFps ?? fps ?? layoutPreset?.parts.export?.video.fps;
        if (madeAt !== undefined) {
          job.video = { ...job.video, fps: madeAt as ExportJob['video']['fps'] };
        }
        return { job, notes: pageNotes };
      },
      startRenderer:
        startRenderer ??
        (async () => {
          started = true;
          void worker?.();
        }),
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line),
      now: (() => {
        let clock = 0;
        return () => (clock += 400);
      })(),
    },
  );
  return { run, queue, rendered, jobs: () => [...queuedJobs.values()] };
}

/** The job the render window's page would make of a replay. */
function replayJob(replayId: string, beatmap: ExportBeatmap): ExportJob {
  const job = sampleExportJob();
  job.source = { kind: 'replay', replayId, beatmap, utcOffset: null, skipIntro: true };
  return job;
}

function jobFile(change: (job: ExportJob) => void = () => {}): string {
  const job = sampleExportJob();
  change(job);
  return JSON.stringify(job);
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-cli-'));
  files = {};
  out = [];
  err = [];
  render = 'finish';
  onDescribe = null;
  layoutPresets = {};
  lookedUp = [];
  added = [];
  layoutPresetsAsked = [];
  pageFps = null;
  fpsAsked = [];
  pageVertical = false;
  pageChange = null;
  skins = [{ id: 'imported:skin', name: 'Some Skin', author: '', builtin: false }];
  pageFailure = null;
  pageNotes = [];
  logLines = [];
  drawnWarnings = [];
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('CliExport', () => {
  it('exports replays and job files in order and prints the files', async () => {
    files['job.json'] = jobFile((job) => (job.output.fileNameTemplate = 'from job'));
    const { run, rendered } = await harness([
      path.join(root, 'play.osr'),
      path.join(root, 'job.json'),
    ]);
    expect(await run.run()).toBe(CLI_EXIT_CODES.ok);
    expect(rendered).toHaveLength(2);
    expect(out).toEqual([
      path.join(root, 'videos', 'somebody - A - T [D] NM 99.00%.mp4'),
      path.join(root, 'videos', 'from job.mp4'),
    ]);
    expect(err[0]).toBe('[1/2] somebody – T [D] → somebody - A - T [D] NM 99.00%.mp4');
    expect(err).toContain('[1/2] video, 5/10 frames (50%), 60.0 fps, 1:05 left');
  });

  it('has the page make a replay’s job at --fps, before its time line is cut', async () => {
    files['job.json'] = jobFile();
    const { run, jobs } = await harness(
      [path.join(root, 'play.osr'), path.join(root, 'job.json')],
      { fps: 120 },
    );
    expect(await run.run()).toBe(CLI_EXIT_CODES.ok);
    // Only the replay is made by the page; a job file keeps its own rate.
    expect(fpsAsked).toEqual([120]);
    const [replay, own] = jobs();
    expect(replay!.video.fps).toBe(120);
    expect(own!.video.fps).toBe(sampleExportJob().video.fps);
  });

  it('turns a --resolution of the other shape to the project’s, and says so', async () => {
    const play = path.join(root, 'play.osr');
    files['job.json'] = jobFile();
    pageVertical = true;
    const wide = { resolution: { width: 2560, height: 1440 } };
    const upright = await harness([play, path.join(root, 'job.json')], wide);
    expect(await upright.run.run()).toBe(CLI_EXIT_CODES.ok);
    expect(upright.jobs().map(({ video }) => [video.width, video.height])).toEqual([
      [1440, 2560],
      [1920, 1080],
    ]);
    // Once, for the replay: a job file keeps its own size.
    const said = '--resolution 2560x1440 is 16:9 and the project is 9:16: exported at 1440x2560.';
    expect(err.filter((line) => line.includes('--resolution'))).toEqual([`${play}: ${said}`]);
    expect(logLines.some((line) => line.includes(said))).toBe(true);

    pageVertical = false;
    out = [];
    const json = await harness([play], { resolution: { width: 720, height: 1280 } }, true);
    expect(await json.run.run()).toBe(CLI_EXIT_CODES.ok);
    expect(json.jobs()[0]!.video).toMatchObject({ width: 1280, height: 720 });
    expect(out.map((line) => JSON.parse(line)).filter((line) => line.type === 'warning')).toEqual([
      {
        type: 'warning',
        input: play,
        message: '--resolution 720x1280 is 9:16 and the project is 16:9: exported at 1280x720.',
      },
    ]);
  });

  it('says nothing of a --resolution of the project’s own shape', async () => {
    pageVertical = true;
    const { run, jobs } = await harness([path.join(root, 'play.osr')], {
      resolution: { width: 720, height: 1280 },
    });
    expect(await run.run()).toBe(CLI_EXIT_CODES.ok);
    expect(jobs()[0]!.video).toMatchObject({ width: 720, height: 1280 });
    expect(err.join('\n')).not.toContain('--resolution');
  });

  it('prints JSON lines with --json', async () => {
    const { run } = await harness([path.join(root, 'play.osr')], {}, true);
    expect(await run.run()).toBe(CLI_EXIT_CODES.ok);
    const lines = out.map((line) => JSON.parse(line));
    expect(lines.map((line) => line.type)).toEqual(['started', 'progress', 'done']);
    expect(lines[2]).toMatchObject({ input: path.join(root, 'play.osr'), bytes: 3 });
    expect(err).toEqual([]);
  });

  it('tells the warnings of a finished export, as text and as JSON lines', async () => {
    const play = path.join(root, 'play.osr');
    drawnWarnings = ['Combo is not drawn.', 'and 2 more'];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const text = await harness([play]);
    expect(await text.run.run()).toBe(CLI_EXIT_CODES.ok);
    expect(err.slice(-2)).toEqual([`${play}: Combo is not drawn.`, `${play}: and 2 more`]);
    expect(out).toHaveLength(1);

    out = [];
    const json = await harness([play], {}, true);
    expect(await json.run.run()).toBe(CLI_EXIT_CODES.ok);
    const lines = out.map((line) => JSON.parse(line));
    expect(lines.map((line) => line.type)).toEqual([
      'started',
      'progress',
      'warning',
      'warning',
      'done',
    ]);
    expect(lines[2]).toEqual({ type: 'warning', input: play, message: 'Combo is not drawn.' });
  });

  it('exits 1 when an export fails', async () => {
    render = 'fail';
    const { run } = await harness([path.join(root, 'play.osr')]);
    expect(await run.run()).toBe(CLI_EXIT_CODES.failed);
    expect(err.at(-1)).toBe(`${path.join(root, 'play.osr')}: The renderer crashed.`);
  });

  it('exits 1 and cancels when rendering cannot start', async () => {
    const { run, queue } = await harness([path.join(root, 'play.osr')], {}, false, async () => {
      throw new Error('no render window');
    });
    expect(await run.run()).toBe(CLI_EXIT_CODES.failed);
    expect(err).toContain('Rendering could not be started.');
    expect(queue.state().items.map((item) => item.state)).toEqual(['cancelled']);
  });

  it('exits 2 for a bad job file or replay, before exporting anything', async () => {
    files['broken.json'] = '{';
    files['invalid.json'] = jobFile((job) => (job.video.fps = 50 as 60));
    files['relative.json'] = jobFile((job) => (job.output.folder = 'videos'));
    for (const [input, message] of [
      ['broken.json', 'not a readable JSON file.'],
      ['invalid.json', 'video.fps'],
      ['relative.json', 'output.folder must be absolute.'],
      ['missing.json', 'not a readable JSON file.'],
      ['bad.osr', 'Not a replay.'],
    ] as const) {
      err = [];
      const { run, queue } = await harness([path.join(root, input)]);
      expect(await run.run(), input).toBe(CLI_EXIT_CODES.usage);
      expect(err.join('\n')).toContain(message);
      expect(queue.state().items).toEqual([]);
    }
  });

  it('exits 4 when a replay’s beatmap is not in the library', async () => {
    files.noMap = 'yes';
    const { run } = await harness([path.join(root, 'play.osr')]);
    expect(await run.run()).toBe(CLI_EXIT_CODES.beatmapMissing);
    expect(err).toEqual([`${path.join(root, 'play.osr')}: its beatmap is not in the library.`]);
  });

  it('exits 4 when a job file names a beatmap the library lacks, queueing nothing', async () => {
    files['ok.json'] = jobFile();
    files['gone.json'] = jobFile((job) => (job.source.beatmap.md5 = 'f'.repeat(32)));
    const { run, queue } = await harness([
      path.join(root, 'ok.json'),
      path.join(root, 'gone.json'),
    ]);
    expect(await run.run()).toBe(CLI_EXIT_CODES.beatmapMissing);
    expect(queue.state().items.map((item) => item.state)).toEqual(['cancelled']);
    expect(err).toEqual([`${path.join(root, 'gone.json')}: The beatmap is not in the library.`]);
  });

  it('exits 2 when a job file names a skin the library lacks', async () => {
    files['skin.json'] = jobFile((job) =>
      playfieldClipsOf(job.timeline).forEach((clip) => {
        clip.look.skinId = 'imported:gone';
      }),
    );
    const { run, queue } = await harness([path.join(root, 'skin.json')]);
    expect(await run.run()).toBe(CLI_EXIT_CODES.usage);
    expect(queue.state().items).toEqual([]);
    expect(err).toEqual([`${path.join(root, 'skin.json')}: The skin is not in the library.`]);
  });

  it('exits 3 when cancelled, deleting the partial video', async () => {
    render = 'hang';
    const { run } = await harness([path.join(root, 'play.osr'), path.join(root, 'play.osr')]);
    const done = run.run();
    await until(() => err.some((line) => line.includes('video,')), {
      intervalMs: 5,
      what: 'the first progress line',
    });
    await run.cancel();
    expect(await done).toBe(CLI_EXIT_CODES.cancelled);
    expect(await readdir(path.join(root, 'videos'))).toEqual([]);
  });

  it('exits 3 when cancelled while reading the inputs, queueing nothing', async () => {
    files['a.json'] = jobFile();
    files['b.json'] = jobFile();
    const { run, queue, rendered } = await harness([
      path.join(root, 'a.json'),
      path.join(root, 'b.json'),
    ]);
    const done = run.run();
    await run.cancel();
    expect(await done).toBe(CLI_EXIT_CODES.cancelled);
    expect(queue.state().items).toEqual([]);
    expect(rendered).toEqual([]);
  });

  it('exits 3 when cancelled while queueing, cancelling what was queued', async () => {
    files['a.json'] = jobFile();
    files['b.json'] = jobFile();
    const { run, queue, rendered } = await harness([
      path.join(root, 'a.json'),
      path.join(root, 'b.json'),
    ]);
    onDescribe = () => {
      onDescribe = null;
      void run.cancel();
    };
    expect(await run.run()).toBe(CLI_EXIT_CODES.cancelled);
    expect(queue.state().items.map((item) => item.state)).toEqual(['cancelled']);
    expect(rendered).toEqual([]);
  });

  it('runs before what the user left queued, which waits, and restores the pause', async () => {
    const { run, queue, rendered } = await harness([path.join(root, 'play.osr')]);
    const left = await queue.enqueue(sampleExportJob());
    await queue.setPaused(true);
    expect(await run.run()).toBe(CLI_EXIT_CODES.ok);
    expect(rendered).toHaveLength(1);
    expect(rendered).not.toContain(left.id);
    const state = queue.state();
    expect(state.paused).toBe(true);
    expect(state.items.map((item) => [item.id === left.id, item.state])).toEqual([
      [false, 'done'],
      [true, 'queued'],
    ]);
  });
});

describe('a replay whose job the page cannot make', () => {
  it('exits with the page’s reason, queueing nothing', async () => {
    pageFailure = "The video's time line could not be made: a part is too short.";
    const { run, queue } = await harness([path.join(root, 'play.osr')]);
    expect(await run.run()).toBe(CLI_EXIT_CODES.failed);
    expect(err.join('\n')).toContain(`play.osr: ${pageFailure}`);
    expect(queue.state().items).toEqual([]);
  });
});

describe('what the page tells of how a job was made', () => {
  const reason = 'The beatmap’s video (clip.mp4) is missing, so it has no video clip.';

  it('is written in the output and in the job’s log, and the export goes on', async () => {
    pageNotes = [reason];
    const { run, rendered } = await harness([path.join(root, 'play.osr')]);
    expect(await run.run()).toBe(CLI_EXIT_CODES.ok);
    expect(err.join('\n')).toContain(`play.osr: ${reason}`);
    expect(logLines.filter((line) => line.includes(`note: ${reason}`))).toHaveLength(1);
    expect(rendered).toHaveLength(1);
  });

  it('is a JSON line with --json', async () => {
    pageNotes = [reason];
    const { run } = await harness([path.join(root, 'play.osr')], {}, true);
    expect(await run.run()).toBe(CLI_EXIT_CODES.ok);
    const lines = out.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines).toContainEqual({
      type: 'warning',
      input: path.join(root, 'play.osr'),
      message: reason,
    });
  });

  it('is nothing when the page has nothing to tell', async () => {
    const { run } = await harness([path.join(root, 'play.osr')]);
    expect(await run.run()).toBe(CLI_EXIT_CODES.ok);
    expect(err.join('\n')).not.toContain('missing');
    expect(logLines.filter((line) => line.includes('note:'))).toEqual([]);
  });
});

describe('--layout-preset', () => {
  it('exports replays in the layout preset’s look, under the options, and job files in theirs', async () => {
    const layoutPreset = sampleLayoutPreset('Channel');
    layoutPresets.Channel = layoutPreset;
    files['job.json'] = jobFile();
    const { run, jobs } = await harness(
      [path.join(root, 'play.osr'), path.join(root, 'job.json')],
      { layoutPreset: 'Channel', fps: 60 },
    );
    expect(await run.run()).toBe(CLI_EXIT_CODES.ok);
    const [replay, own] = jobs();
    const cards = cardClipsOf(replay!.timeline);
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) expect(card.theme.accent).toBe(SAMPLE_ACCENT);
    // The page makes the job in the layout preset's layout and time line (its clips refer to them).
    expect(layoutPresetsAsked).toEqual([layoutPreset]);
    // The skin part is in every playfield clip and the intro skip is the source's.
    const looks = playfieldClipsOf(replay!.timeline).map((clip) => clip.look);
    expect(looks.length).toBeGreaterThan(0);
    for (const look of looks) expect(look.skinId).toBe('imported:skin');
    expect(replay!.source.skipIntro).toBe(layoutPreset.parts.skin!.gameplay.skipIntro);
    expect(replay!.video.quality).toBe('archive');
    // The command line's own option wins over the layout preset's 30 fps.
    expect(replay!.video.fps).toBe(60);
    expect(replay!.output.fileNameTemplate).toBe('{player} - {title}');
    expect(own!.look).toEqual(sampleExportJob().look);
  });

  it('exits 2, queueing nothing, for a layout preset it cannot find or whose skin is missing', async () => {
    const lost = sampleLayoutPreset('Lost');
    lost.parts.skin!.name = 'Not Here';
    layoutPresets.Lost = lost;
    for (const [wanted, message] of [
      ['Nothing', 'No layout preset "Nothing".'],
      ['Lost', 'its skin "Not Here" is not in the library.'],
    ] as const) {
      err = [];
      const { run, queue } = await harness([path.join(root, 'play.osr')], { layoutPreset: wanted });
      expect(await run.run(), wanted).toBe(CLI_EXIT_CODES.usage);
      expect(err.join('\n')).toContain(`--layout-preset ${wanted}: ${message}`);
      expect(queue.state().items).toEqual([]);
    }
    // The skin is checked before anything of the layout preset is added.
    expect(added).toEqual([]);
  });

  it('exits 2, naming the skins, when the time line would use too many skins with the layout preset’s', async () => {
    layoutPresets.Channel = sampleLayoutPreset('Channel');
    skins.push(
      { id: 'builtin:clean', name: 'Clean', author: '', builtin: true },
      ...['One', 'Two', 'Three'].map((name) => ({
        id: `imported:${name.toLowerCase()}`,
        name,
        author: '',
        builtin: false,
      })),
    );
    const input = path.join(root, 'play.osr');
    // The skin elements' skins: the layout preset's skin is a fifth, or the same skin once more
    // with other switches than its playfield clips have.
    for (const [elements, used] of [
      [['one', 'two', 'three'], '5: “Some Skin”, “One”, “Two”, “Three” and “Clean”'],
      [
        ['one', 'two', 'skin'],
        '5: “Some Skin” ignoring the beatmap’s colours, “One”, “Two”, “Some Skin” ignoring the beatmap’s skin and “Clean”',
      ],
    ] as const) {
      err = [];
      pageChange = (job) => {
        const drawn = elementClipsOf(job.timeline).filter((clip) => clip.skinId !== undefined);
        elements.forEach((skin, index) => {
          drawn[index]!.skinId = `imported:${skin}`;
          drawn[index]!.ignoreBeatmapSkin = skin === 'skin';
        });
      };
      const { run, queue } = await harness([input], { layoutPreset: 'Channel' });
      expect(await run.run()).toBe(CLI_EXIT_CODES.usage);
      expect(err).toEqual([
        `${input}: --layout-preset Channel: A time line can use at most 4 different skins (counting the ignore-beatmap switches). With the layout preset it would use ${used}.`,
      ]);
      expect(queue.state().items).toEqual([]);
    }
  });

  it('has the page make the job at --fps, so its time line is cut at that rate, whatever the layout preset says', async () => {
    layoutPresets.Channel = sampleLayoutPreset('Channel');
    const { run, jobs } = await harness([path.join(root, 'play.osr')], {
      layoutPreset: 'Channel',
      fps: 120,
    });
    expect(await run.run()).toBe(CLI_EXIT_CODES.ok);
    expect(fpsAsked).toEqual([120]);
    expect(jobs()[0]!.video.fps).toBe(120);
  });

  it('exits 2, queueing nothing, when the job was made at another frame rate than the layout preset’s', async () => {
    layoutPresets.Channel = sampleLayoutPreset('Channel');
    pageFps = 60;
    const { run, queue } = await harness([path.join(root, 'play.osr')], {
      layoutPreset: 'Channel',
    });
    expect(await run.run()).toBe(CLI_EXIT_CODES.usage);
    expect(err.join('\n')).toContain("frame rate (30 fps) is not the job's (60 fps)");
    expect(queue.state().items).toEqual([]);
  });

  it('is ignored, with a warning, when every input is a job file', async () => {
    files['job.json'] = jobFile();
    const { run, jobs } = await harness([path.join(root, 'job.json')], {
      layoutPreset: 'Nothing',
    });
    expect(await run.run()).toBe(CLI_EXIT_CODES.ok);
    expect(lookedUp).toEqual([]);
    expect(err.join('\n')).toContain(
      '--layout-preset Nothing is ignored: job files keep their own look.',
    );
    expect(jobs()[0]!.look).toEqual(sampleExportJob().look);
  });
});

describe('interruptListener', () => {
  it('cancels on the first Ctrl+C and ends at once on the second', () => {
    let cancels = 0;
    let exits = 0;
    const timers: Array<[() => void, number]> = [];
    const listener = interruptListener(
      {
        cancel: async () => {
          cancels++;
        },
      },
      () => exits++,
      (callback, ms) => timers.push([callback, ms]),
    );
    listener();
    expect([cancels, exits]).toEqual([1, 0]);
    expect(timers.map(([, ms]) => ms)).toEqual([CANCEL_GRACE_MS]);
    listener();
    expect([cancels, exits]).toEqual([1, 1]);
    // The grace period's end after that, or a third Ctrl+C, changes nothing.
    timers[0]![0]();
    listener();
    expect(exits).toBe(1);
  });

  it('ends the run when the first Ctrl+C is not answered in time', () => {
    let exits = 0;
    const timers: Array<() => void> = [];
    const listener = interruptListener(
      { cancel: () => new Promise<void>(() => {}) },
      () => exits++,
      (callback) => timers.push(callback),
    );
    listener();
    expect(exits).toBe(0);
    timers[0]!();
    expect(exits).toBe(1);
  });
});

describe('applyOverrides', () => {
  const all: CliOverrides = {
    out: '/videos',
    name: '{title}',
    resolution: { width: 1280, height: 720 },
    fps: 30,
    quality: 'draft',
    motionBlur: 4,
    ffmpegEncoder: 'hevc_nvenc',
  };

  it('applies only the folder to a job file', () => {
    const job = applyOverrides(sampleExportJob(), all, true);
    expect(job).toEqual({
      ...sampleExportJob(),
      output: { ...sampleExportJob().output, folder: '/videos' },
    });
  });

  it('turns the size for a vertical job', () => {
    const vertical = sampleExportJob();
    vertical.timeline.shape = 'vertical';
    Object.assign(vertical.video, { width: 1080, height: 1920 });
    const job = applyOverrides(vertical, { resolution: { width: 3840, height: 2160 } }, false);
    expect(job.video).toMatchObject({ width: 2160, height: 3840 });
    expect(checkExportJob(job)).toBeNull();
  });

  it('applies every option to a replay’s job', () => {
    const job = applyOverrides(sampleExportJob(), all, false);
    expect(job.output).toEqual({ folder: '/videos', fileNameTemplate: '{title}', range: null });
    expect(job.video).toMatchObject({
      width: 1280,
      height: 720,
      fps: 30,
      quality: 'draft',
      motionBlur: { enabled: true, frames: 4 },
      encoder: { kind: 'ffmpeg', encoder: 'hevc_nvenc', audioBitrate: 256_000 },
    });
    expect(applyOverrides(job, { codec: 'av1', motionBlur: 0 }, false).video).toMatchObject({
      motionBlur: { enabled: false },
      encoder: { kind: 'webcodecs', codec: 'av1' },
    });
    // The hardware choice of the settings stays with the built-in encoder.
    const software = {
      ...job,
      video: { ...job.video, encoder: { kind: 'webcodecs', codec: 'h264', hardware: 'software' } },
    } as ExportJob;
    expect(applyOverrides(software, { codec: 'av1' }, false).video.encoder).toEqual({
      kind: 'webcodecs',
      codec: 'av1',
      hardware: 'software',
    });
    expect(applyOverrides(software, {}, false).video.encoder).toEqual(software.video.encoder);
    expect(applyOverrides(job, { encoder: 'webcodecs' }, false).video.encoder).toEqual({
      kind: 'webcodecs',
      codec: 'h264',
    });
  });
});

describe('progressLine', () => {
  it('leaves out what is not known yet', () => {
    expect(
      progressLine({ phase: 'audio', frame: 0, frames: 0, renderFps: null, etaSeconds: null }),
    ).toBe('audio');
  });
});

it('takes no folder of its own while the osu! folders have to be chosen again', async () => {
  const refuse = async () => {
    throw new OrdError('WRITE_FAILED', 'Choose osu! again.');
  };
  const { run, jobs } = await harness(['a.osr'], { out: root }, false, undefined, refuse);
  expect(await run.run()).toBe(CLI_EXIT_CODES.usage);
  expect(err.join()).toContain('--out: Choose osu! again.');
  expect(jobs()).toEqual([]);
});
