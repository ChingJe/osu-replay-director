import { describe, expect, it } from 'vitest';
import { linkOffset } from '../src/edit/links.ts';
import type {
  EditTimeline,
  ElementClip,
  GameplayAudioClip,
  GameplayClip,
  MediaAudioClip,
} from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { fail, media } from './edit-fixtures.ts';
import { clipOf, CTX, ok, refused, scenario } from './edit-ops-fixtures.ts';

function locked(timeline: EditTimeline, trackId: string): EditTimeline {
  const copy = structuredClone(timeline);
  [...copy.video, ...copy.audio].find((track) => track.id === trackId)!.locked = true;
  return copy;
}

/** The scenario without the link of the video clip `v1`. */
function unlinked(): EditTimeline {
  return ok(scenario(), { op: 'unlink', clip: 'v1' }).timeline;
}

describe('link and unlink', () => {
  it('unlinks from either side, leaving the clips where they are', () => {
    const result = ok(scenario(), { op: 'unlink', clip: 'm1' });
    expect(result.timeline.links.map((link) => link.id)).toEqual(['link-g1', 'link-g2']);
    expect(result.label).toBe('Unlink ‘Video sound’ from ‘video’');
    expect(clipOf(result.timeline, 'm1')!.start).toBe(30_000);
  });

  it('refuses to unlink a clip that has no link', () => {
    expect(refused(scenario(), { op: 'unlink', clip: 'e1' })).toBe('‘text’ is not linked');
  });

  it('links a natural pair with sync 0 and keeps an offset it already has', () => {
    const apart = ok(unlinked(), { op: 'move', clips: ['m1'], delta: 1000, alone: true }).timeline;
    const result = ok(apart, { op: 'link', video: 'v1', audio: 'm1' });
    const link = result.timeline.links.find((candidate) => candidate.video === 'v1')!;
    expect(link.sync).toBe(0);
    expect(linkOffset(result.timeline, link.id)).toBeCloseTo(-1000, 6);
    expect(result.label).toBe('Link ‘video’ and ‘Video sound’ (out of sync by -1.00 s)');
  });

  it('links any other pair as in sync as it is now', () => {
    const result = ok(unlinked(), { op: 'link', video: 'e1', audio: 'm1' });
    const link = result.timeline.links.find((candidate) => candidate.video === 'e1')!;
    expect(link.sync).toBe(-25_000);
    expect(linkOffset(result.timeline, link.id)).toBeCloseTo(0, 6);
    expect(result.label).toBe('Link ‘text’ and ‘Video sound’');
    expect(result.timeline.links.map((candidate) => candidate.id)).toEqual(
      [...result.timeline.links.map((candidate) => candidate.id)].sort(),
    );
  });

  it('refuses two clips of one kind and clips that are already linked', () => {
    expect(refused(unlinked(), { op: 'link', video: 'e1', audio: 'e2' })).toBe(
      'Select exactly one video clip and one audio clip to link them.',
    );
    expect(refused(scenario(), { op: 'link', video: 'v1', audio: 'm1' })).toBe(
      '‘video’ is already linked; unlink it first.',
    );
    expect(refused(unlinked(), { op: 'link', video: 'e1', audio: 'pa1' })).toBe(
      '‘Game audio’ is already linked; unlink it first.',
    );
  });

  it('moves with a link that was made while a clip was out of sync, as a pair', () => {
    const linked = ok(unlinked(), { op: 'link', video: 'e1', audio: 'm1' }).timeline;
    const result = ok(linked, { op: 'move', clips: ['e1'], delta: 500, alone: false });
    expect(clipOf(result.timeline, 'm1')!.start).toBe(30_500);
  });
});

