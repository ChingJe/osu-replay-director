// The cards own their look (style and options): finding it on the time line, its key, its checks
// at both strengths, resolving it, changing it with `setLook`, splitting, a new time line and
// cards put in later, taking a file away, and what a layout preset's look of a kind of card does.
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLAYFIELD_SEED } from '../src/edit/playfield-look.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import {
  cardClipsOf,
  cardLookKey,
  cardLooksOf,
  firstCardOf,
  newCardLooksOf,
  orderedCardsOf,
} from '../src/edit/card-look.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { lookKey } from '../src/edit/clip-look.ts';
import { onePlay } from '../src/edit/plays.ts';
import { projectMediaClips } from '../src/edit/project-media.ts';
import { resolveClipLooks } from '../src/edit/resolve-clip-looks.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { layoutPresetChanges } from '../src/layout-presets/layout-preset-changes.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import { builtinSceneChoices, builtinSceneLooks } from '../src/style-packs/scene-styles.ts';
import type { SceneChoice } from '../src/style-packs/scene-styles.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { CTX, ok, refused } from './edit-ops-fixtures.ts';
import { element, FACTS, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { shapeOf } from '../src/edit/frame-shape.ts';

const BLOCK: SceneChoice = { styleId: 'builtin:results.block', options: {}, theme: CLASSIC_THEME };
const HAIRLINE: SceneChoice = {
  styleId: 'builtin:results.hairline',
  options: {},
  theme: CLASSIC_THEME,
};
const FILE = 'f'.repeat(64);

/** Cards of two kinds on two tracks, and an element: `r1` and `r2` are results cards. */
function cards(): EditTimeline {
  return timeline({
    video: [
      videoTrack('low', [scene('p1', 0, 3000), scene('r2', 9000, 3000, { scene: 'results' })]),
      videoTrack('words', [element('t1', 'text', 0, 3000)]),
      videoTrack('high', [scene('r1', 4000, 3000, { scene: 'results' })]),
    ],
  });
}

/** Only the cards (an element needs its options complete to pass the check of a job). */
function cardsOnly(): EditTimeline {
  const value = cards();
  value.video = value.video.filter((track) => track.id !== 'words');
  return value;
}

const card = (value: EditTimeline, id: string): SceneClip =>
  cardClipsOf(value).find((entry) => entry.id === id)!;

describe('finding the cards', () => {
  it('lists the cards of every track, and the first of a kind is the one that starts first', () => {
    expect(cardClipsOf(cards()).map((entry) => entry.id)).toEqual(['p1', 'r2', 'r1']);
    // r1 starts at 4 s, on the higher track, before r2 at 9 s.
    expect(firstCardOf(cards(), 'results')!.id).toBe('r1');
    expect(firstCardOf(cards(), 'beatmapCard')).toBeNull();
  });

  it('takes the lower track when two cards start together, and counts a disabled card', () => {
    const value = cards();
    card(value, 'r2').start = 4000;
    expect(firstCardOf(value, 'results')!.id).toBe('r2');
    card(value, 'r2').start = 9000;
    card(value, 'r1').disabled = true;
    expect(firstCardOf(value, 'results')!.id).toBe('r1');
  });

  it('gives the look of every card of a kind in order, copies, and the fallback for a kind with none', () => {
    const value = cards();
    card(value, 'r1').styleId = BLOCK.styleId;
    card(value, 'r1').options = { accent: 'x' };
    card(value, 'r2').styleId = HAIRLINE.styleId;
    const fallback = {
      ...builtinSceneLooks(),
      beatmapCard: [
        { styleId: 'builtin:beatmapCard.block', options: { shown: true }, theme: CLASSIC_THEME },
        { styleId: 'builtin:beatmapCard.arc', options: {}, theme: CLASSIC_THEME },
      ],
    };
    const looks = cardLooksOf(value, fallback);
    const OFF = { dim: 0, blur: 0 };
    // r1 starts before r2, whatever the tracks they are on.
    expect(looks.results).toEqual([
      { styleId: BLOCK.styleId, options: { accent: 'x' }, theme: CLASSIC_THEME, behind: OFF },
      {
        styleId: HAIRLINE.styleId,
        options: card(value, 'r2').options,
        theme: CLASSIC_THEME,
        behind: OFF,
      },
    ]);
    expect(looks.playerCard.map((look) => look.styleId)).toEqual(['builtin:playerCard.arc']);
    expect(looks.beatmapCard).toEqual(fallback.beatmapCard);
    // Nothing is shared with the time line or with the fallback.
    (looks.results[0]!.options as Record<string, unknown>).accent = 'changed';
    (looks.beatmapCard[0]!.options as Record<string, unknown>).shown = false;
    expect(card(value, 'r1').options).toEqual({ accent: 'x' });
    expect(fallback.beatmapCard[0]!.options).toEqual({ shown: true });
  });

  it('orders cards by start, the lower track first when they start together', () => {
    const value = cards();
    card(value, 'r2').start = 4000;
    expect(orderedCardsOf(value, 'results').map((entry) => entry.id)).toEqual(['r2', 'r1']);
    card(value, 'r2').start = 9000;
    expect(orderedCardsOf(value, 'results').map((entry) => entry.id)).toEqual(['r1', 'r2']);
  });

  it('gives a card put in later the look of the first card of its kind, else the first of the fallback', () => {
    const value = cards();
    card(value, 'r1').styleId = BLOCK.styleId;
    const fallback = {
      ...builtinSceneLooks(),
      beatmapCard: [{ styleId: 'builtin:beatmapCard.block', options: {}, theme: CLASSIC_THEME }],
    };
    const looks = newCardLooksOf(value, fallback);
    expect(looks.results.styleId).toBe(BLOCK.styleId);
    expect(looks.beatmapCard).toEqual(fallback.beatmapCard[0]);
    expect(looks.beatmapCard).not.toBe(fallback.beatmapCard[0]);
  });
});

describe('the skin of the mod icons of a card', () => {
  it('goes with the look of the first card of its kind to a card put in later, and to no other kind', () => {
    const value = cards();
    card(value, 'r1').skinId = 'imported:mine';
    const looks = newCardLooksOf(value, builtinSceneLooks());
    expect(looks.results.skinId).toBe('imported:mine');
    expect(Object.hasOwn(looks.beatmapCard, 'skinId')).toBe(false);
    // The cards of the time line, in order, carry each its own.
    expect(cardLooksOf(value, builtinSceneLooks()).results[0]!.skinId).toBe('imported:mine');
    // The card that has none gives a look without the key.
    delete card(value, 'r1').skinId;
    expect(Object.hasOwn(newCardLooksOf(value, builtinSceneLooks()).results, 'skinId')).toBe(false);
  });

  it('is part of the key of a look: two cards of the same style and options with other skins are two looks', () => {
    const value = cards();
    const keyOf = (id: string) => cardLookKey(card(value, id));
    expect(keyOf('r1')).toBe(keyOf('r1'));
    const before = keyOf('r1');
    card(value, 'r1').skinId = 'imported:mine';
    expect(keyOf('r1')).not.toBe(before);
    expect(keyOf('r2')).toBe(before);
    card(value, 'r2').skinId = 'imported:other';
    expect(keyOf('r2')).not.toBe(keyOf('r1'));
  });

  it('is the card’s own: setting it on one card leaves the other as it was', () => {
    const value = cards();
    const first = ok(value, { op: 'setModIcons', clips: ['r1'], skinId: 'imported:mine' });
    expect(card(first.timeline, 'r1').skinId).toBe('imported:mine');
    expect(Object.hasOwn(card(first.timeline, 'r2'), 'skinId')).toBe(false);
  });
});

describe('lookKey of a card', () => {
  it('does not depend on the order of the options, and tells looks apart', () => {
    const a = scene('a', 0, 1000, { options: { x: 1, y: 2 } });
    const b = scene('b', 0, 1000, { options: { y: 2, x: 1 } });
    expect(cardLookKey(a)).toBe(cardLookKey(b));
    expect(cardLookKey(a)).not.toBe(cardLookKey(scene('c', 0, 1000, { options: { x: 1, y: 3 } })));
    expect(cardLookKey(a)).not.toBe(
      cardLookKey(scene('d', 0, 1000, { options: a.options, styleId: 'builtin:playerCard.block' })),
    );
  });

  it('does not equal the key of an element in the same style and options', () => {
    const text = element('t', 'text', 0, 1000, { options: { x: 1 }, styleId: 'builtin:text.x' });
    const asCard = scene('c', 0, 1000, { options: { x: 1 }, styleId: 'builtin:text.x' });
    expect(cardLookKey(asCard)).not.toBe(lookKey(text));
    // The key of a card is the key of its look, with the scene as the type.
    expect(cardLookKey(asCard)).toBe(
      lookKey({
        type: 'playerCard',
        styleId: 'builtin:text.x',
        options: { x: 1 },
        theme: CLASSIC_THEME,
      }),
    );
  });
});

describe('the checks of a card', () => {
  const stored = (value: EditTimeline) =>
    editTimelineProblem(value, { looks: 'stored', assets: [] });
  const resolved = (
    value: EditTimeline,
    assets = [] as { sha256: string; type: 'png'; name: string }[],
  ) => editTimelineProblem(value, { looks: 'resolved', styles: BUILTIN_STYLES, assets });

  it('requires a style and options', () => {
    for (const field of ['styleId', 'options']) {
      const value = cards();
      Reflect.deleteProperty(card(value, 'p1'), field);
      expect(stored(value), field).toMatch(new RegExp(`${field} must be present`));
    }
  });

  it('refuses a style of another kind of card or of an element, however it is held', () => {
    for (const styleId of ['builtin:results.arc', 'builtin:text.plain']) {
      const value = cards();
      card(value, 'p1').styleId = styleId;
      expect(stored(value), styleId).toMatch(/styleId must be a style of playerCard/);
      expect(resolved(value), styleId).toMatch(/styleId must be a style of playerCard/);
    }
  });

  it('stored: accepts a style this version does not have and incomplete options', () => {
    const value = cards();
    card(value, 'p1').styleId = 'example:playerCard.gone';
    card(value, 'p1').options = { anything: 1 };
    expect(stored(value)).toBeNull();
    // Options must still be plain values.
    card(value, 'p1').options = { anything: {} } as never;
    expect(stored(value)).toMatch(/options\.anything/);
  });

  it('resolved: refuses a style that is not registered, and options that are not complete and valid', () => {
    const value = cardsOnly();
    card(value, 'p1').options = builtinSceneChoices().playerCard.options;
    card(value, 'r1').options = builtinSceneChoices().results.options;
    card(value, 'r2').options = builtinSceneChoices().results.options;
    expect(resolved(value)).toBeNull();
    card(value, 'p1').styleId = 'builtin:playerCard.gone';
    expect(resolved(value)).toMatch(/styleId must be a style this version has/);
    card(value, 'p1').styleId = 'builtin:playerCard.arc';
    card(value, 'p1').options = {};
    expect(resolved(value)).toMatch(/options\.\w+ must be present/);
    card(value, 'p1').options = { ...builtinSceneChoices().playerCard.options, nope: true };
    expect(resolved(value)).toMatch(/options\.nope must be an option of the style/);
  });

  it('resolved: an asset option must name a file of the job, of a kind it takes', () => {
    const checked = validateStylePack(
      JSON.parse(JSON.stringify(scenePackManifest('playerCard', { picture: true }))),
      ['style.json'],
    );
    if (!checked.ok) throw new Error('the pack is not sound');
    const styles = registryWithPacks(BUILTIN_STYLES, [
      packStyleDefinition(checked.pack.manifest, checked.pack.needs, 'e'.repeat(64)),
    ]);
    const value = cardsOnly();
    for (const entry of cardClipsOf(value)) {
      const choice = builtinSceneChoices()[entry.scene];
      entry.options = choice.options;
    }
    card(value, 'p1').styleId = 'example:playerCard.plain';
    card(value, 'p1').options = { bar: true, colour: '#ff5050', size: 96, picture: FILE };
    const problem = (assets: { sha256: string; type: 'png' | 'mp4'; name: string }[]) =>
      editTimelineProblem(value, { looks: 'resolved', styles, assets });
    expect(problem([])).toMatch(/clips\[0\]\.options must be a file of the job's assets/);
    expect(problem([{ sha256: FILE, type: 'png', name: 'a.png' }])).toBeNull();
    card(value, 'p1').options = { bar: true, colour: '#ff5050', size: 96, picture: '' };
    expect(problem([])).toBeNull();
  });
});

describe('resolving the cards', () => {
  it('draws a style this version does not have in the default, with a warning, and keeps the card', () => {
    const value = cardsOnly();
    card(value, 'r1').styleId = 'example:results.gone';
    card(value, 'r1').options = { stale: 1 };
    const { timeline: made, warnings } = resolveClipLooks(value, BUILTIN_STYLES);
    expect(cardClipsOf(made).map((entry) => entry.id)).toEqual(['p1', 'r2', 'r1']);
    expect(card(made, 'r1').styleId).toBe('builtin:results.arc');
    // The stale options are not the default style's.
    expect(card(made, 'r1').options).toEqual(builtinSceneChoices().results.options);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({
      type: 'results',
      styleId: 'example:results.gone',
      dropped: false,
    });
    expect(
      editTimelineProblem(made, { looks: 'resolved', styles: BUILTIN_STYLES, assets: [] }),
    ).toBeNull();
    // The time line given is as it was.
    expect(card(value, 'r1').styleId).toBe('example:results.gone');
  });

  it('completes the options of a style it has, with one warning for each look', () => {
    const value = cards();
    card(value, 'p1').options = {};
    const { timeline: made, warnings } = resolveClipLooks(value, BUILTIN_STYLES);
    expect(card(made, 'p1').options).toEqual(builtinSceneChoices().playerCard.options);
    expect(warnings.filter((warning) => warning.type === 'playerCard')).toEqual([]);
  });
});

describe('setLook on cards', () => {
  it('sets the style of one card and leaves the others and its transform and background alone', () => {
    const base = cards();
    const before = JSON.stringify(card(base, 'r2'));
    const { timeline: made, label } = ok(base, {
      op: 'setLook',
      clips: ['r1'],
      styleId: BLOCK.styleId,
    });
    expect(card(made, 'r1').styleId).toBe(BLOCK.styleId);
    // The options are those of the new style at their defaults.
    expect(Object.keys(card(made, 'r1').options).length).toBeGreaterThan(0);
    expect(JSON.stringify(card(made, 'r2'))).toBe(before);
    expect(card(made, 'r1').transform).toEqual(card(base, 'r1').transform);
    expect(label).toBe('Style of Results');
  });

  it('sets an option, and resets the options, of the cards given in one step', () => {
    const base = ok(cards(), { op: 'setLook', clips: ['r1', 'r2'], styleId: BLOCK.styleId });
    const spec = BUILTIN_STYLES.get(BLOCK.styleId)!.options.find(
      (entry) => entry.kind === 'boolean',
    )!;
    const first = spec.key;
    const value = !spec.default;
    const set = ok(base.timeline, {
      op: 'setLook',
      clips: ['r1', 'r2'],
      option: { key: first, value },
    });
    expect([
      card(set.timeline, 'r1').options[first],
      card(set.timeline, 'r2').options[first],
    ]).toEqual([value, value]);
    expect(set.label).toBe('Option of 2 clips');
    const reset = ok(set.timeline, { op: 'setLook', clips: ['r1', 'r2'], resetOptions: true });
    expect(card(reset.timeline, 'r1').options).toEqual(card(base.timeline, 'r1').options);
    expect(reset.label).toBe('Reset options of 2 clips');
  });

  it('refuses a style of another kind of card, and a step that mixes a card with an element', () => {
    expect(
      refused(cards(), { op: 'setLook', clips: ['r1'], styleId: 'builtin:playerCard.block' }),
    ).toMatch(/is not one of a results/);
    // One style cannot suit both: the whole step is refused, the card included.
    expect(
      refused(cards(), { op: 'setLook', clips: ['r1', 't1'], styleId: BLOCK.styleId }),
    ).toMatch(/is not one of a/);
    expect(
      refused(cards(), { op: 'setLook', clips: ['r1', 'p1'], styleId: BLOCK.styleId }),
    ).toMatch(/is not one of a playerCard/);
  });

  it('leaves the background clip under the card as it is', () => {
    const base = buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts: FACTS,
    });
    const background = JSON.stringify(base.video.find((track) => track.id === 'background')!.clips);
    const { timeline: made } = ok(
      base,
      { op: 'setLook', clips: ['results'], styleId: BLOCK.styleId },
      CTX,
    );
    expect(JSON.stringify(made.video.find((track) => track.id === 'background')!.clips)).toBe(
      background,
    );
  });
});

