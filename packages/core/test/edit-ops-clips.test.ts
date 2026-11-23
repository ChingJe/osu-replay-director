import { describe, expect, it } from 'vitest';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { EDIT_LIMITS } from '../src/edit/limits.ts';
import { audioTrack, element, media, videoGroup } from './edit-fixtures.ts';
import { clipOf, idsOf, ok, refused, scenario } from './edit-ops-fixtures.ts';

function locked(timeline: EditTimeline, trackId: string): EditTimeline {
  const copy = structuredClone(timeline);
  [...copy.video, ...copy.audio].find((track) => track.id === trackId)!.locked = true;
  return copy;
}

describe('move', () => {
  it('moves a clip and its partner by the same time', () => {
    const result = ok(scenario(), { op: 'move', clips: ['v1'], delta: 1000, alone: false });
    expect(clipOf(result.timeline, 'v1')!.start).toBe(31_000);
    expect(clipOf(result.timeline, 'm1')!.start).toBe(31_000);
    expect(result.label).toBe('Move ‘video’');
    // The link stays selected, the clip moved last.
    expect(result.select).toEqual(['m1', 'v1']);
  });

  it('keeps only the clip selected when it moves alone, and names a whole link by one clip', () => {
    const alone = ok(scenario(), { op: 'move', clips: ['v1'], delta: 1000, alone: true });
    expect(alone.select).toEqual(['v1']);
    const both = ok(scenario(), { op: 'nudge', clips: ['v1', 'm1'], frames: 1, alone: false });
    expect(both.label).toMatch(/^Nudge ‘/);
    expect(both.label).not.toContain('2 clips');
  });

  it('moves the partner when the sound is the one listed', () => {
    const result = ok(scenario(), { op: 'move', clips: ['m1'], delta: -2000, alone: false });
    expect(clipOf(result.timeline, 'v1')!.start).toBe(28_000);
  });

  it('with alone moves only the clip and leaves the link as it is', () => {
    const result = ok(scenario(), { op: 'move', clips: ['v1'], delta: 1000, alone: true });
    expect(clipOf(result.timeline, 'v1')!.start).toBe(31_000);
    expect(clipOf(result.timeline, 'm1')!.start).toBe(30_000);
    expect(result.timeline.links).toHaveLength(3);
  });

  it('keeps the distance of two linked clips that were moved apart when they move together', () => {
    const slipped = ok(scenario(), { op: 'move', clips: ['v1'], delta: 400, alone: true }).timeline;
    const moved = ok(slipped, { op: 'move', clips: ['v1'], delta: 1000, alone: false }).timeline;
    expect(clipOf(moved, 'v1')!.start - clipOf(moved, 'm1')!.start).toBe(400);
  });

  it('snaps the move to the frame grid', () => {
    const result = ok(scenario(), { op: 'move', clips: ['e2'], delta: 1010, alone: false });
    expect(clipOf(result.timeline, 'e2')!.start).toBe(13_020);
  });

  it('moves several clips together', () => {
    const result = ok(scenario(), { op: 'move', clips: ['e1', 'e2'], delta: 100, alone: false });
    expect(clipOf(result.timeline, 'e1')!.start).toBe(5100);
    expect(clipOf(result.timeline, 'e2')!.start).toBe(12_100);
    expect(result.label).toBe('Move 2 clips');
  });

  it('moves a single clip to another track of its kind', () => {
    const result = ok(scenario(), {
      op: 'move',
      clips: ['e1'],
      delta: 0,
      toTrack: 'cam',
      alone: false,
    });
    expect(idsOf(result.timeline, 'cam')).toEqual(['e1', 'v1']);
    expect(idsOf(result.timeline, 'over')).toEqual(['e2']);
    expect(result.label).toBe('Move ‘text’ to V3');
  });

  it('does not move the partner to another track', () => {
    const result = ok(scenario(), {
      op: 'move',
      clips: ['v1'],
      delta: 0,
      toTrack: 'over',
      alone: false,
    });
    expect(idsOf(result.timeline, 'voice')).toEqual(['m1']);
    expect(idsOf(result.timeline, 'over')).toEqual(['e1', 'e2', 'v1']);
  });

  it('leaves a clip as it is when it changes folders', () => {
    const base = scenario();
    base.groups = [videoGroup('fx', { name: 'Effects' })];
    base.video[1]!.group = 'fx';
    const result = ok(base, { op: 'move', clips: ['v1'], delta: 0, toTrack: 'over', alone: false });
    expect(result.label).toBe('Move ‘video’ to V2');
    expect(clipOf(result.timeline, 'v1')).toEqual(clipOf(base, 'v1'));
  });

  it('refuses a clip that would run into another, naming it and the track', () => {
    const reason = refused(scenario(), { op: 'move', clips: ['e1'], delta: 7000, alone: false });
    expect(reason).toBe('‘text’ would run into ‘text’ (on V2)');
  });

  it('refuses to jump over a clip', () => {
    const base = scenario();
    expect(refused(base, { op: 'move', clips: ['e1'], delta: 20_000, alone: false })).toContain(
      'would run into',
    );
  });

  it('refuses a move before the start of the video', () => {
    expect(refused(scenario(), { op: 'move', clips: ['e1'], delta: -6000, alone: false })).toBe(
      '‘text’ would start before the beginning of the video',
    );
  });

  it('refuses a locked track', () => {
    expect(
      refused(locked(scenario(), 'over'), { op: 'move', clips: ['e1'], delta: 100, alone: false }),
    ).toBe('V2 is locked');
  });

  it('refuses when the partner sits on a locked track', () => {
    expect(
      refused(locked(scenario(), 'voice'), { op: 'move', clips: ['v1'], delta: 100, alone: false }),
    ).toBe(
      '‘Video sound’ is linked to a moving clip, but A2 is locked. Unlock it or unlink first.',
    );
  });

  it('moves a clip alone even when the partner track is locked', () => {
    ok(locked(scenario(), 'voice'), { op: 'move', clips: ['v1'], delta: 100, alone: true });
  });

  it('refuses when the partner would run into a clip, naming it', () => {
    const base = scenario();
    base.audio[1]!.clips.push(media('m2', 40_000, 2000, { name: 'voice-over.wav' }));
    expect(refused(base, { op: 'move', clips: ['v1'], delta: 2020, alone: false })).toBe(
      '‘Video sound’ (linked, on A2) would run into ‘voice-over.wav’. Unlink it or make room first.',
    );
  });

  it('refuses a partner that would start before 0', () => {
    const base = scenario();
    base.video[2]!.clips[0]!.start = 0;
    base.audio[1]!.clips[0]!.start = 0;
    base.links = [{ id: 'link-v1', clips: ['m1', 'v1'], fadesLinked: true }];
    base.video[0]!.clips = [];
    base.audio[0]!.clips = [];
    const shifted = ok(base, { op: 'move', clips: ['m1'], delta: 400, alone: true }).timeline;
    expect(refused(shifted, { op: 'move', clips: ['v1'], delta: -200, alone: false })).toBe(
      '‘video’ would start before the beginning of the video',
    );
  });

  it('refuses a move to another track for several clips, another kind, or an unknown track', () => {
    expect(
      refused(scenario(), {
        op: 'move',
        clips: ['e1', 'e2'],
        delta: 0,
        toTrack: 'cam',
        alone: false,
      }),
    ).toContain('Only one clip');
    expect(
      refused(scenario(), { op: 'move', clips: ['e1'], delta: 0, toTrack: 'game', alone: false }),
    ).toContain('its own kind');
    expect(
      refused(scenario(), { op: 'move', clips: ['e1'], delta: 0, toTrack: 'nope', alone: false }),
    ).toContain('no track');
  });

  it('refuses a move onto a locked track', () => {
    expect(
      refused(locked(scenario(), 'cam'), {
        op: 'move',
        clips: ['e1'],
        delta: 0,
        toTrack: 'cam',
        alone: false,
      }),
    ).toBe('V3 is locked');
  });

  it('refuses an empty move, an empty list and unknown clips', () => {
    expect(refused(scenario(), { op: 'move', clips: ['e1'], delta: 4, alone: false })).toBe(
      'Nothing to move',
    );
    expect(
      refused(scenario(), { op: 'move', clips: ['e1'], delta: 0, toTrack: 'over', alone: false }),
    ).toBe('Nothing to move');
    expect(refused(scenario(), { op: 'move', clips: [], delta: 100, alone: false })).toContain(
      'Select a clip',
    );
    expect(
      refused(scenario(), { op: 'move', clips: ['nope'], delta: 100, alone: false }),
    ).toContain('no clip nope');
  });
});

