/**
 * Layout presets and the studio: the look as it is now as a layout preset's parts, the look a
 * layout preset's parts give (the project's parts and the player's settings), the layout preset a project
 * names, and the parts in words.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  LAYOUT_PRESET_PARTS,
  builtinSceneChoices,
  checkLayoutPreset,
  layoutPresetChanges,
  layoutPresetWithParts,
} from '@ord/core';
import type { LayoutPreset, SkinInfo } from '@ord/core';
import { layoutPresetWithAsset, sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { PART_TITLES, partSummary } from '../src/layout-presets-ui/part-summaries.ts';
import { layoutPresetIdOf, layoutPresetKey } from '../src/layout-presets/layout-preset-library.ts';
import {
  currentParts,
  newLayoutPreset,
  prefsFromParts,
  skinFromParts,
  layoutPresetSavedTo,
  projectFromParts,
} from '../src/layout-presets/layout-preset-look.ts';
import { layoutPresetLook, timelineWithCardBackgrounds } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import { layoutPresetTracksOf, savableTree } from '@ord/core/edit';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { LayoutPresetTracks, TimelineRules } from '@ord/core/edit';
import { FACTS, loadProject, newState, projectMemory, saveProject } from './project-fixtures.ts';

const SCENES = builtinSceneChoices();
const SKINS: SkinInfo[] = [
  { id: 'builtin:clean', name: 'Clean', author: '', builtin: true },
  { id: 'imported:some', name: 'Some Skin', author: '', builtin: false },
];

function project(): StudioProject {
  return loadProject('replay:1', SCENES, projectMemory());
}

/** The project and the settings after applying every part of `layoutPreset`. */
function applied(layoutPreset: LayoutPreset, base = project(), prefs: Prefs = DEFAULT_PREFS) {
  const skin = skinFromParts(layoutPreset.parts, SKINS);
  const next = {
    ...base,
    ...projectFromParts(layoutPreset.parts, base, prefs, newState(base).editContext()),
    ...skin?.skin,
  };
  return {
    project: next,
    prefs: prefsFromParts(layoutPreset.parts, prefs),
    missingSkin: skin?.missingSkin ?? null,
  };
}

