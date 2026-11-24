// End-to-end check of sound files as library assets: each kind (WAV, MP3, Ogg Vorbis, Ogg Opus,
// FLAC) is a sine tone of its own pitch made at test time, added through the open dialog's
// channel, and played by a sound clip of an exported time line at a known place. The mix of the
// finished video holds each tone at its place and not elsewhere; files that only look like sound
// are refused with the reason.
import { builtinSceneChoices } from '@ord/core';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_PRESET_TRACKS } from '@ord/core';
import type { AssetInfo, AssetRef, ExportJob } from '@ord/core';
import type { MediaAudioClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { convertSound, headerOnlyFiles, toneWav } from '../test-support/sounds.ts';
import type { Conversion } from '../test-support/sounds.ts';
import { jobTimelineProblem } from './edit-timeline.ts';
import { difficultyKey, runExport, watchRenderWindow } from './export-run.ts';
import { answerImportDialog, invoke, invokeResult, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { decodeAudio } from './test-videos.ts';
import { DEFAULT_TIMELINE_RULES, buildEditTimeline } from '@ord/core/edit';
import type { TimelineRules } from '@ord/core/edit';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
const SOUND_TYPES = ['mp3', 'ogg', 'wav', 'flac'] as const;
const RATE = 48_000;

/**
 * The tones: kind of file, pitch (away from the song's 880 Hz clicks and from each other), and
 * where in the video it plays, ms. Each plays for `TONE_MS`.
 */
const TONES = [
  { name: 'tone.wav', via: null, frequency: 1200, at: 300 },
  { name: 'tone.mp3', via: 'mp3', frequency: 1700, at: 1300 },
  { name: 'tone-vorbis.ogg', via: 'vorbis', frequency: 2300, at: 2300 },
  { name: 'tone-opus.ogg', via: 'opus', frequency: 2900, at: 3300 },
  { name: 'tone.flac', via: 'flac', frequency: 3500, at: 4300 },
] as const satisfies readonly {
  name: string;
  via: Conversion | null;
  frequency: number;
  at: number;
}[];
const TONE_MS = 600;

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let base: ExportJob;
let sounds: string;
let output: string;
const added = new Map<string, AssetInfo>();

/** The power of `frequency` in `samples` (Goertzel), per sample. */
function power(samples: Float32Array, from: number, to: number, frequency: number): number {
  const start = Math.round((from / 1000) * RATE);
  const end = Math.min(samples.length, Math.round((to / 1000) * RATE));
  const w = (2 * Math.PI * frequency) / RATE;
  const coefficient = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = start; i < end; i++) {
    const s0 = samples[i]! + coefficient * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const n = end - start;
  return (s1 * s1 + s2 * s2 - coefficient * s1 * s2) / (n * n);
}

/** Adds the file `file` through the open dialog's channel. */
async function pick(file: string): Promise<AssetInfo> {
  await answerImportDialog(launched.app, [file]);
  const info = await invoke(page, 'dialog.pickAsset', { types: [...SOUND_TYPES] });
  if (info === null) throw new Error('The dialog was cancelled');
  return info;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: DIFFICULTY, data: syntheticOsuFile('click.wav') },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  sounds = path.join(launched.tempDir, 'sounds');
  output = path.join(launched.tempDir, 'out');
  await mkdir(sounds, { recursive: true });
  base = sampleExportJob();
  if (base.source.kind !== 'auto') throw new Error('The sample job plays Auto');
  base.source = { ...base.source, beatmap: await difficultyKey(page, DIFFICULTY), mods: [] };
  base.look.skinId = 'builtin:clean';
  base.video = { ...base.video, width: 1280, height: 720, fps: 30 };
  base.output = { folder: output, fileNameTemplate: 'sounds', range: null };
  // A player card, the play, the results: about six seconds.
  const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  rules.intro.playerCard = { enabled: true, duration: 1500 };
  rules.intro.beatmapCard = { enabled: false, duration: 1500 };
  rules.outro.results = { enabled: true, duration: 1500 };
  // The part of the play from 0.5 s to 3.5 s of the beatmap.
  base.timeline = buildEditTimeline({
    cards: builtinSceneChoices(),
    rules,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: {
      play: { start: 500, end: 3500, failTime: null, clockRate: 1 },
      previewTime: -1,
      songLength: 8000,
      appears: {},
    },
  });
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('sound files as assets', () => {
  it('are added by their bytes, each kind told whatever the file is named', async () => {
    for (const tone of TONES) {
      const wav = toneWav(TONE_MS + 200, {
        frequency: tone.frequency,
        amplitude: 0.5,
        channels: 2,
      });
      const file = path.join(sounds, tone.name);
      await writeFile(file, tone.via === null ? wav : convertSound(wav, tone.via));
      const info = await pick(file);
      expect(info.name).toBe(tone.name);
      added.set(tone.name, info);
    }
    expect([...added.values()].map((info) => info.type)).toEqual([
      'wav',
      'mp3',
      'ogg',
      'ogg',
      'flac',
    ]);
    // A file named as one kind and made as another is told by its bytes.
    const disguised = path.join(sounds, 'really-a-wav.mp3');
    await writeFile(disguised, toneWav(300));
    expect((await pick(disguised)).type).toBe('wav');
    const listed = await invoke(page, 'assets.list', {});
    for (const info of added.values()) {
      expect(listed.find((item) => item.sha256 === info.sha256)).toMatchObject({ type: info.type });
    }
  });

  it('are refused when they only look like sound', async () => {
    let count = 0;
    for (const [what, bytes] of Object.entries({
      ...headerOnlyFiles(),
      'a text': Buffer.from('not a sound'),
    })) {
      const file = path.join(sounds, `fake-${count++}.mp3`);
      await writeFile(file, bytes);
      await answerImportDialog(launched.app, [file]);
      const result = await invokeResult(page, 'dialog.pickAsset', { types: [...SOUND_TYPES] });
      expect(result.ok, what).toBe(false);
      if (!result.ok) expect(result.error.code, what).toBe('UNSUPPORTED_TYPE');
    }
  });

  it('play in the exported video at the places of their clips, and nowhere else', async () => {
    const job = structuredClone(base);
    const refs: AssetRef[] = TONES.map((tone) => {
      const info = added.get(tone.name)!;
      return { sha256: info.sha256, type: info.type, name: info.name };
    });
    job.look.assets = refs;
    job.timeline.audio.push({
      id: 'sounds',
      kind: 'audio',
      name: 'Sounds',
      group: null,
      locked: false,
      muted: false,
      volumeDb: 0,
      stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
      clips: TONES.map((tone, index): MediaAudioClip => ({
        id: `tone-${index}`,
        kind: 'media',
        start: tone.at,
        disabled: false,
        name: null,
        gainDb: 0,
        fadeInMs: 0,
        fadeOutMs: 0,
        volume: [],
        source: { kind: 'asset', asset: refs[index]! },
        inPoint: 0,
        duration: TONE_MS,
        stream: 0,
        loop: false,
        speed: 1,
        keepPitch: true,
      })),
    });
    expect(jobTimelineProblem(job)).toBeNull();

    const item = await runExport(page, job);
    expect(item.error).toBeNull();
    expect(item.warnings ?? []).toEqual([]);
    const pcm = decodeAudio(path.join(output, item.fileName));
    // Louder than the rest by far, at the place and the pitch of its clip.
    const margin = 120;
    for (const tone of TONES) {
      const inside = power(pcm, tone.at + margin, tone.at + TONE_MS - margin, tone.frequency);
      const before = power(pcm, tone.at - 250, tone.at - 50, tone.frequency);
      const after = power(pcm, tone.at + TONE_MS + 50, tone.at + TONE_MS + 250, tone.frequency);
      expect(inside, `${tone.name} is heard`).toBeGreaterThan(1e-3);
      expect(inside / Math.max(before, 1e-12), `${tone.name} not before`).toBeGreaterThan(100);
      expect(inside / Math.max(after, 1e-12), `${tone.name} not after`).toBeGreaterThan(100);
      // The other files' pitches are not heard at this place.
      for (const other of TONES.filter((candidate) => candidate !== tone)) {
        const stray = power(pcm, tone.at + margin, tone.at + TONE_MS - margin, other.frequency);
        expect(
          inside / Math.max(stray, 1e-12),
          `${other.name} not at ${tone.name}`,
        ).toBeGreaterThan(100);
      }
    }
    expect(render.errors).toEqual([]);
  });

  it('that are gone from the library make a warning, not a failure', async () => {
    const job = structuredClone(base);
    const ref: AssetRef = { sha256: 'e'.repeat(64), type: 'ogg', name: 'lost-tone.ogg' };
    job.look.assets = [ref];
    job.timeline.audio.push({
      id: 'lost',
      kind: 'audio',
      name: 'Lost',
      group: null,
      locked: false,
      muted: false,
      volumeDb: 0,
      stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
      clips: [
        {
          id: 'lost-tone',
          kind: 'media',
          start: 300,
          disabled: false,
          name: null,
          gainDb: 0,
          fadeInMs: 0,
          fadeOutMs: 0,
          volume: [],
          source: { kind: 'asset', asset: ref },
          inPoint: 0,
          duration: TONE_MS,
          stream: 0,
          loop: false,
          speed: 1,
          keepPitch: true,
        },
      ],
    });
    job.output = { ...job.output, fileNameTemplate: 'lost-sound' };
    const item = await runExport(page, job);
    expect(item.error).toBeNull();
    expect(item.warnings?.join(' ')).toContain('lost-tone.ogg');
  });
});
