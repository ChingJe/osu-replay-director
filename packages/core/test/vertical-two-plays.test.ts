/** A video of two plays made vertical: the cut stays, the arrangement is the vertical one. */
import { describe, expect, it } from 'vitest';
import { clipPlaces } from '../src/edit/clips.ts';
import type { EditTimeline, ElementClip, PlayfieldClip } from '../src/edit/edit-timeline.ts';
import { HORIZONTAL_PLAYFIELD } from '../src/edit/vertical-frame.ts';
import { verticalTwoPlays } from '../src/edit/vertical-two-plays.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import { element, facts } from './edit-fixtures.ts';
import { CTX, ok, problemOf } from './edit-ops-fixtures.ts';
import { newVideo, twoPlays } from './two-plays-fixtures.ts';

const PASSED = facts({});
const FAILED = facts({ end: 40_000, failTime: 40_000 });
const ctx = { ...CTX, facts: twoPlays(PASSED, FAILED) };

const vertical = (timeline: EditTimeline): EditTimeline => {
  const made = verticalTwoPlays(timeline, {
    styles: BUILTIN_STYLES,
    placeOf: () => undefined,
    boxOf: () => null,
    verticalBoxOf: () => null,
    playfield: HORIZONTAL_PLAYFIELD,
  });
  expect(problemOf(made)).toBeNull();
  return made;
};
const elementOf = (timeline: EditTimeline, id: string) =>
  clipPlaces(timeline).get(id)!.clip as ElementClip;

describe('the vertical version of two plays', () => {
  it.each(LOOK_IDS.flatMap((look) => ([1, 2] as const).map((left) => ({ look, left }))))(
    'is what a new vertical video in $look has, play $left above',
    ({ look, left }) => {
      const input = { look, left };
      expect(vertical(newVideo(PASSED, FAILED, input))).toEqual(
        newVideo(PASSED, FAILED, { ...input, shape: 'vertical' }),
      );
    },
  );

  it('has the left play above as it stands now, after a swap', () => {
    const swapped = ok(newVideo(PASSED, FAILED), { op: 'swapSides' }, ctx).timeline;
    expect(vertical(swapped)).toEqual(newVideo(PASSED, FAILED, { left: 2, shape: 'vertical' }));
  });

  it('keeps the cut, the skins and the looks of the user, and leaves out what has no place', () => {
    let video = newVideo(PASSED, FAILED);
    for (const edit of [
      { op: 'split', clips: ['playfield-1', 'accuracy-1-clip'], at: 20_000, alone: true },
      { op: 'delete', clips: ['player-info-2-clip'], alone: true },
      { op: 'setClipSkin', clips: ['playfield-2'], skinId: 'builtin:neon' },
      { op: 'setProperty', clip: 'accuracy-1-clip', property: 'opacity', value: 0.5, at: null },
    ] as Parameters<typeof ok>[1][]) {
      video = ok(video, edit, ctx).timeline;
    }
    const added = structuredClone(video);
    added.video
      .at(-1)!
      .clips.push(
        element('caption', 'text', 0, 4000, { options: { text: 'Grand final' } }) as never,
        element('keys', 'keys', 5000, 4000, { replay: { inPoint: 1000 } }) as never,
      );
    const made = vertical(added);
    const ids = (timeline: EditTimeline) => new Set(clipPlaces(timeline).keys());
    const kept = [...ids(added)].filter((id) => id !== 'keys');
    expect(ids(made)).toEqual(new Set(kept));
    for (const id of kept) {
      const [was, now] = [added, made].map((timeline) => clipPlaces(timeline).get(id)!.clip);
      expect([now!.start, 'duration' in now! && now.duration]).toEqual([
        was!.start,
        'duration' in was! && was.duration,
      ]);
    }
    expect(elementOf(made, 'accuracy-1-clip').transform.opacity.value).toBe(0.5);
    expect((clipPlaces(made).get('playfield-2')!.clip as PlayfieldClip).look.skinId).toBe(
      'builtin:neon',
    );
    const halves = made.video.find(({ id }) => id === 'playfield')!.clips as PlayfieldClip[];
    expect(halves).toHaveLength(2);
    expect(halves[1]!.transform.rect).toEqual(halves[0]!.transform.rect);
  });

  it('keeps the options of the user, but which play stands where', () => {
    const changed = {
      'comparison-clip': { ink: 'accent', compare: 'score' },
      'accuracy-1-clip': { ink: 'muted' },
      'player-info-2-clip': { avatar: false, showMods: false },
      'map-info-clip': { stars: false },
    };
    let video = newVideo(PASSED, FAILED, { look: 'hairline', left: 2 });
    for (const [clip, options] of Object.entries(changed)) {
      for (const [key, value] of Object.entries(options)) {
        video = ok(video, { op: 'setLook', clips: [clip], option: { key, value } }, ctx).timeline;
      }
    }
    const made = vertical(video);
    const plain = newVideo(PASSED, FAILED, { look: 'hairline', left: 2, shape: 'vertical' });
    for (const [clip, options] of Object.entries(changed)) {
      expect(elementOf(made, clip).options).toEqual({
        ...elementOf(plain, clip).options,
        ...options,
      });
    }
  });

  it('fills in what the options of another style lack, and cuts the playfields for good', () => {
    const video = structuredClone(newVideo(PASSED, FAILED));
    Object.assign(elementOf(video, 'player-info-2-clip'), {
      styleId: 'builtin:clean',
      options: {},
    });
    const { transform } = clipPlaces(video).get('playfield-1')!.clip as PlayfieldClip;
    transform.crop.keys = [{ id: 'k', at: 1000, value: [0.4, 0, 0, 0], curve: [0, 0, 1, 1] }];
    expect(vertical(video)).toEqual(newVideo(PASSED, FAILED, { shape: 'vertical' }));
  });

  it('is in Arc when no element says a look', () => {
    const clips = [...clipPlaces(newVideo(PASSED, FAILED, { look: 'riso' })).values()]
      .filter(({ clip }) => clip.kind === 'element')
      .map(({ clip }) => clip.id);
    const bare = ok(
      newVideo(PASSED, FAILED, { look: 'riso' }),
      { op: 'delete', clips, alone: true },
      ctx,
    ).timeline;
    const field = clipPlaces(vertical(bare)).get('playfield-1')!.clip as PlayfieldClip;
    expect(field.transform.rect!.width).toBeCloseTo((607 * 4) / 3, 6);
  });
});
