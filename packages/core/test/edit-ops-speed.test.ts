import { describe, expect, it } from 'vitest';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline, ElementClip, MediaAudioClip } from '../src/edit/edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import type { VideoLayout } from '../src/layout/layout.ts';
import { audioTrack, element, media, timeline, videoTrack } from './edit-fixtures.ts';
import { CTX, LAYOUT, clipOf, ok, refused, scenario } from './edit-ops-fixtures.ts';

const FILE = 'f'.repeat(64);

/** The test layout with `custom-video` playing a 10 s file once (no loop). */
function layoutWithFile(loop: boolean): VideoLayout {
  return {
    ...LAYOUT,
    elements: LAYOUT.elements.map((entry) =>
      entry.id === 'custom-video'
        ? { ...entry, options: { ...entry.options, file: FILE, loop } }
        : entry,
    ),
  };
}

const WITH_LENGTH: EditContext = { ...CTX, mediaLengths: new Map([[FILE, 10_000]]) };

const speed = (
  clips: string[],
  value: number,
  mode: 'chained' | { duration: number } = 'chained',
  extra: Partial<Extract<TimelineEdit, { op: 'setClipSpeed' }>> = {},
): TimelineEdit => ({ op: 'setClipSpeed', clips, speed: value, mode, alone: false, ...extra });

const video = (tl: EditTimeline, id: string) => clipOf(tl, id) as ElementClip;
const sound = (tl: EditTimeline, id: string) => clipOf(tl, id) as MediaAudioClip;

/** Applies against `layout`, which must succeed; the result must be valid and the input unchanged. */
function okOn(tl: EditTimeline, layout: VideoLayout, edit: TimelineEdit) {
  const before = JSON.stringify(tl);
  const result = applyEdit(tl, layout, edit, WITH_LENGTH);
  expect(JSON.stringify(tl)).toBe(before);
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  expect(editTimelineProblem(result.timeline, { layout, assets: [] })).toBeNull();
  return result;
}

