/**
 * Style packs of the scenes in the page: what a project, a layout preset and an export job make
 * of a scene in an installed pack, what falls back when the pack is removed, a queued job that
 * keeps its pack, and the background clip a pack starts with.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  builtinSceneChoices,
  builtinSceneLooks,
  checkExportJob,
  resolveSceneChoice,
  validateStylePack,
  CLASSIC_THEME,
} from '@ord/core';
import type { AssetInfo, ExportSource, InstalledStylePack, StylePackManifest } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import { TEST_PLAN, timelineOfPlan } from '../../../test-support/timeline-plan.ts';
import { loadProject, projectMemory } from './project-fixtures.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import type { ScenePackOptions } from '../../../test-support/scene-pack.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { buildExportJob } from '../src/export/build-job.ts';
import { currentParts, installedPacksUsedBy } from '../src/layout-presets/layout-preset-look.ts';
import { cardBackgroundLooks } from '../src/project/project.ts';
import { currentStyles, setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { scenePackOf } from '../src/scenes/create-scene-view.ts';
import { SKIN_LOOK } from './project-fixtures.ts';

const SHA = 'c'.repeat(64);

/** The made-up pack of scene `kind` as the studio would have it installed. */
function installed(
  kind: 'playerCard' | 'beatmapCard' | 'results',
  options: ScenePackOptions = {},
): InstalledStylePack {
  const manifest = scenePackManifest(kind, options) as unknown as StylePackManifest;
  const result = validateStylePack(JSON.parse(JSON.stringify(manifest)), ['style.json']);
  if (!result.ok) throw new Error('the pack is not sound');
  return { sha256: SHA, manifest, needs: result.pack.needs };
}

const FACTS: PlayFacts = {
  play: { start: 1000, end: 61_000, failTime: null, clockRate: 1 },
  previewTime: 30_000,
  songLength: 120_000,
  appears: {},
};
const SOURCE: ExportSource = {
  kind: 'replay',
  replayId: 'stable:0123abcd',
  beatmap: { setId: 'imported:Some Set', md5: 'ab'.repeat(16) },
  utcOffset: 0,
  skipIntro: true,
};

/** One look for each kind of card, from one choice each. */
const asLooks = (scenes: ReturnType<typeof builtinSceneChoices>) => ({
  playerCard: [scenes.playerCard],
  beatmapCard: [scenes.beatmapCard],
  results: [scenes.results],
});

const CHOICE = {
  styleId: 'example:playerCard.plain',
  options: { bar: false, size: 40 },
  theme: CLASSIC_THEME,
};

afterEach(() => setInstalledPacks([]));

/** The export job of a project with the default look and the scenes `scenes`. */
const job = (
  scenes: ReturnType<typeof builtinSceneChoices>,
  assets?: ReadonlyMap<string, AssetInfo>,
) => {
  const timeline = timelineOfPlan({ ...TEST_PLAN, keep: [] }, { facts: FACTS, frameMs: 1000 / 60 });
  // Every card is drawn in the look its scene has in `scenes`.
  for (const card of cardClipsOf(timeline)) {
    card.styleId = scenes[card.scene].styleId;
    card.options = structuredClone(scenes[card.scene].options);
  }
  return buildExportJob({
    source: SOURCE,
    prefs: DEFAULT_PREFS,
    project: { ...SKIN_LOOK, timeline },
    ...(assets === undefined ? {} : { assets }),
  });
};

describe('a scene chosen in an installed pack', () => {
  it('is kept with its options when the pack is installed, and falls back to the default when it is not', () => {
    const scenes = { ...builtinSceneChoices(), playerCard: CHOICE };
    setInstalledPacks([installed('playerCard')]);
    const drawn = () =>
      resolveSceneChoice('playerCard', scenes.playerCard, currentStyles(), 'horizontal').choice;
    expect(drawn()).toEqual({
      styleId: 'example:playerCard.plain',
      // Completed with the pack's defaults.
      options: { bar: false, colour: '#ff5050', size: 40 },
      theme: CLASSIC_THEME,
    });
    setInstalledPacks([]);
    expect(drawn()).toEqual({
      styleId: 'builtin:playerCard.arc',
      options: {
        accent: 'accent',
        showMods: true,
        cover: true,
        badges: true,
        playCount: true,
        countryAs: 'flag',
        facts: true,
        exit: 'rewind',
      },
      theme: CLASSIC_THEME,
    });
  });

  it('stays named in a saved layout preset after the pack is removed, as the layout’s styles do', () => {
    const scenes = { ...builtinSceneChoices(), playerCard: { ...CHOICE } };
    setInstalledPacks([installed('playerCard')]);
    const project = loadProject('replay:1', asLooks(scenes), projectMemory());
    setInstalledPacks([]);
    const parts = currentParts({
      project,
      prefs: DEFAULT_PREFS,
      skinName: null,
      rules: { base: DEFAULT_PREFS.export.timeline, failed: false },
      frameMs: 1000 / 60,
    });
    expect(parts.scenes?.playerCard).toEqual([CHOICE]);
  });

  it('is drawn from the pack only when it is a scene’s pack', () => {
    setInstalledPacks([installed('playerCard')]);
    expect(scenePackOf('example:playerCard.plain')?.sha256).toBe(SHA);
    expect(scenePackOf('builtin:results.poster')).toBeUndefined();
    // A built-in card that is a pack is drawn from its pack, which has no archive.
    expect(scenePackOf('builtin:playerCard.arc')?.sha256).toBeNull();
    expect(scenePackOf('builtin:playerCard.arc')?.manifest.id).toBe('builtin:playerCard.arc');
    expect(scenePackOf('example:playerCard.other')).toBeUndefined();
  });

  it('counts the pack as used by the layout preset that has the scene', () => {
    setInstalledPacks([installed('playerCard')]);
    const scenes = { ...builtinSceneChoices(), playerCard: CHOICE };
    expect(installedPacksUsedBy({ scenes: asLooks(scenes) })).toEqual([
      { id: 'example:playerCard.plain', version: '1.0.0', sha256: SHA },
    ]);
    expect(installedPacksUsedBy({ scenes: builtinSceneLooks() })).toEqual([]);
  });
});