describe('a layout preset applied, and the look saved again', () => {
  it('gives back every part as it was', () => {
    const layoutPreset = sampleLayoutPreset();
    const { project: next, prefs, missingSkin } = applied(layoutPreset);
    expect(missingSkin).toBeNull();
    expect(next.skinId).toBe('imported:some');
    const now = currentParts({ project: next, prefs, skinName: 'Some Skin' });
    for (const part of LAYOUT_PRESET_PARTS) {
      expect(now[part], part).toEqual(layoutPreset.parts[part]);
    }
    expect(layoutPresetChanges(layoutPreset.parts, now)).toEqual([]);
  });

  it('leaves the parts a layout preset does not have as they were', () => {
    const base = project();
    const before = currentParts({ project: base, prefs: DEFAULT_PREFS, skinName: 'Clean' });
    for (const part of LAYOUT_PRESET_PARTS) {
      const only = layoutPresetWithParts(sampleLayoutPreset(), [part]);
      const { project: next, prefs } = applied(only, base);
      const now = currentParts({ project: next, prefs, skinName: 'Some Skin' });
      for (const other of LAYOUT_PRESET_PARTS) {
        if (other === part) continue;
        // The skin's name follows the skin applied; only the skin part changes it.
        if (other === 'skin') {
          expect(now.skin!.gameplay, `${part} → skin`).toEqual(before.skin!.gameplay);
          continue;
        }
        expect(now[other], `${part} → ${other}`).toEqual(before[other]);
      }
    }
  });

  it('gives the skin part to the project, not to the settings, and names a skin the library lacks', () => {
    const layoutPreset = sampleLayoutPreset();
    layoutPreset.parts.skin!.name = 'Not Here';
    const { project: next, prefs, missingSkin } = applied(layoutPreset);
    expect(missingSkin).toBe('Not Here');
    expect(next.skinId).toBe(DEFAULT_PREFS.skinId);
    expect(next.gameplay).toEqual(layoutPreset.parts.skin!.gameplay);
    expect(prefs.skinId).toBe(DEFAULT_PREFS.skinId);
    expect(prefs.playback).toEqual(DEFAULT_PREFS.playback);
    expect(prefs.showHit300).toBe(DEFAULT_PREFS.showHit300);
    // The volumes the user listens at are not the layout preset's: applying one leaves them.
    expect(prefs.volume).toEqual(DEFAULT_PREFS.volume);
    expect(prefs.export.output.folder).toBe(DEFAULT_PREFS.export.output.folder);
    expect(prefs.auto.mods).toBe(DEFAULT_PREFS.auto.mods);
  });

  it('keeps the classic theme following the accent', () => {
    const base = project();
    const classic = currentParts({ project: base, prefs: DEFAULT_PREFS, skinName: null });
    expect(classic.skin).toBeUndefined();
    const change = projectFromParts(classic, base, DEFAULT_PREFS, newState(base).editContext());
    expect(change.theme).toBeNull();
    expect(change.scenes).toEqual(base.scenes);
    // Another results style is chosen.
    const showcase = currentParts({
      project: {
        ...base,
        scenes: { ...base.scenes, results: { styleId: 'builtin:results.block', options: {} } },
      },
      prefs: DEFAULT_PREFS,
      skinName: null,
    });
    expect(
      projectFromParts(showcase, base, DEFAULT_PREFS, newState(base).editContext()).scenes!.results
        .styleId,
    ).toBe('builtin:results.block');
  });

  it('sets the background clips under the cards from the new card templates', () => {
    const block = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:block')!;
    const base = project();
    const picturesOf = (timeline: StudioProject['timeline']) =>
      timeline.video
        .find((track) => track.id === 'background')!
        .clips.flatMap((clip) =>
          clip.kind === 'background' ? [[clip.id, clip.dim, clip.blur, clip.colour]] : [],
        );
    // A project in the Arc look: the cards' pictures are blurred 28 and dimmed 0.7.
    expect(picturesOf(base.timeline)).toContainEqual([
      'background-player-card',
      0.7,
      28,
      '#0c1220',
    ]);
    // The parts of the project as it would look with the Block scenes.
    const parts = currentParts({
      project: { ...base, scenes: block.scenes },
      prefs: DEFAULT_PREFS,
      skinName: null,
    });
    const next = {
      ...base,
      ...projectFromParts(parts, base, DEFAULT_PREFS, newState(base).editContext()),
    };
    // The Block cards' values, and the play's picture as it was.
    const pictures = picturesOf(next.timeline);
    for (const card of [
      'background-player-card',
      'background-beatmap-card',
      'background-results',
    ]) {
      expect(pictures).toContainEqual([card, 0.82, 32, '#0c0c0e']);
    }
    expect(pictures).toContainEqual(['background-gameplay', 0.7, 0, null]);
    // A layout preset without scenes leaves them alone.
    const only = { layout: structuredClone(block.layout) };
    const kept = projectFromParts(only, base, DEFAULT_PREFS, newState(base).editContext());
    expect(picturesOf(kept.timeline ?? base.timeline)).toEqual(picturesOf(base.timeline));
  });

  it('sets the card backgrounds for a built-in preset the studio applies by its look', () => {
    const base = project();
    const look = layoutPresetLook('builtin:block')!;
    const timeline = timelineWithCardBackgrounds(base.timeline, look.scenes);
    const player = timeline.video
      .find((track) => track.id === 'background')!
      .clips.find((clip) => clip.id === 'background-player-card');
    expect(player).toMatchObject({ dim: 0.82, blur: 32, colour: '#0c0c0e' });
    // Nothing to change: the same timeline comes back.
    expect(timelineWithCardBackgrounds(timeline, look.scenes)).toBe(timeline);
  });

  it('puts the element tracks back in their folders when a layout preset with tracks is applied', () => {
    const showcase = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:showcase')!;
    const widgetsOf = (timeline: StudioProject['timeline']): string[] =>
      timeline.video.filter((track) => track.group === 'widgets').map((track) => track.id);
    const base = project();
    const state = newState(base);
    // Showcase without a saved clip for any of its elements.
    const parts = {
      layout: structuredClone(showcase.layout),
      tracks: { video: [], audio: [], groups: [], links: [] },
    };
    const next = { ...base, ...projectFromParts(parts, base, DEFAULT_PREFS, state.editContext()) };
    expect(widgetsOf(next.timeline).length).toBeGreaterThan(1);
    expect(next.timeline.groups.find((group) => group.id === 'widgets')).toMatchObject({
      name: 'Widgets',
      collapsed: true,
    });
  });

  it('makes the folders again when a layout preset without tracks brings the elements back', () => {
    const showcase = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:showcase')!;
    const widgetsOf = (timeline: StudioProject['timeline']): string[] =>
      timeline.video.filter((track) => track.group === 'widgets').map((track) => track.id);
    let base = project();
    const switchTo = (layout: StudioProject['layout']): StudioProject => {
      const state = newState(base);
      const change = projectFromParts({ layout }, base, DEFAULT_PREFS, state.editContext());
      base = { ...base, ...change };
      return base;
    };
    const shown = switchTo(structuredClone(showcase.layout));
    expect(widgetsOf(shown.timeline).length).toBeGreaterThan(1);
    // A layout of the playfield alone: the widgets go, and the folder with them.
    const playfield = showcase.layout.elements.filter((element) => element.type === 'playfield');
    const bare = switchTo({ elements: structuredClone(playfield) });
    expect(bare.timeline.groups.some((group) => group.id === 'widgets')).toBe(false);
    // The widgets come back; their tracks take the ids the others freed, and are in the folder.
    const again = switchTo(structuredClone(showcase.layout));
    expect(widgetsOf(again.timeline).length).toBeGreaterThan(1);
    expect(again.timeline.groups.find((group) => group.id === 'widgets')).toMatchObject({
      name: 'Widgets',
    });
  });

  it('makes a valid layout preset of the look', () => {
    const parts = currentParts({ project: project(), prefs: DEFAULT_PREFS, skinName: 'Clean' });
    const layoutPreset = newLayoutPreset(
      'Mine',
      parts,
      '0.1.0',
      'builtin:showcase',
      [],
      new Date(0),
    );
    expect(checkLayoutPreset(layoutPreset)).toBeNull();
    expect(layoutPreset.manifest.createdAt).toBe('1970-01-01T00:00:00.000Z');
  });
});

