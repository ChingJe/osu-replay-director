import { describe, expect, it } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import type { AssetRef } from '../src/asset-refs.ts';
import { BUILTIN_STYLES } from '../src/style-pack/builtin-styles.ts';
import { defaultOptions } from '../src/styles/option-schema.ts';
import { EXPORT_JOB_VERSION } from '../src/export/job.ts';
import type { ExportJob } from '../src/export/job.ts';
import { checkExportJob } from '../src/export/validate.ts';
import { jobElements } from '../src/export/job-elements.ts';
import { findOfflineMedia, offlineWarning } from '../src/export/offline-media.ts';
import { parseExportJob } from '../src/export/parse-job.ts';
import type { MediaAudioClip, VideoClip } from '../src/edit/edit-timeline.ts';
import { transform } from './edit-fixtures.ts';

const VIDEO_FILE: AssetRef = { sha256: 'a'.repeat(64), type: 'mp4', name: 'hand-cam.mp4' };
const PICTURE_FILE: AssetRef = { sha256: 'b'.repeat(64), type: 'png', name: 'logo.png' };
const SOUND_FILE: AssetRef = { sha256: 'c'.repeat(64), type: 'webm', name: 'voice.webm' };

/** The sample job with a video element, a picture element and a sound clip, each with a file. */
function jobWithMedia(): ExportJob {
  const job = sampleExportJob();
  job.look.layout.elements.push(
    {
      id: 'cam',
      type: 'video',
      styleId: 'builtin:video.plain',
      options: {
        ...defaultOptions(BUILTIN_STYLES.get('builtin:video.plain')!.options),
        file: VIDEO_FILE.sha256,
      },
      rect: { x: 0, y: 0, width: 400, height: 300 },
      anchor: 'auto',
      rotation: 0,
      opacity: 1,
      locked: false,
      name: null,
      visible: true,
      scenes: ['gameplay'],
    },
    {
      id: 'logo',
      type: 'image',
      styleId: 'builtin:image.plain',
      options: {
        ...defaultOptions(BUILTIN_STYLES.get('builtin:image.plain')!.options),
        file: PICTURE_FILE.sha256,
      },
      rect: { x: 0, y: 0, width: 100, height: 100 },
      anchor: 'auto',
      rotation: 0,
      opacity: 1,
      locked: false,
      name: null,
      visible: true,
      scenes: ['gameplay'],
    },
  );
  job.look.assets = [VIDEO_FILE, PICTURE_FILE, SOUND_FILE];
  const clip = (id: string, elementId: string, start: number, extra = {}): VideoClip => ({
    id,
    kind: 'element',
    start,
    disabled: false,
    name: null,
    fadeInMs: 0,
    fadeOutMs: 0,
    elementId,
    duration: 5000,
    replay: null,
    media: { inPoint: 0, speed: 1 },
    transform: transform(null),
    ...extra,
  });
  job.timeline.video.push(
    {
      id: 'cam-track',
      kind: 'video',
      name: 'Cam',
      group: null,
      locked: false,
      disabled: false,
      priority: null,
      clips: [clip('cam-1', 'cam', 2000), clip('cam-2', 'cam', 9000, { disabled: true })],
      transitions: [],
    },
    {
      id: 'logo-track',
      kind: 'video',
      name: '',
      group: null,
      locked: false,
      disabled: false,
      priority: null,
      clips: [clip('logo-1', 'logo', 3000)],
      transitions: [],
    },
  );
  const sound: MediaAudioClip = {
    id: 'voice-1',
    kind: 'media',
    start: 4000,
    disabled: false,
    name: null,
    gainDb: 0,
    fadeInMs: 0,
    fadeOutMs: 0,
    volume: [],
    source: { kind: 'asset', asset: SOUND_FILE },
    inPoint: 0,
    duration: 3000,
    stream: 0,
    loop: false,
    speed: 1,
    keepPitch: true,
  };
  job.timeline.audio.push({
    id: 'voice-track',
    kind: 'audio',
    name: '',
    group: null,
    locked: false,
    muted: false,
    volumeDb: 0,
    stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
    clips: [sound],
  });
  return job;
}