describe('splitting a card', () => {
  it('gives each half its own copy of the look, and a change to one leaves the other', () => {
    const base = ok(cards(), { op: 'setLook', clips: ['r1'], styleId: BLOCK.styleId }).timeline;
    const split = ok(base, { op: 'split', clips: ['r1'], at: 5000, alone: false });
    const halves = cardClipsOf(split.timeline).filter(
      (entry) => entry.scene === 'results' && entry.id !== 'r2',
    );
    expect(halves).toHaveLength(2);
    for (const half of halves) expect(half.styleId).toBe(BLOCK.styleId);
    expect(halves[0]!.options).toEqual(halves[1]!.options);
    expect(halves[0]!.options).not.toBe(halves[1]!.options);
    const second = halves[1]!;
    const changed = ok(split.timeline, {
      op: 'setLook',
      clips: [second.id],
      styleId: 'builtin:results.arc',
    });
    expect(card(changed.timeline, second.id).styleId).toBe('builtin:results.arc');
    expect(card(changed.timeline, halves[0]!.id).styleId).toBe(BLOCK.styleId);
  });
});

describe('a new time line and cards put in later', () => {
  const build = (looks = builtinSceneChoices()) =>
    buildEditTimeline({
      cards: looks,
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts: FACTS,
    });

  it('has each card in the look it was given, as its own copy', () => {
    const looks = {
      ...builtinSceneChoices(),
      results: { styleId: BLOCK.styleId, options: { a: 1 }, theme: CLASSIC_THEME },
    };
    const made = build(looks);
    const results = cardClipsOf(made).filter((entry) => entry.scene === 'results');
    expect(results.map((entry) => entry.styleId)).toEqual([BLOCK.styleId]);
    expect(results[0]!.options).toEqual({ a: 1 });
    expect(results[0]!.options).not.toBe(looks.results.options);
    expect(card(made, 'player-card').styleId).toBe('builtin:playerCard.arc');
  });

  it('places a card in the look it is given, not the look of the other cards', () => {
    const base = build();
    const cardsLook = {
      ...builtinSceneChoices(),
      results: { styleId: HAIRLINE.styleId, options: { b: 2 }, theme: CLASSIC_THEME },
    };
    const placed = projectMediaClips(
      'results',
      base,
      onePlay(FACTS),
      {
        rules: DEFAULT_TIMELINE_RULES,
        cards: cardsLook,
        gameplayBackground: { dim: 0.5, blur: 0, colour: null },
      },
      200_000,
      DEFAULT_PLAYFIELD_SEED,
    );
    const clip = placed!.video[0] as SceneClip;
    expect(clip).toMatchObject({
      kind: 'scene',
      scene: 'results',
      styleId: HAIRLINE.styleId,
      options: { b: 2 },
    });
    expect(clip.options).not.toBe(cardsLook.results.options);
  });
});

