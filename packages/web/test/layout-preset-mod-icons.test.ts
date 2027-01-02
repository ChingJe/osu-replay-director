/**
 * The skin of a clip's mod icons in layout presets: a preset names the skin and never keeps its
 * library id; applying it gives each clip the id of the skin of that name in this library, a name
 * the library lacks is told once and its clips draw text badges, and a new project of any
 * built-in preset starts with text badges (its skin elements have the skin of the playfield clip).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  builtinSceneLooks,
  clipDrawsSkin,
} from '@ord/core';
import type { LayoutPreset, SkinInfo } from '@ord/core';
import {
  elementClipsOf,
  primaryPlayfieldLook,
  skinClipsOf,
  withSkinIds,
  shapeOf,
  styledOwnerOf,
} from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { forgetLayoutPreset, rememberLayoutPreset } from '../src/prefs/prefs-store.ts';
import {
  currentParts,
  newLayoutPreset,
  projectFromParts,
} from '../src/layout-presets/layout-preset-look.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { projectOf } from '../src/project/project-of.ts';
import type { StudioProject } from '../src/project/project.ts';
import {
  FACTS,
  PLAYER_DIM,
  loadProject,
  newState,
  openProject,
  projectMemory,
} from './project-fixtures.ts';

beforeEach(() => forgetLayoutPreset());

const SCENES = builtinSceneLooks();
const FRAME_MS = 1000 / 60;
const SKINS: SkinInfo[] = [
  { id: 'builtin:clean', name: 'Clean', author: '', builtin: true },
  { id: 'imported:mine', name: 'My Skin', author: '', builtin: false },
];
const MISSING = (name: string) =>
  `The skin “${name}” of the layout preset's mod icons is not in the library: text badges are used`;

const MISSING_ELEMENTS = (name: string, used: string) =>
  `The skin “${name}” of the layout preset's skin elements is not in the library: ${used} is used`;

/** A project whose leaderboard clips are in the Arc look, the first with the skin `skinId`. */
function projectWith(skinId: string | null): StudioProject {
  const base = loadProject('replay:1', SCENES, projectMemory());
  const state = newState(base);
  const boards = elementClipsOf(state.timeline).filter((clip) => clip.type === 'leaderboard');
  const first = boards[0]!;
  state.edit({ op: 'setLook', clips: [first.id], styleId: 'builtin:leaderboard.arc' });
  if (skinId !== null) state.edit({ op: 'setModIcons', clips: [first.id], skinId });
  return { ...state.committed, auto: DEFAULT_PREFS.auto };
}

const boardsOf = (timeline: EditTimeline) =>
  elementClipsOf(timeline).filter((clip) => clip.styleId === 'builtin:leaderboard.arc');

function savedFrom(project: StudioProject, skins: readonly SkinInfo[] | null = SKINS) {
  return currentParts({
    project,
    prefs: DEFAULT_PREFS,
    skinName: null,
    ...(skins === null
      ? {}
      : { skinNameOf: (id: string) => skins.find((s) => s.id === id)?.name ?? null }),
    rules: { base: DEFAULT_PREFS.export.timeline, failed: false },
    frameMs: FRAME_MS,
  });
}

describe('saving a layout preset from clips with mod icons', () => {
  it('keeps the name of the skin and no library id anywhere in the file', () => {
    const parts = savedFrom(projectWith('imported:mine'));
    const saved = JSON.stringify(parts);
    expect(saved).toContain('"skinName":"My Skin"');
    expect(saved).not.toContain('imported:mine');
    expect(saved).not.toContain('"skinId"');
  });

  it('keeps nothing for clips with text badges, and for a skin the library has no name of', () => {
    // The skin elements name their own skin (see the skin elements' tests); mod icons are the rest.
    const modIconNames = (project: StudioProject): string[] =>
      savedFrom(project).tracks!.video.flatMap((entry) =>
        'clips' in entry
          ? entry.clips.flatMap((clip) =>
              clip.skinName === undefined ||
              clipDrawsSkin(BUILTIN_STYLES, { ...clip, shape: 'horizontal' })
                ? []
                : [clip.skinName],
            )
          : [],
      );
    expect(modIconNames(projectWith(null))).toEqual([]);
    expect(modIconNames(projectWith('imported:gone'))).toEqual([]);
    expect(modIconNames(projectWith('imported:mine'))).toEqual(['My Skin']);
  });
});

describe('applying a layout preset with mod icons', () => {
  const preset: LayoutPreset = newLayoutPreset(
    'Mine',
    savedFrom(projectWith('imported:mine')),
    '1.0.0',
    null,
  );

  function apply(skins: readonly SkinInfo[] | null) {
    const base = projectWith(null);
    const warned: string[] = [];
    const change = projectFromParts(
      preset.parts,
      base,
      DEFAULT_PREFS,
      newState(base).editContext(),
      (message) => warned.push(message),
      () => {},
      skins,
    );
    return { boards: boardsOf(change.timeline ?? base.timeline), warned };
  }

  it('gives the clip the id of the skin of that name in this library', () => {
    const { boards, warned } = apply([
      SKINS[0]!,
      { id: 'imported:other-id', name: 'My Skin', author: '', builtin: false },
    ]);
    expect(boards[0]!.skinId).toBe('imported:other-id');
    expect(warned.filter((message) => message.includes('mod icons'))).toEqual([]);
  });

  it('leaves text badges and tells once when the library has no skin of that name', () => {
    const { boards, warned } = apply([SKINS[0]!]);
    expect(Object.hasOwn(boards[0]!, 'skinId')).toBe(false);
    expect(warned.filter((message) => message.includes('mod icons'))).toEqual([MISSING('My Skin')]);
  });

  it('draws text badges without telling when the skins could not be listed', () => {
    const { boards, warned } = apply(null);
    expect(Object.hasOwn(boards[0]!, 'skinId')).toBe(false);
    expect(warned.filter((message) => message.includes('mod icons'))).toEqual([]);
  });

  it('tells each missing name once however many clips have it', () => {
    const tracks = preset.parts.tracks!;
    const twice = withSkinIds(
      {
        ...tracks,
        video: tracks.video.map((entry) =>
          'clips' in entry
            ? { ...entry, clips: [...entry.clips, ...entry.clips].slice(0, entry.clips.length * 2) }
            : entry,
        ),
      },
      () => null,
      'horizontal',
    );
    // Each name is in its list once; the skin elements' own names ('Clean') are told apart from the mod icons'.
    expect(twice.missing).toEqual(['My Skin']);
    expect(twice.missingElements).toEqual([{ name: 'Clean', play: 1 }]);
  });
});