describe('move into sync', () => {
  it('moves the sound so that the pair is in sync', () => {
    const apart = ok(scenario(), { op: 'move', clips: ['v1'], delta: 1000, alone: true }).timeline;
    expect(linkOffset(apart, 'link-v1')).toBeCloseTo(1000, 6);
    const result = ok(apart, { op: 'moveIntoSync', clips: ['v1'] });
    expect(clipOf(result.timeline, 'm1')!.start).toBe(31_000);
    expect(linkOffset(result.timeline, 'link-v1')).toBeCloseTo(0, 6);
    expect(result.label).toBe('Move ‘Video sound’ into sync with ‘video’');
    expect(result.select).toEqual(['m1']);
  });

  it('works from the sound’s side and for several pairs', () => {
    let base = ok(scenario(), { op: 'move', clips: ['v1'], delta: 1000, alone: true }).timeline;
    base = ok(base, { op: 'move', clips: ['pa2'], delta: 20, alone: true }).timeline;
    const result = ok(base, { op: 'moveIntoSync', clips: ['m1', 'g2'] });
    expect(result.label).toBe('Move 2 clips into sync');
    expect(linkOffset(result.timeline, 'link-g2')).toBeCloseTo(0, 6);
    expect(linkOffset(result.timeline, 'link-v1')).toBeCloseTo(0, 6);
  });

  it('refuses clips that are not linked, or already in sync', () => {
    expect(refused(scenario(), { op: 'moveIntoSync', clips: ['e1'] })).toContain('is linked');
    expect(refused(scenario(), { op: 'moveIntoSync', clips: ['v1'] })).toContain('already in sync');
  });

  it('refuses when the sound would run into a clip, before the start, or sits on a locked track', () => {
    const apart = ok(scenario(), { op: 'move', clips: ['v1'], delta: 1000, alone: true }).timeline;
    const blocked = structuredClone(apart);
    blocked.audio[1]!.clips.push(media('m2', 38_500, 1000, { name: 'blocker' }));
    expect(refused(blocked, { op: 'moveIntoSync', clips: ['v1'] })).toBe(
      '‘Video sound’ would run into ‘blocker’ (on A2)',
    );
    expect(refused(locked(apart, 'voice'), { op: 'moveIntoSync', clips: ['v1'] })).toBe(
      'A2 is locked',
    );
    const early = scenario();
    (early.video[2]!.clips[0] as ElementClip).media.inPoint = 2000;
    early.video[2]!.clips[0]!.start = 1000;
    early.audio[1]!.clips[0]!.start = 1000;
    expect(refused(early, { op: 'moveIntoSync', clips: ['v1'] })).toBe(
      '‘Video sound’ would start before the beginning of the video',
    );
  });
});

describe('transition', () => {
  it('sets the transition into a gameplay clip that has a cut on its left', () => {
    const result = ok(scenario(), {
      op: 'setTransition',
      clip: 'g2',
      transition: { kind: 'crossfade', durationMs: 600, align: 'center', fadeGameplaySound: false },
    });
    expect((clipOf(result.timeline, 'g2') as GameplayClip).transitionIn).toEqual({
      kind: 'crossfade',
      durationMs: 600,
      align: 'center',
      fadeGameplaySound: false,
    });
    expect(result.label).toBe('Set crossfade transition on ‘Gameplay’');
    const fast = ok(scenario(), {
      op: 'setTransition',
      clip: 'g2',
      transition: { kind: 'fastForward', speed: 8 },
    });
    expect(fast.label).toBe('Set fast-forward transition on ‘Gameplay’');
  });

  it('refuses a clip without a cut, a bad transition and a locked track', () => {
    const cut = { kind: 'cut' } as const;
    expect(refused(scenario(), { op: 'setTransition', clip: 'g1', transition: cut })).toContain(
      'no cut on its left',
    );
    expect(refused(scenario(), { op: 'setTransition', clip: 'e1', transition: cut })).toContain(
      'no cut on its left',
    );
    expect(
      refused(scenario(), {
        op: 'setTransition',
        clip: 'g2',
        transition: { kind: 'fade', durationMs: 10, align: 'center', fadeGameplaySound: false },
      }),
    ).toContain('not valid');
    expect(
      refused(locked(scenario(), 'main'), { op: 'setTransition', clip: 'g2', transition: cut }),
    ).toBe('V1 is locked');
  });
});