describe('what a layout preset says of the cards', () => {
  const structureOf = (value: EditTimeline) => ({
    structure: timelineStructure(value),
    frameMs: 20,
    timeline: value,
    shape: shapeOf(value),
  });
  const now = (value: EditTimeline) => ({ scenes: cardLooksOf(value, builtinSceneLooks()) });

  it('sees no change for a project made from the look, and one for a card restyled', () => {
    const made = buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts: FACTS,
    });
    const saved = now(made);
    expect(layoutPresetChanges(saved, now(made), structureOf(made))).toEqual([]);
    card(made, 'player-card').styleId = 'builtin:playerCard.block';
    card(made, 'player-card').options = {};
    expect(layoutPresetChanges(saved, now(made), structureOf(made))).toEqual([
      { part: 'scenes', label: 'Player card', from: 'Arc', to: 'Block' },
    ]);
  });

  it('is not modified right after saving a project with two different looks of one kind', () => {
    const value = cards();
    card(value, 'r2').styleId = HAIRLINE.styleId;
    card(value, 'r2').options = {};
    const saved = now(value);
    expect(saved.scenes.results.map((look) => look.styleId)).toEqual([
      'builtin:results.arc',
      HAIRLINE.styleId,
    ]);
    expect(layoutPresetChanges(saved, now(value), structureOf(value))).toEqual([]);
    // One of the two cards restyled is a change, told by its place among the cards of the kind.
    card(value, 'r1').styleId = BLOCK.styleId;
    card(value, 'r1').options = {};
    expect(layoutPresetChanges(saved, now(value), structureOf(value))).toEqual([
      { part: 'scenes', label: 'Results 1', from: 'Arc', to: 'Block' },
    ]);
  });

  it('is not modified by applying: each card is compared with the look it would be given', () => {
    const value = cards();
    // A preset with one results look and a project with two results cards (the last look repeats).
    const one = { scenes: { ...now(value).scenes, results: [BLOCK] } };
    for (const id of ['r1', 'r2']) {
      card(value, id).styleId = BLOCK.styleId;
      card(value, id).options = {};
    }
    expect(layoutPresetChanges(one, now(value), structureOf(value))).toEqual([]);
    // A preset with two looks and a project with one results card: only the first look counts.
    const two = { scenes: { ...now(value).scenes, results: [BLOCK, HAIRLINE] } };
    value.video[0]!.clips = value.video[0]!.clips.filter((clip) => clip.id !== 'r2');
    expect(layoutPresetChanges(two, now(value), structureOf(value))).toEqual([]);
  });

  it('names the card, with the styles, when one is restyled after applying', () => {
    const value = cards();
    const one = { scenes: { ...now(value).scenes, results: [BLOCK] } };
    for (const id of ['r1', 'r2']) {
      card(value, id).styleId = BLOCK.styleId;
      card(value, id).options = {};
    }
    card(value, 'r2').styleId = HAIRLINE.styleId;
    expect(layoutPresetChanges(one, now(value), structureOf(value))).toEqual([
      { part: 'scenes', label: 'Results 2', from: 'Block', to: 'Hairline' },
    ]);
  });

  it('compares nothing for a kind that has no card on the time line', () => {
    const value = cards();
    const saved = { scenes: { ...now(value).scenes, beatmapCard: [BLOCK as SceneChoice] } };
    // The project has no beatmap card: its look for new cards is not what the preset says, and
    // that is no change of a card.
    expect(layoutPresetChanges(saved, now(value), structureOf(value))).toEqual([]);
  });
});
