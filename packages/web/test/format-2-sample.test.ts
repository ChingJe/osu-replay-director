/**
 * The format 2 samples (`packages/core/test/fixtures/format-2`): a project and a layout preset as
 * the application writes them. They must always load, be read as they are and be written back as
 * they are (no key added, none dropped, nothing upgraded), and the layout preset must start a new
 * project without a notice. The fixtures were made once and are never made again after the
 * release that first writes format 2 (see the README next to them).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  CLASSIC_THEME,
  LAYOUT_PRESET_PARTS,
  PROJECT_FORMAT,
  builtinSceneLooks,
  checkProjectMeta,
  readLayoutPresetJson,
  savedElementClips,
  upgradeStoredProject,
} from '@ord/core';
import type { LayoutPreset, ProjectMeta } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, elementClipsOf, withClipSkins } from '@ord/core/edit';
import type { LayoutPresetTracks } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { projectFromParts } from '../src/layout-presets/layout-preset-look.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { openProject, projectOf } from '../src/project/project.ts';
import { PLAYER_DIM, loadProject, newState } from './project-fixtures.ts';
import { SAMPLE_FACTS, SAMPLE_PROJECT_ID, SAMPLE_SKINS } from './format-sample.ts';

const text = (name: string): string =>
  readFileSync(
    fileURLToPath(new URL(`../../core/test/fixtures/format-2/${name}`, import.meta.url)),
    'utf-8',
  );

// The fixtures are read from outside the types: a clip's fields are what the test looks at by name.
// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
type Json = Record<string, any>;

const file = JSON.parse(text('project.json')) as Json;
const layoutText = text('layout-preset.json');

describe('the format 2 sample project', () => {
  it('is a project file of format 2 with the facts of its play', () => {
    expect(file).toMatchObject({ format: PROJECT_FORMAT, version: 2, id: SAMPLE_PROJECT_ID });
    expect(checkProjectMeta(file.meta)).toEqual(file.meta as ProjectMeta);
  });

  it('is current: nothing is upgraded, the very project comes back', () => {
    const context = { styles: BUILTIN_STYLES, accent: CLASSIC_THEME.accent, auto: null };
    expect(upgradeStoredProject(file.project, file.version, context)).toBe(file.project);
  });

  it('opens with its time line kept, no notice, and is saved as it was read', () => {
    const opened = openProject(builtinSceneLooks(), file.project);
    expect(opened.kept).not.toBeNull();
    expect(opened.notice).toBeNull();
    const { project, origin, notes } = projectOf(
      opened,
      DEFAULT_TIMELINE_RULES,
      SAMPLE_FACTS,
      PLAYER_DIM,
    );
    expect({ origin, notes }).toEqual({ origin: 'kept', notes: [] });
    // The same keys in the same order, the same values: not a key more or less, except the skin the
    // clips that had none are given as the time line is read (it is not written back unless an
    // edit makes a step: reading never rewrites a file).
    const filled = withClipSkins(file.project.timeline, BUILTIN_STYLES);
    expect(JSON.stringify(project)).toBe(JSON.stringify({ ...file.project, timeline: filled }));
    const strip = (clip: Json): Json => {
      const { look: _look, skinId: _skin, ignoreBeatmapSkin: _ignore, ...rest } = clip;
      return rest;
    };
    const clipsOf = (timeline: Json): Json[] =>
      [...timeline.video, ...timeline.audio].flatMap((track: Json) => track.clips as Json[]);
    const before = clipsOf(file.project.timeline);
    const after = clipsOf(filled);
    expect(after.map((clip) => clip.id)).toEqual(before.map((clip) => clip.id));
    // Nothing but the skin values differs, and a clip that had them keeps them.
    for (const [index, clip] of after.entries()) {
      const was = before[index]!;
      if (clip.kind === 'playfield' || !['element', 'fail', 'gameplayAudio'].includes(clip.kind)) {
        expect(clip).toEqual(was);
      } else {
        expect(strip(clip)).toEqual(strip(was));
        for (const key of ['look', 'skinId', 'ignoreBeatmapSkin']) {
          if (key in was) expect(clip[key]).toEqual(was[key]);
        }
      }
    }
  });

  it('has the fields of what the studio gives a clip since the first release', () => {
    // A guard that the sample is what it is meant to be: each newer field is in it, so that the
    // tests above and the frames cover it.
    const clips = elementClipsOf(file.project.timeline);
    const board = clips.find((clip) => clip.type === 'leaderboard')!;
    expect(board).toMatchObject({
      styleId: 'builtin:leaderboard.arc',
      skinId: expect.any(String),
      options: { modsGap: 9, modsMode: 'custom' },
    });
    expect((board as unknown as Json).rows.added).toHaveLength(2);
    const timeline = file.project.timeline as Json;
    const scenes = (timeline.video as Json[]).flatMap((track) =>
      (track.clips as Json[]).filter((clip) => clip.kind === 'scene'),
    );
    expect(scenes.filter((clip) => typeof clip.skinId === 'string')).toHaveLength(2);
    expect(JSON.stringify(scenes)).toContain('"topPlays"');
    expect(file.project.thumbnail).toMatchObject({
      skinId: expect.any(String),
      options: { modsSize: 64 },
    });
    const clipKinds = new Set(
      (timeline.video as Json[]).flatMap((track) => (track.clips as Json[]).map((c) => c.kind)),
    );
    expect(clipKinds).toContain('fail');
    const sounds = (timeline.audio as Json[]).flatMap((track) => track.clips as Json[]);
    expect(sounds.filter((clip) => clip.stems !== undefined).length).toBeGreaterThanOrEqual(2);
    expect((timeline.groups as Json[]).some((group) => group.name === 'Captions')).toBe(true);
    const pp = clips.find((clip) => clip.type === 'pp')! as unknown as Json;
    expect(pp.theme.accent).toBe('#ff7a59');
    expect(pp.transform.rotation.value).toBe(4);
    expect(pp.transform.opacity.keys).toHaveLength(2);
  });
});

describe('the format 2 sample layout preset', () => {
  const read = readLayoutPresetJson(layoutText);
  const preset = (read as { layoutPreset: LayoutPreset }).layoutPreset;

  it('is read as it is: format 2, not upgraded', () => {
    expect(read).not.toHaveProperty('error');
    expect(read).toMatchObject({ upgraded: false });
  });

  it('has every part, and names the skins of its clips, cards and thumbnail', () => {
    expect(Object.keys(preset.parts)).toEqual([...LAYOUT_PRESET_PARTS]);
    expect(preset.parts.skin?.name).toBe('Sample Skin');
    expect(JSON.stringify(preset.parts.tracks)).toContain('"skinName":"Sample Skin"');
    expect(JSON.stringify(preset.parts.scenes)).toContain('"skinName":"Second Sample Skin"');
    expect(JSON.stringify(preset.parts.thumb)).toContain('"skinName":"Sample Skin"');
    // A name only: the library's ids are never in the file.
    expect(layoutText).not.toContain('"skinId"');
    expect(layoutText).not.toContain('imported:');
  });

  it('is written back as it was read: no key added or dropped', () => {
    // Read otherwise than it is stored: the beatmap card without `Show mods` as off, and the source
    // of the leaderboard, which 0.3.0 stored chosen or not, as nobody's choice.
    const read = structuredClone(preset) as unknown as {
      parts: {
        scenes: { beatmapCard: { options: Record<string, unknown> }[] };
        tracks: LayoutPresetTracks;
      };
    };
    for (const look of read.parts.scenes.beatmapCard) {
      expect(look.options.showMods).toBe(false);
      delete look.options.showMods;
    }
    for (const { type, options } of savedElementClips(read.parts.tracks)) {
      if (type !== 'leaderboard') continue;
      expect(options).not.toHaveProperty('scoresFrom');
      Object.assign(options, { scoresFrom: 'website' });
    }
    expect(read).toEqual(JSON.parse(layoutText));
    expect(`${JSON.stringify(read, null, 2)}\n`).toBe(layoutText);
  });

  it('starts a new project with no notice, the clips and cards with their skins', async () => {
    const started = await startNewProject(
      openProject(builtinSceneLooks(), null),
      { scenes: builtinSceneLooks(), autoPlay: false, prefs: DEFAULT_PREFS },
      { source: async () => null, given: preset, skins: async () => SAMPLE_SKINS },
    );
    expect(started.notice).toBeNull();
    const { project, notes } = projectOf(started, DEFAULT_TIMELINE_RULES, SAMPLE_FACTS, PLAYER_DIM);
    expect(notes).toEqual([]);
    const board = elementClipsOf(project.timeline).find((clip) => clip.type === 'leaderboard')!;
    expect(board).toMatchObject({ skinId: 'imported:Sample Skin', options: { modsGap: 9 } });
    expect(project.thumbnail).toMatchObject({ skinId: 'imported:Sample Skin' });
    expect(project.scenes.results[0]).toMatchObject({ skinId: 'imported:Second Sample Skin' });
  });

  it('applies to a project with no notice, and is told once for a skin the library lacks', () => {
    const base = loadProject('replay:sample', builtinSceneLooks(), null, SAMPLE_FACTS);
    const context = newState(base, SAMPLE_FACTS).editContext();
    const apply = (skins: typeof SAMPLE_SKINS) => {
      const warned: string[] = [];
      projectFromParts(
        preset.parts,
        base,
        DEFAULT_PREFS,
        context,
        (m) => warned.push(m),
        () => {},
        skins,
      );
      return warned;
    };
    expect(apply(SAMPLE_SKINS)).toEqual([]);
    // The check is not vacuous: the same preset in a library without its skins is told.
    expect(apply([]).join(';')).toContain('Sample Skin');
  });
});
