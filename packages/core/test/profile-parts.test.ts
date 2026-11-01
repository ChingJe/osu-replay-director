import { describe, expect, it } from 'vitest';
import { sampleExportJob, sampleReplayJob } from '../../../test-support/export-job.ts';
import { profileWithAsset, sampleProfile } from '../../../test-support/profiles.ts';
import { assetTypeOfBytes } from '../src/asset-magic.ts';
import { DEFAULT_PROGRAM_SETTINGS, DEFAULT_TRANSITION } from '../src/export/program.ts';
import { timelineFromProgram } from '../src/export/timeline.ts';
import { checkExportJob } from '../src/export/validate.ts';
import { checkProfile } from '../src/profile/check-profile.ts';
import { profileChanges } from '../src/profile/profile-changes.ts';
import { applyProfileToJob, profileWithParts, skinByName } from '../src/profile/profile-parts.ts';
import { PROFILE_PARTS } from '../src/profile/profile.ts';
import { timelineDefaults, withTimelineDefaults } from '../src/profile/timeline-defaults.ts';
import { sceneChoices } from '../src/scenes/scene-styles.ts';
import { applyTemplate, newElement } from '../src/thumbnail/edit.ts';

describe('profileWithParts', () => {
  it('keeps the parts chosen, and the files only with the layout', () => {
    const profile = profileWithAsset();
    const some = profileWithParts(profile, ['theme', 'export', 'thumbnail' as never]);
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

describe('the thumbnail part', () => {
  it('packs the pictures its elements show, and only with the part', () => {
    const profile = sampleProfile();
    const hash = 'f'.repeat(64);
    const avatar = profile.parts.thumb!.elements.find((element) => element.id === 'avatar')!;
    Object.assign(avatar, { source: { sha256: hash, type: 'png', name: 'me.png' } });
    profile.assets = [{ sha256: hash, type: 'png', name: 'me.png', bytes: 10 }];
    expect(checkProfile(profile)).toBeNull();
    expect(profileWithParts(profile, ['thumb']).assets).toEqual(profile.assets);
    expect(profileWithParts(profile, ['layout', 'youtube']).assets).toEqual([]);
    expect(checkProfile(profileWithParts(profile, ['layout']))).toBeNull();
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
    expect(timelineDefaults(applied, defaults.transition)).toEqual(defaults);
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
    const base = sampleExportJob();
    base.video = { ...base.video, fps: profile.parts.export!.video.fps };
    const job = applyProfileToJob(base, profile, 'imported:some-skin');
    expect(checkExportJob(job)).toBeNull();
    // The layout and the time line are the job's own: its clips refer to them.
    expect(job.look.layout).toEqual(sampleExportJob().look.layout);
    expect(job.timeline).toEqual(sampleExportJob().timeline);
    expect(job.look.theme).toEqual(profile.parts.theme);
    expect(sceneChoices(job.look.scenes)).toEqual(sceneChoices(profile.parts.scenes!));
    expect(job.look.skinId).toBe('imported:some-skin');
    expect(job.look.gameplay).toEqual(profile.parts.skin!.gameplay);
    expect(job.source.kind === 'auto' && job.source.cursor).toEqual(profile.parts.cursor!.auto);
    expect(job.video).toEqual(profile.parts.export!.video);
    expect(job.audio).toEqual(profile.parts.export!.audio);
    expect(job.output.fileNameTemplate).toBe('{player} - {title}');
  });

  it('refuses a profile whose frame rate is not the job’s, as its time line is cut at the job’s frames', () => {
    const profile = sampleProfile();
    const job = sampleExportJob();
    job.video = { ...job.video, fps: profile.parts.export!.video.fps === 60 ? 30 : 60 };
    expect(() => applyProfileToJob(job, profile, 'imported:some-skin')).toThrow(
      /frame rate \(\d+ fps\) is not the job's \(\d+ fps\)/,
    );
    // The job is left as it was.
    expect(job.video.fps).toBe(profile.parts.export!.video.fps === 60 ? 30 : 60);
    // A profile without the export part leaves the job's video alone, whatever its rate.
    const withoutExport = profileWithParts(profile, ['theme']);
    expect(applyProfileToJob(job, withoutExport, 'unused').video).toEqual(job.video);
  });

  it('leaves what the profile lacks, and a replay its cursor', () => {
    const base = sampleReplayJob();
    const profile = profileWithParts(sampleProfile(), ['theme', 'cursor']);
    const job = applyProfileToJob(base, profile, 'unused');
    expect(job).toEqual({ ...base, look: { ...base.look, theme: profile.parts.theme } });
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

describe('profileChanges', () => {
  it('is empty for the same look, whatever the order of the keys', () => {
    const profile = sampleProfile();
    const reversed = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(reversed)
        : typeof value === 'object' && value !== null
          ? Object.fromEntries(
              Object.entries(value)
                .reverse()
                .map(([key, entry]) => [key, reversed(entry)]),
            )
          : value;
    expect(profileChanges(profile.parts, profile.parts)).toEqual([]);
    expect(profileChanges(profile.parts, reversed(profile.parts) as typeof profile.parts)).toEqual(
      [],
    );
  });

  it('says what changed, part by part', () => {
    const saved = sampleProfile().parts;
    const now = structuredClone(saved);
    now.layout!.elements[1]!.rect = { x: 1, y: 2, width: 3, height: 4 };
    now.layout!.elements.pop();
    now.theme!.accent = '#00ff00';
    now.theme!.card.radius = 0;
    now.scenes!.results = { ...saved.scenes!.playerCard, styleId: 'builtin:results.classic' };
    now.timeline!.intro.beatmapCard = { enabled: true, durationMs: 6000 };
    now.timeline!.failure.style = 'classic';
    now.skin!.name = 'Another';
    now.skin!.gameplay.backgroundDim = 0.5;
    now.cursor = { auto: { ...now.cursor!.auto, style: 'dancer' } };
    now.export!.video.fps = 60;
    now.export!.audio.music = 40;
    now.thumb = applyTemplate(now.thumb!, 'bold');
    now.thumb.elements.push(newElement('text', 'user-1', 'Note'));
    now.thumb.fields = {};
    now.youtube!.title = 'x';
    expect(profileChanges(saved, now)).toEqual([
      {
        part: 'layout',
        label: 'Layout',
        from: '',
        to: '1 element changed, 1 element taken out',
      },
      { part: 'theme', label: 'Accent colour', from: '#ff5fa2', to: '#00ff00' },
      { part: 'theme', label: 'Widget look', from: '', to: 'card' },
      { part: 'scenes', label: 'Results', from: 'Showcase', to: 'Top plays' },
      { part: 'timeline', label: 'Beatmap card', from: 'off', to: '6 s' },
      { part: 'timeline', label: 'Failure screen', from: 'freeze', to: 'classic' },
      { part: 'skin', label: 'Skin', from: 'Some Skin', to: 'Another' },
      { part: 'skin', label: 'Background dim', from: '0.8', to: '0.5' },
      { part: 'cursor', label: 'Auto cursor', from: 'natural', to: 'dancer' },
      { part: 'export', label: 'Frame rate', from: '30', to: '60' },
      { part: 'export', label: 'Music volume', from: '70', to: '40' },
      { part: 'thumb', label: 'Thumbnail template', from: 'minimal', to: 'bold' },
      {
        part: 'thumb',
        label: 'Thumbnail',
        from: '',
        to: '7 elements changed, 5 elements added, 2 elements taken out, order changed',
      },
      { part: 'thumb', label: 'Thumbnail values', from: '', to: 'changed' },
      { part: 'youtube', label: 'YouTube title', from: '', to: 'changed' },
    ]);
  });

  it('counts only the parts the profile has', () => {
    const saved = profileWithParts(sampleProfile(), ['theme']).parts;
    const { skin: _skin, ...now } = sampleProfile().parts;
    expect(profileChanges(saved, now)).toEqual([]);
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
    expect(assetTypeOfBytes(bytes('RIFF', 0, 0, 0, 0, 'WAVE'))).toBe('wav');
    expect(assetTypeOfBytes(bytes('RIFF', 0, 0, 0, 0, 'AVI '))).toBeNull();
    expect(assetTypeOfBytes(bytes('GIF89a'))).toBe('gif');
    expect(assetTypeOfBytes(bytes('GIF87a'))).toBe('gif');
    expect(assetTypeOfBytes(bytes(0, 0, 0, 0x20, 'ftypisom'))).toBe('mp4');
    expect(assetTypeOfBytes(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe('webm');
    expect(assetTypeOfBytes(bytes('<svg'))).toBeNull();
    expect(assetTypeOfBytes(bytes(0x89, 'PN'))).toBeNull();
  });
});
