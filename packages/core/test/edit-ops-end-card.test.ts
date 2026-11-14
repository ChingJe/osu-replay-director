import { describe, expect, it } from 'vitest';
import { buildEditTimeline, DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import { clipEnd, timelineEnd } from '../src/edit/clips.ts';
import type { AudioClip, EditTimeline, VideoClip } from '../src/edit/edit-timeline.ts';
import type { MediaItem, PlaceParams } from '../src/edit/file-media.ts';
import { MAX_VIDEO_MS, SCENE_CLIP_LIMITS } from '../src/edit/limits.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, EditResult } from '../src/edit/ops/timeline-edit.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { defaultLayout } from '../src/layout/layout.ts';
import type { PlacedElement } from '../src/layout/layout.ts';
import { audioTrack } from '../src/edit/element-tracks.ts';
import { FACTS, element, media, videoTrack } from './edit-fixtures.ts';

const CONTEXT: EditContext = {
  facts: FACTS,
  frameMs: 20,
  mediaLengths: new Map(),
  resolvedRects: new Map(),
};

const BASE = defaultLayout();
const LAYOUT = {
  elements: [
    ...BASE.elements,
    {
      ...BASE.elements.find((element) => element.type === 'playfield')!,
      id: 'custom-1',
      type: 'image' as const,
      styleId: 'image.default',
      options: {},
      scenes: ['gameplay' as const],
    } satisfies PlacedElement,
  ],
};

const project = (): EditTimeline =>
  buildEditTimeline({
    rules: DEFAULT_TIMELINE_RULES,
    layout: BASE,
    tracks: null,
    facts: FACTS,
  });

const picture = (duration: number): MediaItem => ({
  kind: 'element',
  elementId: 'custom-1',
  inPoint: 0,
  duration,
  sounds: [],
});

function place(
  timeline: EditTimeline,
  item: MediaItem,
  at: number,
  extendEndCard = true,
): Extract<EditResult, { ok: true }> {
  const params: PlaceParams = {
    rules: DEFAULT_TIMELINE_RULES,
    gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
    extendEndCard,
  };
  const result = applyEdit(
    timeline,
    LAYOUT,
    { op: 'placeMedia', item, at, track: null, params },
    CONTEXT,
  );
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result;
}

const clip = (timeline: EditTimeline, id: string): VideoClip | AudioClip =>
  [...timeline.video, ...timeline.audio]
    .flatMap((track): (VideoClip | AudioClip)[] => track.clips)
    .find((c) => c.id === id)!;
const end = (timeline: EditTimeline, id: string) => clipEnd(clip(timeline, id), 1);

describe('placeMedia: the card that ends the video follows', () => {
  const base = project();
  const E = timelineEnd(base);

  it('lengthens the results card and the song linked to it to the new end, in the same step', () => {
    expect(end(base, 'results')).toBe(E);
    const result = place(base, picture(5000), E + 1000);
    const to = E + 6000;
    expect(end(result.timeline, 'results')).toBe(to);
    expect(end(result.timeline, 'results-music')).toBe(to);
    expect(result.notes!.cardExtended).toEqual({ scene: 'results', from: E, to });
    expect(result.notes!.cardKept).toBeNull();
    // It is one result: the placed clip and the lengthened card arrive together.
    expect(result.history).toBe(true);
    expect(timelineEnd(result.timeline)).toBe(to);
    // The start does not move; the fade out of the song and the transition at the end go with the end.
    expect(clip(result.timeline, 'results').start).toBe(clip(base, 'results').start);
    expect(clip(result.timeline, 'results-music').fadeOutMs).toBe(1000);
    const out = result.timeline.video
      .flatMap((track) => track.transitions)
      .find((transition) => transition.id === 'transition-results-out');
    expect(out).toMatchObject({ at: { edge: 'end', clip: 'results' }, kind: 'dipToBlack' });
  });

  it('leaves the clips that are not linked to the card as they were', () => {
    const result = place(base, picture(5000), E);
    expect(end(result.timeline, 'background-results')).toBe(E);
    expect(clip(result.timeline, 'background-results')).toEqual(clip(base, 'background-results'));
    expect(clip(result.timeline, 'playfield-1')).toEqual(clip(base, 'playfield-1'));
  });

  it('does nothing when the setting is off, when the video does not get longer, or for the project’s own media', () => {
    const off = place(base, picture(5000), E + 1000, false);
    expect(end(off.timeline, 'results')).toBe(E);
    expect(off.notes!.cardExtended).toBeNull();
    // Inside the video.
    const inside = place(base, picture(5000), 20_000);
    expect(end(inside.timeline, 'results')).toBe(E);
    expect(inside.notes!.cardExtended).toBeNull();
    // Ending exactly at the end is not longer.
    expect(place(base, picture(4000), E - 4000).notes!.cardExtended).toBeNull();
    // A card put back later does not lengthen the old one.
    const params: PlaceParams = {
      rules: DEFAULT_TIMELINE_RULES,
      gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
      extendEndCard: true,
    };
    const card = applyEdit(
      base,
      LAYOUT,
      { op: 'placeMedia', item: { kind: 'project', item: 'results' }, at: E, track: null, params },
      CONTEXT,
    );
    expect(card.ok && end(card.timeline, 'results')).toBe(E);
  });

  it('does not lengthen a card when something else ends the video', () => {
    const longer = structuredClone(base);
    // A sound runs on past the card: the video ends with it, not with the card.
    longer.audio.push(
      audioTrack('long-sound', '', [
        media('long', 70_000, 30_000, {
          source: { kind: 'asset', asset: { sha256: 'a'.repeat(64), type: 'wav', name: 'x.wav' } },
        }),
      ]),
    );
    expect(timelineEnd(longer)).toBeGreaterThan(E);
    const result = place(longer, picture(5000), timelineEnd(longer) + 1000);
    expect(end(result.timeline, 'results')).toBe(E);
    expect(result.notes!.cardExtended).toBeNull();
  });

  it('does not count a disabled card or a card on a disabled track as the end', () => {
    const off = structuredClone(base);
    off.video.find((track) => track.id === 'cards')!.disabled = true;
    const result = place(off, picture(5000), timelineEnd(off) + 1000);
    expect(end(result.timeline, 'results')).toBe(E);
    expect(result.notes!.cardExtended).toBeNull();
  });

  it('keeps the card as long as it was, and says why, when its track is locked', () => {
    const locked = structuredClone(base);
    locked.video.find((track) => track.id === 'cards')!.locked = true;
    const result = place(locked, picture(5000), E + 1000);
    expect(end(result.timeline, 'results')).toBe(E);
    expect(result.notes!.cardExtended).toBeNull();
    expect(result.notes!.cardKept).toMatch(/locked/);
    // The picture was put on the time line all the same, and the song stayed with the card.
    expect(timelineEnd(result.timeline)).toBe(E + 6000);
    expect(end(result.timeline, 'results-music')).toBe(E);
  });

  it('leaves everything whole when a clip linked to the card cannot follow it', () => {
    // A clip that reads the replay cannot run longer than the replay does.
    const linked = structuredClone(base);
    const reader = clip(base, 'element-2-1') as { elementId: string };
    linked.video.push(
      videoTrack('fx', [
        element('fx-1', reader.elementId, E - 9000, 9000, { replay: { inPoint: 52_000 } }),
      ]),
    );
    const link = linked.links.find((candidate) => candidate.id === 'link-results')!;
    link.clips = [...link.clips, 'fx-1'].sort();
    const result = place(linked, picture(5000), E + 1000);
    // The card and the song were lengthened first and given back when the clip refused.
    expect(clip(result.timeline, 'results')).toEqual(clip(base, 'results'));
    expect(clip(result.timeline, 'results-music')).toEqual(clip(base, 'results-music'));
    expect(result.notes!.cardKept).toMatch(/replay ends there/);
    expect(result.notes!.cardExtended).toBeNull();
    expect(timelineEnd(result.timeline)).toBe(E + 6000);
  });

  it('lengthens the card that ends the video, whichever card it is', () => {
    // A time line that is only the intro: it ends on the beatmap card.
    const intro = structuredClone(base);
    const cards = intro.video.find((track) => track.id === 'cards')!;
    cards.clips = cards.clips.filter((c) => c.id === 'beatmap-card');
    cards.transitions = [];
    intro.video = [cards];
    intro.audio = [];
    intro.groups = [];
    intro.links = [];
    const last = timelineEnd(intro);
    expect(end(intro, 'beatmap-card')).toBe(last);
    const result = place(intro, picture(5000), last + 1000);
    expect(result.notes!.cardExtended).toEqual({
      scene: 'beatmapCard',
      from: last,
      to: last + 6000,
    });
    expect(end(result.timeline, 'beatmap-card')).toBe(last + 6000);
  });

  it('lengthens a card up to the longest video', () => {
    expect(SCENE_CLIP_LIMITS.max).toBe(MAX_VIDEO_MS);
    const result = place(base, picture(60_000), MAX_VIDEO_MS - 30_000);
    expect(result.notes!.trimmedAtMax).toBe(true);
    expect(end(result.timeline, 'results')).toBe(MAX_VIDEO_MS);
    expect(result.notes!.cardExtended!.to).toBe(MAX_VIDEO_MS);
  });

  it('lengthens each card that ends the video', () => {
    const two = structuredClone(base);
    const twin = structuredClone(clip(base, 'results'));
    const track = structuredClone(base.video.find((entry) => entry.id === 'cards')!);
    track.id = 'cards-2';
    track.transitions = [];
    track.clips = [{ ...twin, id: 'results-2' } as never];
    two.video.push(track);
    const result = place(two, picture(5000), E + 1000);
    expect(end(result.timeline, 'results')).toBe(E + 6000);
    expect(end(result.timeline, 'results-2')).toBe(E + 6000);
  });
});
