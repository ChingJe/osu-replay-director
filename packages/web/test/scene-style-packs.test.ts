/**
 * Style packs of the scenes in the page: what a project, a layout preset and an export job make
 * of a scene in an installed pack, what falls back when the pack is removed, a queued job that
 * keeps its pack, and the background clip a pack starts with.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { checkExportJob, defaultLayout, validateStylePack } from '@ord/core';
import type { ExportSource, InstalledStylePack, StylePackManifest } from '@ord/core';
import type { PlayFacts } from '@ord/core/edit';
import {
  DEFAULT_PROGRAM_SETTINGS,
  programTimeline,
} from '../../../test-support/program-settings.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import type { ScenePackOptions } from '../../../test-support/scene-pack.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { buildExportJob } from '../src/export/build-job.ts';
import { installedPacksUsedBy, projectScenesOf } from '../src/layout-presets/layout-preset-look.ts';
import { cardBackgroundLooks, settingsScenes } from '../src/project/project.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { scenePackOf } from '../src/scenes/create-scene-view.ts';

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
};

const CHOICE = { styleId: 'example:playerCard.plain', options: { bar: false, size: 40 } };

afterEach(() => setInstalledPacks([]));

describe('a scene chosen in an installed pack', () => {
  it('is kept with its options when the pack is installed, and falls back to the default when it is not', () => {
    const scenes = { ...settingsScenes(DEFAULT_PREFS.export), playerCard: CHOICE };
    setInstalledPacks([installed('playerCard')]);
    expect(projectScenesOf(scenes).playerCard).toEqual({
      styleId: 'example:playerCard.plain',
      // Completed with the pack's defaults.
      options: { bar: false, colour: '#ff5050', size: 40 },
    });
    setInstalledPacks([]);
    expect(projectScenesOf(scenes).playerCard).toEqual({
      styleId: 'builtin:playerCard.centred',
      options: {},
    });
  });

  it('is drawn from the pack only when it is a scene’s pack', () => {
    setInstalledPacks([installed('playerCard')]);
    expect(scenePackOf('example:playerCard.plain')?.sha256).toBe(SHA);
    expect(scenePackOf('builtin:playerCard.centred')).toBeUndefined();
    expect(scenePackOf('example:playerCard.other')).toBeUndefined();
  });

  it('counts the pack as used by the layout preset that has the scene', () => {
    setInstalledPacks([installed('playerCard')]);
    const scenes = { ...settingsScenes(DEFAULT_PREFS.export), playerCard: CHOICE };
    expect(installedPacksUsedBy({ scenes })).toEqual([
      { id: 'example:playerCard.plain', version: '1.0.0', sha256: SHA },
    ]);
    expect(installedPacksUsedBy({ scenes: settingsScenes(DEFAULT_PREFS.export) })).toEqual([]);
  });
});

describe('the export job of a project with a scene in a pack', () => {
  const job = (scenes: ReturnType<typeof settingsScenes>) => {
    const layout = defaultLayout();
    const timeline = programTimeline(
      { ...DEFAULT_PROGRAM_SETTINGS, segments: [] },
      { layout, facts: FACTS, frameMs: 1000 / 60 },
    );
    return buildExportJob({
      source: SOURCE,
      prefs: DEFAULT_PREFS,
      project: { layout, theme: null, scenes, timeline },
    });
  };

  it('carries the pack, and draws the scene in it, with every option given', () => {
    setInstalledPacks([installed('playerCard'), installed('results', { name: 'other' })]);
    const made = job({ ...settingsScenes(DEFAULT_PREFS.export), playerCard: CHOICE });
    expect(made.look.stylePacks.map((pack) => pack.manifest.id)).toEqual([
      'example:playerCard.plain',
    ]);
    expect(made.look.scenes.playerCard).toEqual({
      styleId: 'example:playerCard.plain',
      options: { bar: false, colour: '#ff5050', size: 40 },
    });
    expect(checkExportJob(made)).toBeNull();
  });

  it('is not changed by a later update or removal of the pack', () => {
    setInstalledPacks([installed('playerCard')]);
    const made = job({ ...settingsScenes(DEFAULT_PREFS.export), playerCard: CHOICE });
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
    const made = job({ ...settingsScenes(DEFAULT_PREFS.export), playerCard: CHOICE });
    expect(made.look.stylePacks).toEqual([]);
    expect(made.look.scenes.playerCard.styleId).toBe('builtin:playerCard.centred');
    expect(checkExportJob(made)).toBeNull();
  });
});

describe('the background clip under a card', () => {
  it('starts as the pack says, over the defaults, and as the template says for a built-in style', () => {
    const background = { blur: 6, dim: 0.25, colour: '#102030' };
    setInstalledPacks([installed('playerCard', { background })]);
    const scenes = { ...settingsScenes(DEFAULT_PREFS.export), playerCard: CHOICE };
    const looks = cardBackgroundLooks(scenes);
    expect(looks.playerCard).toEqual(background);
    expect(looks.beatmapCard).toEqual({ blur: 28, dim: 0.7, colour: '#0c1220' });
    // A pack that says nothing starts with the card defaults.
    setInstalledPacks([installed('playerCard')]);
    expect(cardBackgroundLooks(scenes).playerCard).toEqual({
      blur: 28,
      dim: 0.7,
      colour: '#0c1220',
    });
    // The pack removed: the default card's template.
    setInstalledPacks([]);
    expect(cardBackgroundLooks(scenes).playerCard).toEqual({
      blur: 28,
      dim: 0.7,
      colour: '#0c1220',
    });
  });
});
