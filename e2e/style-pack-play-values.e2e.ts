// End-to-end check of the play values a style pack reads from the beatmap's own timing: a pack
// draws a bar for each of `beat.phase`, `beat.inMeasure`, `beat.index`, `kiai`, `inBreak` and
// `beat.bpm` on a synthetic map whose timing changes tempo and meter, turns kiai on and off, and
// has a break. The frames of the preview are read at known moments of the map and each bar's
// length is compared with what the map's own timing lines give (worked out here from the lines,
// not by the application's code); an export of the same project draws what the preview does, and calculates
// the pp because the pack reads them. The pictures of the run are kept in the shots folder.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { stylePackZip } from '../test-support/style-packs.ts';
import type { Manifest } from '../test-support/style-packs.ts';
import { renderWindowOf } from './export-run.ts';
import { answerImportDialog, invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { DEFAULT_MAP_MS, launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';

/** 120 BPM in 4/4; 150 BPM in 3/4 with kiai from 8 s; kiai off from 16 s; 180 BPM in 4/4 from 27 s. */
const TIMING = [
  '0,500,4,1,0,70,1,0',
  '8000,400,3,1,0,70,1,1',
  '16000,-100,3,1,0,70,0,0',
  '27000,333.3333333333,4,1,0,70,1,0',
];
/** The map's break (see `longOsuFile` of the preview setup). */
const BREAK = { start: 18_000, end: 24_000 };

const BAR = '#ff00ff';
/** Where the pack is placed: the left edge, below the HUD's own elements at the top left. */
const PACK_Y = 300;
const ROW_HEIGHT = 20;
const ROW_STEP = 26;
/** What each bar's length (pixels) is made of, in the order the rows are drawn. */
const ROWS = ['phase', 'measure', 'index', 'kiai', 'break', 'bpm'] as const;
type Row = (typeof ROWS)[number];

const VALUES_PACK: Manifest = {
  format: 'osu-replay-director/style',
  formatVersion: 1,
  id: 'example:score.beat-bars',
  type: 'score',
  name: 'Beat bars',
  version: '1.0.0',
  author: 'example',
  license: 'CC0-1.0',
  box: { width: 320, height: 200, resize: 'scale' },
  place: { x: 0, y: PACK_Y },
  root: [
    { width: '(beat.phase ?? 0) * 200' },
    { width: '((beat.inMeasure ?? -1) + 1) * 40' },
    { width: '(beat.index ?? 0) * 8' },
    { width: '120', visible: 'kiai' },
    { width: '120', visible: 'inBreak' },
    { width: 'beat.bpm / 2' },
  ].map((bar, row) => ({
    type: 'rect',
    x: 0,
    y: 4 + row * ROW_STEP,
    height: ROW_HEIGHT,
    fill: BAR,
    ...bar,
  })),
};
/** A second pack that shows the pp, so that an export has to calculate them. */
const PP_PACK: Manifest = {
  ...VALUES_PACK,
  id: 'example:score.pp',
  name: 'PP text',
  root: [{ type: 'text', text: '{pp}', x: 0, y: 40, size: 40 }],
};

interface TimingLine {
  time: number;
  beatLength: number;
  meter: number;
  red: boolean;
  kiai: boolean;
}

const LINES: TimingLine[] = TIMING.map((line) => {
  const [time, beatLength, meter, , , , uninherited, effects] = line.split(',').map(Number);
  return {
    time: time!,
    beatLength: beatLength!,
    meter: meter!,
    red: uninherited === 1,
    kiai: (effects! & 1) !== 0,
  };
});

/** What the bars should be at beatmap time `t`, worked out from the map's lines. */
function expectedBars(t: number): Record<Row, number> {
  const red = [...LINES].reverse().find((line) => line.red && line.time <= t)!;
  const beats = (t - red.time) / red.beatLength;
  const index = Math.floor(beats);
  const last = [...LINES].reverse().find((line) => line.time <= t)!;
  return {
    phase: (beats - index) * 200,
    measure: ((index % red.meter) + 1) * 40,
    index: index * 8,
    kiai: last.kiai ? 120 : 0,
    break: t >= BREAK.start && t < BREAK.end ? 120 : 0,
    bpm: 30_000 / red.beatLength,
  };
}

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

async function install(name: string, manifest: Manifest): Promise<void> {
  const file = path.join(launched.tempDir, `${name}.ordstyle`);
  await writeFile(file, stylePackZip(manifest));
  await answerImportDialog(launched.app, [file]);
  const token = await invoke(page, 'stylePacks.pickFile', {});
  const preview = await invoke(page, 'stylePacks.previewInstall', { token: token! });
  if (!preview.ok) throw new Error(`${name} was refused: ${preview.errors.join('; ')}`);
  await invoke(page, 'stylePacks.install', {
    token: token!,
    sha256: preview.sha256,
    replace: false,
  });
}

/** Puts the score element in the style of `manifest`, in the box the pack places it in. */
function usePack(project: Awaited<ReturnType<typeof savedProject>>['project'], manifest: Manifest) {
  const clip = (project.timeline as EditTimeline).video
    .flatMap((track) => track.clips)
    .find((entry) => entry.kind === 'element' && entry.type === 'score') as ElementClip;
  const box = manifest.box as { width: number; height: number };
  clip.styleId = manifest.id;
  clip.options = {};
  clip.transform.rect = { x: 0, y: PACK_Y, width: box.width, height: box.height };
  clip.disabled = false;
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap(undefined, DEFAULT_MAP_MS, TIMING));
  await install('beat-bars', VALUES_PACK);
  await install('pp', PP_PACK);
  await openStudioWith(
    page,
    true,
    () => undefined,
    (project) => usePack(project, VALUES_PACK),
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/** The video time at which the play shows beatmap time `beatmapMs` (on the frame grid), and the beatmap time of that frame. */
async function atBeatmapTime(beatmapMs: number): Promise<{ video: number; beatmap: number }> {
  const { project } = await savedProject(page);
  const clip = project.timeline.video
    .find((track) => track.id === 'playfield')!
    .clips.find((entry) => entry.kind === 'playfield')!;
  const rate = project.timeline.clockRate;
  const video = onFrameGrid(clip.start + (beatmapMs - clip.inPoint) / rate);
  return { video, beatmap: clip.inPoint + (video - clip.start) * rate };
}

/** The length of the bar of `row`: the run of bar-coloured pixels from the left edge. */
function barLength(frame: Buffer, row: number): number {
  const y = PACK_Y + 4 + row * ROW_STEP + ROW_HEIGHT / 2;
  let length = 0;
  for (let x = 0; x < 320; x++) {
    const at = (y * 1920 + x) * 4;
    const isBar = frame[at]! > 240 && frame[at + 1]! < 20 && frame[at + 2]! > 240;
    if (!isBar) break;
    length++;
  }
  return length;
}

describe('the beat, kiai, break and tempo a pack reads', () => {
  // Each moment is in the middle of a beat, so the frame grid cannot cross a beat line.
  const MOMENTS = [
    { name: 'the first tempo', at: 2250 },
    { name: 'the second tempo, with kiai', at: 10_200 },
    { name: 'kiai turned off by a green line', at: 17_300 },
    { name: 'the break', at: 20_250 },
    { name: 'the third tempo', at: 28_500 },
  ];

  for (const { name, at } of MOMENTS) {
    it(`draws the bars of ${name} as the map's timing lines give them`, async () => {
      const { video, beatmap } = await atBeatmapTime(at);
      const frame = await previewPixels(page, video);
      await saveShot(page, `pack-values-${at}`);
      const expected = expectedBars(beatmap);
      const found = Object.fromEntries(ROWS.map((row, index) => [row, barLength(frame, index)]));
      for (const row of ROWS) {
        // A bar of a phase or a tempo is as long as the pixels it is drawn in allow.
        expect(
          Math.abs(found[row]! - expected[row]),
          `${row} at ${beatmap} ms`,
        ).toBeLessThanOrEqual(row === 'phase' || row === 'bpm' ? 2 : 0);
      }
    });
  }

  it('draws the same frame however the playhead got there', async () => {
    const { video } = await atBeatmapTime(10_200);
    const first = await previewPixels(page, video);
    for (const other of [28_500, 2250, 20_250])
      await previewPixels(page, (await atBeatmapTime(other)).video);
    expect((await previewPixels(page, video)).equals(first)).toBe(true);
  });
});

describeWithFfmpeg('an export of the project', () => {
  it('draws what the preview draws, and the pp the pack reads are calculated', async () => {
    const { video } = await atBeatmapTime(9000);
    const from = onFrameGrid(video);
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        usePack(project, PP_PACK);
        project.inOut = { in: from, out: from + 3000 };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const { unequal } = await comparePreviewWithExport(page, from, {
      span: 3000,
      scenarios: [
        { name: 'early', at: 500 },
        { name: 'late', at: 2500 },
      ],
    });
    expect(unequal).toEqual([]);
    expect(render.errors).toEqual([]);
    const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
    const finalPp = await renderWindowOf(page).evaluate(
      (id) => window.__ordTestExports?.exports[id]?.finalPp ?? null,
      queued.id,
    );
    expect(finalPp).not.toBeNull();
  }, 900_000);
});
