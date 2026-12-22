/**
 * The `Behind the card` section of the inspector: what it shows of one card and of several, that a
 * change reaches the cards selected and no other, and what a card put in from Media starts with.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { SceneClip } from '@ord/core/edit';
import { builtinSceneChoices } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { projectMediaParamsOf } from '../src/project/new-project-media.ts';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { cardBehindRows } from '../src/studio/panel/card-behind-rows.ts';
import { installFakeDom } from './fake-dom.ts';
import { newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

function project(): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
}

const cardsOf = (state: StudioState): SceneClip[] =>
  state.timeline.video.flatMap((track) =>
    track.clips.flatMap((clip) => (clip.kind === 'scene' ? [clip] : [])),
  );
const card = (state: StudioState, scene: string) =>
  cardsOf(state).find((clip) => clip.scene === scene)!;

/** The number field `name` of the section for `cards`. */
function fieldOf(state: StudioState, cards: readonly SceneClip[], name: string): HTMLInputElement {
  for (const row of cardBehindRows(state, cards)) {
    const input = row.querySelector<HTMLInputElement>(`[data-field="${name}"]`);
    if (input !== null) {
      document.body.append(row);
      return input;
    }
  }
  throw new Error(`no field ${name}`);
}

/** Types `value` into the field `name`. */
function type(state: StudioState, cards: readonly SceneClip[], name: string, value: number): void {
  const input = fieldOf(state, cards, name);
  Object.assign(input, { value: String(value), valueAsNumber: value });
  input.dispatchEvent({ type: 'change' } as Event);
}

beforeEach(() => {
  installFakeDom();
});

describe('the section behind the card', () => {
  it('is there for cards only', () => {
    const state = newState(project());
    expect(cardBehindRows(state, [])).toEqual([]);
    expect(cardBehindRows(state, [card(state, 'results')])).toHaveLength(3);
  });

  it('shows none for a card that has none, and changes that card alone', () => {
    const state = newState(project());
    const others = JSON.stringify(cardsOf(state).filter((clip) => clip.scene !== 'results'));
    expect(fieldOf(state, [card(state, 'results')], 'behind-dim').getAttribute('value')).toBe('0');
    type(state, [card(state, 'results')], 'behind-dim', 70);
    type(state, [card(state, 'results')], 'behind-blur', 28);
    expect(card(state, 'results').behind).toEqual({ dim: 0.7, blur: 28 });
    expect(fieldOf(state, [card(state, 'results')], 'behind-dim').getAttribute('value')).toBe('70');
    expect(JSON.stringify(cardsOf(state).filter((clip) => clip.scene !== 'results'))).toBe(others);
    state.undo();
    expect(card(state, 'results').behind).toEqual({ dim: 0.7, blur: 0 });
  });

  it('says Mixed for cards of any kind that differ, and changes the one value on each in one step', () => {
    const state = newState(project());
    const both = () => [card(state, 'results'), card(state, 'playerCard')];
    type(state, [card(state, 'results')], 'behind-dim', 70);
    type(state, both(), 'behind-blur', 10);
    const dim = fieldOf(state, both(), 'behind-dim');
    expect([dim.getAttribute('value'), dim.placeholder]).toEqual(['', 'Mixed']);
    expect(both().map((clip) => clip.behind)).toEqual([
      { dim: 0.7, blur: 10 },
      { dim: 0, blur: 10 },
    ]);
    type(state, both(), 'behind-dim', 50);
    expect(both().map((clip) => clip.behind?.dim)).toEqual([0.5, 0.5]);
    state.undo();
    expect(both().map((clip) => clip.behind?.dim)).toEqual([0.7, 0]);
  });
});

describe('a card put in from Media', () => {
  const looks = (state: StudioState) =>
    projectMediaParamsOf(
      {
        timeline: state.timeline,
        scenes: {
          playerCard: [builtinSceneChoices().playerCard],
          beatmapCard: [builtinSceneChoices().beatmapCard],
          results: [builtinSceneChoices().results],
        },
      } as unknown as Parameters<typeof projectMediaParamsOf>[0],
      DEFAULT_TIMELINE_RULES,
      false,
      DEFAULT_PREFS,
    ).cards;

  it('starts as its style starts the background under it, which the cards there do not get', () => {
    const state = newState(project());
    for (const look of Object.values(looks(state))) {
      expect(look.behind).toEqual({ dim: 0.7, blur: 28 });
    }
    expect(cardsOf(state).some((clip) => clip.behind !== undefined)).toBe(false);
  });

  it('starts as the card of its kind that is there has it', () => {
    const state = newState(project());
    type(state, [card(state, 'results')], 'behind-dim', 40);
    expect(looks(state).results.behind).toEqual({ dim: 0.4, blur: 0 });
    expect(looks(state).playerCard.behind).toEqual({ dim: 0.7, blur: 28 });
  });
});