describe('nudge', () => {
  it('moves one frame with the partner', () => {
    const result = ok(scenario(), { op: 'nudge', clips: ['v1'], frames: 1, alone: false });
    expect(clipOf(result.timeline, 'v1')!.start).toBe(30_020);
    expect(clipOf(result.timeline, 'm1')!.start).toBe(30_020);
    expect(result.label).toBe('Nudge ‘video’');
    const back = ok(scenario(), { op: 'nudge', clips: ['v1'], frames: -1, alone: true });
    expect(clipOf(back.timeline, 'v1')!.start).toBe(29_980);
  });

  it('is refused like a move', () => {
    expect(
      refused(locked(scenario(), 'cam'), { op: 'nudge', clips: ['v1'], frames: 1, alone: false }),
    ).toBe('V3 is locked');
    const base = scenario();
    base.video[1]!.clips[0]!.start = 0;
    expect(refused(base, { op: 'nudge', clips: ['e1'], frames: -1, alone: false })).toContain(
      'before the beginning',
    );
  });
});

describe('enable and disable', () => {
  it('works on the clip and its partner, or the clip alone', () => {
    const both = ok(scenario(), { op: 'setEnabled', clips: ['v1'], enabled: false, alone: false });
    expect(clipOf(both.timeline, 'v1')!.disabled).toBe(true);
    expect(clipOf(both.timeline, 'm1')!.disabled).toBe(true);
    expect(both.label).toBe('Disable ‘video’');
    const alone = ok(both.timeline, {
      op: 'setEnabled',
      clips: ['v1'],
      enabled: true,
      alone: true,
    });
    expect(clipOf(alone.timeline, 'v1')!.disabled).toBe(false);
    expect(clipOf(alone.timeline, 'm1')!.disabled).toBe(true);
  });

  it('is refused on a locked track and for the partner of a locked track', () => {
    expect(
      refused(locked(scenario(), 'cam'), {
        op: 'setEnabled',
        clips: ['v1'],
        enabled: false,
        alone: false,
      }),
    ).toBe('V3 is locked');
    expect(
      refused(locked(scenario(), 'voice'), {
        op: 'setEnabled',
        clips: ['v1'],
        enabled: false,
        alone: false,
      }),
    ).toContain('linked to a moving clip, but A2 is locked');
  });
});