describe('the look saved to a layout preset', () => {
  it('lists only the files its layout still uses, so that the layout preset stays valid', () => {
    // A layout preset packing a file named by a style this version lacks: applying it drops that
    // option (the element falls back to its type's default style).
    const layoutPreset = layoutPresetWithAsset();
    const { project: next, prefs } = applied(layoutPreset);
    const now = currentParts({ project: next, prefs, skinName: 'Some Skin' });
    const saved = layoutPresetSavedTo(layoutPreset, now);
    expect(saved.assets).toEqual([]);
    expect(checkLayoutPreset(saved)).toBeNull();
    expect(saved.manifest).toEqual(layoutPreset.manifest);
  });

  it('keeps the parts the look cannot give now, and only the parts the layout preset has', () => {
    const layoutPreset = layoutPresetWithParts(sampleLayoutPreset(), ['theme', 'skin']);
    const now = currentParts({ project: project(), prefs: DEFAULT_PREFS, skinName: null });
    const saved = layoutPresetSavedTo(layoutPreset, now);
    expect(Object.keys(saved.parts)).toEqual(['theme', 'skin']);
    // The skin's name is not known now: the layout preset keeps its skin part.
    expect(saved.parts.skin).toEqual(layoutPreset.parts.skin);
    expect(saved.parts.theme).toEqual(now.theme);
    expect(checkLayoutPreset(saved)).toBeNull();
  });
});

