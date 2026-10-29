import { describe, expect, it } from 'vitest';
import { sampleExportJob, sampleReplayJob } from '../../../test-support/export-job.ts';
import { profileWithAsset, sampleProfile } from '../../../test-support/profiles.ts';
import { assetTypeOfBytes } from '../src/asset-magic.ts';
import { DEFAULT_PROGRAM_SETTINGS, DEFAULT_TRANSITION } from '../src/export/program.ts';
import { programFromTimeline, timelineFromProgram } from '../src/export/timeline.ts';
import type { Timeline } from '../src/export/timeline.ts';
import { checkExportJob } from '../src/export/validate.ts';
import { checkProfile } from '../src/profile/check-profile.ts';
import { applyProfileToJob, profileWithParts, skinByName } from '../src/profile/profile-parts.ts';
import { PROFILE_PARTS } from '../src/profile/profile.ts';
import type { TimelineDefaults } from '../src/profile/profile.ts';
import { withTimelineDefaults } from '../src/profile/timeline-defaults.ts';
import { sceneChoices } from '../src/scenes/scene-styles.ts';

/** What a profile keeps of `timeline`. */
function defaultsOf(timeline: Timeline): Omit<TimelineDefaults, 'transition'> {
  const { intro, outro, failure, hudContinuity } = programFromTimeline(timeline);
  return { intro, outro, failure, hudContinuity };
}

describe('profileWithParts', () => {
  it('keeps the parts chosen, and the files only with the layout', () => {
    const profile = profileWithAsset();
    const some = profileWithParts(profile, ['theme', 'export', 'thumb' as never]);
    expect(Object.keys(some.parts)).toEqual(['theme', 'export']);
    expect(some.assets).toEqual([]);
    expect(some.manifest).toEqual(profile.manifest);
    expect(checkProfile(some)).toBeNull();
    const all = profileWithParts(profile, PROFILE_PARTS);
    expect(all).toEqual(profile);
    // Nothing is shared.
    all.parts.theme!.accent = '#000000';
    expect(profile.parts.theme!.accent).toBe('#ff5fa2');
  });
});

describe('time line defaults', () => {
  it('take the cards, the failure, the HUD and the music, and keep the cuts and spans', () => {
    const timeline = timelineFromProgram({
      ...DEFAULT_PROGRAM_SETTINGS,
      segments: [
        { start: 1000, end: 5000, transition: { ...DEFAULT_TRANSITION, kind: 'fade' } },
        { start: 6000, end: 9000, transition: { ...DEFAULT_TRANSITION } },
      ],
    });
    timeline.spans = [
      { elementId: 'pp', clipId: 'player-card', start: 1000, end: 4500 },
      { elementId: 'pp', clipId: 'gameplay-1', start: 2000, end: null },
    ];
    const defaults = sampleProfile().parts.timeline!;
    const applied = withTimelineDefaults(timeline, defaults);
    const { transition: _transition, ...kept } = defaults;
    expect(defaultsOf(applied)).toEqual(kept);
    // The gameplay clips and the transition between them stay.
    expect(applied.clips.filter((clip) => clip.kind !== 'scene' && clip.kind !== 'fail')).toEqual(
      timeline.clips.filter((clip) => clip.kind !== 'scene' && clip.kind !== 'fail'),
    );
    // The player card is now 3 s long: its span is cut there.
    expect(applied.spans).toEqual([
      { elementId: 'pp', clipId: 'player-card', start: 1000, end: 3000 },
      { elementId: 'pp', clipId: 'gameplay-1', start: 2000, end: null },
    ]);
    const shorter = withTimelineDefaults(timeline, {
      ...defaults,
      intro: { ...defaults.intro, playerCard: { enabled: true, durationMs: 1000 } },
    });
    expect(shorter.spans.map((span) => span.clipId)).toEqual(['gameplay-1']);
  });
});

describe('applyProfileToJob', () => {
  it('gives the job every part of the profile', () => {
    const profile = sampleProfile();
    const job = applyProfileToJob(sampleExportJob(), profile, 'imported:some-skin');
    expect(checkExportJob(job)).toBeNull();
    expect(job.look.layout).toEqual(profile.parts.layout);
    expect(job.look.theme).toEqual(profile.parts.theme);
    expect(sceneChoices(job.look.scenes)).toEqual(sceneChoices(profile.parts.scenes!));
    expect(job.look.skinId).toBe('imported:some-skin');
    expect(job.look.gameplay).toEqual(profile.parts.skin!.gameplay);
    expect(job.source.kind === 'auto' && job.source.cursor).toEqual(profile.parts.cursor!.auto);
    expect(job.video).toEqual(profile.parts.export!.video);
    expect(job.audio).toEqual(profile.parts.export!.audio);
    expect(job.output.fileNameTemplate).toBe('{player} - {title}');
    const { transition: _transition, ...kept } = profile.parts.timeline!;
    expect(defaultsOf(job.timeline)).toEqual(kept);
  });

  it('leaves what the profile lacks, and a replay its cursor', () => {
    const base = sampleReplayJob();
    const profile = profileWithParts(sampleProfile(), ['theme', 'cursor']);
    const job = applyProfileToJob(base, profile, 'unused');
    expect(job).toEqual({ ...base, look: { ...base.look, theme: profile.parts.theme } });
  });

  it('lists the files the layout still uses', () => {
    const profile = profileWithAsset();
    const job = applyProfileToJob(sampleExportJob(), profile, 'builtin:clean');
    // The element of a style this version lacks falls back, and its file option goes with it.
    expect(job.look.assets).toEqual([]);
    expect(checkExportJob(job)).toBeNull();
  });
});

describe('skinByName', () => {
  it('finds a skin by its name, in any case', () => {
    const skins = [
      { id: 'a', name: 'skin' },
      { id: 'b', name: 'Skin' },
    ];
    expect(skinByName(skins, 'Skin')?.id).toBe('b');
    expect(skinByName(skins, 'SKIN')?.id).toBe('a');
    expect(skinByName(skins, 'Other')).toBeNull();
  });
});

describe('assetTypeOfBytes', () => {
  const bytes = (...values: (number | string)[]) =>
    new Uint8Array(
      values.flatMap((value) =>
        typeof value === 'string' ? [...value].map((c) => c.charCodeAt(0)) : [value],
      ),
    );
  it('tells each kind by its first bytes', () => {
    expect(assetTypeOfBytes(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a))).toBe('png');
    expect(assetTypeOfBytes(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg');
    expect(assetTypeOfBytes(bytes('RIFF', 0, 0, 0, 0, 'WEBP'))).toBe('webp');
    expect(assetTypeOfBytes(bytes('RIFF', 0, 0, 0, 0, 'WAVE'))).toBeNull();
    expect(assetTypeOfBytes(bytes('GIF89a'))).toBe('gif');
    expect(assetTypeOfBytes(bytes('GIF87a'))).toBe('gif');
    expect(assetTypeOfBytes(bytes(0, 0, 0, 0x20, 'ftypisom'))).toBe('mp4');
    expect(assetTypeOfBytes(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe('webm');
    expect(assetTypeOfBytes(bytes('<svg'))).toBeNull();
    expect(assetTypeOfBytes(bytes(0x89, 'PN'))).toBeNull();
  });
});
