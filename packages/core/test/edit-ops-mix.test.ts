import { describe, expect, it } from 'vitest';
import type {
  EditTimeline,
  GameplayAudioClip,
  PlayfieldClip,
  VideoClip,
} from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { clipOf, ok, refused, scenario } from './edit-ops-fixtures.ts';

const stemsOf = (timeline: EditTimeline, id: string) =>
  (clipOf(timeline, id) as GameplayAudioClip).stems;

/** The scenario with different stems on the two game sound clips. */
function stemmed(): EditTimeline {
  const base = scenario();
  (clipOf(base, 'pa1') as GameplayAudioClip).stems = {
    musicDb: -6,
    hitsoundsDb: -3,
    effectsDb: 0,
  };
  (clipOf(base, 'pa2') as GameplayAudioClip).stems = {
    musicDb: 0,
    hitsoundsDb: 4,
    effectsDb: 0,
  };
  return base;
}

const stems = (
  clips: string[],
  mode: 'set' | 'offset',
  value: number,
  stem: 'musicDb' | 'hitsoundsDb' | 'effectsDb' = 'hitsoundsDb',
): TimelineEdit => ({ op: 'setStems', clips, stem, mode, value });

describe('setStems', () => {
  it('sets one stem of every listed clip to the same value, leaving the other stems', () => {
    const result = ok(stemmed(), stems(['pa1', 'pa2'], 'set', -2));
    expect(stemsOf(result.timeline, 'pa1')).toEqual({ musicDb: -6, hitsoundsDb: -2, effectsDb: 0 });
    expect(stemsOf(result.timeline, 'pa2')).toEqual({ musicDb: 0, hitsoundsDb: -2, effectsDb: 0 });
    expect(result.label).toBe('Set Hitsounds of 2 clips to -2.0 dB');
    expect(result.select).toEqual(['pa1', 'pa2']);
  });

  it('offsets every listed clip, keeping the differences between them', () => {
    const result = ok(stemmed(), stems(['pa1', 'pa2'], 'offset', 3));
    expect(stemsOf(result.timeline, 'pa1').hitsoundsDb).toBe(0);
    expect(stemsOf(result.timeline, 'pa2').hitsoundsDb).toBe(7);
    expect(result.label).toBe('Offset Hitsounds of 2 clips by +3.0 dB');
  });

  it('names the clip when there is only one', () => {
    expect(ok(stemmed(), stems(['pa1'], 'set', 0, 'musicDb')).label).toBe(
      'Set Music of ‘Game audio’ to +0.0 dB',
    );
  });

  it('takes the range of a clip’s stems, -60 to +24 dB, and lowers a stem above +12 by an offset', () => {
    const loud = ok(stemmed(), stems(['pa1', 'pa2'], 'set', 18)).timeline;
    expect(stemsOf(loud, 'pa1').hitsoundsDb).toBe(18);
    const lower = ok(loud, stems(['pa1', 'pa2'], 'offset', -3)).timeline;
    expect(stemsOf(lower, 'pa2').hitsoundsDb).toBe(15);
    expect(stemsOf(ok(stemmed(), stems(['pa1'], 'set', 24)).timeline, 'pa1').hitsoundsDb).toBe(24);
  });

  it('refuses a result beyond the stems’ range (-60 to +24 dB) instead of clamping it', () => {
    expect(refused(stemmed(), stems(['pa1', 'pa2'], 'offset', 21))).toContain(
      'beyond -60 to +24 dB',
    );
    expect(refused(stemmed(), stems(['pa1'], 'set', 25))).toContain('beyond -60 to +24 dB');
    expect(refused(stemmed(), stems(['pa1'], 'set', -61))).toContain('beyond -60 to +24 dB');
    expect(refused(stemmed(), stems(['pa1'], 'set', Number.NaN))).toContain('number of dB');
  });

  it('refuses clips that are not game sound, a locked track and nothing listed', () => {
    expect(refused(stemmed(), stems(['m1'], 'set', 0))).toContain('is not game sound');
    const locked = stemmed();
    locked.audio[0]!.locked = true;
    expect(refused(locked, stems(['pa1'], 'set', 0))).toBe('A1 is locked');
    expect(refused(stemmed(), stems([], 'set', 0))).toBe('Select a clip first');
    expect(refused(stemmed(), stems(['nope'], 'set', 0))).toBe('There is no clip nope');
  });
});

