/** The skins a layout preset names that cannot be read now, or are gone, when it is what a project gets. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_STYLES,
  DEFAULT_SKIN_ID,
  builtinSceneLooks,
  newThumbnailDesign,
  withThumbnailSkin,
  withThumbnailSkinName,
} from '@ord/core';
import type { LayoutPreset, UnlistedSkin } from '@ord/core';
import {
  DEFAULT_TIMELINE_RULES,
  clipSkinOf,
  layoutPresetTracksOf,
  playfieldClipsOf,
  skinClipsOf,
} from '@ord/core/edit';
import { sampleLayoutPreset, samplePairPreset } from '../../../test-support/layout-presets.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { startStudioProject } from '../src/layout-presets/project-start.ts';
import { StartSeedSource } from '../src/layout-presets/start-seed-source.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { forgetLayoutPreset, rememberLayoutPreset } from '../src/prefs/prefs-store.ts';
import { projectOf } from '../src/project/project-of.ts';
import { skinsNamedBy } from '../src/project/skin-replacement.ts';
import { UNNAMED_SKIN, nameSkinsAsSaved } from '../src/layout-presets/unnamed-skins.ts';
import { FACTS, PLAYER_DIM, openProject, projectMemory } from './project-fixtures.ts';
import { wholeProject } from './skin-project.ts';

const SCENES = builtinSceneLooks();
const FAR = { id: 'stable:Far Folder', name: 'Far Away' };
const CHOICE = { id: 'layoutPreset:1', name: 'Mine' };

/** A layout preset with `FAR` in every place that can name a skin. */
function farEverywhere(): LayoutPreset {
  const project = structuredClone(wholeProject());
  for (const clip of skinClipsOf(project.timeline)) {
    if (clip.kind === 'playfield' || clip.kind === 'fail') clip.look!.skinId = FAR.id;
    else clip.skinId = FAR.id;
  }
  const nameOf = (id: string): string | null => (id === FAR.id ? FAR.name : null);
  const scenes = structuredClone(SCENES) as unknown as Record<string, { skinName?: string }[]>;
  scenes.results![0]!.skinName = FAR.name;
  const thumb = withThumbnailSkinName(withThumbnailSkin(newThumbnailDesign(), FAR.id), nameOf);
  return newLayoutPreset(
    'Mine',
    {
      tracks: layoutPresetTracksOf(project.timeline, 1000 / 60, nameOf),
      scenes: scenes as never,
      thumb,
      skin: { ...sampleLayoutPreset().parts.skin!, name: FAR.name },
    },
    '1.0.0',
    null,
  );
}

function library(unlisted: readonly UnlistedSkin[], preset = farEverywhere()): void {
  const answers: Record<string, unknown> = {
    'library.listSkins': [
      { id: DEFAULT_SKIN_ID, name: 'Clean', author: '', builtin: true },
      { id: 'imported:near', name: 'Near', author: '', builtin: false },
    ],
    'library.unlistedSkins': unlisted,
    'layoutPresets.get': { layoutPreset: preset },
  };
  vi.stubGlobal('window', {
    ord: { invoke: async (channel: string) => ({ ok: true, value: answers[channel] }) },
  });
}

async function newProject(prefs = DEFAULT_PREFS) {
  const started = await startStudioProject(openProject('replay:1', SCENES, projectMemory()), {
    scenes: SCENES,
    autoPlay: false,
    prefs,
  });
  return { started, ...projectOf(started, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM) };
}

beforeEach(() => rememberLayoutPreset(CHOICE));

afterEach(() => {
  forgetLayoutPreset();
  vi.unstubAllGlobals();
});

describe('a new project started from a layout preset whose skin', () => {
  it('is away keeps the choice everywhere', async () => {
    library([{ ...FAR, state: 'away' }]);
    const { project, started } = await newProject();
    expect(started.notice).toBeNull();
    expect(skinsNamedBy(project, BUILTIN_STYLES)).toEqual([FAR.id]);
    const clips = skinClipsOf(project.timeline);
    expect(clips.length).toBeGreaterThan(0);
    for (const clip of clips)
      expect(clipSkinOf(clip, 'horizontal')?.skinId, clip.kind).toBe(FAR.id);
    expect(project.thumbnail.skinId).toBe(FAR.id);
    expect(project.scenes.results[0]!.skinId).toBe(FAR.id);
  });

  it.each([
    ['is gone', [{ ...FAR, state: 'gone' }]],
    ['was never known', []],
  ] as const)('%s starts in the default skin, and says so', async (_, unlisted) => {
    library(unlisted);
    const { project, started } = await newProject();
    expect(started.notice).toContain('“Far Away”');
    expect(skinsNamedBy(project, BUILTIN_STYLES)).toEqual([]);
  });

  it('has the name of one that can be read takes that one, then the one that is away', async () => {
    const preset = farEverywhere();
    const other = { id: 'lazer:other', name: FAR.name };
    library(
      [
        { ...other, state: 'gone' },
        { ...FAR, state: 'away' },
      ],
      preset,
    );
    expect(playfieldClipsOf((await newProject()).project.timeline)[0]!.look.skinId).toBe(FAR.id);
    preset.parts.skin!.name = 'Near';
    library([{ id: 'stable:Near', name: 'Near', state: 'away' }], preset);
    expect(playfieldClipsOf((await newProject()).project.timeline)[0]!.look.skinId).toBe(
      'imported:near',
    );
  });
});

it('the skin of either of two plays that has no name known now keeps the one saved for that play', () => {
  const saved = samplePairPreset().parts;
  const names = (parts: typeof saved) => [parts.skin!.name, parts.skin!.others![0]!.name];
  const unnamed = structuredClone(saved);
  unnamed.skin!.name = UNNAMED_SKIN;
  unnamed.skin!.others![0]!.name = UNNAMED_SKIN;
  nameSkinsAsSaved(unnamed, saved);
  expect(names(unnamed)).toEqual(names(saved));
  expect(new Set(names(saved)).size).toBe(2);
});

it('a new project keeps the skin of the settings that is away', async () => {
  forgetLayoutPreset();
  library([{ ...FAR, state: 'away' }]);
  const { project, started } = await newProject({ ...DEFAULT_PREFS, skinId: FAR.id });
  expect(started.notice).toBeNull();
  expect(playfieldClipsOf(project.timeline)[0]!.look.skinId).toBe(FAR.id);
});

describe('what later clips of a project start with', () => {
  it.each([
    ['away', FAR.id],
    ['gone', DEFAULT_SKIN_ID],
  ] as const)('of a skin that is %s', async (state, skinId) => {
    library([{ ...FAR, state }]);
    const source = new StartSeedSource(
      { loaded: true, layoutPresets: [{ id: '1', modifiedAt: 0, layoutPreset: farEverywhere() }] },
      () => DEFAULT_PREFS,
    );
    await source.load();
    expect(source.seed().look.skinId).toBe(skinId);
  });
});