describe('the export job of a project with a scene in a pack', () => {
  it('carries the pack, and draws the scene in it, with every option given', () => {
    setInstalledPacks([installed('playerCard'), installed('results', { name: 'other' })]);
    const made = job({ ...builtinSceneChoices(), playerCard: CHOICE });
    expect(made.look.stylePacks.map((pack) => pack.manifest.id)).toEqual([
      'example:playerCard.plain',
    ]);
    const [card] = cardClipsOf(made.timeline).filter((clip) => clip.scene === 'playerCard');
    expect({ styleId: card!.styleId, options: card!.options }).toEqual({
      styleId: 'example:playerCard.plain',
      options: { bar: false, colour: '#ff5050', size: 40 },
    });
    expect(checkExportJob(made)).toBeNull();
  });

  it('is not changed by a later update or removal of the pack', () => {
    setInstalledPacks([installed('playerCard')]);
    const made = job({ ...builtinSceneChoices(), playerCard: CHOICE });
    const before = JSON.stringify(made);
    setInstalledPacks([installed('playerCard', { version: '2.0.0', natural: 9000 })]);
    expect(JSON.stringify(made)).toBe(before);
    setInstalledPacks([]);
    expect(JSON.stringify(made)).toBe(before);
    // The job kept its own copy of the pack.
    expect(made.look.stylePacks[0]!.manifest.version).toBe('1.0.0');
    expect(checkExportJob(made)).toBeNull();
  });

  it('draws the default card, and carries no pack, once the pack is removed', () => {
    const made = job({ ...builtinSceneChoices(), playerCard: CHOICE });
    expect(made.look.stylePacks).toEqual([]);
    const [card] = cardClipsOf(made.timeline).filter((clip) => clip.scene === 'playerCard');
    expect(card!.styleId).toBe('builtin:playerCard.arc');
    expect(checkExportJob(made)).toBeNull();
  });
});

describe('the library file a card of a pack shows', () => {
  const PICTURE = 'e'.repeat(64);
  const make = (picture: string, assets?: ReadonlyMap<string, AssetInfo>) => {
    setInstalledPacks([installed('results', { picture: true })]);
    return job(
      {
        ...builtinSceneChoices(),
        results: {
          styleId: 'example:results.plain',
          options: { size: 96, picture },
          theme: CLASSIC_THEME,
        },
      },
      assets,
    );
  };

  it('goes into the job’s files, with the name and kind the library gives it', () => {
    const known = new Map<string, AssetInfo>([
      [
        PICTURE,
        {
          sha256: PICTURE,
          type: 'jpeg',
          name: 'card.jpg',
          bytes: 9,
          durationMs: null,
          lastUsedMs: 0,
        },
      ],
    ]);
    const made = make(PICTURE, known);
    expect(made.look.assets).toEqual([{ sha256: PICTURE, type: 'jpeg', name: 'card.jpg' }]);
    expect(checkExportJob(made)).toBeNull();
  });

  it('is listed as a picture the library lacks, for the export to find it missing', () => {
    const made = make(PICTURE);
    expect(made.look.assets.map((asset) => asset.sha256)).toEqual([PICTURE]);
    expect(checkExportJob(made)).toBeNull();
  });

  it('is not listed while the option names none', () => {
    expect(make('').look.assets).toEqual([]);
  });
});

describe('the background clip under a card', () => {
  it('starts as the pack says, over the defaults, and as the template says for a built-in style', () => {
    const background = { blur: 6, dim: 0.25, colour: '#102030' };
    setInstalledPacks([installed('playerCard', { background })]);
    const scenes = { ...builtinSceneChoices(), playerCard: CHOICE };
    const looks = cardBackgroundLooks(asLooks(scenes), 'horizontal');
    expect(looks.playerCard).toEqual(background);
    expect(looks.beatmapCard).toEqual({ blur: 28, dim: 0.7, colour: '#0c1220' });
    // A pack that says nothing starts with the card defaults.
    setInstalledPacks([installed('playerCard')]);
    expect(cardBackgroundLooks(asLooks(scenes), 'horizontal').playerCard).toEqual({
      blur: 28,
      dim: 0.7,
      colour: '#0c1220',
    });
    // The pack removed: the default card's template.
    setInstalledPacks([]);
    expect(cardBackgroundLooks(asLooks(scenes), 'horizontal').playerCard).toEqual({
      blur: 28,
      dim: 0.7,
      colour: '#0c1220',
    });
  });
});