describe('delete', () => {
  it('deletes the clip and its partner and their link', () => {
    const result = ok(scenario(), { op: 'delete', clips: ['v1'], alone: false });
    expect(clipOf(result.timeline, 'v1')).toBeUndefined();
    expect(clipOf(result.timeline, 'm1')).toBeUndefined();
    expect(result.timeline.links.map((link) => link.id)).toEqual(['link-g1', 'link-g2']);
    expect(result.label).toBe('Delete ‘video’');
  });

  it('with alone keeps the partner without a link', () => {
    const result = ok(scenario(), { op: 'delete', clips: ['m1'], alone: true });
    expect(clipOf(result.timeline, 'm1')).toBeUndefined();
    expect(clipOf(result.timeline, 'v1')).toBeDefined();
    expect(result.timeline.links.map((link) => link.id)).toEqual(['link-g1', 'link-g2']);
  });

  it('is refused on a locked track or a locked partner', () => {
    expect(refused(locked(scenario(), 'cam'), { op: 'delete', clips: ['v1'], alone: false })).toBe(
      'V3 is locked',
    );
    expect(
      refused(locked(scenario(), 'voice'), { op: 'delete', clips: ['v1'], alone: false }),
    ).toContain('A2 is locked');
  });
});

describe('add a clip', () => {
  const text = element('x', 'custom-text', 20_000, 1000);
  const { id: _id, ...newText } = text;

  it('adds a clip with a new id', () => {
    const result = ok(scenario(), { op: 'addClip', track: 'over', clip: newText });
    expect(idsOf(result.timeline, 'over')).toHaveLength(3);
    expect(result.select).toHaveLength(1);
  });

  it('adds the sound of a video element, linked, on a new audio track', () => {
    const { id: _v, ...video } = element('x', 'custom-video', 50_000, 4000);
    const result = ok(scenario(), { op: 'addClip', track: 'cam', clip: video });
    expect(result.timeline.audio).toHaveLength(3);
    const added = result.timeline.audio[2]!.clips[0]!;
    expect(added.kind).toBe('media');
    expect(result.timeline.links).toHaveLength(4);
    const link = result.timeline.links.find((candidate) => candidate.clips.includes(added.id))!;
    expect(link.clips).toHaveLength(2);
    expect(link.clips).toContain(result.select![0]);
  });

  it('gives the sound of a disabled video clip the same state', () => {
    const { id: _v, ...video } = element('x', 'custom-video', 50_000, 4000, { disabled: true });
    const result = ok(scenario(), { op: 'addClip', track: 'cam', clip: video });
    expect(result.timeline.audio[2]!.clips[0]!.disabled).toBe(true);
  });

  it('refuses a video with sound when there is no room for its audio track', () => {
    const base = scenario();
    while (base.audio.length < EDIT_LIMITS.audioTracks) {
      base.audio.push(audioTrack(`extra-${base.audio.length}`, []));
    }
    const { id: _v, ...video } = element('x', 'custom-video', 50_000, 4000);
    expect(refused(base, { op: 'addClip', track: 'cam', clip: video })).toContain(
      `at most ${EDIT_LIMITS.audioTracks} audio tracks`,
    );
  });

  it('refuses an overlap, a locked track, a clip of the wrong kind and an invalid clip', () => {
    const overlap = { ...newText, start: 5500 };
    expect(refused(scenario(), { op: 'addClip', track: 'over', clip: overlap })).toContain(
      'would run into',
    );
    expect(
      refused(locked(scenario(), 'over'), { op: 'addClip', track: 'over', clip: newText }),
    ).toBe('V2 is locked');
    expect(refused(scenario(), { op: 'addClip', track: 'game', clip: newText })).toContain(
      'does not go on',
    );
    expect(
      refused(scenario(), { op: 'addClip', track: 'over', clip: { ...newText, duration: 10 } }),
    ).toContain('not valid');
    expect(
      refused(scenario(), {
        op: 'addClip',
        track: 'over',
        clip: { ...newText, elementId: 'nope' },
      }),
    ).toContain('invalid');
  });

  it('adds a sound clip', () => {
    const { id: _m, ...sound } = media('x', 60_000, 2000);
    ok(scenario(), { op: 'addClip', track: 'voice', clip: sound });
  });
});
