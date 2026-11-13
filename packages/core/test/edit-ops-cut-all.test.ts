import { describe, expect, it } from 'vitest';
import type {
  EditTimeline,
  VideoTransition,
  ElementClip,
  GameplayAudioClip,
  PlayfieldClip,
} from '../src/edit/edit-timeline.ts';
import { element, fail, transition, videoGroup } from './edit-fixtures.ts';
import { clipOf, idsOf, ok, refused, scenario } from './edit-ops-fixtures.ts';

function locked(timeline: EditTimeline, ...trackIds: string[]): EditTimeline {
  const copy = structuredClone(timeline);
  for (const track of [...copy.video, ...copy.audio]) {
    if (trackIds.includes(track.id)) track.locked = true;
  }
  return copy;
}

/** The scenario with a clip added to a video track. */
function withClip(clip: ElementClip, track = 'over'): EditTimeline {
  const base = scenario();
  const clips = base.video.find((entry) => entry.id === track)!.clips;
  clips.push(clip);
  clips.sort((a, b) => a.start - b.start);
  return base;
}

/** The transitions of the video track `id`, as `kind edge:clip(s)`. */
function transitionsOf(timeline: EditTimeline, id: string): string[] {
  const track = timeline.video.find((entry) => entry.id === id)!;
  return track.transitions.map(({ kind, at }) =>
    at.edge === 'join' ? `${kind} join:${at.left}+${at.right}` : `${kind} ${at.edge}:${at.clip}`,
  );
}

/** V1 with a start transition on g1, a join g1/g2 and an end transition on the card. */
function withTransitions(): EditTimeline {
  const base = scenario();
  const at = (edge: VideoTransition['at']) => edge;
  base.video[0]!.transitions = [
    transition('t-start', 'dipToBlack', 500, at({ edge: 'start', clip: 'g1' })),
    transition(
      't-join',
      'crossDissolve',
      1000,
      at({ edge: 'join', left: 'g1', right: 'g2', align: 'center' }),
    ),
    transition('t-end', 'dipToBlack', 500, at({ edge: 'end', clip: 'card' })),
  ];
  return base;
}

