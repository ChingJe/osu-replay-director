/** Vertical versions made from the layout preset chosen for them, a built-in one or the user's. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, builtinSceneLooks, layoutPresetOfShape } from '@ord/core';
import type { FrameShape, LayoutPreset, LayoutPresetParts, SkinInfo } from '@ord/core';
import {
  editTimelineProblem,
  elementClipsOf,
  playfieldClipsOf,
  savedElementClips,
  shapeOf,
  timelineEnd,
} from '@ord/core/edit';
import type { ElementClip, LayoutPresetElementClip, PlayFacts } from '@ord/core/edit';
import { PresetFitter } from '../src/layout-presets/fit-preset.ts';
import {
  currentParts,
  missingElementSkinNotice,
  missingSkinNotice,
  newLayoutPreset,
} from '../src/layout-presets/layout-preset-look.ts';
import { withPreset } from '../src/layout-presets/preset-on-project.ts';
import { SkinBoxes } from '../src/layout-presets/skin-boxes.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  forgetLayoutPreset,
  rememberLayoutPreset,
  selectedLayoutPreset,
} from '../src/prefs/prefs-store.ts';
import type { SelectedLayoutPreset } from '../src/prefs/prefs-store.ts';
import { openProject as openStored, projectOf } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { askedStarts } from '../src/studio/versions/vertical-start.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { PLAYER_DIM, editContext } from './project-fixtures.ts';
import {
  FAILED,
  PASSED,
  cardsOf,
  expectOpensOnPlay,
  expectSpan,
  horizontal,
  span,
  vertical,
} from './vertical-opening-fixtures.ts';

const SCENES = builtinSceneLooks();
const ACCENT = '#13579b';
const MINE: SelectedLayoutPreset = { id: 'layoutPreset:7', name: 'Tall sample' };
const HERE = { id: 'imported:here', name: 'Sample skin' } as SkinInfo;
const OTHER = { id: 'imported:other', name: 'Other sample' } as SkinInfo;
const LOST = 'Absent sample';

const saved = (parts: LayoutPresetParts, shape: FrameShape = 'vertical'): LayoutPreset =>
  layoutPresetOfShape(newLayoutPreset('Tall sample', parts, '1.0.0', null), shape);

async function starts(
  selected: SelectedLayoutPreset | null,
  read: (id: string) => Promise<LayoutPreset | null>,
  { facts = PASSED, layoutPresetId = null as string | null, skins = [HERE, OTHER] } = {},
) {
  const source = {
    fitter: new PresetFitter(
      new SkinBoxes(() => Promise.reject(new Error('no skin'))),
      currentStyles,
    ),
    listSkins: async () => skins,
    prefs: () => DEFAULT_PREFS,
    context: () => editContext(facts),
  };
  return askedStarts(source, layoutPresetId, selected, read);
}

/** The version made of `was` from the user's `preset`; its file opens again as it is. */
async function madeFrom(preset: LayoutPreset, was: StudioProject, facts: PlayFacts = PASSED) {
  const before = JSON.stringify(was);
  const asked = await starts(MINE, async (id) => (id === '7' ? preset : null), { facts });
  expect(asked.notice).toBeNull();
  const [start] = asked.starts;
  expect(start!.name).toBe('Tall sample');
  await start!.prepare(was);
  const made = start!.make(was)!;
  expect(JSON.stringify(was)).toBe(before);
  const { timeline } = made.project;
  expect(shapeOf(timeline)).toBe('vertical');
  expect(editTimelineProblem(timeline, { looks: 'stored', assets: [] })).toBeNull();
  const stored = openStored(SCENES, JSON.parse(JSON.stringify(made.project)));
  const again = projectOf(stored, LONG_INTRO_RULES, facts, PLAYER_DIM);
  expect(again.origin).toBe('kept');
  expect(again.project.timeline).toEqual(timeline);
  return made;
}

