/**
 * The mods a card clip hides, kept on the clip itself (`hiddenMods`, next to `skinId`): the edit
 * that sets them, the cards it reaches, how a stored list passes the checks, and how the list
 * goes with the look of a card (the key of a look, a new card, a layout preset's looks).
 */
import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { cardLookKey, cardLooksOf, newCardLooksOf } from '../src/edit/card-look.ts';
import { clipProperties } from '../src/edit/clip-properties.ts';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { applyLayoutPresetScenes } from '../src/edit/preset-scenes-apply.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { layoutPresetChanges } from '../src/layout-presets/layout-preset-changes.ts';
import { checkStoredScenes } from '../src/scenes/check-scene-choices.ts';
import {
  builtinSceneChoices,
  builtinSceneLooks,
  resolveSceneChoice,
} from '../src/style-packs/scene-styles.ts';
import type { SceneChoice } from '../src/style-packs/scene-styles.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { clipOf, ok, problemOf, refused } from './edit-ops-fixtures.ts';
import { element, FACTS, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { shapeOf } from '../src/edit/frame-shape.ts';

/** Two beatmap cards and a results card, a player box (it reads no mods of a card) and a pp counter. */
function scenario(): EditTimeline {
  return timeline({
    video: [
      videoTrack('cards', [
        scene('b1', 0, 3000, { scene: 'beatmapCard' }),
        scene('b2', 4000, 3000, { scene: 'beatmapCard' }),
        scene('r1', 8000, 3000, { scene: 'results' }),
      ]),
      videoTrack('hud', [element('pp', 'pp', 0, 8000)]),
    ],
  });
}

const card = (value: EditTimeline, id: string): SceneClip => clipOf(value, id) as SceneClip;
const anyClip = (value: EditTimeline, id: string) => clipOf(value, id)!;

describe('setHiddenMods', () => {
  it('hides a mod on the cards named and on no other', () => {
    const result = ok(scenario(), {
      op: 'setHiddenMods',
      clips: ['b1'],
      mods: ['HD'],
      hidden: true,
    });
    expect(card(result.timeline, 'b1').hiddenMods).toEqual(['HD']);
    expect(Object.hasOwn(card(result.timeline, 'b2'), 'hiddenMods')).toBe(false);
    expect(Object.hasOwn(card(result.timeline, 'r1'), 'hiddenMods')).toBe(false);
    expect(result.label).toBe('Hidden mods of Beatmap card');
  });

  it('names the number of clips when it writes to several', () => {
    const result = ok(scenario(), {
      op: 'setHiddenMods',
      clips: ['b1', 'b2', 'r1'],
      mods: ['HD'],
      hidden: true,
    });
    expect(result.label).toBe('Hidden mods of 3 clips');
  });

  it('keeps the list in the order of the twelve, and the other mods of a card when one changes', () => {
    const first = ok(scenario(), {
      op: 'setHiddenMods',
      clips: ['b1', 'b2'],
      mods: ['FL', 'NM'],
      hidden: true,
    });
    const second = ok(first.timeline, {
      op: 'setHiddenMods',
      clips: ['b2'],
      mods: ['EZ'],
      hidden: true,
    });
    expect(card(second.timeline, 'b1').hiddenMods).toEqual(['NM', 'FL']);
    expect(card(second.timeline, 'b2').hiddenMods).toEqual(['NM', 'EZ', 'FL']);
    const shown = ok(second.timeline, {
      op: 'setHiddenMods',
      clips: ['b1', 'b2'],
      mods: ['NM'],
      hidden: false,
    });
    expect(card(shown.timeline, 'b1').hiddenMods).toEqual(['FL']);
    expect(card(shown.timeline, 'b2').hiddenMods).toEqual(['EZ', 'FL']);
  });

  it('leaves no field when the last mod is shown again, as if it never was set', () => {
    const set = ok(scenario(), { op: 'setHiddenMods', clips: ['b1'], mods: ['HD'], hidden: true });
    const off = ok(set.timeline, {
      op: 'setHiddenMods',
      clips: ['b1'],
      mods: ['HD'],
      hidden: false,
    });
    expect(JSON.stringify(off.timeline)).toBe(JSON.stringify(scenario()));
  });

  it('refuses a mod that cannot be hidden, and clips that are no card', () => {
    expect(
      refused(scenario(), { op: 'setHiddenMods', clips: ['b1'], mods: ['DC'], hidden: true }),
    ).toContain('cannot be hidden');
    expect(
      refused(scenario(), { op: 'setHiddenMods', clips: ['pp'], mods: ['HD'], hidden: true }),
    ).toContain('is not a card');
  });
});

describe('a card with hidden mods as stored', () => {
  const hidden = (value: unknown): EditTimeline => {
    const tl = scenario();
    card(tl, 'b1').hiddenMods = value as string[];
    return tl;
  };

  it('passes the check as a short list of texts, whichever they are', () => {
    expect(problemOf(hidden(['NM', 'HD']))).toBeNull();
    // A value this version does not know is read as none, not refused: a newer file stays open.
    expect(problemOf(hidden(['HD', 'XX']))).toBeNull();
  });

  it('is refused when it is not a list of texts', () => {
    for (const value of ['HD', 3, [1], { HD: true }]) {
      expect(problemOf(hidden(value)), JSON.stringify(value)).toMatch(/hiddenMods/);
    }
  });
});

describe('the hidden mods in the look of a card', () => {
  it('is part of the key of a look: two cards of one style with other hidden mods are two looks', () => {
    const value = ok(scenario(), {
      op: 'setHiddenMods',
      clips: ['b1'],
      mods: ['HD'],
      hidden: true,
    }).timeline;
    expect(cardLookKey(card(value, 'b1'))).not.toBe(cardLookKey(card(value, 'b2')));
    const same = ok(value, {
      op: 'setHiddenMods',
      clips: ['b2'],
      mods: ['HD'],
      hidden: true,
    }).timeline;
    expect(cardLookKey(card(same, 'b1'))).toBe(cardLookKey(card(same, 'b2')));
  });

  it('goes with the look of the first card of its kind to a card put in later, and to no other kind', () => {
    const value = ok(scenario(), {
      op: 'setHiddenMods',
      clips: ['b1'],
      mods: ['HD', 'NM'],
      hidden: true,
    }).timeline;
    const looks = newCardLooksOf(value, builtinSceneLooks());
    expect(looks.beatmapCard.hiddenMods).toEqual(['NM', 'HD']);
    expect(Object.hasOwn(looks.results, 'hiddenMods')).toBe(false);
    expect(
      cardLooksOf(value, builtinSceneLooks()).beatmapCard.map((look) => look.hiddenMods),
    ).toEqual([['NM', 'HD'], undefined]);
  });

  it('is saved with the looks of a layout preset, and put on the cards when it is applied', () => {
    const value = ok(scenario(), {
      op: 'setHiddenMods',
      clips: ['b2'],
      mods: ['DT'],
      hidden: true,
    }).timeline;
    const saved = cardLooksOf(value, builtinSceneLooks());
    const plain = scenario();
    const applied = applyLayoutPresetScenes(plain, saved, () => ({
      dim: 0,
      blur: 0,
      colour: null,
    }));
    expect(card(applied, 'b1').hiddenMods).toBeUndefined();
    expect(card(applied, 'b2').hiddenMods).toEqual(['DT']);
    // A card that is laid a look without a list loses the one it had.
    const back = applyLayoutPresetScenes(value, cardLooksOf(plain, builtinSceneLooks()), () => ({
      dim: 0,
      blur: 0,
      colour: null,
    }));
    expect(Object.hasOwn(card(back, 'b2'), 'hiddenMods')).toBe(false);
  });

  it('is compared as a change of the look: a card edited after applying is Modified', () => {
    const made = buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts: FACTS,
    });
    const structure = {
      structure: timelineStructure(made),
      frameMs: 20,
      timeline: made,
      shape: shapeOf(made),
    };
    const saved = { scenes: cardLooksOf(made, builtinSceneLooks()) };
    expect(layoutPresetChanges(saved, saved, structure)).toEqual([]);
    const beatmap = card(made, 'beatmap-card');
    beatmap.hiddenMods = ['HD'];
    const changes = layoutPresetChanges(
      saved,
      { scenes: cardLooksOf(made, builtinSceneLooks()) },
      structure,
    );
    expect(changes).toEqual([
      { part: 'scenes', label: 'Beatmap card hidden mods', from: '', to: 'changed' },
    ]);
  });
});

