// The storyboard's front part: a storyboard clip that draws the Overlay, in front of the objects.
// Its check, its layer in the frame plan, where Media puts it beside the clip behind the objects
// and how the two stay linked.
import { onePlay } from '../src/edit/plays.ts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { buildEditTimeline, DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import type { EditTimeline, StoryboardClip } from '../src/edit/edit-timeline.ts';
import { clipProperties, ownerOf } from '../src/edit/clip-properties.ts';
import { storyboardClip } from '../src/edit/media-clips.ts';
import { clipName } from '../src/edit/ops/draft.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import type { ProjectMediaParams } from '../src/edit/project-media.ts';
import { projectMediaAvailable, projectMediaUses } from '../src/edit/project-media.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import type { StoryboardContents } from '../src/storyboard/parts.ts';
import { FACTS, facts, gameplay, timeline, videoTrack } from './edit-fixtures.ts';
import { input, layersAt, ofKind } from './edit-plan-fixtures.ts';
import { CTX, clipOf, ok, problemOf, refused } from './edit-ops-fixtures.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';

const PARAMS: ProjectMediaParams = {
  cards: builtinSceneChoices(),
  rules: LONG_INTRO_RULES,
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
};

const contents = (back: boolean, front: boolean): StoryboardContents => ({
  back,
  front,
  samples: [],
});
const withStoryboard = (back: boolean, front: boolean): PlayFacts =>
  facts({}, { storyboard: contents(back, front) });

function project(): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: LONG_INTRO_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: FACTS,
  });
}

function front(id: string, start: number, duration: number, inPoint = 0): StoryboardClip {
  return { id, ...storyboardClip(start, duration, inPoint, 0.5, 'front') } as StoryboardClip;
}

const storyboardsOf = (value: EditTimeline): StoryboardClip[] =>
  value.video.flatMap((track) =>
    track.clips.filter((clip): clip is StoryboardClip => clip.kind === 'storyboard'),
  );

/** The index of the video track holding `id`. */
const trackOf = (value: EditTimeline, id: string): number =>
  value.video.findIndex((track) => track.clips.some((clip) => clip.id === id));

/** The index of the topmost video track holding a playfield clip. */
const topPlay = (value: EditTimeline): number =>
  value.video.findLastIndex((track) => track.clips.some((clip) => clip.kind === 'playfield'));

function place(
  value: EditTimeline,
  storyboard: PlayFacts,
  at = 10_000,
  track: string | null = null,
) {
  return ok(
    value,
    { op: 'placeMedia', item: { kind: 'project', item: 'storyboard' }, at, track, params: PARAMS },
    { ...CTX, facts: onePlay(storyboard) },
  );
}

