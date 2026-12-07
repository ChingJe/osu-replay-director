/**
 * The skin fields of the clips as stored: what the checks accept and refuse, that a job that
 * lacks them is read as it was drawn, that splitting gives each half its own copy, and that
 * a layout preset keeps and checks them.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { parseExportJob, readLayoutPresetJson } from '../src/index.ts';
import type { ExportJob } from '../src/index.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { skinClipsOf } from '../src/edit/clip-skins.ts';
import type { AudioClip, EditTimeline, VideoClip } from '../src/edit/edit-timeline.ts';
import { gameSoundClipsOf, playfieldClipsOf } from '../src/edit/playfield-look.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  audioTrack,
  element,
  fail,
  gameplay,
  playAudio,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';

const problem = (value: EditTimeline): string | null =>
  editTimelineProblem(value, { looks: 'stored', assets: [] });

function base(): EditTimeline {
  return timeline({
    video: [
      videoTrack('playfield', [gameplay('g1', 0, 1000, 21_000), fail('f1', 20_000)]),
      videoTrack('hud', [element('s1', 'score', 0, 20_000, { styleId: 'builtin:score.skin' })]),
    ],
    audio: [audioTrack('game', [playAudio('p1', 0, 1000, 21_000)])],
  });
}

describe('the checks of the skin fields', () => {
  it('accept a time line with and without them', () => {
    expect(problem(base())).toBeNull();
    const made = base();
    const [f1] = made.video[0]!.clips.filter((clip) => clip.kind === 'fail');
    if (f1?.kind === 'fail') f1.look = { ...playfieldClipsOf(made)[0]!.look };
    Object.assign(made.video[1]!.clips[0]!, { skinId: 'builtin:flat', ignoreBeatmapSkin: true });
    gameSoundClipsOf(made)[0]!.skinId = 'builtin:neon';
    expect(problem(made)).toBeNull();
  });

  it('refuse a skin that is not a library id, a switch that is not on or off and a look that is not one', () => {
    const wrong = (change: (value: EditTimeline) => void): string | null => {
      const made = base();
      change(made);
      return problem(made);
    };
    expect(wrong((v) => ((v.audio[0]!.clips[0] as { skinId?: unknown }).skinId = 'no id'))).toMatch(
      /skinId/,
    );
    expect(wrong((v) => ((v.audio[0]!.clips[0] as { skinId?: unknown }).skinId = 3))).toMatch(
      /skinId/,
    );
    expect(
      wrong(
        (v) =>
          ((v.video[1]!.clips[0] as { ignoreBeatmapSkin?: unknown }).ignoreBeatmapSkin = 'yes'),
      ),
    ).toMatch(/ignoreBeatmapSkin/);
    expect(
      wrong(
        (v) => ((v.video[0]!.clips[1] as { look?: unknown }).look = { skinId: 'builtin:flat' }),
      ),
    ).toMatch(/look/);
    expect(
      wrong((v) => {
        (v.video[0]!.clips[1] as { look?: unknown }).look = {
          ...playfieldClipsOf(v)[0]!.look,
          cursorSize: 9,
        };
      }),
    ).toMatch(/look\.cursorSize/);
  });

  it('refuse a switch on a clip that has no such field', () => {
    const made = base();
    (made.video[0]!.clips[0] as { ignoreBeatmapSkin?: unknown }).ignoreBeatmapSkin = true;
    expect(problem(made)).not.toBeNull();
  });
});

describe('a job made before the clips kept their own skin', () => {
  /** The sample job with the failure effects', game sound clips' and skin elements' skins taken out. */
  function oldJob(): ExportJob {
    const job = sampleExportJob();
    for (const clip of skinClipsOf(job.timeline, BUILTIN_STYLES)) {
      if (clip.kind === 'element') {
        delete clip.skinId;
        delete clip.ignoreBeatmapSkin;
      } else if (clip.kind === 'gameplayAudio') delete clip.skinId;
      else if (clip.kind === 'fail') delete clip.look;
    }
    return job;
  }

  it('is read with the first playfield clip’s skin on each of them, the job given being left as it is', () => {
    const job = oldJob();
    const before = JSON.stringify(job);
    const parsed = parseExportJob(job);
    if (!('job' in parsed)) throw new Error(parsed.error);
    expect(JSON.stringify(job)).toBe(before);
    const first = playfieldClipsOf(parsed.job.timeline)[0]!.look;
    const kept = skinClipsOf(parsed.job.timeline, BUILTIN_STYLES);
    expect(kept.length).toBeGreaterThan(1);
    for (const clip of kept) {
      if (clip.kind === 'element') expect(clip.skinId, clip.id).toBe(first.skinId);
      if (clip.kind === 'gameplayAudio') expect(clip.skinId, clip.id).toBe(first.skinId);
      if (clip.kind === 'fail') expect(clip.look, clip.id).toEqual(first);
    }
  });

  it('is given back as it is when every clip has its skin', () => {
    const parsed = parseExportJob(sampleExportJob());
    if (!('job' in parsed)) throw new Error(parsed.error);
    const again = parseExportJob(parsed.job);
    expect('job' in again && again.job).toBe(parsed.job);
  });
});