describe('setMaster', () => {
  const master = (patch: object): TimelineEdit => ({ op: 'setMaster', patch }) as TimelineEdit;

  it('sets the volume, the normalisation and the target', () => {
    const result = ok(scenario(), master({ volumeDb: -3, normalize: false, targetLufs: -16 }));
    expect(result.timeline.master).toEqual({ volumeDb: -3, normalize: false, targetLufs: -16 });
    expect(ok(scenario(), master({ volumeDb: 6 })).timeline.master).toEqual({
      volumeDb: 6,
      normalize: true,
      targetLufs: -14,
    });
  });

  it('refuses values out of range, unknown fields and an empty patch', () => {
    expect(refused(scenario(), master({ volumeDb: 13 }))).toContain('master.volumeDb');
    expect(refused(scenario(), master({ targetLufs: -30 }))).toContain('master.targetLufs');
    expect(refused(scenario(), master({ targetLufs: -8 }))).toContain('master.targetLufs');
    expect(refused(scenario(), master({ normalize: 1 }))).toContain('master.normalize');
    expect(refused(scenario(), master({ loud: true }))).toContain('master');
    expect(refused(scenario(), master({}))).toBe('Nothing to change');
  });
});

const patch = (clip: string, fields: object, alone = false): TimelineEdit =>
  ({ op: 'setClip', clip, patch: fields, alone }) as TimelineEdit;
const fades = (timeline: EditTimeline, id: string) => {
  const clip = clipOf(timeline, id)!;
  return [clip.fadeInMs, clip.fadeOutMs];
};