describe('the difference from a layout preset', () => {
  it('lists what the look changed since', () => {
    const layoutPreset = sampleLayoutPreset();
    const { project: next, prefs } = applied(layoutPreset);
    const edited = {
      ...next,
      layout: { elements: next.layout.elements.slice(1) },
      gameplay: { ...next.gameplay, hideHit300: false },
    };
    const changes = layoutPresetChanges(
      layoutPreset.parts,
      currentParts({ project: edited, prefs, skinName: 'Some Skin' }),
    );
    expect(changes.map((change) => [change.label, change.to])).toEqual([
      ['Layout', '1 element taken out'],
      ['Hide 300s', 'off'],
    ]);
  });
});

describe('a layout preset with tracks applied to a project', () => {
  /** The tracks of a project, all ticked, as a layout preset saves them. */
  function savedTracks(base: StudioProject): LayoutPresetTracks {
    const entries = savableTree(base.timeline, base.layout);
    const saved = layoutPresetTracksOf({
      timeline: base.timeline,
      layout: base.layout,
      selection: {
        tracks: new Set(entries.flatMap((entry) => entry.tracks.map((track) => track.id))),
        clips: new Set(
          entries.flatMap((entry) =>
            entry.tracks.flatMap((track) => track.clips.map((clip) => clip.id)),
          ),
        ),
      },
      keepKeyframes: true,
      context: newState(base).editContext(),
    });
    return saved.tracks;
  }

  /** The layout preset of `base`'s layout and tracks, for another play. */
  function layoutPresetOf(base: StudioProject, tracks: LayoutPresetTracks): LayoutPreset {
    const layoutPreset = sampleLayoutPreset();
    layoutPreset.parts = { layout: base.layout, tracks };
    layoutPreset.assets = [];
    return layoutPreset;
  }

  it('lays the saved clips over the play it is applied to, keeping that play’s cards', () => {
    const base = project();
    const layoutPreset = layoutPresetOf(base, savedTracks(base));
    expect(checkLayoutPreset(layoutPreset)).toBeNull();
    // A longer play that failed: another structure.
    const other = loadProject('replay:2', SCENES, projectMemory(), {
      ...FACTS,
      play: { start: 0, end: 40_000, failTime: 30_000, clockRate: 1 },
    });
    const warnings: string[] = [];
    const next = {
      ...other,
      ...projectFromParts(
        layoutPreset.parts,
        other,
        DEFAULT_PREFS,
        newState(other).editContext(),
        (m) => warnings.push(m),
      ),
    };
    expect(warnings).toEqual([]);
    const structure = (timeline: StudioProject['timeline']) =>
      JSON.stringify(timeline.video.filter((track) => ['playfield', 'cards'].includes(track.id)));
    expect(structure(next.timeline)).toBe(structure(other.timeline));
    const hud = next.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'element');
    expect(hud.length).toBeGreaterThan(0);
    const play = other.timeline.video
      .find((track) => track.id === 'playfield')!
      .clips.filter((clip) => clip.kind === 'playfield');
    const playEnd = Math.max(...play.map((clip) => clip.start + 30_000));
    // A clip over the whole play, in the saved tracks, covers this play; it ends at the fail, with
    // the replay, not with the failure effect.
    const covering = hud.filter((clip) => clip.start === play[0]!.start);
    expect(covering.length).toBeGreaterThan(0);
    expect(
      Math.max(...covering.map((clip) => clip.start + (clip as { duration: number }).duration)),
    ).toBeCloseTo(playEnd, 6);
  });

  it('says how many clips could not be placed, and leaves them disabled', () => {
    const base = project();
    const tracks = savedTracks(base);
    const track = tracks.video.find((entry) => 'clips' in entry && entry.clips.length > 0)!;
    if (!('clips' in track)) throw new Error('no saved track');
    track.clips[0]!.timing = {
      // It ends before it starts: there is no place for it.
      start: { to: 'sceneStart', scene: 'results', offset: 100 },
      end: { to: 'sceneStart', scene: 'playerCard', offset: 0 },
    };
    const layoutPreset = layoutPresetOf(base, tracks);
    const warnings: string[] = [];
    const next = {
      ...base,
      ...projectFromParts(
        layoutPreset.parts,
        base,
        DEFAULT_PREFS,
        newState(base).editContext(),
        (m) => warnings.push(m),
      ),
    };
    expect(warnings).toEqual(['1 clip could not be placed and is disabled']);
    expect(
      next.timeline.video.flatMap((t) => t.clips).filter((clip) => clip.disabled),
    ).toHaveLength(1);
  });

  /** The first playfield clip's start on `timeline`, and the start of its HUD folder's first clip. */
  function starts(timeline: StudioProject['timeline']): { play: number; hud: number } {
    const play = timeline.video
      .find((track) => track.id === 'playfield')!
      .clips.find((clip) => clip.kind === 'playfield')!.start;
    const hud = timeline.video
      .filter((track) => track.group === 'skin-hud')
      .flatMap((track) => track.clips)[0]!.start;
    return { play, hud };
  }

  it('replaces the element tracks, and leaves the structure tracks, the sounds of the play and a cut of it', () => {
    const base = project();
    const layoutPreset = layoutPresetOf(base, savedTracks(base));
    const target = project();
    // The user's cut: a track of its own with the play, and one HUD track taken out.
    const gameplay = target.timeline.video
      .find((track) => track.id === 'playfield')!
      .clips.find((clip) => clip.kind === 'playfield')!;
    target.timeline.video.push({
      ...structuredClone(target.timeline.video.find((track) => track.id === 'playfield')!),
      id: 'pip',
      group: null,
      clips: [{ ...structuredClone(gameplay), id: 'pip-1' }],
    });
    const gone = target.timeline.video.find((track) => track.group === 'skin-hud')!.id;
    target.timeline.video = target.timeline.video.filter((track) => track.id !== gone);
    const json = (id: string) => JSON.stringify(target.timeline.video.find((t) => t.id === id));
    const next = {
      ...target,
      ...projectFromParts(
        layoutPreset.parts,
        target,
        DEFAULT_PREFS,
        newState(target).editContext(),
      ),
    };
    for (const id of ['playfield', 'cards']) {
      expect(JSON.stringify(next.timeline.video.find((track) => track.id === id))).toBe(json(id));
    }
    expect(next.timeline.video.some((track) => track.id === 'pip')).toBe(true);
    // The layout preset's track is back.
    expect(next.timeline.video.some((track) => track.id === gone)).toBe(true);
    expect(next.timeline.audio.map((track) => track.id)).toEqual(
      expect.arrayContaining(['gameplay-audio', 'card-music']),
    );
    expect(next.timeline.links.map((link) => link.id)).toEqual(
      expect.arrayContaining(['link-playfield-1', 'link-results']),
    );
  });

  it('gives the project it was saved from back unchanged', () => {
    const base = project();
    const layoutPreset = layoutPresetOf(base, savedTracks(base));
    const next = projectFromParts(
      layoutPreset.parts,
      base,
      DEFAULT_PREFS,
      newState(base).editContext(),
    );
    expect(next.timeline).toEqual(base.timeline);
  });

  it('lays the clips against the cards the time line rules just made', () => {
    const base = project();
    const layoutPreset = layoutPresetOf(base, savedTracks(base));
    const before = starts(base.timeline);
    // A longer player card moves the play: the clips over the play are laid on the new place.
    layoutPreset.parts.timeline = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    layoutPreset.parts.timeline.intro.playerCard.duration = 8000;
    const target = project();
    const next = {
      ...target,
      ...projectFromParts(
        layoutPreset.parts,
        target,
        DEFAULT_PREFS,
        newState(target).editContext(),
      ),
    };
    const after = starts(next.timeline);
    expect(after.play).toBe(before.play + 3000);
    expect(after.hud).toBe(after.play);
  });

  it('keeps the rules, and gives the elements their default tracks, when the tracks do not fit', () => {
    const base = project();
    const tracks = savedTracks(base);
    const named = tracks.video.find((entry) => 'clips' in entry)!;
    if ('clips' in named) named.name = 'n'.repeat(100);
    const layoutPreset = layoutPresetOf(base, tracks);
    layoutPreset.parts.timeline = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    layoutPreset.parts.timeline.intro.playerCard.duration = 8000;
    const warnings: string[] = [];
    const target = project();
    const next = {
      ...target,
      ...projectFromParts(
        layoutPreset.parts,
        target,
        DEFAULT_PREFS,
        newState(target).editContext(),
        (message) => warnings.push(message),
      ),
    };
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('tracks were not applied');
    expect(warnings[0]).toContain('default tracks');
    // The rules were applied, the elements have tracks, none the layout preset's.
    const play = (timeline: StudioProject['timeline']) =>
      timeline.video
        .find((track) => track.id === 'playfield')!
        .clips.find((clip) => clip.kind === 'playfield')!.start;
    expect(play(next.timeline)).toBe(play(base.timeline) + 3000);
    const elements = next.timeline.video.flatMap((track) => track.clips);
    expect(elements.filter((clip) => clip.kind === 'element').length).toBeGreaterThan(0);
    expect(next.timeline.video.some((track) => track.name === 'n'.repeat(100))).toBe(false);
  });

  it('keeps the tracks of a project when only the layout is applied', () => {
    const base = project();
    const layoutPreset = layoutPresetOf(base, savedTracks(base));
    delete layoutPreset.parts.tracks;
    const next = {
      ...base,
      ...projectFromParts(layoutPreset.parts, base, DEFAULT_PREFS, newState(base).editContext()),
    };
    expect(next.timeline.video.map((track) => track.id)).toEqual(
      base.timeline.video.map((track) => track.id),
    );
  });
});

