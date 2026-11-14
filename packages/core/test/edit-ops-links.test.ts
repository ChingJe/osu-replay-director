import { describe, expect, it } from 'vitest';
import type {
  EditTimeline,
  ElementClip,
  GameplayAudioClip,
  PlayfieldClip,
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
  return ok(scenario(), { op: 'unlink', clips: ['v1'] }).timeline;
}

/** The scenario with the text clips `e1` and `e2`, the camera clip and its sound in one link. */
function together(): EditTimeline {
  return ok(unlinked(), { op: 'link', clips: ['e1', 'e2', 'v1', 'm1'] }).timeline;
}

describe('link and unlink', () => {
  it('unlinks from either side, leaving the clips where they are', () => {
    const result = ok(scenario(), { op: 'unlink', clips: ['m1'] });
    expect(result.timeline.links.map((link) => link.id)).toEqual(['link-g1', 'link-g2']);
    expect(result.label).toBe('Unlink ‘Video sound’');
    expect(clipOf(result.timeline, 'm1')!.start).toBe(30_000);
    expect(result.select).toEqual(['m1']);
  });

  it('refuses to unlink clips that have no link', () => {
    expect(refused(scenario(), { op: 'unlink', clips: ['e1'] })).toBe('‘text’ is not linked');
    expect(refused(scenario(), { op: 'unlink', clips: ['e1', 'e2'] })).toBe(
      'None of the selected clips is linked',
    );
  });

  it('links two clips, a picture and a sound or any other two', () => {
    const result = ok(unlinked(), { op: 'link', clips: ['v1', 'm1'] });
    expect(result.timeline.links.find((link) => link.clips.includes('v1'))).toEqual({
      id: 'link-m1',
      clips: ['m1', 'v1'],
      fadesLinked: true,
    });
    expect(result.label).toBe('Link ‘Video sound’ and ‘video’');
    expect(result.select).toEqual(['m1', 'v1']);
    const pictures = ok(scenario(), { op: 'link', clips: ['e1', 'e2'] });
    expect(pictures.timeline.links.find((link) => link.clips.includes('e1'))!.clips).toEqual([
      'e1',
      'e2',
    ]);
  });

  it('links any number of clips, video and audio, in one link with sorted ids', () => {
    const result = ok(unlinked(), { op: 'link', clips: ['v1', 'e2', 'm1', 'e1'] });
    const link = result.timeline.links.find((candidate) => candidate.clips.includes('e1'))!;
    expect(link.clips).toEqual(['e1', 'e2', 'm1', 'v1']);
    expect(result.label).toBe('Link 4 clips');
    expect(result.timeline.links.map((candidate) => candidate.id)).toEqual(
      [...result.timeline.links.map((candidate) => candidate.id)].sort(),
    );
  });

  it('joins the links of clips that are linked already into the new one', () => {
    // Linking `e1` and `g1`: `g1` brings `pa1` along, so the new link has all three.
    const result = ok(scenario(), { op: 'link', clips: ['e1', 'g1'] });
    const link = result.timeline.links.find((candidate) => candidate.clips.includes('e1'))!;
    expect(link.clips).toEqual(['e1', 'g1', 'pa1']);
    // The old link of `g1` is no longer there on its own, and the others stay.
    expect(result.timeline.links.map((candidate) => candidate.id)).toHaveLength(3);
    // Two links joined: one link of the four.
    const joined = ok(scenario(), { op: 'link', clips: ['g1', 'v1'] });
    expect(
      joined.timeline.links.find((candidate) => candidate.clips.includes('g1'))!.clips,
    ).toEqual(['g1', 'm1', 'pa1', 'v1']);
    expect(joined.timeline.links).toHaveLength(2);
  });

  it('refuses a single clip and a clip that is not on the time line', () => {
    expect(refused(unlinked(), { op: 'link', clips: ['e1'] })).toBe(
      'Select two or more clips to link them.',
    );
    expect(refused(unlinked(), { op: 'link', clips: ['e1', 'nothing'] })).toContain('nothing');
  });

  it('takes some clips out of a link of several, and the others stay linked', () => {
    const result = ok(together(), { op: 'unlink', clips: ['e1'] });
    expect(result.timeline.links.find((link) => link.clips.includes('e2'))!.clips).toEqual([
      'e2',
      'm1',
      'v1',
    ]);
    expect(result.label).toBe('Unlink ‘text’');
    const two = ok(together(), { op: 'unlink', clips: ['e1', 'e2'] });
    expect(two.timeline.links.find((link) => link.clips.includes('v1'))!.clips).toEqual([
      'm1',
      'v1',
    ]);
    expect(two.label).toBe('Unlink ‘text’ and ‘text’');
  });

  it('dissolves a link that is left with one clip', () => {
    const result = ok(together(), { op: 'unlink', clips: ['e1', 'e2', 'v1'] });
    expect(result.timeline.links.some((link) => link.clips.includes('m1'))).toBe(false);
    expect(result.label).toBe('Unlink 3 clips');
    expect(
      ok(together(), { op: 'unlink', clips: ['e1', 'e2', 'v1', 'm1'] }).timeline.links,
    ).toHaveLength(2);
  });

  it('moves a link of several clips together, and Alt moves one alone', () => {
    const moved = ok(together(), { op: 'move', clips: ['e1'], delta: 500, alone: false });
    for (const [id, start] of [
      ['e1', 5500],
      ['e2', 12_500],
      ['v1', 30_500],
      ['m1', 30_500],
    ] as const) {
      expect(clipOf(moved.timeline, id)!.start).toBe(start);
    }
    const alone = ok(together(), { op: 'move', clips: ['e1'], delta: 500, alone: true });
    expect(clipOf(alone.timeline, 'e1')!.start).toBe(5500);
    expect(clipOf(alone.timeline, 'e2')!.start).toBe(12_000);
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
    const g1 = clipOf(result.timeline, 'g1') as PlayfieldClip;
    const pa1 = clipOf(result.timeline, 'pa1') as GameplayAudioClip & { part: 'play' };
    expect([g1.start, g1.inPoint, g1.outPoint]).toEqual([0, 2000, 22_000]);
    expect([pa1.start, pa1.inPoint, pa1.outPoint]).toEqual([0, 2000, 22_000]);
    expect(result.label).toBe('Slip ‘Playfield’');
  });

  it('slips a media element and its sound, each by its own source time', () => {
    const result = ok(scenario(), slip('v1', 2000));
    expect((clipOf(result.timeline, 'v1') as ElementClip).media.inPoint).toBe(2000);
    expect((clipOf(result.timeline, 'm1') as MediaAudioClip).inPoint).toBe(2000);
  });

  it('slips every linked clip that covers the same time and has content, not the others', () => {
    // `e1` has no content to slip; `v1` and `m1` slip together; `e2` covers other time.
    const result = ok(together(), slip('v1', 2000));
    expect((clipOf(result.timeline, 'v1') as ElementClip).media.inPoint).toBe(2000);
    expect((clipOf(result.timeline, 'm1') as MediaAudioClip).inPoint).toBe(2000);
    expect(clipOf(result.timeline, 'e1')).toEqual(clipOf(together(), 'e1'));
  });

  it('slips the play’s content at the clock rate: a partner moves the same video time', () => {
    const base = scenario();
    base.clockRate = 2;
    base.video[0]!.clips = [{ ...(base.video[0]!.clips[0] as PlayfieldClip), outPoint: 11_000 }];
    base.audio[0]!.clips = [
      { ...(base.audio[0]!.clips[0] as GameplayAudioClip & { part: 'play' }), outPoint: 11_000 },
    ];
    base.links = [{ id: 'link-g1', clips: ['g1', 'pa1'], fadesLinked: true }];
    base.video[2]!.clips = [];
    base.audio[1]!.clips = [];
    const result = ok(base, slip('g1', 3000));
    expect(clipOf(result.timeline, 'pa1')).toMatchObject({ inPoint: 3000, outPoint: 13_000 });
  });

  it('with alone moves only the clip', () => {
    const result = ok(scenario(), slip('g1', 2000, true));
    expect(clipOf(result.timeline, 'pa1')).toMatchObject({ inPoint: 1000 });
  });

  it('refuses clips without content to slip (a text, a failure effect)', () => {
    expect(refused(scenario(), slip('e1', 100))).toBe('‘text’ has no content to slip');
    const base = scenario();
    base.video[0]!.clips.push(fail('f1', 50_000));
    expect(refused(base, slip('f1', 100))).toContain('has no content to slip');
  });

  it('refuses a slip past the play’s ends or a file’s start, naming the partner when it is the one', () => {
    expect(refused(scenario(), slip('g1', 500))).toContain(
      'cannot slip earlier: the replay begins there',
    );
    expect(refused(scenario(), slip('g2', 42_000))).toContain(
      'cannot slip later: the replay ends there',
    );
  });

  it('stops a slip at the start of the file of the partner that reaches it first, without refusing', () => {
    const base = scenario();
    (base.video[2]!.clips[0] as ElementClip).media.inPoint = 1000;
    // The sound starts its file where the picture's in-point is 1 s: the shift is 0 at most.
    const result = ok(base, slip('v1', 0));
    expect((clipOf(result.timeline, 'v1') as ElementClip).media.inPoint).toBe(1000);
    expect(clipOf(result.timeline, 'm1')).toMatchObject({ inPoint: 0 });
  });

  describe('keeps the in-point within the file', () => {
    const asset = { sha256: 'b'.repeat(64), type: 'mp4' as const, name: 'voice.mp4' };
    // A two second clip of a ten second file, from second 4.
    const sound = (loop = false) => {
      const base = scenario();
      base.audio[1]!.clips.push(
        media('m2', 40_000, 2000, { source: { kind: 'asset', asset }, inPoint: 4000, loop }),
      );
      return base;
    };
    const context = { ...CTX, mediaLengths: new Map([[asset.sha256, 10_000]]) };
    const inPointOfM2 = (base: ReturnType<typeof sound>, to: number): number =>
      (clipOf(ok(base, slip('m2', to), context).timeline, 'm2') as { inPoint: number }).inPoint;

    it('stops at the end of the file, where the clip still fits, instead of refusing', () => {
      expect(inPointOfM2(sound(), 12_000)).toBe(8000);
      expect(inPointOfM2(sound(), 8000)).toBe(8000);
      expect(inPointOfM2(sound(), 6000)).toBe(6000);
    });

    it('stops at the start of the file', () => {
      expect(inPointOfM2(sound(), -3000)).toBe(0);
    });

    it('lets a looping clip have any in-point, and a file of unknown length too', () => {
      expect(inPointOfM2(sound(true), 12_000)).toBe(12_000);
      const unknown = ok(sound(), slip('m2', 12_000), CTX);
      expect(clipOf(unknown.timeline, 'm2')).toMatchObject({ inPoint: 12_000 });
    });

    it('does not move a clip as long as its file past the start', () => {
      const whole = sound();
      (clipOf(whole, 'm2') as { duration: number; inPoint: number }).duration = 10_000;
      (clipOf(whole, 'm2') as { inPoint: number }).inPoint = 0;
      expect(inPointOfM2(whole, 2000)).toBe(0);
    });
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