describe('fades of the clips', () => {
  it('sets the fades of a video clip', () => {
    const result = ok(scenario(), patch('e1', { fadeInMs: 500, fadeOutMs: 250 }));
    expect(fades(result.timeline, 'e1')).toEqual([500, 250]);
  });

  it('refuses fades beyond a video clip or together longer than it', () => {
    expect(refused(scenario(), patch('e1', { fadeInMs: 3001 }))).toContain('Not a valid fade in');
    const faded = ok(scenario(), patch('e1', { fadeInMs: 2000 })).timeline;
    expect(refused(faded, patch('e1', { fadeOutMs: 1500 }))).toContain('together');
  });

  it('sets the linked sound’s fade the same when the pair is in sync and level', () => {
    const result = ok(scenario(), patch('g1', { fadeInMs: 500 }));
    expect(fades(result.timeline, 'g1')).toEqual([500, 0]);
    expect(fades(result.timeline, 'pa1')).toEqual([500, 0]);
    expect(fades(result.timeline, 'g2')).toEqual([0, 0]);
    // From the sound's side too, and each edge on its own.
    const back = ok(result.timeline, patch('pa1', { fadeOutMs: 700 }));
    expect(fades(back.timeline, 'g1')).toEqual([500, 700]);
    expect(fades(back.timeline, 'pa1')).toEqual([500, 700]);
    expect(result.label).toBe('Set fade in of ‘Playfield’');
  });

  it('changes only the clip itself with alone (the Alt key)', () => {
    const result = ok(scenario(), patch('g1', { fadeInMs: 500 }, true));
    expect(fades(result.timeline, 'g1')).toEqual([500, 0]);
    expect(fades(result.timeline, 'pa1')).toEqual([0, 0]);
  });

  it('sets the fade of every linked clip that starts and ends with the clip, and no other', () => {
    // `e1` (5–8 s) is linked to `v1` and `m1` (30–38 s): nothing covers its time but itself.
    const linked = ok(scenario(), { op: 'link', clips: ['e1', 'v1'] }).timeline;
    const apart = ok(linked, patch('e1', { fadeInMs: 500 }));
    expect(fades(apart.timeline, 'v1')).toEqual([0, 0]);
    expect(apart.label).toContain('not linked');
    // `v1` and `m1` cover the same time: they follow each other, `e1` stays.
    const result = ok(linked, patch('v1', { fadeInMs: 500 }));
    expect(fades(result.timeline, 'm1')).toEqual([500, 0]);
    expect(fades(result.timeline, 'e1')).toEqual([0, 0]);
  });

  it('changes only the clip and says why when no linked clip covers the same time', () => {
    // v1 and its sound m1 are alone on their tracks, so either can be moved or trimmed apart.
    const shifted = ok(scenario(), { op: 'move', clips: ['m1'], delta: 1000, alone: true });
    const result = ok(shifted.timeline, patch('v1', { fadeInMs: 500 }));
    expect(fades(result.timeline, 'v1')).toEqual([500, 0]);
    expect(fades(result.timeline, 'm1')).toEqual([0, 0]);
    expect(result.label).toBe(
      'Set fade in of ‘video’ (not linked: no linked clip starts and ends with it)',
    );
    const shorter = ok(scenario(), {
      op: 'trim',
      clips: ['m1'],
      edge: 'end',
      to: 36_000,
      push: false,
      alone: true,
    });
    const other = ok(shorter.timeline, patch('v1', { fadeOutMs: 500 }));
    expect(fades(other.timeline, 'v1')).toEqual([0, 500]);
    expect(fades(other.timeline, 'm1')).toEqual([0, 0]);
    expect(other.label).toContain('not linked');
  });

  it('changes only the clip when its link’s fades are not linked', () => {
    const apart = ok(scenario(), {
      op: 'setLinkFades',
      link: 'link-g1',
      linked: false,
      from: 'g1',
    }).timeline;
    const result = ok(apart, patch('g1', { fadeInMs: 500 }));
    expect(fades(result.timeline, 'pa1')).toEqual([0, 0]);
    expect(result.label).toBe('Set fade in of ‘Playfield’');
  });

  it('gives the partner as much of the fade as fits beside its other one', () => {
    // m1 lasts 8 s: with a 7 s fade in it has room for 1 s of the 3 s fade out v1 is given.
    const base = ok(scenario(), patch('m1', { fadeInMs: 7000 }, true)).timeline;
    const result = ok(base, patch('v1', { fadeOutMs: 3000 }));
    expect(fades(result.timeline, 'v1')).toEqual([0, 3000]);
    expect(fades(result.timeline, 'm1')).toEqual([7000, 1000]);
  });

  it('clamps the fade to a partner that is a little shorter instead of refusing', () => {
    const base = scenario();
    // Within half a frame (10 ms) of v1's 8 s: still a partner.
    (clipOf(base, 'm1') as { duration: number }).duration = 7995;
    const result = ok(base, patch('v1', { fadeInMs: 8000 }));
    expect(fades(result.timeline, 'v1')).toEqual([8000, 0]);
    expect(fades(result.timeline, 'm1')).toEqual([7995, 0]);
  });

  it('says how to go on when the partner’s track is locked', () => {
    const base = scenario();
    base.audio.find((track) => track.id === 'voice')!.locked = true;
    const reason = refused(base, patch('v1', { fadeInMs: 500 }));
    expect(reason).toContain('is locked');
    expect(reason).toContain('hold Alt');
    expect(fades(ok(base, patch('v1', { fadeInMs: 500 }, true)).timeline, 'v1')).toEqual([500, 0]);
  });
});