describe('checkExportJob', () => {
  it('accepts the sample job, with and without a range, and with media files', () => {
    expect(checkExportJob(sampleExportJob())).toBeNull();
    expect(checkExportJob(jobWithMedia())).toBeNull();
    const ranged = sampleExportJob();
    ranged.output.range = { start: 10_000, end: 20_000, fadeMs: 0 };
    expect(checkExportJob(ranged)).toBeNull();
  });

  it('refuses a range that is empty, backwards, off the frame grid or past the video', () => {
    const job = sampleExportJob();
    const attempts: [{ start: number; end: number; fadeMs?: number }, RegExp][] = [
      [{ start: 5000, end: 5000 }, /^output\.range\.end must be/],
      [{ start: 6000, end: 5000 }, /^output\.range\.end must be/],
      [{ start: -1, end: 5000 }, /^output\.range\.start must be/],
      // Frame 1 of 60 fps is at 16.667 ms.
      [{ start: 17, end: 5000 }, /^output\.range\.start must be a time on a frame/],
      [{ start: 1e9, end: 2e9 }, /^output\.range\./],
      [{ start: Number.NaN, end: 5000 }, /^output\.range\.start must be/],
    ];
    for (const [range, problem] of attempts) {
      job.output.range = { fadeMs: 0, ...range };
      expect(checkExportJob(job)).toMatch(problem);
    }
    // A start on a frame but after the video's end (a minute of play: the video ends sooner).
    job.output.range = { start: 5 * 3600 * 1000, end: 5 * 3600 * 1000 + 1000, fadeMs: 0 };
    expect(checkExportJob(job)).toBe('output.range.start must be before the end of the video');
    job.output.range = { start: 1000 / 6, end: 5000, fadeMs: 0 };
    expect(checkExportJob(job)).toBeNull();
    job.output.range = { start: 0, fadeMs: 0 } as { start: number; end: number; fadeMs: number };
    expect(checkExportJob(job)).toBe('output.range.end must be present');
    delete (job.output as { range?: unknown }).range;
    expect(checkExportJob(job)).toBe('output.range must be present');
  });

  it('requires the file list to be exactly the files the layout and the sound clips name', () => {
    const job = jobWithMedia();
    job.look.assets = [VIDEO_FILE, PICTURE_FILE];
    expect(checkExportJob(job)).toMatch(
      /^timeline\.audio\[\d+\]\.clips\[0\]\.source\.asset must be/,
    );
    job.look.assets = [VIDEO_FILE, SOUND_FILE];
    expect(checkExportJob(job)).toMatch(
      /^look\.assets must be a list with every file the job uses/,
    );
    job.look.assets = [
      VIDEO_FILE,
      PICTURE_FILE,
      SOUND_FILE,
      { ...SOUND_FILE, sha256: 'd'.repeat(64) },
    ];
    expect(checkExportJob(job)).toBe(
      'look.assets[3] must be a file the layout, a scene or a sound clip uses',
    );
    job.look.assets = [{ ...VIDEO_FILE, type: 'png' }, PICTURE_FILE, SOUND_FILE];
    expect(checkExportJob(job)).toBe('look.assets[0].type must be a kind of file its option takes');
  });

  it('does not look for the files: a job whose files are missing is valid', () => {
    expect(checkExportJob(jobWithMedia())).toBeNull();
  });

  it('refuses clips of the time line that name what the job does not have', () => {
    const job = jobWithMedia();
    (job.timeline.video[2]!.clips[0] as { elementId: string }).elementId = 'nothing';
    expect(checkExportJob(job)).toMatch(/^timeline\.video\[\d+\]\.clips\[0\]\.elementId must be/);
  });
});

describe('parseExportJob', () => {
  it('takes a valid job of the current version as it is', () => {
    const job = sampleExportJob();
    expect(parseExportJob(job)).toEqual({ job });
  });

  it('refuses a job of another format, saying which it is and which is read', () => {
    expect(EXPORT_JOB_VERSION).toBe(7);
    for (const version of [1, 2, 4, 5, 99]) {
      expect(parseExportJob({ ...sampleExportJob(), version })).toEqual({
        error: `This job was made by another version of osu-replay-director (format ${version}); this version reads format ${EXPORT_JOB_VERSION}.`,
      });
    }
  });

  it('refuses a job of the former format (a time line of segments)', () => {
    const former = { ...sampleExportJob(), version: 5, timeline: { clips: [], spans: [] } };
    expect('error' in parseExportJob(former)).toBe(true);
  });

  it('reports what is wrong with a job of the current version', () => {
    const job = sampleExportJob();
    job.look.gameplay.cursorSize = 9;
    expect(parseExportJob(job)).toEqual({
      error: 'look.gameplay.cursorSize must be a number from 0.5 to 2',
    });
    expect(parseExportJob(null)).toEqual({ error: 'job must be an object' });
  });
});

describe('jobElements', () => {
  it('gives every element its type and the file its asset option names', () => {
    const job = jobWithMedia();
    const elements = jobElements(job.look.layout, job.look.assets);
    expect(elements.get('cam')).toEqual({ type: 'video', asset: VIDEO_FILE, loop: false });
    expect(elements.get('logo')).toEqual({ type: 'image', asset: PICTURE_FILE, loop: false });
    expect(elements.get('playfield')).toEqual({ type: 'playfield', asset: null, loop: false });
  });
});

