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