async function startedWith(given: LayoutPreset | null, skins: SkinInfo[]) {
  const open = await startNewProject(
    openProject('replay:1', SCENES, projectMemory()),
    { scenes: SCENES, autoPlay: true, prefs: DEFAULT_PREFS },
    {
      source: async () => null,
      ...(given === null ? {} : { given }),
      skins: async () => skins,
    },
  );
  return { open, project: projectOf(open, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM).project };
}

describe('a layout preset whose skin elements name a skin the library lacks', () => {
  /** The project with its skin elements and the first leaderboard's mod icons on 'My Skin'. */
  function onMySkin(): StudioProject {
    const base = projectWith('imported:mine');
    const state = newState(base);
    const elements = skinClipsOf(state.timeline).filter((clip) => clip.kind === 'element');
    state.edit({
      op: 'setClipSkin',
      clips: elements.map((clip) => clip.id),
      skinId: 'imported:mine',
    });
    return { ...state.committed, auto: DEFAULT_PREFS.auto };
  }
  const preset = newLayoutPreset('Mine', savedFrom(onMySkin()), '1.0.0', null);

  it('says the skin elements use the skin they fall back to, and the mod icons use text badges', () => {
    const base = projectWith(null);
    const warned: string[] = [];
    const change = projectFromParts(
      preset.parts,
      base,
      DEFAULT_PREFS,
      newState(base).editContext(),
      (message) => warned.push(message),
      () => {},
      [SKINS[0]!],
    );
    expect(warned.filter((message) => message.includes('layout preset'))).toEqual([
      MISSING('My Skin'),
      MISSING_ELEMENTS('My Skin', 'Clean'),
    ]);
    // The elements take the skin the notice names.
    const skinElements = skinClipsOf(change.timeline ?? base.timeline).filter(
      (clip) => clip.kind === 'element',
    );
    expect(skinElements.length).toBeGreaterThan(1);
    for (const clip of skinElements) expect(clip).toMatchObject({ skinId: 'builtin:clean' });
  });

  it('is told the same way for a new project', async () => {
    const lacking = await startedWith(preset, [SKINS[0]!]);
    expect(lacking.open.notice).toContain(MISSING('My Skin'));
    expect(lacking.open.notice).toContain(MISSING_ELEMENTS('My Skin', 'Clean'));
  });
});

describe('a new project from a layout preset', () => {
  const INPUTS = { scenes: SCENES, autoPlay: true, prefs: DEFAULT_PREFS };

  async function started(given: LayoutPreset | null, skins: SkinInfo[]) {
    const open = await startNewProject(openProject('replay:1', SCENES, projectMemory()), INPUTS, {
      source: async () => null,
      ...(given === null ? {} : { given }),
      skins: async () => skins,
    });
    return { open, project: projectOf(open, DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM).project };
  }

  it('starts its clips with the skin of the saved name, or tells it is missing', async () => {
    const preset = newLayoutPreset('Mine', savedFrom(projectWith('imported:mine')), '1.0.0', null);
    const found = await started(preset, SKINS);
    expect(boardsOf(found.project.timeline)[0]!.skinId).toBe('imported:mine');
    const lacking = await started(preset, [SKINS[0]!]);
    expect(Object.hasOwn(boardsOf(lacking.project.timeline)[0]!, 'skinId')).toBe(false);
    expect(lacking.open.notice).toContain(MISSING('My Skin'));
  });

  it('starts with text badges from every built-in layout preset, and after the gameplay skin changes', async () => {
    for (const builtin of BUILTIN_LAYOUT_PRESETS) {
      rememberLayoutPreset({ id: builtin.id, name: builtin.name });
      const { project } = await started(null, SKINS);
      // A clip draws text badges until it chooses a skin's mod icons; one that draws the skin's
      // images has the skin of the playfield clip it was made from.
      const first = primaryPlayfieldLook(project.timeline);
      for (const clip of elementClipsOf(project.timeline)) {
        const draws = clipDrawsSkin(BUILTIN_STYLES, styledOwnerOf(clip, shapeOf(project.timeline)));
        expect(clip.skinId, `${builtin.name} ${clip.type}`).toBe(draws ? first.skinId : undefined);
      }
      const state = newState(project);
      const playfield = state.timeline.video.flatMap((track) =>
        track.clips.filter((clip) => clip.kind === 'playfield'),
      );
      state.edit({
        op: 'setPlayfieldLook',
        clips: playfield.map((clip) => clip.id),
        patch: { skinId: 'imported:mine' },
      });
      // Neither kind follows the playfield clips' skin afterwards.
      for (const clip of elementClipsOf(state.timeline)) {
        const draws = clipDrawsSkin(BUILTIN_STYLES, styledOwnerOf(clip, shapeOf(state.timeline)));
        expect(clip.skinId, `${builtin.name} ${clip.type} after`).toBe(
          draws ? first.skinId : undefined,
        );
      }
    }
  });
});