/** The parts of a vertical project as its user left it: every element moved, and in one accent. */
async function tallParts(facts: PlayFacts = PASSED): Promise<LayoutPresetParts> {
  const project = structuredClone(await vertical(horizontal(facts), facts, 'Block Vertical'));
  for (const clip of elementClipsOf(project.timeline)) {
    clip.theme = { ...clip.theme, accent: ACCENT } as never;
    clip.transform.position.value = [clip.transform.position.value[0] + 11, -7];
  }
  for (const card of cardsOf(project.timeline, 'results')) {
    card.theme = { ...card.theme, accent: ACCENT } as never;
    card.behind = { dim: 0.25, blur: 3 };
  }
  return currentParts({
    project,
    prefs: DEFAULT_PREFS,
    rules: { base: LONG_INTRO_RULES, failed: facts.play.failTime !== null },
    frameMs: 1000 / 60,
    skinName: OTHER.name,
    skinNameOf: () => null,
  });
}

const lookOf = (clip: ElementClip | LayoutPresetElementClip) => ({
  styleId: clip.styleId,
  options: clip.options,
  theme: clip.theme,
  anchor: clip.anchor,
  transform: clip.transform,
});
const looksByType = (clips: readonly (ElementClip | LayoutPresetElementClip)[]) =>
  Object.fromEntries(clips.map((clip) => [clip.type, lookOf(clip)]));
const accentOf = ({ theme }: { theme: unknown }) => (theme as { accent: string }).accent;

/** `parts` with its accuracy drawn from the skin called `skinName`. */
function withSkinnedAccuracy(parts: LayoutPresetParts, skinName: string): LayoutPresetParts {
  const copy = structuredClone(parts);
  const accuracy = savedElementClips(copy.tracks!).find(({ type }) => type === 'accuracy')!;
  Object.assign(accuracy, {
    styleId: 'builtin:accuracy.skin',
    options: {},
    skinName,
    ignoreBeatmapSkin: true,
  });
  return copy;
}