describe('setLinkFades', () => {
  const link = (linked: boolean, from: string, id = 'link-g1'): TimelineEdit => ({
    op: 'setLinkFades',
    link: id,
    linked,
    from,
  });

  it('turns the linking off and on, copying the fades of the clip it is turned on from', () => {
    const off = ok(scenario(), link(false, 'g1'));
    expect(off.timeline.links.find((entry) => entry.id === 'link-g1')!.fadesLinked).toBe(false);
    const faded = ok(off.timeline, {
      op: 'setClip',
      clip: 'pa1',
      patch: { fadeInMs: 400, fadeOutMs: 900 },
      alone: false,
    }).timeline;
    expect((clipOf(faded, 'g1') as VideoClip).fadeInMs).toBe(0);
    const on = ok(faded, link(true, 'pa1'));
    expect(on.timeline.links.find((entry) => entry.id === 'link-g1')!.fadesLinked).toBe(true);
    const picture = clipOf(on.timeline, 'g1') as PlayfieldClip;
    expect([picture.fadeInMs, picture.fadeOutMs]).toEqual([400, 900]);
  });

  it('refuses to link the fades when no linked clip covers the same time', () => {
    const off = ok(scenario(), link(false, 'v1', 'link-v1')).timeline;
    const shifted = ok(off, { op: 'move', clips: ['m1'], delta: 1000, alone: true }).timeline;
    expect(refused(shifted, link(true, 'v1', 'link-v1'))).toContain(
      'cannot follow the linked clips',
    );
  });

  it('copies the fades onto every linked clip that covers the same time', () => {
    const linked = ok(scenario(), { op: 'link', clips: ['e1', 'v1'] }).timeline;
    const off = ok(linked, link(false, 'v1', 'link-v1')).timeline;
    const faded = ok(off, patch('v1', { fadeInMs: 400, fadeOutMs: 900 })).timeline;
    expect(fades(faded, 'm1')).toEqual([0, 0]);
    const on = ok(faded, link(true, 'v1', 'link-v1'));
    expect(fades(on.timeline, 'm1')).toEqual([400, 900]);
    expect(fades(on.timeline, 'e1')).toEqual([0, 0]);
  });

  it('refuses a value that is not on or off', () => {
    for (const linked of [undefined, null, 'false', 0, 1]) {
      const edit = { op: 'setLinkFades', link: 'link-g1', linked, from: 'g1' } as never;
      expect(refused(scenario(), edit), String(linked)).toBe(
        'The fades of a link are linked or not',
      );
    }
  });

  it('refuses an unknown link and a clip that is not the link’s', () => {
    expect(refused(scenario(), link(true, 'g1', 'nope'))).toBe('There is no link nope');
    expect(refused(scenario(), link(true, 'g2'))).toContain('is not a clip of link');
  });
});

describe('fades and the other edits', () => {
  it('gives a new link its fades linked', () => {
    const unlinked = ok(scenario(), { op: 'unlink', clips: ['v1'] }).timeline;
    const result = ok(unlinked, { op: 'link', clips: ['v1', 'm1'] });
    expect(result.timeline.links.find((entry) => entry.clips.includes('v1'))!.fadesLinked).toBe(
      true,
    );
  });

  it('splits a video clip with no fade out on the left half or fade in on the right', () => {
    const faded = ok(scenario(), {
      op: 'setClip',
      clip: 'e1',
      patch: { fadeInMs: 500, fadeOutMs: 700 },
      alone: false,
    }).timeline;
    const result = ok(faded, { op: 'split', clips: ['e1'], at: 6000, alone: false });
    const halves = result.timeline.video[1]!.clips.slice(0, 2);
    expect(halves.map((clip) => [clip.fadeInMs, clip.fadeOutMs])).toEqual([
      [500, 0],
      [0, 700],
    ]);
  });

  it('keeps the fades of a trimmed video clip within its new length', () => {
    const faded = ok(scenario(), {
      op: 'setClip',
      clip: 'e1',
      patch: { fadeInMs: 1500, fadeOutMs: 1500 },
      alone: false,
    }).timeline;
    const trimmed = ok(faded, {
      op: 'trim',
      clips: ['e1'],
      edge: 'end',
      to: 6000,
      push: false,
      alone: false,
    });
    const clip = clipOf(trimmed.timeline, 'e1')!;
    expect(clip.fadeInMs).toBe(1000);
    expect(clip.fadeInMs + clip.fadeOutMs).toBeLessThanOrEqual(1000);
  });
});