describe('findOfflineMedia', () => {
  it('finds the missing files that enabled clips use, with the clips', () => {
    const job = jobWithMedia();
    const found = findOfflineMedia(job, (hash) => hash === PICTURE_FILE.sha256);
    expect(found.files.map((file) => file.asset.name)).toEqual(['hand-cam.mp4', 'voice.webm']);
    expect([...found.names]).toEqual([
      [VIDEO_FILE.sha256, 'hand-cam.mp4'],
      [SOUND_FILE.sha256, 'voice.webm'],
    ]);
    // The disabled second clip of the camera is not a use; the unnamed audio track is "A" + place.
    expect(found.files[0]!.uses).toEqual([
      { clipId: 'cam-1', clip: 'cam', track: 'Cam', start: 2000, end: 7000 },
    ]);
    expect(found.files[1]!.uses).toEqual([
      {
        clipId: 'voice-1',
        clip: 'Sound',
        track: `A${job.timeline.audio.length}`,
        start: 4000,
        end: 7000,
      },
    ]);
  });

  it('finds nothing when every file is there, or when no enabled clip uses the missing one', () => {
    const job = jobWithMedia();
    expect(findOfflineMedia(job, () => true).files).toEqual([]);
    // Disable every clip that uses the camera's file, and its track's other uses.
    job.timeline.video[job.timeline.video.length - 2]!.clips[0]!.disabled = true;
    const none = findOfflineMedia(job, (hash) => hash !== VIDEO_FILE.sha256);
    expect(none.files).toEqual([]);
    expect(none.names.size).toBe(0);
  });

  it('ignores clips of disabled tracks and groups, and sound of muted tracks', () => {
    const job = jobWithMedia();
    job.timeline.video[job.timeline.video.length - 2]!.disabled = true;
    job.timeline.audio[job.timeline.audio.length - 1]!.muted = true;
    expect(findOfflineMedia(job, () => false).files.map((f) => f.asset.name)).toEqual(['logo.png']);
  });

  it('counts the video element file once for its picture and its linked sound', () => {
    const job = jobWithMedia();
    job.timeline.audio[job.timeline.audio.length - 1]!.clips.push({
      id: 'cam-sound',
      kind: 'media',
      start: 2000,
      disabled: false,
      name: 'Cam sound',
      gainDb: 0,
      fadeInMs: 0,
      fadeOutMs: 0,
      volume: [],
      source: { kind: 'element', elementId: 'cam' },
      inPoint: 0,
      duration: 1000,
      stream: 0,
      loop: false,
      speed: 1,
      keepPitch: true,
    });
    const found = findOfflineMedia(job, (hash) => hash !== VIDEO_FILE.sha256);
    expect(found.files).toHaveLength(1);
    expect(found.files[0]!.uses.map((use) => use.clipId)).toEqual(['cam-1', 'cam-sound']);
  });
});

/** A UTF-16 unit of a pair without the other half. */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

describe('offlineWarning', () => {
  it('is null without missing files and names them otherwise', () => {
    const job = jobWithMedia();
    expect(offlineWarning(findOfflineMedia(job, () => true))).toBeNull();
    expect(offlineWarning(findOfflineMedia(job, (hash) => hash !== VIDEO_FILE.sha256))).toBe(
      '1 media file was missing; placeholders were drawn: hand-cam.mp4',
    );
    expect(offlineWarning(findOfflineMedia(job, () => false))).toBe(
      '3 media files were missing; placeholders were drawn: hand-cam.mp4, logo.png, voice.webm',
    );
  });

  it('is cut where it would be too long for a message', () => {
    const job = jobWithMedia();
    job.look.assets = job.look.assets.map((asset) => ({ ...asset, name: 'x'.repeat(255) }));
    (job.timeline.audio[job.timeline.audio.length - 1]!.clips[0] as MediaAudioClip).source = {
      kind: 'asset',
      asset: job.look.assets[2]!,
    };
    const text = offlineWarning(findOfflineMedia(job, () => false))!;
    expect(text.length).toBe(600);
    expect(text.endsWith('…')).toBe(true);
  });

  it('is never cut inside a character made of two UTF-16 units', () => {
    // The names' length is odd or even, so that the cut falls on either half of a pair.
    for (const lead of ['', 'x']) {
      const job = jobWithMedia();
      job.look.assets = job.look.assets.map((asset) => ({
        ...asset,
        name: `${lead}${'😀'.repeat(120)}`,
      }));
      (job.timeline.audio[job.timeline.audio.length - 1]!.clips[0] as MediaAudioClip).source = {
        kind: 'asset',
        asset: job.look.assets[2]!,
      };
      const text = offlineWarning(findOfflineMedia(job, () => false))!;
      expect(LONE_SURROGATE.test(text)).toBe(false);
      expect(text.length).toBeLessThanOrEqual(600);
      expect(text.endsWith('…')).toBe(true);
      expect(text.length).toBeGreaterThanOrEqual(598);
    }
  });
});