describe('setClipSpeed', () => {
  it('chained: keeps the source range, so the length follows (and the linked sound too)', () => {
    const result = ok(scenario(), speed(['v1'], 0.5));
    expect(video(result.timeline, 'v1')).toMatchObject({ start: 30_000, duration: 16_000 });
    expect(video(result.timeline, 'v1').media).toEqual({ inPoint: 0, speed: 0.5 });
    expect(sound(result.timeline, 'm1')).toMatchObject({ duration: 16_000, speed: 0.5 });
    expect(result.label).toBe('Speed 50 % ‘video’');
    expect(result.select).toEqual(['v1']);
  });

  it('chained from a clip that already has a speed keeps its source range', () => {
    const base = scenario();
    video(base, 'v1').media.speed = 2; // 8 s of video show 16 s of the file
    const result = ok(base, speed(['v1'], 4));
    expect(video(result.timeline, 'v1').duration).toBe(4000);
    expect(video(result.timeline, 'v1').media.inPoint).toBe(0);
  });

  it('duration mode: keeps the length asked for and shows more of the file', () => {
    const result = ok(scenario(), speed(['v1'], 2, { duration: 3000 }));
    const clip = video(result.timeline, 'v1');
    expect([clip.duration, clip.media.speed]).toEqual([3000, 2]);
    expect(sound(result.timeline, 'm1')).toMatchObject({ duration: 3000, speed: 2 });
  });

  it('rounds the length to the frame grid', () => {
    const result = ok(scenario(), speed(['v1'], 3));
    expect(video(result.timeline, 'v1').duration % CTX.frameMs).toBe(0);
    expect(video(result.timeline, 'v1').duration).toBeCloseTo(2660, -1);
  });

  it('Alt (alone) changes only the clip itself', () => {
    const result = ok(scenario(), speed(['v1'], 0.5, 'chained', { alone: true }));
    expect(video(result.timeline, 'v1').duration).toBe(16_000);
    expect(sound(result.timeline, 'm1')).toMatchObject({ duration: 8000, speed: 1 });
  });

  it('changes the sound alone and keepPitch, as one step', () => {
    const result = ok(scenario(), speed(['m1'], 1.5, 'chained', { keepPitch: false, alone: true }));
    expect(sound(result.timeline, 'm1')).toMatchObject({ speed: 1.5, keepPitch: false });
    expect(sound(result.timeline, 'm1').duration).toBeCloseTo(5340, -1);
    expect(video(result.timeline, 'v1').media.speed).toBe(1);
  });

  it('changes keepPitch of the linked sound when the picture is set', () => {
    const result = ok(scenario(), speed(['v1'], 1.5, 'chained', { keepPitch: false }));
    expect(sound(result.timeline, 'm1').keepPitch).toBe(false);
  });

  it('stops at the next clip of the track and says so', () => {
    const base = scenario();
    base.video[2]!.clips.push(element('v2', 'custom-video', 40_000, 2000));
    const result = applyEdit(base, LAYOUT, speed(['v1'], 0.5), CTX);
    if (!result.ok) throw new Error(result.reason);
    expect(video(result.timeline, 'v1').duration).toBe(10_000);
    expect(sound(result.timeline, 'm1').duration).toBe(10_000);
    expect(result.cutShort).toBe(true);
    // Nothing else moved.
    expect(video(result.timeline, 'v2').start).toBe(40_000);
  });

  it("stops at the next clip of the partner's track: a linked pair has one length", () => {
    const base = scenario();
    base.audio[1]!.clips.push(
      media('m2', 40_000, 1000, { source: { kind: 'element', elementId: 'custom-video' } }),
    );
    // m2 begins 2 s after the pair ends: the pair stops there, the video too.
    const result = applyEdit(base, LAYOUT, speed(['v1'], 0.5), CTX);
    if (!result.ok) throw new Error(result.reason);
    expect(video(result.timeline, 'v1').duration).toBe(10_000);
    expect(sound(result.timeline, 'm1').duration).toBe(10_000);
    expect(result.cutShort).toBe(true);
  });

  it('is not cut short when it fits', () => {
    const result = applyEdit(scenario(), LAYOUT, speed(['v1'], 0.5), CTX);
    expect(result.ok && result.cutShort).toBeFalsy();
  });

  it('stops at the end of the file, unless the clip loops', () => {
    const base = timeline({
      video: [
        videoTrack('cam', [
          element('v1', 'custom-video', 0, 4000, { media: { inPoint: 2000, speed: 1 } }),
        ]),
      ],
    });
    // Asking for 20 s at normal speed: 8 s of the 10 s file are left after the in-point.
    const once = applyEdit(
      base,
      layoutWithFile(false),
      speed(['v1'], 1, { duration: 20_000 }),
      WITH_LENGTH,
    );
    if (!once.ok) throw new Error(once.reason);
    expect(video(once.timeline, 'v1').duration).toBe(8000);
    expect(once.cutShort).toBe(true);
    // At 2x the 8 s left last 4 s.
    const fast = applyEdit(
      base,
      layoutWithFile(false),
      speed(['v1'], 2, { duration: 20_000 }),
      WITH_LENGTH,
    );
    if (!fast.ok) throw new Error(fast.reason);
    expect(video(fast.timeline, 'v1').duration).toBe(4000);
    // A looping video has no end.
    const looped = okOn(base, layoutWithFile(true), speed(['v1'], 1, { duration: 20_000 }));
    expect(video(looped.timeline, 'v1').duration).toBe(20_000);
    expect(looped.cutShort).toBeUndefined();
  });

  it('refuses clips without a speed, a speed out of range and a clip that has no room', () => {
    const base = scenario();
    expect(refused(base, speed(['g1'], 2))).toMatch(/has no speed/);
    expect(refused(base, speed(['e1'], 2))).toMatch(/has no speed/);
    expect(refused(base, speed(['pa1'], 2))).toMatch(/has no speed/);
    expect(refused(base, speed(['v1'], 0.05))).toMatch(/from 10 % to 1000 %/);
    expect(refused(base, speed(['v1'], 11))).toMatch(/from 10 % to 1000 %/);
    expect(refused(base, speed(['v1'], 2, { duration: 10 }))).toMatch(/at least 0.10 s/);
    expect(refused(base, speed(['v1'], 1))).toBe('Nothing to change');
    expect(refused(base, speed([], 2))).toMatch(/Select a clip/);
    expect(refused(base, speed(['v1'], 1, { duration: 50 }))).toMatch(/at least 0.10 s/);
    expect(refused(base, speed(['v1'], 10, { duration: 80 }))).toMatch(/at least 0.10 s/);
  });

  it("refuses on a locked track, the partner's too", () => {
    const lockedVideo = scenario();
    lockedVideo.video[2]!.locked = true;
    expect(refused(lockedVideo, speed(['v1'], 2))).toMatch(/is locked/);
    const lockedSound = scenario();
    lockedSound.audio[1]!.locked = true;
    expect(refused(lockedSound, speed(['v1'], 2))).toMatch(/locked/);
    // Alt leaves the locked partner alone.
    ok(lockedSound, speed(['v1'], 2, 'chained', { alone: true }));
  });

  it('gives each unlinked clip of the selection its own length', () => {
    const base = scenario();
    base.video[2]!.clips.push(element('v3', 'custom-video', 50_000, 4000));
    const result = ok(base, speed(['v1', 'v3'], 2));
    expect([video(result.timeline, 'v1').duration, video(result.timeline, 'v3').duration]).toEqual([
      4000, 2000,
    ]);
  });

  it('is one step: the input is untouched and one result comes back', () => {
    const base = scenario();
    const before = JSON.stringify(base);
    const result = applyEdit(base, LAYOUT, speed(['v1'], 0.5), CTX);
    expect(result.ok && result.history).toBe(true);
    expect(JSON.stringify(base)).toBe(before);
  });

  it('keeps the audio track valid with a fade longer than the new length', () => {
    const base = scenario();
    video(base, 'v1').fadeInMs = 3000;
    video(base, 'v1').fadeOutMs = 3000;
    const result = ok(base, speed(['v1'], 4));
    const clip = video(result.timeline, 'v1');
    expect(clip.fadeInMs + clip.fadeOutMs).toBeLessThanOrEqual(clip.duration);
  });
});