describe('the hidden mods of a layout preset’s look', () => {
  const choice = (hiddenMods: unknown): SceneChoice =>
    ({
      ...builtinSceneChoices().beatmapCard,
      ...(hiddenMods === undefined ? {} : { hiddenMods }),
    }) as SceneChoice;
  const scenesWith = (hiddenMods: unknown) => ({
    playerCard: [builtinSceneChoices().playerCard],
    beatmapCard: [choice(hiddenMods)],
    results: [builtinSceneChoices().results],
  });
  const problem = (hiddenMods: unknown): string | null => {
    try {
      checkStoredScenes(scenesWith(hiddenMods), 'scenes', BUILTIN_STYLES);
      return null;
    } catch (error) {
      return (error as Error).message;
    }
  };

  it('is checked as a list of texts where the looks of the cards are', () => {
    expect(problem(['NM', 'HD'])).toBeNull();
    expect(problem(undefined)).toBeNull();
    expect(problem('HD')).toMatch(/hiddenMods/);
  });

  it('is read without what is not a mod of the twelve, and not at all when none is left', () => {
    const read = resolveSceneChoice(
      'beatmapCard',
      choice(['HD', 'XX', 'NM']),
      BUILTIN_STYLES,
      'horizontal',
    );
    expect(read.choice.hiddenMods).toEqual(['NM', 'HD']);
    const none = resolveSceneChoice('beatmapCard', choice(['XX']), BUILTIN_STYLES, 'horizontal');
    expect(Object.hasOwn(none.choice, 'hiddenMods')).toBe(false);
  });
});

describe('the clip property list', () => {
  const property = clipProperties(BUILTIN_STYLES).find((entry) => entry.id === 'hiddenMods')!;

  it('has hiddenMods for the three kinds of card, whose styles read the mods of the play', () => {
    expect(property.owners).toEqual(['scene:playerCard', 'scene:beatmapCard', 'scene:results']);
    const tl = scenario();
    expect(property.applies(anyClip(tl, 'b1'), BUILTIN_STYLES, 'horizontal')).toBe(true);
    expect(property.applies(anyClip(tl, 'r1'), BUILTIN_STYLES, 'horizontal')).toBe(true);
    expect(property.applies(anyClip(tl, 'pp'), BUILTIN_STYLES, 'horizontal')).toBe(false);
  });

  it('offers values the edit takes, each different from the clip’s own', () => {
    const tl = ok(scenario(), {
      op: 'setHiddenMods',
      clips: ['b1'],
      mods: ['NM'],
      hidden: true,
    }).timeline;
    const clip = anyClip(tl, 'b1');
    for (const value of property.samples(clip, BUILTIN_STYLES)) {
      const edit = property.edit({ clip } as never, value);
      const made = ok(tl, edit);
      expect(JSON.stringify(card(made.timeline, 'b1').hiddenMods)).not.toBe(
        JSON.stringify(card(tl, 'b1').hiddenMods),
      );
    }
  });
});
