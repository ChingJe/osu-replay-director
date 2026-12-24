import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  builtinSceneLooks,
  layoutPresetOfShape,
  sceneStyleTiming,
  shapeOfLayoutPreset,
  validateStylePack,
} from '@ord/core';
import type { SceneChoice, StylePackManifest } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, backgroundsOfCards } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { PresetFitter } from '../src/layout-presets/fit-preset.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { withPreset } from '../src/layout-presets/preset-on-project.ts';
import { SkinBoxes } from '../src/layout-presets/skin-boxes.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { projectMediaParamsOf } from '../src/project/new-project-media.ts';
import { openProject, projectOf } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import { currentStyles, setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { verticalStarts } from '../src/studio/versions/vertical-start.ts';
import { scene, videoTrack } from '../../core/test/edit-fixtures.ts';
import { PLAYER_DIM, editContext } from './project-fixtures.ts';
import {
  FAILED,
  PASSED,
  cardsOf,
  clipsOf,
  edited,
  horizontal,
  vertical,
} from './vertical-opening-fixtures.ts';

const START = { dim: 0, blur: 10 };
const PRESETS = BUILTIN_LAYOUT_PRESETS.filter(
  (preset) => shapeOfLayoutPreset(preset) === 'vertical',
);
const SHRINK = 'Shrink this layout';

const resultsOf = ({ timeline }: Pick<StudioProject, 'timeline'>) =>
  cardsOf(timeline, 'results')[0]!;
const withResults = (project: StudioProject, behind: typeof START): StudioProject =>
  edited(project, PASSED, { op: 'setBehind', clips: [resultsOf(project).id], patch: behind });
const usualOf = (styleId: string) => {
  const { dim, blur } = sceneStyleTiming(styleId, [])!.background;
  return { dim, blur };
};

/** What a card of each kind put in from Media starts with, with no results on the time line. */
function fromMedia(project: StudioProject, results: SceneChoice) {
  const timeline = structuredClone(project.timeline) as EditTimeline;
  for (const track of timeline.video) {
    track.clips = track.clips.filter((clip) => clip.kind !== 'scene' || clip.scene !== 'results');
  }
  const scenes = { ...project.scenes, results: [results] };
  return projectMediaParamsOf({ timeline, scenes }, DEFAULT_TIMELINE_RULES, false, DEFAULT_PREFS)
    .cards;
}

afterEach(() => setInstalledPacks([]));

it('covers the seven looks', () => {
  expect(PRESETS).toHaveLength(7);
});

describe.each(PRESETS)('the results of a vertical project in $name', (preset) => {
  const look = preset.parts.scenes.results[0]!;
  const { behind: _, ...silent } = look;

  it('leave the play in view in a new version, and in the preset itself', async () => {
    expect(look.behind).toEqual(START);
    const wide = horizontal(PASSED);
    const made = await vertical(wide, PASSED, preset.name);
    expect(resultsOf(made)).toMatchObject({ styleId: look.styleId, behind: START });
    expect(cardsOf(made.timeline, 'beatmapCard')[0]!.behind).toBeUndefined();
  });

  it('take the values of the preset applied, but not on a background of their own', async () => {
    const fitter = new PresetFitter(
      new SkinBoxes(() => Promise.reject(new Error('no skin'))),
      currentStyles,
    );
    const { tracks, scenes } = preset.parts;
    const applied = (project: StudioProject) =>
      withPreset({ shape: 'vertical', parts: { tracks, scenes } }, project, {
        fitter,
        skins: [],
        prefs: DEFAULT_PREFS,
        context: editContext(PASSED),
      }).project;
    const wide = horizontal(PASSED);
    const dark = withResults(await vertical(wide, PASSED), { dim: 0.7, blur: 28 });
    expect(resultsOf(applied(dark)).behind).toEqual(START);
    const small = applied(await vertical(wide, PASSED, SHRINK));
    expect(resultsOf(small).behind).toBeUndefined();
    const own = backgroundsOfCards(small.timeline).get(resultsOf(small).id);
    expect(clipsOf(small.timeline).find(({ id }) => id === own)).toMatchObject(
      usualOf(look.styleId),
    );
  });

  it('start the same from Media, where no other results are followed', async () => {
    const wide = horizontal(PASSED);
    for (const name of [preset.name, SHRINK]) {
      const made = await vertical(wide, PASSED, name);
      const cards = fromMedia(made, silent);
      expect(cards.results.behind).toEqual(START);
      expect(cards.beatmapCard.behind).toEqual(usualOf(cards.beatmapCard.styleId));
      expect(cards.playerCard.behind).toEqual(usualOf(cards.playerCard.styleId));
    }
    const horizontalId = look.styleId.replace(/-vertical$/, '');
    expect(fromMedia(wide, { ...silent, styleId: horizontalId }).results.behind).toEqual(
      usualOf(horizontalId),
    );
  });
});

it('of a failed play keep their background clip as their style says', async () => {
  const { timeline } = await vertical(horizontal(FAILED), FAILED);
  const [results] = cardsOf(timeline, 'results');
  expect(results!.behind).toBeUndefined();
  const own = backgroundsOfCards(timeline).get(results!.id);
  expect(clipsOf(timeline).find(({ id }) => id === own)).toMatchObject(usualOf(results!.styleId));
});

it('follow the results that are there', async () => {
  const made = withResults(await vertical(horizontal(PASSED), PASSED), { dim: 0.4, blur: 9 });
  const { cards } = projectMediaParamsOf(made, DEFAULT_TIMELINE_RULES, false, DEFAULT_PREFS);
  expect(cards.results.behind).toEqual({ dim: 0.4, blur: 9 });
});

/** An installed style of the results with a dimming and a blur of its own. */
function installStyle(): StylePackManifest {
  const manifest = scenePackManifest('results', {
    background: { dim: 0.35, blur: 6, colour: '#102030' },
  }) as unknown as StylePackManifest;
  const read = validateStylePack(JSON.parse(JSON.stringify(manifest)), ['style.json']);
  if (!read.ok) throw new Error('the pack is not sound');
  setInstalledPacks([{ sha256: 'c'.repeat(64), manifest, needs: read.pack.needs }]);
  return manifest;
}

it('start as an installed style says', async () => {
  const manifest = installStyle();
  const made = await vertical(horizontal(PASSED), PASSED);
  const choice = { ...made.scenes.results[0]!, styleId: manifest.id, options: {} };
  expect(fromMedia(made, choice).results.behind).toEqual({ dim: 0.35, blur: 6 });
});

it('start as the installed style of a saved look says, where the look does not', async () => {
  const manifest = installStyle();
  const { tracks, scenes } = PRESETS[0]!.parts;
  const { behind: _, ...first } = scenes.results[0]!;
  const allIn = async (results: SceneChoice[], wide = horizontal(PASSED)) => {
    const parts = structuredClone({ tracks, scenes: { ...scenes, results } });
    const preset = layoutPresetOfShape(
      newLayoutPreset('Tall sample', parts, '1.0.0', null),
      'vertical',
    );
    const [start] = verticalStarts(
      {
        fitter: new PresetFitter(
          new SkinBoxes(() => Promise.reject(new Error('no skin'))),
          currentStyles,
        ),
        listSkins: async () => [],
        prefs: () => DEFAULT_PREFS,
        read: async () => null,
        context: () => editContext(PASSED),
      },
      null,
      { kind: 'saved', id: 'layoutPreset:7', preset },
    );
    await start!.prepare(wide);
    return cardsOf(start!.make(wide)!.project.timeline, 'results').sort(
      (a, b) => a.start - b.start,
    );
  };
  const madeIn = async (results: SceneChoice) => (await allIn([results]))[0]!;
  const own = { ...first, styleId: manifest.id, options: {} };
  expect(await madeIn(own)).toMatchObject({
    styleId: manifest.id,
    behind: { dim: 0.35, blur: 6 },
  });
  const said = { dim: 0.2, blur: 3 };
  expect((await madeIn({ ...own, behind: said })).behind).toEqual(said);
  expect((await madeIn(first)).behind).toEqual(START);

  const two = structuredClone(horizontal(PASSED));
  const early = scene('early', 13_000, 3000, { scene: 'results' });
  two.timeline.video.push(videoTrack('more-cards', [early]));
  const values = async (...looks: SceneChoice[]) =>
    (await allIn(looks, two)).map(({ id, styleId, behind }) => [id, styleId, behind]);
  const [there, here] = [{ dim: 0.35, blur: 6 }, START];
  expect(await values(own, first)).toEqual([
    ['early', own.styleId, there],
    ['results', first.styleId, here],
  ]);
  expect(await values(first, own)).toEqual([
    ['early', first.styleId, here],
    ['results', own.styleId, there],
  ]);
});

it('stay as they are in a project that is opened, and in the other version when one is changed', async () => {
  const wide = horizontal(PASSED);
  const one = await vertical(wide, PASSED);
  const two = await vertical(wide, PASSED);
  const dark = withResults(one, { dim: 0.7, blur: 28 });
  expect(resultsOf(dark).behind).toEqual({ dim: 0.7, blur: 28 });
  expect(resultsOf(two).behind).toEqual(START);
  expect(resultsOf(one).behind).toEqual(START);
  const stored = openProject(builtinSceneLooks(), JSON.parse(JSON.stringify(dark)));
  const again = projectOf(stored, DEFAULT_TIMELINE_RULES, PASSED, PLAYER_DIM);
  expect(again.origin).toBe('kept');
  expect(again.project.timeline).toEqual(dark.timeline);
});