describe('setClipSpeed leaves the geometry alone when only the pitch or nothing changes', () => {
  it('a pitch change alone touches no length, even one off the frame grid', () => {
    const base = scenario();
    video(base, 'v1').duration = 8010;
    sound(base, 'm1').duration = 8010;
    const result = ok(base, speed(['m1'], 1, 'chained', { keepPitch: false, alone: true }));
    expect(sound(result.timeline, 'm1')).toMatchObject({ keepPitch: false, duration: 8010 });
    expect(video(result.timeline, 'v1').duration).toBe(8010);
  });

  it('the same speed asked again changes no length', () => {
    const base = scenario();
    video(base, 'v1').media.speed = 1.5;
    sound(base, 'm1').speed = 1.5;
    video(base, 'v1').duration = 8010;
    sound(base, 'm1').duration = 8010;
    const again = refused(base, speed(['v1'], 1.5));
    expect(again).toBe('Nothing to change');
    const withPitch = ok(base, speed(['v1'], 1.5, 'chained', { keepPitch: false }));
    expect(video(withPitch.timeline, 'v1').duration).toBe(8010);
    expect(sound(withPitch.timeline, 'm1')).toMatchObject({ duration: 8010, keepPitch: false });
  });

  it('a clip held past the end of its file is not cut back by a speed that shortens it', () => {
    // 10 s file, in point 2 s: 8 s are left, but the clip lasts 12 s (its last frame is held).
    const base = timeline({
      video: [
        videoTrack('cam', [
          element('v1', 'custom-video', 0, 12_000, { media: { inPoint: 2000, speed: 1 } }),
        ]),
      ],
    });
    const result = okOn(base, layoutWithFile(false), speed(['v1'], 2));
    // Chained: 12 s of video show 12 s of file; at 2x they take 6 s. The 8 s of file left at 2x
    // would last 4 s, but a clip that gets shorter is not clamped to it.
    expect(video(result.timeline, 'v1').duration).toBe(6000);
    expect(result.cutShort).toBeUndefined();
    // Growing it is stopped at the end of the file.
    const grown = okOn(base, layoutWithFile(false), speed(['v1'], 2, { duration: 20_000 }));
    expect(video(grown.timeline, 'v1').duration).toBe(12_000);
  });
});

describe('the in-point with a speed', () => {
  const trimEdit = (clip: string, to: number, alone = false): TimelineEdit => ({
    op: 'trim',
    clips: [clip],
    edge: 'start',
    to,
    alone,
  });

  it('trimming the start advances the in-point by the cut times the speed', () => {
    const base = scenario();
    video(base, 'v1').media.speed = 2;
    const result = ok(base, trimEdit('v1', 32_000, true));
    expect(video(result.timeline, 'v1').media.inPoint).toBe(4000);
    expect(video(result.timeline, 'v1').duration).toBe(6000);
  });

  it('trimming a sound with a speed does the same', () => {
    const base = scenario();
    sound(base, 'm1').speed = 1.5;
    const result = ok(base, trimEdit('m1', 32_000, true));
    expect(sound(result.timeline, 'm1').inPoint).toBe(3000);
  });

  it('extending the start earlier gives the file time back at the speed', () => {
    const base = scenario();
    const v1 = video(base, 'v1');
    v1.media = { inPoint: 6000, speed: 2 };
    base.video[2]!.clips[0] = v1;
    const result = ok(base, trimEdit('v1', 29_000, true));
    expect(video(result.timeline, 'v1').media.inPoint).toBe(4000);
  });

  it('splitting cuts the file at the cut times the speed, and both halves keep the speed', () => {
    const base = scenario();
    video(base, 'v1').media = { inPoint: 1000, speed: 2 };
    sound(base, 'm1').inPoint = 1000;
    sound(base, 'm1').speed = 2;
    const result = ok(base, { op: 'split', clips: ['v1'], at: 33_000, alone: false });
    const halves = result.timeline.video[2]!.clips as ElementClip[];
    expect(
      halves.map((clip) => [clip.start, clip.duration, clip.media.inPoint, clip.media.speed]),
    ).toEqual([
      [30_000, 3000, 1000, 2],
      [33_000, 5000, 7000, 2],
    ]);
    const sounds = result.timeline.audio[1]!.clips as MediaAudioClip[];
    expect(sounds.map((clip) => [clip.inPoint, clip.speed])).toEqual([
      [1000, 2],
      [7000, 2],
    ]);
  });

  it('keeps the origin of a start trim for an element without a file: speed 1 changes nothing', () => {
    const base = timeline({
      video: [videoTrack('over', [element('e1', 'custom-text', 5000, 3000)])],
      audio: [audioTrack('a', [])],
    });
    const result = ok(base, trimEdit('e1', 6000, true));
    expect(video(result.timeline, 'e1').media.inPoint).toBe(1000);
  });
});