beforeEach(() => {
  forgetLayoutPreset('vertical');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('a layout preset the user saved', () => {
  it('gives its places, styles and colours, and the project is made with it', async () => {
    const parts = await tallParts();
    const { project, notes } = await madeFrom(saved(parts), horizontal(PASSED));
    expect(notes).toEqual([]);
    expect(project.layoutPresetId).toBe(MINE.id);
    const wanted = looksByType(savedElementClips(parts.tracks!));
    const made = looksByType(elementClipsOf(project.timeline));
    expect(Object.keys(made).length).toBeGreaterThan(8);
    for (const [type, look] of Object.entries(made)) expect(look, type).toEqual(wanted[type]);
    const [results] = cardsOf(project.timeline, 'results');
    expect(results!.styleId).toBe('builtin:results.block-vertical');
    expect(accentOf(results!)).toBe(ACCENT);
  });

  it('leaves the skin, the look of the play, the thumbnail, the texts and the sound the project’s', async () => {
    const was = structuredClone(horizontal(PASSED));
    for (const play of playfieldClipsOf(was.timeline)) {
      play.look = { ...play.look, skinId: HERE.id, cursorSize: 1.4, hideHit300: false };
    }
    was.timeline.audio[0]!.volumeDb = -9;
    was.inOut = { in: 12_000, out: null };
    const { project } = await madeFrom(saved(await tallParts()), was);
    const [play] = playfieldClipsOf(project.timeline);
    expect(play!.look).toEqual(playfieldClipsOf(was.timeline)[0]!.look);
    expect(project.timeline.audio[0]!.volumeDb).toBe(-9);
    expect(project.inOut).toEqual({ in: 2000, out: null });
    expect(project.thumbnail).toEqual(was.thumbnail);
    expect(project.youtube).toEqual(was.youtube);
    expect(project.skipIntro).toBe(was.skipIntro);
  });

  it('shows the player as the horizontal project does, on another track too', async () => {
    const was = structuredClone(horizontal(PASSED, BUILTIN_LAYOUT_PRESETS[2]));
    const parts = await tallParts();
    const shown = elementClipsOf(was.timeline).find(({ type }) => type === 'playerInfo')!;
    shown.player = { name: 'Sample Name', country: 'TW' };
    const track = parts.tracks!.video.find(
      (entry) => 'clips' in entry && entry.clips.some(({ type }) => type === 'playerInfo'),
    )!;
    for (const id of [track.id, 'my-player']) {
      Object.assign(track, { id });
      const { project } = await madeFrom(saved(parts), was);
      const [player, ...more] = elementClipsOf(project.timeline).filter(
        ({ type }) => type === 'playerInfo',
      );
      expect(more).toEqual([]);
      expect(player!.player, id).toEqual({ name: 'Sample Name', country: 'TW' });
      expect(accentOf(player!)).toBe(ACCENT);
    }
  });

  it('opens on the play and ends with its results over it, darkened as it was saved', async () => {
    const parts = await tallParts();
    const { timeline } = (await madeFrom(saved(parts), horizontal(PASSED))).project;
    expectOpensOnPlay(timeline, PASSED.play.start);
    expectSpan(span(timeline, cardsOf(timeline, 'beatmapCard')[0]!), 0, 2000);
    const [results] = cardsOf(timeline, 'results');
    expect(results).toMatchObject({ duration: 5000, behind: { dim: 0.25, blur: 3 } });
    expect(timelineEnd(timeline)).toBeCloseTo(results!.start + 5000, 3);
    parts.scenes!.results[0]!.behind = { dim: 0, blur: 0 };
    const clear = (await madeFrom(saved(parts), horizontal(PASSED))).project;
    expect(cardsOf(clear.timeline, 'results')[0]!.behind).toBeUndefined();
  });

  it('ends a failed play with the results after its failure effect', async () => {
    const { project } = await madeFrom(saved(await tallParts()), horizontal(FAILED), FAILED);
    expectOpensOnPlay(project.timeline, FAILED.play.start);
    const [results] = cardsOf(project.timeline, 'results');
    expect(results!.duration).toBe(5000);
    expect(timelineEnd(project.timeline)).toBeCloseTo(results!.start + 5000, 3);
  });

  it('puts the whole picture in the middle again when it was saved from one', async () => {
    const [, shrink] = (await starts(null, async () => null)).starts;
    await shrink!.prepare(horizontal(PASSED));
    const { project: small } = shrink!.make(horizontal(PASSED))!;
    const parts = currentParts({
      project: small,
      prefs: DEFAULT_PREFS,
      rules: { base: LONG_INTRO_RULES, failed: false },
      frameMs: 1000 / 60,
      skinName: null,
    });
    expect(parts.tracks!.horizontalPicture).toBe(true);
    const { project } = await madeFrom(saved(parts), horizontal(PASSED));
    expect(project.timeline.video[0]!.name).toBe('Blurred background');
    const [play] = playfieldClipsOf(project.timeline);
    expect(play!.transform.rect).toEqual(playfieldClipsOf(small.timeline)[0]!.transform.rect);
  });

  it('is the look of the 16:9 project where it has no part of its own', async () => {
    const { tracks, scenes } = await tallParts();
    const arc = await vertical(horizontal(PASSED), PASSED);
    const cards = await madeFrom(saved({ scenes: scenes! }), horizontal(PASSED));
    expect(looksByType(elementClipsOf(cards.project.timeline))).toEqual(
      looksByType(elementClipsOf(arc.timeline)),
    );
    expect(accentOf(cardsOf(cards.project.timeline, 'results')[0]!)).toBe(ACCENT);
    const elements = (await madeFrom(saved({ tracks: tracks! }), horizontal(PASSED))).project
      .timeline;
    expect(elementClipsOf(elements).every((clip) => accentOf(clip) === ACCENT)).toBe(true);
    expect(cardsOf(elements, 'results')).toEqual(cardsOf(arc.timeline, 'results'));
  });
});

describe('the skins of a layout preset the user saved', () => {
  const accuracyOf = (project: StudioProject) =>
    elementClipsOf(project.timeline).find(({ type }) => type === 'accuracy')!;
  const inHere = (): StudioProject => {
    const was = structuredClone(horizontal(PASSED));
    for (const play of playfieldClipsOf(was.timeline)) {
      play.look = { ...play.look, skinId: HERE.id, ignoreBeatmapSkin: false };
    }
    return was;
  };

  it('are the play’s for the elements in the skin it was saved with, in the library or not', async () => {
    for (const name of [OTHER.name, OTHER.name.toUpperCase(), LOST]) {
      const parts = withSkinnedAccuracy(await tallParts(), name);
      parts.skin!.name = name === LOST ? LOST : OTHER.name;
      const { project, notes } = await madeFrom(saved(parts), inHere());
      expect(accuracyOf(project), name).toMatchObject({
        skinId: HERE.id,
        ignoreBeatmapSkin: false,
      });
      expect(notes).toEqual([]);
    }
  });

  it('stay for an element in a skin of its own', async () => {
    const parts = withSkinnedAccuracy(await tallParts(), OTHER.name);
    parts.skin!.name = HERE.name;
    const { project } = await madeFrom(saved(parts), inHere());
    expect(accuracyOf(project)).toMatchObject({ skinId: OTHER.id, ignoreBeatmapSkin: true });
  });

  it('are told, when they are not here, as applying it in the studio tells it', async () => {
    const parts = withSkinnedAccuracy(await tallParts(), LOST);
    parts.scenes!.results[0]!.skinName = LOST;
    const { project, notes } = await madeFrom(saved(parts), inHere());
    expect(notes).toEqual([missingSkinNotice(LOST), missingElementSkinNotice(LOST, HERE.name)]);
    expect(accuracyOf(project).skinId).toBe(HERE.id);
    const applied: string[] = [];
    withPreset(saved({ tracks: parts.tracks!, scenes: parts.scenes! }), project, {
      fitter: new PresetFitter(
        new SkinBoxes(() => Promise.reject(new Error('no skin'))),
        currentStyles,
      ),
      skins: [HERE, OTHER],
      prefs: DEFAULT_PREFS,
      context: editContext(PASSED),
      warn: (note) => void applied.push(note),
    });
    expect(notes).toEqual(applied);
  });
});

describe('a built-in layout preset', () => {
  const VERTICAL = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === 'vertical');

  it.each(VERTICAL.map(({ id, name }) => [name, id]))(
    'gives what a project in the look of %s gets',
    async (name, id) => {
      const was = horizontal(PASSED);
      const { starts: offered, notice } = await starts({ id, name }, async () => null, {
        layoutPresetId: 'builtin:riso',
      });
      expect(notice).toBeNull();
      expect(offered.map((start) => start.name)).toEqual([name, 'Shrink this layout']);
      await offered[0]!.prepare(was);
      const { project } = offered[0]!.make(was)!;
      expect(project).toEqual({ ...(await vertical(was, PASSED, name)), layoutPresetId: id });
    },
  );
});

describe('the layout preset chosen, when it cannot be used', () => {
  const vanished = async () => null;
  const tall = { tracks: BUILTIN_LAYOUT_PRESETS[0]!.parts.tracks };

  it.each<[string, SelectedLayoutPreset, () => Promise<LayoutPreset | null>, string]>([
    ['was deleted', MINE, vanished, 'is not available (deleted or unreadable); '],
    [
      'cannot be read',
      MINE,
      () => Promise.reject(new Error('disk')),
      'could not be read, so the look of the 16:9 project is offered instead. ',
    ],
    [
      'is horizontal now',
      MINE,
      async () => saved(tall, 'horizontal'),
      'is for horizontal (16:9) videos; the look of the 16:9 project is offered instead',
    ],
    [
      'is one this version has not got',
      { id: 'builtin:vanished', name: 'Tall sample' },
      vanished,
      'is not available',
    ],
    [
      'is a horizontal built-in one',
      { id: 'builtin:arc', name: 'Tall sample' },
      vanished,
      'is for horizontal (16:9) videos; ',
    ],
  ])(
    'and %s, leaves the starts as with none chosen, and says so',
    async (_, chosen, read, said) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      rememberLayoutPreset(chosen, 'vertical');
      const on = { layoutPresetId: 'builtin:block' };
      const asked = await starts(chosen, read, on);
      expect(asked.notice).toContain(`The layout preset ‘Tall sample’ ${said}`);
      const usual = await starts(null, vanished, on);
      expect(usual.notice).toBeNull();
      expect(asked.starts.map(({ name }) => name)).toEqual([
        'Block Vertical',
        'Shrink this layout',
      ]);
      const was = horizontal(PASSED);
      for (const [at, start] of asked.starts.entries()) {
        await start.prepare(was);
        await usual.starts[at]!.prepare(was);
        expect(start.make(was)).toEqual(usual.starts[at]!.make(was));
      }
      expect(selectedLayoutPreset('vertical')).toEqual(chosen);
    },
  );

  it('changes nothing of shrinking, whatever is chosen', async () => {
    const was = horizontal(PASSED);
    const parts = await tallParts();
    const [, own] = (await starts(MINE, async () => saved(parts))).starts;
    const [, usual] = (await starts(null, vanished)).starts;
    await own!.prepare(was);
    await usual!.prepare(was);
    expect(own!.make(was)).toEqual(usual!.make(was));
  });
});