describe('the layout preset a project names', () => {
  it('is kept with the project, and only layout preset ids name a layout preset', () => {
    const store = projectMemory();
    saveProject('replay:1', { ...project(), layoutPresetId: layoutPresetKey('p2') }, store);
    const read = loadProject('replay:1', SCENES, store);
    expect(layoutPresetIdOf(read.layoutPresetId)).toBe('p2');
    expect(layoutPresetIdOf('builtin:showcase')).toBeNull();
    expect(layoutPresetIdOf(null)).toBeNull();
  });
});

describe('the parts in words', () => {
  it('sum up each part a layout preset has', () => {
    const layoutPreset = sampleLayoutPreset();
    expect(
      LAYOUT_PRESET_PARTS.map((part) => [PART_TITLES[part], partSummary(layoutPreset, part)]),
    ).toEqual([
      ['Layout', expect.stringMatching(/^\d+ elements shown · Gameplay \d+/)],
      ['Widget look & accent colour', '#ff5fa2 · from director'],
      ['Scene cards', expect.stringContaining('Results: Arc')],
      [
        'Intro, outro, failure & mix',
        'Player card 3 s · Beatmap card off · Results 9 s · failure: classic · loudness -14 LUFS',
      ],
      // The sample has no saved tracks.
      ['Tracks & clips', ''],
      ['Skin & gameplay look', 'Some Skin · cursor 1.2×'],
      ['Auto cursor', 'natural cursor'],
      ['Video export settings', '1920×1080 · 30 fps · built-in H264 · no blur'],
      ['Thumbnail style', 'Bold · 1 layer shown'],
      ['YouTube title & description', 'Title and description templates'],
    ]);
    const withTracks = structuredClone(layoutPreset);
    withTracks.parts.tracks = {
      video: [{ role: 'playfield', id: 'playfield' }],
      audio: [],
      groups: [],
      links: [],
    };
    expect(partSummary(withTracks, 'tracks')).toBe('0 tracks · 0 clips · 0 groups · 0 links');
    // Without normalisation the master volume says how loud the mix is.
    const unnormalised = structuredClone(layoutPreset);
    unnormalised.parts.timeline!.mix.master = { volumeDb: -3, normalize: false, targetLufs: -14 };
    expect(partSummary(unnormalised, 'timeline')).toMatch(/ · master -3 dB, not normalised$/);
    expect(partSummary(layoutPresetWithParts(layoutPreset, ['theme']), 'layout')).toBe('');
    expect(BUILTIN_LAYOUT_PRESETS.length).toBeGreaterThan(0);
  });
});