describe('splitting a clip', () => {
  it('gives each half its own copy of the skin, and a change to one half leaves the other', () => {
    const made = base();
    for (const clip of skinClipsOf(made, BUILTIN_STYLES)) {
      if (clip.kind === 'element')
        Object.assign(clip, { skinId: 'builtin:flat', ignoreBeatmapSkin: false });
      if (clip.kind === 'gameplayAudio') clip.skinId = 'builtin:flat';
    }
    // (A failure effect is one piece and is not split.)
    const split = ok(made, { op: 'split', clips: ['s1', 'p1', 'g1'], at: 10_000, alone: true });
    const all = [...split.timeline.video, ...split.timeline.audio].flatMap(
      (track): (VideoClip | AudioClip)[] => track.clips,
    );
    for (const id of ['s1', 'p1', 'g1']) {
      const left = clipOf(split.timeline, id)!;
      const right = all.find(
        (clip) => clip.id !== id && clip.kind === left.kind && clip.start > left.start,
      );
      expect(right, id).toBeDefined();
      expect(JSON.stringify(skinOf(right!))).toBe(JSON.stringify(skinOf(left)));
      const changed = ok(split.timeline, {
        op: 'setClipSkin',
        clips: [right!.id],
        skinId: 'builtin:neon',
      });
      expect(JSON.stringify(skinOf(clipOf(changed.timeline, id)!))).toBe(
        JSON.stringify(skinOf(left)),
      );
      expect(skinOf(clipOf(changed.timeline, right!.id)!)).toMatchObject({
        skinId: 'builtin:neon',
      });
    }
  });
});

/** The fields of `clip` that are its skin. */
function skinOf(clip: { kind: string }): unknown {
  const value = clip as unknown as Record<string, unknown> & { look?: { skinId: string } };
  return clip.kind === 'playfield'
    ? value.look
    : { skinId: value.skinId, ignoreBeatmapSkin: value.ignoreBeatmapSkin };
}

describe('a layout preset', () => {
  const text = readFileSync(
    fileURLToPath(new URL('./fixtures/format-2/layout-preset.json', import.meta.url)),
    'utf-8',
  );
  const withSwitch = (value: unknown): string => {
    const preset = JSON.parse(text) as {
      parts: { tracks: { video: { clips?: Record<string, unknown>[] }[] } };
    };
    const clip = preset.parts.tracks.video
      .flatMap((track) => track.clips ?? [])
      .find((entry) => String(entry.styleId).endsWith('.skin'))!;
    clip.ignoreBeatmapSkin = value;
    return JSON.stringify(preset);
  };

  it('keeps the switch of a skin element', () => {
    const read = readLayoutPresetJson(withSwitch(true));
    if (!('layoutPreset' in read)) throw new Error('not read');
    expect(JSON.stringify(read.layoutPreset.parts.tracks)).toContain('"ignoreBeatmapSkin":true');
  });

  it('refuses a switch that is not on or off', () => {
    expect('error' in readLayoutPresetJson(withSwitch('yes'))).toBe(true);
  });
});