describe('the front storyboard clip', () => {
  it('passes the checks with either part, and fails them with another', () => {
    const clip = (part: unknown) =>
      timeline({ video: [videoTrack('s', [{ ...front('a', 0, 5000), part } as never])] });
    expect(problemOf(clip('front'))).toBeNull();
    expect(problemOf(clip('back'))).toBeNull();
    expect(problemOf(clip('side'))).not.toBeNull();
  });

  it('is a layer of the plan that says it draws the front part; the clip behind says nothing', () => {
    const behind = { id: 'b', ...storyboardClip(1000, 5000, 20_000, 0.5) } as StoryboardClip;
    expect('part' in behind).toBe(false);
    const value = timeline({
      video: [videoTrack('s', [behind]), videoTrack('f', [front('f', 1000, 5000, 20_000)])],
    });
    const [back, shown] = ofKind(layersAt(input(value), 3000), 'storyboard');
    expect(back).toMatchObject({ clipId: 'b', time: 22_000 });
    expect('part' in back!).toBe(false);
    expect(shown).toMatchObject({ clipId: 'f', time: 22_000, dim: 0.5, part: 'front' });
  });

  it('keeps its part when it is split', () => {
    const value = timeline({ video: [videoTrack('s', [front('a', 1000, 6000, 10_000)])] });
    const split = ok(value, { op: 'split', clips: ['a'], at: 3000, alone: false }).timeline;
    expect(storyboardsOf(split).map((clip) => clip.part)).toEqual(['front', 'front']);
  });

  it('is a property owner of its own, with a name of its own', () => {
    expect(ownerOf(front('a', 0, 5000))).toBe('storyboardFront');
    expect(ownerOf({ id: 'b', ...storyboardClip(0, 5000, 0, 0.5) } as StoryboardClip)).toBe(
      'storyboard',
    );
    expect(clipName(front('a', 0, 5000))).toBe('Storyboard (front)');
    expect(clipName({ id: 'b', ...storyboardClip(0, 5000, 0, 0.5) } as StoryboardClip)).toBe(
      'Storyboard',
    );
  });

  it('has the properties of the clip behind: its own dim, frame, length and transform', () => {
    const idsOf = (owner: string): string[] =>
      clipProperties(BUILTIN_STYLES)
        .filter((property) => (property.owners as readonly string[]).includes(owner))
        .map((property) => property.id);
    expect(idsOf('storyboardFront')).toEqual(idsOf('storyboard'));
    expect(idsOf('storyboardFront')).toEqual(expect.arrayContaining(['dim', 'storyboardFrame']));
  });
});