describe('slip', () => {
  const slip = (clip: string, inPoint: number, alone = false): TimelineEdit => ({
    op: 'setClip',
    clip,
    patch: { inPoint },
    alone,
  });

  it('moves the content of gameplay under the clip and the partner’s content with it', () => {
    const result = ok(scenario(), slip('g1', 2000));
    const g1 = clipOf(result.timeline, 'g1') as GameplayClip;
    const pa1 = clipOf(result.timeline, 'pa1') as GameplayAudioClip & { part: 'play' };
    expect([g1.start, g1.inPoint, g1.outPoint]).toEqual([0, 2000, 22_000]);
    expect([pa1.start, pa1.inPoint, pa1.outPoint]).toEqual([0, 2000, 22_000]);
    expect(g1.followsPlay).toEqual({ start: false, end: false });
    expect(linkOffset(result.timeline, 'link-g1')).toBeCloseTo(0, 6);
    expect(result.label).toBe('Slip ‘Gameplay’');
  });

  it('slips a media element and its sound, each by its own source time', () => {
    const result = ok(scenario(), slip('v1', 2000));
    expect((clipOf(result.timeline, 'v1') as ElementClip).media.inPoint).toBe(2000);
    expect((clipOf(result.timeline, 'm1') as MediaAudioClip).inPoint).toBe(2000);
    expect(linkOffset(result.timeline, 'link-v1')).toBeCloseTo(0, 6);
  });

  it('slips the play’s content at the clock rate: a partner moves the same video time', () => {
    const base = scenario();
    base.clockRate = 2;
    base.video[0]!.clips = [{ ...(base.video[0]!.clips[0] as GameplayClip), outPoint: 11_000 }];
    base.audio[0]!.clips = [
      { ...(base.audio[0]!.clips[0] as GameplayAudioClip & { part: 'play' }), outPoint: 11_000 },
    ];
    base.links = [{ id: 'link-g1', video: 'g1', audio: 'pa1', sync: 0, fadesLinked: true }];
    base.video[2]!.clips = [];
    base.audio[1]!.clips = [];
    const result = ok(base, slip('g1', 3000));
    expect(clipOf(result.timeline, 'pa1')).toMatchObject({ inPoint: 3000, outPoint: 13_000 });
    expect(linkOffset(result.timeline, 'link-g1')).toBeCloseTo(0, 6);
  });

  it('with alone moves only the clip: the pair goes out of sync', () => {
    const result = ok(scenario(), slip('g1', 2000, true));
    expect(clipOf(result.timeline, 'pa1')).toMatchObject({ inPoint: 1000 });
    expect(linkOffset(result.timeline, 'link-g1')).toBeCloseTo(-1000, 6);
  });

  it('refuses clips without content to slip (a text, a failure effect)', () => {
    expect(refused(scenario(), slip('e1', 100))).toBe('‘text’ has no content to slip');
    const base = scenario();
    base.video[0]!.clips.push(fail('f1', 50_000));
    expect(refused(base, slip('f1', 100))).toContain('has no content to slip');
  });

  it('refuses a slip past the play’s ends or a file’s start, naming the partner when it is the one', () => {
    expect(refused(scenario(), slip('g1', 500))).toContain(
      'cannot slip earlier: the play begins there',
    );
    expect(refused(scenario(), slip('g2', 42_000))).toContain(
      'cannot slip later: the play ends there',
    );
    const base = scenario();
    (base.video[2]!.clips[0] as ElementClip).media.inPoint = 1000;
    expect(refused(base, slip('v1', 0))).toContain(
      '‘Video sound’ (linked, on A2) cannot slip earlier: its content begins there. Unlink it or make room first.',
    );
  });

  it('refuses a slip of a sound past the end of its file when the length is known', () => {
    const base = scenario();
    const asset = { sha256: 'b'.repeat(64), type: 'mp4' as const, name: 'voice.mp4' };
    base.audio[1]!.clips.push(media('m2', 40_000, 2000, { source: { kind: 'asset', asset } }));
    const context = { ...CTX, mediaLengths: new Map([[asset.sha256, 10_000]]) };
    expect(refused(base, slip('m2', 12_000), context)).toContain('past the end of its file');
    ok(base, slip('m2', 8000), context);
  });

  it('refuses a locked track and sets other fields', () => {
    expect(refused(locked(scenario(), 'game'), slip('g1', 2000))).toContain('A1 is locked');
    const named = ok(scenario(), {
      op: 'setClip',
      clip: 'e1',
      patch: { name: 'Title' },
      alone: false,
    });
    expect(clipOf(named.timeline, 'e1')!.name).toBe('Title');
    expect(named.label).toBe('Rename ‘text’');
  });
});
