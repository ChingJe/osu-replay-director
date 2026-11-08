/** What a join's chip and the Inspector say a transition does: the same words at a join with a card. */
import { describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import { effectiveTransition } from '@ord/core/edit';
import type { EditTimeline, Transition } from '@ord/core/edit';
import { TRANSITION_INFO } from '../src/ui/transition-choices.ts';
import { joinDescription } from '../src/studio/timeline/labels.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

const FRAME = 1000 / 60;

function joinInto(timeline: EditTimeline, id: string) {
  return effectiveTransition(timeline, id, { facts: FACTS, frameMs: FRAME })!;
}

describe('the description of a join', () => {
  it('says what the card and the held frame do at a join with a card', () => {
    const timeline = newTimeline(defaultLayout(), FACTS);
    const clips = timeline.video.find((track) => track.id === 'main')!.clips;
    const play = clips.find((clip) => clip.kind === 'gameplay')!;
    const results = clips.find((clip) => clip.kind === 'scene' && clip.scene === 'results')!;
    const opening = joinDescription(joinInto(timeline, play.id), {
      kind: 'crossfade',
      durationMs: 800,
      align: 'card',
      fadeGameplaySound: false,
    });
    expect(opening).toContain('blurred card background sharpens');
    expect(opening).toContain('holds its first frame for the whole window');
    const ending = joinDescription(joinInto(timeline, results.id), {
      kind: 'fade',
      durationMs: 800,
      align: 'card',
      fadeGameplaySound: false,
    });
    expect(ending).toContain('Fade through black');
    expect(ending).toContain('holds its last frame');
    const cut: Transition = { kind: 'cut' };
    expect(joinDescription(joinInto(timeline, play.id), cut)).toContain('Cuts straight');
  });

  it('is the kind’s own description at a join between plays', () => {
    const timeline = newTimeline(defaultLayout(), FACTS);
    const clips = timeline.video.find((track) => track.id === 'main')!.clips;
    const play = clips.find((clip) => clip.kind === 'gameplay')!;
    const join = { ...joinInto(timeline, play.id), join: { kind: 'play' } as const };
    expect(
      joinDescription(join, {
        kind: 'crossfade',
        durationMs: 800,
        align: 'center',
        fadeGameplaySound: false,
      }),
    ).toBe(TRANSITION_INFO.crossfade.description);
  });
});
