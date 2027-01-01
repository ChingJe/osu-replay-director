import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, PlayfieldClip } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { sourceRows } from '../src/studio/panel/clip-replay.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { momentWithoutPlay, videoTimeOfBeatmap } from '../src/studio/timeline/playhead.ts';
import { videoSpansOf, videoTimesOf } from '../src/studio/timeline/regions.ts';
import { withSecondPlay } from './clip-independence-world.ts';
import { installFakeDom } from './fake-dom.ts';
import { newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

/** A new time line with its play in a second one too, 20 s later, on a track under the first's. */
function apart(): { timeline: EditTimeline; first: PlayfieldClip; other: PlayfieldClip } {
  const timeline = withSecondPlay(newTimeline());
  const [first] = playfieldClipsOf(timeline);
  const other: PlayfieldClip = {
    ...structuredClone(first!),
    id: 'other-1',
    play: 2,
    start: first!.start + 20_000,
  };
  const track = timeline.video.find((each) => each.clips.some((clip) => clip === first))!;
  timeline.video.unshift({ ...track, id: 'other', clips: [other], transitions: [] });
  return { timeline, first: first!, other };
}

describe('the studio with a time line of two plays', () => {
  beforeEach(() => void installFakeDom());
  afterEach(() => void Reflect.deleteProperty(globalThis, 'document'));

  it('finds a moment of the beatmap in the clips of the play it is asked for', () => {
    const { timeline, first, other } = apart();
    expect(videoTimesOf(timeline, 1, 0)).toEqual([first.start - first.inPoint]);
    expect(videoTimesOf(timeline, 2, 0)).toEqual([other.start - other.inPoint]);
    expect(videoSpansOf(timeline, 2, 0, 1000)).toEqual([
      { start: other.start - other.inPoint, end: other.start - other.inPoint + 1000 },
    ]);
  });

  it('goes by the play the player plays', () => {
    const { timeline, first } = apart();
    expect(videoTimeOfBeatmap(timeline, 0)).toBe(first.start - first.inPoint);
    first.disabled = true;
    expect(videoTimeOfBeatmap(timeline, 0)).toBeNull();
    expect(momentWithoutPlay(timeline, 0)).toEqual({
      at: first.start - first.inPoint,
      clip: null,
    });
  });

  it('says how far a clip is from its own play, and offers to match it to that one', () => {
    const { timeline, other } = apart();
    const hud = timeline.video.find((track) =>
      track.clips.some((clip) => clip.kind === 'element' && clip.replay !== null),
    )!;
    const [clip] = hud.clips as ElementClip[];
    clip!.play = 2;
    clip!.start = other.start;
    clip!.duration = 1000;
    const shown = (inPoint: number) => {
      clip!.replay = { inPoint };
      const state = newState({ timeline, ...SKIN_LOOK } as unknown as StudioProject);
      const context = {
        state,
        frameMs: 20,
        facts: { first: { play: timeline.playExtent }, others: [] },
      };
      document.body.replaceChildren(...sourceRows(context as unknown as PanelContext, [clip!]));
      const match = document.body.querySelector<HTMLElement>('[data-studio="match-play"]')!;
      return { off: match.getAttribute('aria-disabled'), text: document.body.textContent };
    };
    expect(shown(other.inPoint)).toMatchObject({ off: 'true' });
    expect(shown(other.inPoint).text).not.toContain('the play under it');
    expect(shown(other.inPoint + 2000).off).toBeNull();
    expect(shown(other.inPoint + 2000).text).toContain('2.0 s ahead of the play under it');
  });

  it('holds a typed start of an element in the replays as a whole, whichever it shows', () => {
    const { timeline } = apart();
    timeline.others![0]!.playExtent.end = 12_000;
    const hud = timeline.video.find((track) =>
      track.clips.some((clip) => clip.kind === 'element' && clip.replay !== null),
    )!;
    const [clip] = hud.clips as ElementClip[];
    const state = newState({
      timeline,
      inOut: { in: null, out: null },
      ...SKIN_LOOK,
    } as unknown as StudioProject);
    const startAfter = (play: 1 | 2): number => {
      clip!.play = 2;
      if (play === 1) delete clip!.play;
      const context = {
        state,
        frameMs: 20,
        facts: { first: { play: timeline.playExtent }, others: [] },
      };
      const rows = sourceRows(context as unknown as PanelContext, [clip!]);
      document.body.replaceChildren(...rows);
      const input = document.body.querySelector<HTMLInputElement>('[data-field="replay-start"]')!;
      input.value = '0:10.000';
      input.dispatchEvent({ type: 'change' } as Event);
      const found = state.timeline.video
        .flatMap((track) => track.clips)
        .find((each) => each.id === clip!.id) as ElementClip;
      state.undo();
      return found.replay!.inPoint;
    };
    // The second play ends at 12 s: an element reads on to where the first one ends.
    expect(startAfter(1)).toBe(startAfter(2));
    expect(startAfter(2)).toBe(10_000);
  });

  it('says of a comparison what is so of either play, and types a start in either', () => {
    const { timeline, first, other } = apart();
    // The first play stops 4 s into the replay; the second is in step with it and goes on.
    other.start = first.start;
    first.outPoint = first.inPoint + 4000;
    const hud = timeline.video.find((track) =>
      track.clips.some((clip) => clip.kind === 'element' && clip.replay !== null),
    )!;
    const [clip] = hud.clips as ElementClip[];
    Object.assign(clip!, { type: 'comparison', styleId: 'builtin:comparison.arc', options: {} });
    clip!.start = first.start + 6000;
    clip!.duration = 1000;
    clip!.replay = { inPoint: first.inPoint + 6000 };
    hud.clips.length = 1;
    const own = { ...timeline.playExtent };
    timeline.playExtent.end = first.outPoint;
    timeline.others![0]!.playExtent = own;
    const state = newState({
      timeline,
      inOut: { in: null, out: null },
      ...SKIN_LOOK,
    } as unknown as StudioProject);
    const context = {
      state,
      frameMs: 20,
      facts: { first: { play: timeline.playExtent }, others: [] },
    };
    document.body.replaceChildren(...sourceRows(context as unknown as PanelContext, [clip!]));
    const match = document.body.querySelector<HTMLElement>('[data-studio="match-play"]')!;
    expect(match.getAttribute('aria-disabled')).toBe('true');
    expect(document.body.textContent).not.toContain('the play under it');
    const input = document.body.querySelector<HTMLInputElement>('[data-field="replay-start"]')!;
    input.value = '99:00:00';
    input.dispatchEvent({ type: 'change' } as Event);
    const found = state.timeline.video
      .flatMap((track) => track.clips)
      .find((each) => each.id === clip!.id) as ElementClip;
    expect(found.replay!.inPoint).toBe(own.end);
  });
});