describe('splitAll: cut every unlocked track', () => {
  const cut = (at: number) => ({ op: 'splitAll', at }) as const;

  it('cuts every track that has a clip crossing the time, video and audio, as one edit', () => {
    // 6 s is inside g1 (0–20 s), its sound pa1 and the text e1 (5–8 s); nothing else is there.
    const result = ok(scenario(), cut(6000));
    expect(result.label).toBe('Cut 3 tracks at 6.00 s');
    expect(idsOf(result.timeline, 'main')).toHaveLength(4);
    expect(idsOf(result.timeline, 'over')).toHaveLength(3);
    expect(idsOf(result.timeline, 'game')).toHaveLength(3);
    // The tracks with nothing there are as they were.
    expect(idsOf(result.timeline, 'cam')).toEqual(['v1']);
    expect(idsOf(result.timeline, 'voice')).toEqual(['m1']);
    // The left halves keep their ids and start where they did; the right halves start at the cut.
    const right = (id: string) => clipOf(result.timeline, id);
    expect(right('e1')!.start).toBe(5000);
    expect((right('e1') as ElementClip).duration).toBe(1000);
    const rightE = idsOf(result.timeline, 'over')[1]!;
    expect(clipOf(result.timeline, rightE)!.start).toBe(6000);
    expect(result.select).toBeUndefined();
  });

  it('continues the replay in the right halves, the picture and the sound alike', () => {
    const result = ok(scenario(), cut(6000));
    const rightG = clipOf(result.timeline, idsOf(result.timeline, 'main')[1]!) as PlayfieldClip;
    expect([rightG.start, rightG.inPoint, rightG.outPoint]).toEqual([6000, 7000, 21_000]);
    const rightA = clipOf(
      result.timeline,
      idsOf(result.timeline, 'game')[1]!,
    ) as GameplayAudioClip & {
      part: 'play';
    };
    expect([rightA.start, rightA.inPoint, rightA.outPoint]).toEqual([6000, 7000, 21_000]);
  });

  it('keeps the left halves linked, and links the right halves in a link of their own', () => {
    const result = ok(scenario(), cut(6000));
    const left = result.timeline.links.find((link) => link.id === 'link-g1')!;
    expect(left.clips).toEqual(['g1', 'pa1']);
    const rightG = idsOf(result.timeline, 'main')[1]!;
    const rightA = idsOf(result.timeline, 'game')[1]!;
    const links = result.timeline.links.filter((link) => link.clips.includes(rightG));
    expect(links).toHaveLength(1);
    expect(links[0]!.clips).toEqual([rightA, rightG].sort());
    expect(result.timeline.links).toHaveLength(4);
  });

  it('leaves a locked track alone, and its clip linked to the half it overlaps more', () => {
    const result = ok(locked(scenario(), 'game'), cut(6000));
    expect(result.label).toBe('Cut 2 tracks at 6.00 s');
    expect(idsOf(result.timeline, 'game')).toEqual(['pa1', 'pa2']);
    // `pa1` stays whole: it overlaps the left half (0–6 s of g1) less than the right (6–20 s).
    const rightG = idsOf(result.timeline, 'main')[1]!;
    expect(result.timeline.links.find((link) => link.clips.includes('pa1'))!.clips).toEqual(
      [rightG, 'pa1'].sort(),
    );
    expect(result.timeline.links.find((link) => link.clips.includes('g1'))).toBeUndefined();
  });

  it('skips the tracks of a locked group', () => {
    const base = scenario();
    base.groups = [videoGroup('cam-group', { name: 'Cam', locked: true })];
    base.video[1]!.group = 'cam-group';
    base.video[2]!.group = 'cam-group';
    const result = ok(base, cut(6000));
    expect(idsOf(result.timeline, 'over')).toEqual(['e1', 'e2']);
    expect(result.label).toBe('Cut 2 tracks at 6.00 s');
  });

  it('snaps the time to the frame grid', () => {
    expect(ok(scenario(), cut(6010)).label).toBe('Cut 3 tracks at 6.02 s');
  });

  it('leaves what cannot be cut whole and says so, cutting the rest', () => {
    // A failure effect at 50–51.5 s, and a text clip over the whole of it.
    const base = withClip(element('e3', 'custom-text', 49_000, 3000));
    base.video[0]!.clips.push(fail('f1', 50_000));
    const result = ok(base, cut(50_500));
    expect(result.label).toBe(
      'Cut 1 track at 50.50 s · the failure effect is one piece and was left whole',
    );
    expect(idsOf(result.timeline, 'main')).toContain('f1');
    expect(idsOf(result.timeline, 'over')).toHaveLength(4);
  });

  it('leaves a clip whole when a half would be too short, naming it', () => {
    // The card is 40–45 s and at least 1 s long on each side of a cut; the text clip may be cut.
    const result = ok(withClip(element('e3', 'custom-text', 40_000, 2000)), cut(40_500));
    expect(result.label).toBe(
      'Cut 1 track at 40.50 s · ‘Player card’ would leave a part shorter than 1.00 s and was left whole',
    );
    expect(idsOf(result.timeline, 'main')).toEqual(['g1', 'g2', 'card']);
  });

  it('hands the transition on the end of a cut clip to its right half', () => {
    const result = ok(withTransitions(), cut(6000));
    const rightG = idsOf(result.timeline, 'main')[1]!;
    // The start transition stays with the left half; the join moves to the right half, so the
    // cut itself has none.
    expect(transitionsOf(result.timeline, 'main')).toEqual([
      'dipToBlack start:g1',
      `crossDissolve join:${rightG}+g2`,
      'dipToBlack end:card',
    ]);
    // A cut in the card gives its end transition to the right half too.
    const card = ok(withTransitions(), cut(42_000));
    const rightCard = idsOf(card.timeline, 'main')[3]!;
    expect(transitionsOf(card.timeline, 'main')).toContain(`dipToBlack end:${rightCard}`);
  });

  it('keeps the link of a clip left whole on the side that overlaps it more, in a link of many', () => {
    // g1 and its sound are cut at 10 s (0–20 s). `early` (2–8 s) lies in the left part, `late`
    // (12–19 s) in the right; both are left whole on the locked cam track.
    const base = withClip(element('early', 'custom-text', 2000, 6000), 'cam');
    base.video[2]!.clips.splice(1, 0, element('late', 'custom-text', 12_000, 7000));
    base.links = base.links.filter((link) => link.id !== 'link-g1');
    base.links.push({ id: 'link-g1', clips: ['early', 'g1', 'late', 'pa1'], fadesLinked: true });
    const result = ok(locked(base, 'cam'), cut(10_000));
    const rightG = idsOf(result.timeline, 'main')[1]!;
    const rightA = idsOf(result.timeline, 'game')[1]!;
    const left = result.timeline.links.find((link) => link.id === 'link-g1')!;
    expect(left.clips).toEqual(['early', 'g1', 'pa1']);
    const right = result.timeline.links.find((link) => link.clips.includes(rightG))!;
    expect(right.clips).toEqual([rightA, rightG, 'late'].sort());
  });

  it('puts a clip left whole that overlaps both sides equally on the left, and a hair more on the right', () => {
    // `mid` is 5–15 s, centred on the cut at 10 s: a tie goes to the left half.
    const tie = withClip(element('mid', 'custom-text', 5000, 10_000), 'cam');
    tie.links = tie.links.filter((link) => link.id !== 'link-g1');
    tie.links.push({ id: 'link-g1', clips: ['g1', 'mid', 'pa1'], fadesLinked: true });
    const tied = ok(locked(tie, 'cam'), cut(10_000));
    expect(tied.timeline.links.find((link) => link.id === 'link-g1')!.clips).toEqual([
      'g1',
      'mid',
      'pa1',
    ]);
    // Longer on the right by less than the tolerance is still a tie.
    const hair = withClip(element('mid', 'custom-text', 5000, 10_000.0000005), 'cam');
    hair.links = hair.links.filter((link) => link.id !== 'link-g1');
    hair.links.push({ id: 'link-g1', clips: ['g1', 'mid', 'pa1'], fadesLinked: true });
    const hairy = ok(locked(hair, 'cam'), cut(10_000));
    expect(hairy.timeline.links.find((link) => link.id === 'link-g1')!.clips).toEqual([
      'g1',
      'mid',
      'pa1',
    ]);
    // A real difference goes right.
    const more = withClip(element('mid', 'custom-text', 5000, 10_100), 'cam');
    more.links = more.links.filter((link) => link.id !== 'link-g1');
    more.links.push({ id: 'link-g1', clips: ['g1', 'mid', 'pa1'], fadesLinked: true });
    const moved = ok(locked(more, 'cam'), cut(10_000));
    expect(moved.timeline.links.find((link) => link.id === 'link-g1')!.clips).toEqual([
      'g1',
      'pa1',
    ]);
    expect(moved.timeline.links.find((link) => link.clips.includes('mid'))!.clips).toHaveLength(3);
  });

  it('links a failure effect left whole to the half that overlaps it more', () => {
    // The failure effect (8–9.5 s on V2) is crossed by the cut at 8.5 s but cannot be cut.
    const base = scenario();
    base.video[1]!.clips.splice(1, 0, fail('f1', 8000));
    base.links = base.links.filter((link) => link.id !== 'link-g1');
    base.links.push({ id: 'link-g1', clips: ['f1', 'g1', 'pa1'], fadesLinked: true });
    const result = ok(base, cut(8500));
    expect(result.label).toContain('the failure effect is one piece and was left whole');
    expect(idsOf(result.timeline, 'over')).toContain('f1');
    const rightG = idsOf(result.timeline, 'main')[1]!;
    const rightA = idsOf(result.timeline, 'game')[1]!;
    expect(result.timeline.links.find((link) => link.id === 'link-g1')!.clips).toEqual([
      'g1',
      'pa1',
    ]);
    // It overlaps the right part (8.5–9.5 s, 1 s) more than the left (8–8.5 s, 0.5 s).
    expect(result.timeline.links.find((link) => link.clips.includes('f1'))!.clips).toEqual(
      ['f1', rightA, rightG].sort(),
    );
  });

  it('is refused when no unlocked track has a clip there, or nothing there can be cut', () => {
    expect(refused(scenario(), cut(46_000))).toBe(
      'No unlocked track has a clip that the cut at 46.00 s crosses',
    );
    expect(refused(locked(scenario(), 'main', 'over', 'game'), cut(6000))).toBe(
      'No unlocked track has a clip that the cut at 6.00 s crosses',
    );
    const onlyFail = scenario();
    onlyFail.video[0]!.clips.push(fail('f1', 50_000));
    expect(refused(onlyFail, cut(50_500))).toBe(
      'Nothing can be cut at 50.50 s: the failure effect is one piece and was left whole',
    );
  });
});

