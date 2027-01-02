// How dark and blurred the picture under a card is, kept on the card itself (`behind`): the edit
// that sets it, and how it goes with the look of a card (a new card, a layout preset's looks).
import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { backgroundsOfCards } from '../src/edit/card-backgrounds.ts';
import { cardLookKey, cardLooksOf, newCardLooksOf } from '../src/edit/card-look.ts';
import { clipProperties } from '../src/edit/clip-properties.ts';
import type {
  BackgroundClip,
  EditTimeline,
  PlayfieldClip,
  SceneClip,
} from '../src/edit/edit-timeline.ts';
import { sceneClip } from '../src/edit/media-clips.ts';
import { applyLayoutPresetScenes } from '../src/edit/preset-scenes-apply.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { layoutPresetChanges } from '../src/layout-presets/layout-preset-changes.ts';
import { checkStoredScenes } from '../src/scenes/check-scene-choices.ts';
import {
  builtinSceneChoices,
  builtinSceneLooks,
  resolveSceneChoice,
} from '../src/style-packs/scene-styles.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import type { FrameShape } from '../src/styles/reference-frame.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { clipOf, ok, refused } from './edit-ops-fixtures.ts';
import { element, FACTS, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { shapeOf } from '../src/edit/frame-shape.ts';

/** A player card, two results cards and a pp counter. */
const scenario = (): EditTimeline =>
  timeline({
    video: [
      videoTrack('hud', [element('pp', 'pp', 0, 8000)]),
      videoTrack('cards', [
        scene('p1', 0, 3000),
        scene('r1', 4000, 3000, { scene: 'results' }),
        scene('r2', 8000, 3000, { scene: 'results' }),
      ]),
    ],
  });
const card = (value: EditTimeline, id: string): SceneClip => clipOf(value, id) as SceneClip;
const set = (clips: string[], patch: { dim?: number; blur?: number }): TimelineEdit => ({
  op: 'setBehind',
  clips,
  patch,
});
const OFF = { dim: 0, blur: 0 };
const NO_BACKGROUND = () => ({ dim: 0, blur: 0, colour: null });

describe('setBehind', () => {
  it('sets one value of one card, and leaves the other value and every other clip', () => {
    const dimmed = ok(scenario(), set(['r1'], { dim: 0.5 }));
    expect(card(dimmed.timeline, 'r1').behind).toEqual({ dim: 0.5, blur: 0 });
    expect(dimmed.label).toBe('Dimming behind Results');
    const both = ok(dimmed.timeline, set(['r1'], { blur: 30 })).timeline;
    expect(card(both, 'r1').behind).toEqual({ dim: 0.5, blur: 30 });
    delete card(both, 'r1').behind;
    expect(both).toEqual(scenario());
  });

  it('sets several cards of any kind in one step, each keeping what is not named', () => {
    const first = ok(scenario(), set(['r1'], { dim: 0.2 })).timeline;
    const result = ok(first, set(['p1', 'r1'], { blur: 10 }));
    expect(card(result.timeline, 'p1').behind).toEqual({ dim: 0, blur: 10 });
    expect(card(result.timeline, 'r1').behind).toEqual({ dim: 0.2, blur: 10 });
    expect(Object.hasOwn(card(result.timeline, 'r2'), 'behind')).toBe(false);
    expect(result.label).toBe('Blur behind 2 clips');
  });

  it('leaves no field when both are back at 0, as if it never was set', () => {
    const on = ok(scenario(), set(['r1'], { dim: 0.5, blur: 3 })).timeline;
    const off = ok(on, set(['r1'], { dim: 0, blur: 0 })).timeline;
    expect(JSON.stringify(off)).toBe(JSON.stringify(scenario()));
  });

  it('refuses values out of bounds, a clip that is no card and a card on a locked track', () => {
    expect(refused(scenario(), set(['r1'], { dim: 1.2 }))).toMatch(/dim/);
    expect(refused(scenario(), set(['r1'], { blur: -1 }))).toMatch(/blur/);
    expect(refused(scenario(), set(['pp'], { dim: 0.5 }))).toContain('is not a card');
    const locked = scenario();
    locked.video[1]!.locked = true;
    expect(refused(locked, set(['r1'], { dim: 0.5 }))).toMatch(/locked/);
  });
});

describe('the look of a card', () => {
  const behind = { dim: 0.4, blur: 8 };
  const withBehind = (id: string) => ok(scenario(), set([id], behind)).timeline;

  it('has the same key with and without it: the card itself is drawn alike', () => {
    expect(cardLookKey(card(withBehind('r1'), 'r1'))).toBe(cardLookKey(card(scenario(), 'r1')));
  });

  it('carries it to a new card of the kind, as a copy', () => {
    const value = withBehind('r1');
    const look = newCardLooksOf(value, builtinSceneLooks()).results;
    expect(look.behind).toEqual(behind);
    expect(look.behind).not.toBe(card(value, 'r1').behind);
    expect(sceneClip('results', look, 0, 5000).behind).toEqual(behind);
    const plain = sceneClip('results', builtinSceneChoices().results, 0, 5000);
    expect(Object.hasOwn(plain, 'behind')).toBe(false);
  });

  it('is that of the first card that has it, on a new card with the look of the first', () => {
    const value = withBehind('r2');
    card(value, 'r2').options = { ...card(value, 'r2').options, other: true };
    const look = newCardLooksOf(value, builtinSceneLooks()).results;
    expect(look.behind).toEqual(behind);
    expect(look.behind).not.toBe(card(value, 'r2').behind);
    expect(look.options).toEqual(card(value, 'r1').options);
    const both = ok(value, set(['r1'], { dim: 0.2, blur: 3 })).timeline;
    expect(newCardLooksOf(both, builtinSceneLooks()).results.behind).toEqual({ dim: 0.2, blur: 3 });
  });

  it('is saved with the looks of a layout preset and laid on the cards, or taken off them', () => {
    const value = withBehind('r2');
    const looks = cardLooksOf(value, builtinSceneLooks());
    expect(looks.results.map((look) => look.behind)).toEqual([OFF, behind]);
    const applied = applyLayoutPresetScenes(scenario(), looks, NO_BACKGROUND);
    expect(card(applied, 'r2').behind).toEqual(behind);
    expect(Object.hasOwn(card(applied, 'r1'), 'behind')).toBe(false);
    const plain = cardLooksOf(scenario(), builtinSceneLooks());
    const back = applyLayoutPresetScenes(value, plain, NO_BACKGROUND);
    expect(Object.hasOwn(card(back, 'r2'), 'behind')).toBe(false);
  });

  it('is left as it is by a look that does not say, as one saved before it was kept', () => {
    const value = withBehind('r2');
    const applied = applyLayoutPresetScenes(value, builtinSceneLooks(), NO_BACKGROUND);
    expect(card(applied, 'r2').behind).toEqual(behind);
    expect(Object.hasOwn(card(applied, 'r1'), 'behind')).toBe(false);
  });

  it('is kept as it was said for a kind with no card, and off is nothing on a new card', () => {
    const none = timeline({ video: [videoTrack('cards', [scene('p1', 0, 3000)])] });
    const { results } = builtinSceneLooks();
    for (const said of [undefined, OFF, behind]) {
      const stored = {
        ...builtinSceneLooks(),
        results: [{ ...results[0]!, ...(said === undefined ? {} : { behind: said }) }],
      };
      expect(cardLooksOf(none, stored).results[0]!.behind).toEqual(said);
      const made = newCardLooksOf(none, stored).results;
      expect(made.behind).toEqual(said === behind ? behind : undefined);
    }
  });

  const built = (results: Partial<SceneClip> = {}, shape?: FrameShape): EditTimeline =>
    buildEditTimeline({
      cards: {
        ...builtinSceneChoices(),
        results: { ...builtinSceneChoices().results, ...results },
      },
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts: FACTS,
      ...(shape === undefined ? {} : { shape }),
    });
  const ownOf = (value: EditTimeline): BackgroundClip =>
    clipOf(value, backgroundsOfCards(value).get('results')!) as BackgroundClip;

  it('is that of its own background clip, where no play is under it and it has none set', () => {
    const style = { dim: 0.7, blur: 28, colour: '#102030' };
    const laid = (value: EditTimeline, said: typeof behind | undefined) => {
      const looks = builtinSceneLooks();
      if (said !== undefined) looks.results[0]!.behind = said;
      const made = applyLayoutPresetScenes(value, looks, () => style);
      const { dim, blur, colour } = ownOf(made);
      expect(colour).toBe(style.colour);
      return { card: card(made, 'results').behind, own: { dim, blur } };
    };
    const own = { dim: 0.7, blur: 28 };
    const said = (value: EditTimeline) =>
      cardLooksOf(value, builtinSceneLooks()).results.map((look) => look.behind);
    expect(laid(built(), undefined)).toEqual({ card: undefined, own });
    expect(laid(built(), behind)).toEqual({ card: undefined, own: behind });
    expect(laid(built(), OFF)).toEqual({ card: undefined, own: OFF });
    expect(said(built())).toEqual([undefined]);
    const set = built();
    const mine = { dim: 0.5, blur: 5 };
    card(set, 'results').behind = mine;
    expect(laid(set, undefined)).toEqual({ card: mine, own });
    expect(laid(set, behind)).toEqual({ card: behind, own });
    expect(laid(set, OFF)).toEqual({ card: undefined, own });
    expect(said(set)).toEqual([mine]);
    // The play goes on under the card, on a track below it.
    const over = built();
    const play = clipOf(over, 'playfield-1') as PlayfieldClip;
    play.outPoint += 2000;
    expect(laid(over, undefined)).toEqual({ card: undefined, own });
    expect(laid(over, behind)).toEqual({ card: behind, own });
    expect(said(over)).toEqual([undefined]);
    play.disabled = true;
    expect(laid(over, behind)).toEqual({ card: undefined, own: behind });
    play.disabled = false;
    over.video.push(over.video.splice(1, 1)[0]!);
    expect(over.video.at(-1)!.clips).toContain(play);
    expect(laid(over, behind)).toEqual({ card: undefined, own: behind });
    const made = built({ behind });
    expect(card(made, 'results').behind).toBeUndefined();
    expect(ownOf(made)).toMatchObject(behind);
  });

  it('is not taken from the start of vertical results by a background clip of their own', () => {
    const style = { dim: 0.7, blur: 28, colour: '#102030' };
    const start = { dim: 0, blur: 10 };
    const looks = { ...builtinSceneLooks() };
    looks.results = [{ ...looks.results[0]!, behind: start }];
    const tall = { ...built(), shape: 'vertical' as const };
    expect(ownOf(applyLayoutPresetScenes(tall, looks, () => style))).toMatchObject(style);
    expect(ownOf(applyLayoutPresetScenes(built(), looks, () => style))).toMatchObject(start);
    looks.results = [{ ...looks.results[0]!, behind: { dim: 0, blur: 11 } }];
    expect(ownOf(applyLayoutPresetScenes(tall, looks, () => style))).toMatchObject({ blur: 11 });
  });

  it('is not taken from the start of vertical results in a new time line either', () => {
    const start = { behind: { dim: 0, blur: 10 } };
    const { dim, blur } = ownOf(built());
    expect(dim).toBeGreaterThan(0);
    expect(ownOf(built(start, 'vertical'))).toMatchObject({ dim, blur });
    expect(ownOf(built(start))).toMatchObject(start.behind);
    expect(ownOf(built({ behind }, 'vertical'))).toMatchObject(behind);
  });

  it('is compared as a change of the look, where both say', () => {
    const made = built();
    made.video[0]!.clips = made.video[0]!.clips.filter(({ id }) => id !== ownOf(made).id);
    const structure = {
      structure: timelineStructure(made),
      frameMs: 20,
      timeline: made,
      shape: shapeOf(made),
    };
    const saved = { scenes: cardLooksOf(made, builtinSceneLooks()) };
    expect(saved.scenes.results[0]!.behind).toEqual(OFF);
    card(made, 'results').behind = { ...behind };
    const now = { scenes: cardLooksOf(made, builtinSceneLooks()) };
    expect(layoutPresetChanges(saved, now, structure)).toEqual([
      { part: 'scenes', label: 'Results dimming and blur', from: '', to: 'changed' },
    ]);
    expect(layoutPresetChanges(now, now, structure)).toEqual([]);
    expect(layoutPresetChanges(now, saved, structure)).toHaveLength(1);
    const silent = { scenes: { ...now.scenes, results: builtinSceneLooks().results } };
    expect(layoutPresetChanges(silent, now, structure)).toEqual([]);
    expect(layoutPresetChanges(now, silent, structure)).toEqual([]);
  });

  it('is checked in a stored look, and kept when the look is resolved', () => {
    const scenes = (value: unknown) => ({
      ...builtinSceneLooks(),
      results: [{ ...builtinSceneChoices().results, behind: value }],
    });
    expect(() => checkStoredScenes(scenes(behind), 'scenes', BUILTIN_STYLES)).not.toThrow();
    expect(() => checkStoredScenes(scenes({ dim: 2, blur: 0 }), 'scenes')).toThrow(/behind\.dim/);
    const look = scenes(behind).results[0] as Parameters<typeof resolveSceneChoice>[1];
    expect(resolveSceneChoice('results', look, BUILTIN_STYLES, 'horizontal').choice.behind).toEqual(
      behind,
    );
    const off = resolveSceneChoice(
      'results',
      { ...look, behind: OFF },
      BUILTIN_STYLES,
      'horizontal',
    );
    expect(off.choice.behind).toEqual(OFF);
  });
});

describe('the clip property list', () => {
  it('has a row for each of the two values, for every kind of card', () => {
    for (const id of ['behindDim', 'behindBlur']) {
      const property = clipProperties(BUILTIN_STYLES).find((entry) => entry.id === id)!;
      expect(property.owners).toEqual(['scene:playerCard', 'scene:beatmapCard', 'scene:results']);
      const clip = card(scenario(), 'r1');
      for (const value of property.samples(clip, BUILTIN_STYLES)) {
        const made = ok(scenario(), property.edit({ clip } as never, value)).timeline;
        expect(card(made, 'r1').behind).toBeDefined();
      }
      expect(property.samples(clip, BUILTIN_STYLES).length).toBeGreaterThan(0);
    }
  });
});