describe('placing a storyboard with a front part from Media', () => {
  it('puts the front clip right above the play, linked with the clip behind, seeded from it', () => {
    const base = project();
    const placed = place(base, withStoryboard(true, true));
    const value = placed.timeline;
    const [back, shown] = storyboardsOf(value).sort((a, b) =>
      a.part === 'front' ? 1 : b.part === 'front' ? -1 : 0,
    );
    expect(back!.part).toBeUndefined();
    expect(shown!.part).toBe('front');
    // The clip behind goes where it went before; the front one right above the play.
    const ids = value.video.map((track) => track.id);
    expect(trackOf(value, back!.id)).toBeGreaterThan(ids.indexOf('background'));
    expect(trackOf(value, back!.id)).toBeLessThan(ids.indexOf('playfield'));
    expect(trackOf(value, shown!.id)).toBe(topPlay(value) + 1);
    expect(value.video[trackOf(value, shown!.id)]!.name).toBe('Storyboard (front)');
    // Its own values, the same as the clip behind starts with.
    const { id: _b, part: _p, ...seed } = back!;
    const { id: _f, part: _q, ...own } = shown!;
    expect(own).toEqual(seed);
    expect(own).toMatchObject({ start: 10_000, dim: DEFAULT_BACKGROUNDS.gameplay.dim });
    // One link holds both, so a move, trim, split or delete takes both.
    const added = value.links.filter((link) => !base.links.some((was) => was.id === link.id));
    expect(added).toHaveLength(1);
    expect(added[0]!.clips).toEqual([back!.id, shown!.id].sort());
    expect(placed.select).toEqual(expect.arrayContaining([back!.id, shown!.id]));
    // One use of the item, as a failure effect with its sound is one.
    expect(projectMediaUses(value, 'storyboard')).toBe(1);
  });

  it('puts the front clip above the topmost track holding a play', () => {
    const value = timeline({
      video: [
        videoTrack('low', [gameplay('p1', 0, 1000, 20_000)]),
        videoTrack('hud', []),
        videoTrack('high', [gameplay('p2', 20_000, 20_000, 40_000)]),
        videoTrack('top', []),
      ],
    });
    const placed = place(value, withStoryboard(true, true), 5000).timeline;
    const shown = storyboardsOf(placed).find((clip) => clip.part === 'front')!;
    expect(placed.video.map((track) => track.id).indexOf('high') + 1).toBe(
      trackOf(placed, shown.id),
    );
  });

  it('keeps the front clip above the play when the item is dropped on a lower track', () => {
    const base = project();
    const background = base.video.find((track) => track.id === 'background')!;
    // A free track under the play to drop on.
    const lower = ok(base, {
      op: 'addTrack',
      kind: 'video',
      index: base.video.indexOf(background) + 1,
      group: null,
    });
    const pointed = lower.select![0]!;
    const value = place(lower.timeline, withStoryboard(true, true), 10_000, pointed).timeline;
    const [back, shown] = [
      storyboardsOf(value).find((clip) => clip.part === undefined)!,
      storyboardsOf(value).find((clip) => clip.part === 'front')!,
    ];
    expect(value.video[trackOf(value, back.id)]!.id).toBe(pointed);
    expect(trackOf(value, shown.id)).toBe(topPlay(value) + 1);
  });

  it('puts the front clip right above the play, not above the clip behind dropped over it', () => {
    const base = project();
    // The Cards track is above the play and free while the play runs, so the clip behind lands there.
    const value = place(base, withStoryboard(true, true), 10_000, 'cards').timeline;
    const back = storyboardsOf(value).find((clip) => clip.part === undefined)!;
    const shown = storyboardsOf(value).find((clip) => clip.part === 'front')!;
    expect(value.video[trackOf(value, back.id)]!.id).toBe('cards');
    expect(trackOf(value, shown.id)).toBe(topPlay(value) + 1);
    expect(trackOf(value, shown.id)).toBeLessThan(trackOf(value, back.id));
    expect(value.video[trackOf(value, shown.id)]!.name).toBe('Storyboard (front)');
  });

  it('puts the front clip right above the play, not above a higher storyboard or background', () => {
    const value = timeline({
      video: [
        videoTrack('play', [gameplay('p', 0, 1000, 20_000)]),
        videoTrack('pic', [{ id: 'old', ...storyboardClip(30_000, 5000, 0, 0.5) } as never]),
      ],
    });
    const placed = place(value, withStoryboard(true, true), 5000).timeline;
    const shown = storyboardsOf(placed).find((clip) => clip.part === 'front')!;
    expect(placed.video.map((track) => track.id).indexOf('play') + 1).toBe(
      trackOf(placed, shown.id),
    );
  });

  it('does not reuse a free front track that was moved below the play', () => {
    const once = place(project(), withStoryboard(true, true), 10_000).timeline;
    const first = storyboardsOf(once).find((clip) => clip.part === 'front')!;
    const frontTrack = once.video[trackOf(once, first.id)]!.id;
    // The user moves the front track under the play.
    const moved = ok(once, {
      op: 'moveTracks',
      tracks: [frontTrack],
      index: 1,
      group: null,
    }).timeline;
    expect(trackOf(moved, first.id)).toBeLessThan(topPlay(moved));
    const twice = place(moved, withStoryboard(true, true), 80_000).timeline;
    const fronts = storyboardsOf(twice).filter((clip) => clip.part === 'front');
    const second = fronts.find((clip) => clip.id !== first.id)!;
    expect(twice.video[trackOf(twice, second.id)]!.id).not.toBe(frontTrack);
    expect(trackOf(twice, second.id)).toBe(topPlay(twice) + 1);
    expect(twice.video).toHaveLength(moved.video.length + 1);
  });

  it('puts a new front track right above the play, not above a busy front track higher up', () => {
    const once = place(project(), withStoryboard(true, true), 10_000).timeline;
    const first = storyboardsOf(once).find((clip) => clip.part === 'front')!;
    const frontTrack = once.video[trackOf(once, first.id)]!.id;
    // The user moves the front track to the top, over the elements.
    const moved = ok(once, {
      op: 'moveTracks',
      tracks: [frontTrack],
      index: once.video.length - 1,
      group: null,
    }).timeline;
    expect(moved.video.at(-1)!.id).toBe(frontTrack);
    // At the same time, so that track is busy.
    const twice = place(moved, withStoryboard(true, true), 10_000).timeline;
    const second = storyboardsOf(twice).find(
      (clip) => clip.part === 'front' && clip.id !== first.id,
    )!;
    expect(trackOf(twice, second.id)).toBe(topPlay(twice) + 1);
  });

  it('puts a second front clip on the front track where it is free', () => {
    const once = place(project(), withStoryboard(true, true), 10_000).timeline;
    const twice = place(once, withStoryboard(true, true), 80_000).timeline;
    const fronts = storyboardsOf(twice).filter((clip) => clip.part === 'front');
    expect(fronts).toHaveLength(2);
    expect(trackOf(twice, fronts[0]!.id)).toBe(trackOf(twice, fronts[1]!.id));
    expect(twice.video).toHaveLength(once.video.length);
  });

  it('places the clip behind alone, unlinked, without a front part', () => {
    const base = project();
    const value = place(base, withStoryboard(true, false)).timeline;
    expect(storyboardsOf(value)).toHaveLength(1);
    expect(storyboardsOf(value)[0]!.part).toBeUndefined();
    expect(value.links).toEqual(base.links);
  });

  it('places the front clip alone, above the play, when nothing is behind the objects', () => {
    const value = place(project(), withStoryboard(false, true)).timeline;
    const [only] = storyboardsOf(value);
    expect(storyboardsOf(value)).toHaveLength(1);
    expect(only!.part).toBe('front');
    expect(trackOf(value, only!.id)).toBe(topPlay(value) + 1);
    expect(projectMediaUses(value, 'storyboard')).toBe(1);
  });

  it('never puts the front clip on the track it is dropped on', () => {
    const base = project();
    const background = base.video.find((track) => track.id === 'background')!;
    // A free track under the play, which the front clip alone would fit on.
    const lower = ok(base, {
      op: 'addTrack',
      kind: 'video',
      index: base.video.indexOf(background) + 1,
      group: null,
    });
    const pointed = lower.select![0]!;
    const value = place(lower.timeline, withStoryboard(false, true), 10_000, pointed).timeline;
    const [only] = storyboardsOf(value);
    expect(value.video[trackOf(value, only!.id)]!.id).not.toBe(pointed);
    expect(trackOf(value, only!.id)).toBe(topPlay(value) + 1);
  });

  it('is offered for pictures behind or in front of the objects or for samples played, not for the Fail layer', () => {
    expect(projectMediaAvailable('storyboard', onePlay(withStoryboard(true, false)))).toBe(true);
    expect(projectMediaAvailable('storyboard', onePlay(withStoryboard(false, true)))).toBe(true);
    const soundsIn = (layer: string): PlayFacts =>
      facts(
        {},
        {
          storyboard: {
            back: false,
            front: false,
            samples: [{ time: 0, path: 'a.wav', volume: 100, layer }],
          },
        },
      );
    expect(projectMediaAvailable('storyboard', onePlay(soundsIn('Background')))).toBe(true);
    const sounds = soundsIn('Fail');
    expect(projectMediaAvailable('storyboard', onePlay(sounds))).toBe(false);
    expect(projectMediaAvailable('storyboard', onePlay(FACTS))).toBe(false);
    const reason = refused(
      project(),
      {
        op: 'placeMedia',
        item: { kind: 'project', item: 'storyboard' },
        at: 0,
        track: null,
        params: PARAMS,
      },
      { ...CTX, facts: onePlay(sounds) },
    );
    expect(reason).toContain('storyboard');
  });

  it('moves and deletes the two clips together', () => {
    const value = place(project(), withStoryboard(true, true)).timeline;
    const [a, b] = storyboardsOf(value);
    const moved = ok(value, { op: 'move', clips: [a!.id], delta: 2000, alone: false });
    expect(clipOf(moved.timeline, a!.id)!.start).toBe(12_000);
    expect(clipOf(moved.timeline, b!.id)!.start).toBe(12_000);
    const gone = ok(value, { op: 'delete', clips: [b!.id], alone: false }).timeline;
    expect(storyboardsOf(gone)).toHaveLength(0);
  });
});