describe('rippleDelete: take the time out of every unlocked track', () => {
  const ripple = (clips: string[], alone = false) =>
    ({ op: 'rippleDelete', clips, alone }) as const;
  const startsOf = (timeline: EditTimeline, ...ids: string[]) =>
    ids.map((id) => clipOf(timeline, id)?.start);

  it('takes the clips and their partners out, and the time with them from every track', () => {
    // g1 and its sound are 0–20 s: the text clips there go, what is after moves 20 s earlier.
    const result = ok(scenario(), ripple(['g1']));
    expect(result.label).toBe('Ripple delete · removed 20.00 s from 5 tracks');
    expect(idsOf(result.timeline, 'main')).toEqual(['g2', 'card']);
    expect(idsOf(result.timeline, 'over')).toEqual([]);
    expect(idsOf(result.timeline, 'game')).toEqual(['pa2']);
    expect(startsOf(result.timeline, 'g2', 'card', 'pa2', 'v1', 'm1')).toEqual([
      0, 20_000, 0, 10_000, 10_000,
    ]);
    expect(result.select).toEqual([]);
    // The links of what is left stay.
    expect(result.timeline.links.map((link) => link.id)).toEqual(['link-g2', 'link-v1']);
  });

  it('cuts a clip an edge crosses, deletes the part inside and joins the rest', () => {
    // e1 is 5–8 s: g1 and its sound (0–20 s) are cut at both edges.
    const result = ok(scenario(), ripple(['e1']));
    expect(result.label).toBe('Ripple delete · removed 3.00 s from 5 tracks');
    const [left, right] = idsOf(result.timeline, 'main').slice(0, 2);
    expect(left).toBe('g1');
    const before = clipOf(result.timeline, left!) as PlayfieldClip;
    const after = clipOf(result.timeline, right!) as PlayfieldClip;
    // 0–5 s, then what was 8–20 s from 5 s on: the replay continues from 9 s.
    expect([before.start, before.inPoint, before.outPoint]).toEqual([0, 1000, 6000]);
    expect([after.start, after.inPoint, after.outPoint]).toEqual([5000, 9000, 21_000]);
    expect(startsOf(result.timeline, 'g2', 'card', 'e2', 'v1', 'm1', 'pa2')).toEqual([
      17_000, 37_000, 9000, 27_000, 27_000, 17_000,
    ]);
    // The sound is cut at the same times; the pieces are linked to those of the picture.
    const [soundLeft, soundRight] = idsOf(result.timeline, 'game').slice(0, 2);
    expect(clipOf(result.timeline, soundRight!)!.start).toBe(5000);
    expect(result.timeline.links.find((link) => link.clips.includes('g1'))!.clips).toEqual(
      ['g1', soundLeft].sort(),
    );
    expect(result.timeline.links.find((link) => link.clips.includes(right!))!.clips).toEqual(
      [right, soundRight].sort(),
    );
  });

  it('takes the union of the times of several clips, once', () => {
    // e1 (5–8 s) and e2 (12–14 s) overlap nothing together: 5 s in all.
    const result = ok(scenario(), ripple(['e1', 'e2']));
    expect(result.label).toBe('Ripple delete · removed 5.00 s from 5 tracks');
    expect(startsOf(result.timeline, 'g2', 'card', 'v1')).toEqual([15_000, 35_000, 25_000]);
    // A clip and its sound cover the same 8 s: the union is 8 s, not 16.
    const joined = ok(scenario(), ripple(['v1']));
    expect(joined.label).toBe('Ripple delete · removed 8.00 s from 4 tracks');
    expect(startsOf(joined.timeline, 'card')).toEqual([32_000]);
  });

  it('includes the time of a partner that is longer than the clip named', () => {
    const base = scenario();
    (clipOf(base, 'm1') as { duration: number }).duration = 10_000;
    const result = ok(base, ripple(['v1']));
    expect(result.label).toBe('Ripple delete · removed 10.00 s from 4 tracks');
    // With Alt only the picture's own time counts (the sound goes too: it is inside that time).
    expect(ok(base, ripple(['v1'], true)).label).toContain('removed 8.00 s');
  });

  it('does not touch a locked track, and does not count it', () => {
    const result = ok(locked(scenario(), 'cam'), ripple(['e1']));
    expect(result.label).toBe('Ripple delete · removed 3.00 s from 4 tracks');
    expect(startsOf(result.timeline, 'v1')).toEqual([30_000]);
    expect(startsOf(result.timeline, 'g2')).toEqual([17_000]);
    // A track of a locked group is not touched either.
    const grouped = scenario();
    grouped.groups = [videoGroup('cam-group', { name: 'Cam', locked: true })];
    grouped.video[2]!.group = 'cam-group';
    expect(startsOf(ok(grouped, ripple(['e1'])).timeline, 'v1')).toEqual([30_000]);
  });

  it('leaves the linked sound on a locked track, where it was', () => {
    const result = ok(locked(scenario(), 'game'), ripple(['g1']));
    expect(idsOf(result.timeline, 'game')).toEqual(['pa1', 'pa2']);
    expect(startsOf(result.timeline, 'g2', 'pa2')).toEqual([0, 20_000]);
    expect(result.label).toBe('Ripple delete · removed 20.00 s from 4 tracks');
  });

  it('keeps the transitions of the tracks it cuts: the join follows the clip it was on the end of', () => {
    // The time 5–8 s cuts g1 twice; the join with g2 belongs to the part that is left of g2.
    const result = ok(withTransitions(), ripple(['e1']));
    const parts = idsOf(result.timeline, 'main');
    expect(parts).toHaveLength(4);
    expect(transitionsOf(result.timeline, 'main')).toEqual([
      'dipToBlack start:g1',
      `crossDissolve join:${parts[1]}+g2`,
      'dipToBlack end:card',
    ]);
  });

  it('cuts a clip that both edges cross twice and drops the middle part', () => {
    // 3–10 s on the cam track crosses e1's 5–8 s at both edges: 3–5 s stays, and 8–10 s moves up.
    const base = withClip(element('wide', 'custom-text', 3000, 7000), 'cam');
    const result = ok(base, ripple(['e1']));
    const parts = idsOf(result.timeline, 'cam').filter((id) => id !== 'v1');
    expect(parts).toHaveLength(2);
    expect(parts.map((id) => clipOf(result.timeline, id)!.start)).toEqual([3000, 5000]);
    expect(
      parts.map((id) => (clipOf(result.timeline, id) as { duration: number }).duration),
    ).toEqual([2000, 2000]);
  });

  it('moves the clips between two separate stretches by the first one, and those after by both', () => {
    // e1 (5–8 s) and e2 (12–14 s): `between` (9–11 s) moves 3 s, v1 (30 s) moves 5 s.
    const base = withClip(element('between', 'custom-text', 9000, 2000), 'cam');
    const result = ok(base, ripple(['e1', 'e2']));
    expect(startsOf(result.timeline, 'between', 'v1')).toEqual([6000, 25_000]);
  });

  it('takes touching stretches together, cutting the clip over them at the outer edges only', () => {
    // e1 (5–8 s) and `next` (8–10 s) touch; g1 (0–20 s) crosses 5 s and 10 s only.
    const base = withClip(element('next', 'custom-text', 8000, 2000), 'over');
    base.video[1]!.clips.sort((a, b) => a.start - b.start);
    const result = ok(base, ripple(['e1', 'next']));
    expect(result.label).toBe('Ripple delete · removed 5.00 s from 5 tracks');
    expect(idsOf(result.timeline, 'main')).toHaveLength(4);
    expect(startsOf(result.timeline, 'g2')).toEqual([15_000]);
  });

  it('takes a clip inside another one’s time as part of it', () => {
    // e1 (5–8 s) is inside g1 (0–20 s): the stretch is still 20 s.
    const result = ok(scenario(), ripple(['g1', 'e1']));
    expect(result.label).toBe('Ripple delete · removed 20.00 s from 5 tracks');
    expect(startsOf(result.timeline, 'g2', 'card')).toEqual([0, 20_000]);
  });

  it('keeps a link whose clips are left on a locked track', () => {
    // g1, and its sound pa1 and pa2 on the locked sound track: the sounds stay where they are,
    // linked to each other; the picture goes.
    const base = locked(scenario(), 'game');
    base.links = base.links.filter((link) => link.id !== 'link-g1' && link.id !== 'link-g2');
    base.links.push({ id: 'link-g1', clips: ['g1', 'pa1', 'pa2'], fadesLinked: true });
    const result = ok(base, ripple(['g1']));
    expect(startsOf(result.timeline, 'pa1', 'pa2')).toEqual([0, 20_000]);
    expect(result.timeline.links.find((link) => link.id === 'link-g1')!.clips).toEqual([
      'pa1',
      'pa2',
    ]);
  });

  it('refuses a clip on a locked track, naming the track', () => {
    expect(refused(locked(scenario(), 'main'), ripple(['g1']))).toBe('V1 is locked');
    expect(refused(locked(scenario(), 'over'), ripple(['e1']))).toBe('V2 is locked');
  });

  it('refuses when an edge would cut the failure effect, and deletes one inside the time', () => {
    const base = withClip(element('e3', 'custom-text', 50_500, 500));
    base.video[0]!.clips.push(fail('f1', 50_000));
    expect(refused(base, ripple(['e3']))).toBe(
      'Ripple delete would cut the failure effect; lock its track or delete a shorter part',
    );
    // Locking its track is the way out.
    expect(ok(locked(base, 'main'), ripple(['e3'])).label).toContain('removed 0.50 s');
    // A time that covers it takes it whole.
    const covering = withClip(element('e3', 'custom-text', 49_000, 3000));
    covering.video[0]!.clips.push(fail('f1', 50_000));
    const result = ok(covering, ripple(['e3']));
    expect(idsOf(result.timeline, 'main')).not.toContain('f1');
  });

  it('refuses a cut that would leave a part too short, naming the clip', () => {
    // The card (40–45 s) would keep 0.5 s.
    const base = withClip(element('e3', 'custom-text', 40_500, 1000));
    expect(refused(base, ripple(['e3']))).toBe(
      'Ripple delete: ‘Player card’ would leave a part shorter than 1.00 s',
    );
  });

  it('moves the later clips of the tracks with nothing in the time, closing it up', () => {
    // 12–14 s: only e2 is there (and g1/pa1 cross it); every later clip moves 2 s.
    const result = ok(scenario(), ripple(['e2']));
    expect(startsOf(result.timeline, 'g2', 'card', 'v1', 'm1')).toEqual([
      18_000, 38_000, 28_000, 28_000,
    ]);
  });

  it('is refused for an empty list and unknown clips like the other edits', () => {
    expect(refused(scenario(), ripple([]))).toContain('Select a clip');
    expect(refused(scenario(), ripple(['nope']))).toContain('no clip nope');
  });
});
