/**
 * Layout presets and the studio: the look as it is now as a layout preset's parts, the look a
 * layout preset's parts give (the project's parts and the player's settings), the layout preset a project
 * names, and the parts in words.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  LAYOUT_PRESET_PARTS,
  builtinSceneLooks,
  checkLayoutPreset,
  classicThemeWithAccent,
  layoutPresetChanges,
  layoutPresetWithParts,
  CLASSIC_THEME,
  SCENE_KINDS,
  savedElementClips,
} from '@ord/core';
import { BUILTIN_STYLES, applyBuiltinLayoutPreset, clipDrawsSkin } from '@ord/core';
import { thumbnailWithSetValues } from '@ord/core';
import type { ComponentTheme, LayoutPreset, LayoutPresetParts, SkinInfo } from '@ord/core';
import {
  layoutPresetWithAsset,
  sampleLayoutPreset,
  samplePairPreset,
} from '../../../test-support/layout-presets.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { PART_TITLES, partSummary } from '../src/layout-presets-ui/part-summaries.ts';
import { layoutPresetIdOf, layoutPresetKey } from '../src/layout-presets/layout-preset-library.ts';
import {
  appliedNotes,
  followingSaved,
  LayoutPresetApplyError,
  currentParts as currentPartsOf,
  newLayoutPreset,
  prefsFromParts,
  skinFromParts,
  skinFromPartsOf,
  withSkinGiven,
  layoutPresetSavedTo,
  lookFromParts,
  partsAsApplied,
  projectFromParts,
} from '../src/layout-presets/layout-preset-look.ts';
import type { LookSources } from '../src/layout-presets/layout-preset-look.ts';
import type { StudioProject } from '../src/project/project.ts';
import {
  DEFAULT_TIMELINE_RULES,
  cardClipsOf,
  elementClipsOf,
  layoutPresetTracksOf,
  playfieldClipsOf,
  primaryPlayfieldLook,
  timelineStructure,
  withClipTheme,
  shapeOf,
} from '@ord/core/edit';
import type { ElementClip, LayoutPresetTracks, TimelineRules } from '@ord/core/edit';
import { FACTS, loadProject, newState, projectMemory, saveProject } from './project-fixtures.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';

const SCENES = builtinSceneLooks();

/** Every theme of the looks of new cards. */
const scenesThemes = (scenes: StudioProject['scenes']) =>
  SCENE_KINDS.flatMap((kind) => scenes[kind].map((look) => look.theme));
const FRAME_MS = 1000 / 60;
/** The default lengths of the card fades the play follows. */
const INTRO_OUT_MS = DEFAULT_TIMELINE_RULES.transitions.intro.out!.durationMs;
const RESULTS_IN_MS = DEFAULT_TIMELINE_RULES.transitions.results.in!.durationMs;

/**
 * The look as it is now as parts, on the 60 fps grid of the test projects (a play that passed);
 * the rules are read against the settings' unless `rules` says against which.
 */
const currentParts = (
  sources: Omit<LookSources, 'frameMs' | 'rules'> & { rules?: LookSources['rules'] },
) =>
  currentPartsOf({
    rules: { base: sources.prefs.export.timeline, failed: false },
    ...sources,
    frameMs: FRAME_MS,
  });

const SKINS: SkinInfo[] = [
  { id: 'builtin:clean', name: 'Clean', author: '', builtin: true },
  { id: 'imported:some', name: 'Some Skin', author: '', builtin: false },
];

/** What the tracks of a layout preset are compared on: `project`'s play. */
function tracksContext(project: StudioProject) {
  return {
    structure: timelineStructure(project.timeline),
    frameMs: FRAME_MS,
    timeline: project.timeline,
    shape: shapeOf(project.timeline),
  };
}

/** `tracks` with each saved skin element naming the skin of `skin` and its switch, as saving them again does. */
function withSkinNamed(
  tracks: LayoutPresetTracks,
  skin: NonNullable<LayoutPresetParts['skin']>,
): LayoutPresetTracks {
  return {
    ...tracks,
    video: tracks.video.map((entry) =>
      'clips' in entry
        ? {
            ...entry,
            clips: entry.clips.map((clip) =>
              clipDrawsSkin(BUILTIN_STYLES, { ...clip, shape: 'horizontal' })
                ? {
                    ...clip,
                    skinName: skin.name,
                    ignoreBeatmapSkin: skin.gameplay.ignoreBeatmapSkin,
                  }
                : clip,
            ),
          }
        : entry,
    ),
  };
}

/** The skin of the first playfield clip of `project`. */
function firstSkinOf(project: Pick<StudioProject, 'timeline'>): string {
  return primaryPlayfieldLook(project.timeline).skinId;
}

/** An Auto project: the cursor part of a layout preset is its own cursor (a replay's ignores it). */
function project(): StudioProject {
  return { ...loadProject('replay:1', SCENES, projectMemory()), auto: DEFAULT_PREFS.auto };
}

/** The project and the settings after applying every part of `layoutPreset`. */
function applied(layoutPreset: LayoutPreset, base = project(), prefs: Prefs = DEFAULT_PREFS) {
  const skin = skinFromParts(layoutPreset.parts, SKINS);
  const given = {
    ...base,
    ...projectFromParts(
      layoutPreset.parts,
      base,
      prefs,
      newState(base).editContext(),
      () => {},
      () => {},
      SKINS,
    ),
  };
  // The skin goes into every playfield and game sound clip, after the tracks.
  const next = skin === null ? given : { ...given, ...withSkinGiven(given, skin.skin) };
  return {
    project: next,
    prefs: prefsFromParts(layoutPreset.parts, prefs),
    missingSkins: skin?.missingSkins ?? [],
  };
}

describe('the skin part read through the library', () => {
  const parts = sampleLayoutPreset().parts;

  it('gives the skin of the library by name', async () => {
    const given = await skinFromPartsOf(parts, async () => SKINS);
    expect(given).toEqual(skinFromParts(parts, SKINS));
    expect(given).not.toBeNull();
  });

  it('gives nothing, and does not ask the library, for a layout preset without a skin part', async () => {
    let asked = false;
    const { skin: _skin, ...withoutSkin } = parts;
    const given = await skinFromPartsOf(withoutSkin, async () => {
      asked = true;
      return SKINS;
    });
    expect(given).toBeNull();
    expect(asked).toBe(false);
  });

  it('gives nothing when the skins cannot be listed, so that the settings’ skin stays', async () => {
    const given = await skinFromPartsOf(parts, async () => {
      throw new Error('library unavailable');
    });
    expect(given).toBeNull();
  });
});

/**
 * The theme a thumbnail has when `theme` is pasted into it: the theme, with what the thumbnail's
 * style drew with written in (`thumbnailWithSetValues`), so that it is drawn as before.
 */
const asThumbnail = (thumbnail: StudioProject['thumbnail'], theme: ComponentTheme) =>
  thumbnailWithSetValues({ ...thumbnail, theme }).theme;

describe('the theme a layout preset of the earlier format leaves behind', () => {
  const PINK = classicThemeWithAccent('#ff5fa2');
  const LEGACY_ACCENT = { ...CLASSIC_THEME, accent: '#00ff88' };

  it('stays with a part that carries a theme, and goes with the others', () => {
    const file = { ...sampleLayoutPreset(), parts: { ...sampleLayoutPreset().parts, theme: PINK } };
    for (const part of ['tracks', 'scenes', 'thumb'] as const) {
      expect(layoutPresetWithParts(file, ['skin', part]).parts, part).toEqual({
        skin: file.parts.skin,
        [part]: file.parts[part],
        theme: PINK,
      });
    }
    // Chosen only for the skin, the cursor, the timeline…: no theme to paste.
    for (const part of ['skin', 'cursor', 'timeline', 'export', 'youtube'] as const) {
      expect(layoutPresetWithParts(file, [part]).parts, part).not.toHaveProperty('theme');
    }
    // Nothing chosen from a file that has other parts leaves nothing (the theme is no part).
    expect(layoutPresetWithParts(file, []).parts).toEqual({});
    // A file that has no such theme gets none.
    expect(layoutPresetWithParts(sampleLayoutPreset(), ['tracks']).parts).not.toHaveProperty(
      'theme',
    );
    // A file that holds nothing but the theme keeps it, with no part chosen; as a copy.
    const only = { ...sampleLayoutPreset(), parts: { theme: PINK } };
    expect(layoutPresetWithParts(only, []).parts).toEqual({ theme: PINK });
    expect(layoutPresetWithParts(only, []).parts.theme).not.toBe(only.parts.theme);
  });

  it('is not pasted when the parts applied carry no theme, whole file or some of it', () => {
    const base = project();
    const file = {
      ...sampleLayoutPreset(),
      parts: { ...sampleLayoutPreset().parts, theme: LEGACY_ACCENT },
    };
    // The skin part writes the playfield clips' look, so only what a theme reaches is compared.
    const themes = (p: StudioProject) =>
      JSON.stringify([elementClipsOf(p.timeline), cardClipsOf(p.timeline), p.scenes, p.thumbnail]);
    const before = themes(base);
    // A whole file whose only parts are the skin, the cursor and the video settings.
    const bare = {
      ...file,
      parts: {
        skin: file.parts.skin!,
        cursor: file.parts.cursor!,
        export: file.parts.export!,
        theme: LEGACY_ACCENT,
      },
    };
    expect(themes(applied(bare, base).project)).toBe(before);
    // Some parts of the file that carry none, as the dialogs hand them over.
    for (const part of ['skin', 'cursor', 'export', 'youtube'] as const) {
      const chosen = layoutPresetWithParts(file, [part]);
      expect(themes(applied(chosen, base).project), part).toBe(before);
    }
  });

  it('is pasted into every clip, card and the thumbnail when it is all the file has', () => {
    const base = project();
    const { project: next } = applied(
      { ...sampleLayoutPreset(), parts: { theme: LEGACY_ACCENT } },
      base,
    );
    const clips = [...elementClipsOf(next.timeline), ...cardClipsOf(next.timeline)];
    expect(clips.length).toBeGreaterThan(0);
    for (const clip of clips) expect(clip.theme).toEqual(LEGACY_ACCENT);
    for (const theme of scenesThemes(next.scenes)) expect(theme).toEqual(LEGACY_ACCENT);
    expect(next.thumbnail.theme).toEqual(asThumbnail(next.thumbnail, LEGACY_ACCENT));
  });

  it('is pasted where the parts chosen do not reach, and the saved clips keep their own themes', () => {
    const file = sampleLayoutPreset();
    const chosen = layoutPresetWithParts(
      { ...file, parts: { ...file.parts, theme: LEGACY_ACCENT } },
      ['tracks'],
    );
    const { project: next } = applied(chosen, project());
    // The clips the tracks brought have the themes saved with them.
    const saved = savedElementClips(file.parts.tracks!).map((clip) => clip.theme);
    expect(elementClipsOf(next.timeline).map((clip) => clip.theme)).toEqual(
      expect.arrayContaining(saved.slice(0, 1)),
    );
    // The cards and the thumbnail take the theme of the file.
    for (const card of cardClipsOf(next.timeline)) expect(card.theme).toEqual(LEGACY_ACCENT);
    for (const theme of scenesThemes(next.scenes)) expect(theme).toEqual(LEGACY_ACCENT);
    expect(next.thumbnail.theme).toEqual(asThumbnail(next.thumbnail, LEGACY_ACCENT));
  });

  it('is pasted into what the scenes or the thumbnail chosen do not reach, as well', () => {
    const file = sampleLayoutPreset();
    const withTheme = { ...file, parts: { ...file.parts, theme: LEGACY_ACCENT } };
    const base = project();
    const cardsChosen = applied(layoutPresetWithParts(withTheme, ['scenes']), base).project;
    // The elements and the thumbnail take it; the cards keep the look saved with them.
    for (const clip of elementClipsOf(cardsChosen.timeline)) {
      expect(clip.theme).toEqual(LEGACY_ACCENT);
    }
    expect(cardsChosen.thumbnail.theme).toEqual(asThumbnail(cardsChosen.thumbnail, LEGACY_ACCENT));
    expect(cardsChosen.scenes.results[0]!.theme).toEqual(file.parts.scenes!.results[0]!.theme);
    const thumbChosen = applied(layoutPresetWithParts(withTheme, ['thumb']), base).project;
    expect(thumbChosen.thumbnail.theme).toEqual(file.parts.thumb!.theme);
    for (const clip of elementClipsOf(thumbChosen.timeline)) {
      expect(clip.theme).toEqual(LEGACY_ACCENT);
    }
    for (const theme of scenesThemes(thumbChosen.scenes)) expect(theme).toEqual(LEGACY_ACCENT);
  });
});

describe('a layout preset applied, and the look saved again', () => {
  it('gives back every part as it was', () => {
    const layoutPreset = sampleLayoutPreset();
    const { project: next, prefs, missingSkins } = applied(layoutPreset);
    expect(missingSkins).toEqual([]);
    expect(firstSkinOf(next)).toBe('imported:some');
    const now = currentParts({
      project: next,
      prefs,
      skinName: 'Some Skin',
      skinNameOf: (id) => (id === 'imported:some' ? 'Some Skin' : null),
      rules: { base: layoutPreset.parts.timeline!, failed: false },
    });
    // The cards of a project that exists stay as the user has them: both on, five seconds each.
    const cards = LONG_INTRO_RULES.intro;
    for (const part of LAYOUT_PRESET_PARTS) {
      const expected =
        part === 'thumb'
          ? // The sample thumbnail holds values typed for one play, which a preset does not keep.
            { ...layoutPreset.parts.thumb!, fields: {} }
          : part === 'timeline'
            ? { ...layoutPreset.parts.timeline!, intro: cards }
            : part === 'tracks'
              ? // A preset saved before the skin elements had a skin of their own: saved again, they
                // name the skin part's skin and its switch.
                withSkinNamed(layoutPreset.parts.tracks!, layoutPreset.parts.skin!)
              : layoutPreset.parts[part];
      expect(now[part], part).toEqual(expected);
    }
    expect(
      layoutPresetChanges(layoutPreset.parts, now, {
        ...tracksContext(next),
        skinFallback: {
          skinName: layoutPreset.parts.skin!.name,
          ignoreBeatmapSkin: layoutPreset.parts.skin!.gameplay.ignoreBeatmapSkin,
        },
      }).map(({ label, from, to }) => `${label}: ${from} → ${to}`),
    ).toEqual(['Player card: 2 s → 5 s', 'Beatmap card: off → 5 s']);
  });

  describe('the values typed for the thumbnail', () => {
    // A preset saved by an earlier version holds the Data tab's typed values (the fixture's).
    const place = { rank: { kind: 'manual', value: '3' } } as const;

    it('are not saved with the preset', () => {
      const base = { ...project(), thumbnail: { ...project().thumbnail, fields: { ...place } } };
      const parts = currentParts({ project: base, prefs: DEFAULT_PREFS, skinName: 'Clean' });
      expect(parts.thumb!.fields).toEqual({});
      // The project itself is not changed by saving.
      expect(base.thumbnail.fields).toEqual(place);
    });

    it('of an earlier preset are ignored when it is applied, and the project keeps its own', () => {
      const preset = sampleLayoutPreset();
      expect(preset.parts.thumb!.fields).toEqual({ rank: { kind: 'manual', value: '1' } });
      const base = { ...project(), thumbnail: { ...project().thumbnail, fields: { ...place } } };
      const { project: next } = applied(preset, base);
      // The preset's design came, its typed values did not, and the project's own stayed.
      expect(next.thumbnail!.layers).toEqual(preset.parts.thumb!.layers);
      expect(next.thumbnail!.fields).toEqual(place);
      // A project without any values gets none from the preset either.
      const bare = applied(preset, project()).project;
      expect(bare.thumbnail!.fields).toEqual({});
    });

    it('of an earlier preset are not given to a new project', () => {
      const look = lookFromParts(sampleLayoutPreset().parts);
      expect(look.thumbnail!.fields).toEqual({});
      expect(look.thumbnail!.layers.length).toBeGreaterThan(0);
    });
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
    const { project: next, prefs, missingSkins } = applied(layoutPreset);
    expect(missingSkins).toEqual(['Not Here']);
    expect(firstSkinOf(next)).toBe(DEFAULT_PREFS.skinId);
    expect(currentParts({ project: next, prefs, skinName: 'Clean' }).skin!.gameplay).toEqual(
      layoutPreset.parts.skin!.gameplay,
    );
    expect(prefs.skinId).toBe(DEFAULT_PREFS.skinId);
    expect(prefs.playback).toEqual(DEFAULT_PREFS.playback);
    expect(prefs.showHit300).toBe(DEFAULT_PREFS.showHit300);
    // The volumes the user listens at are not the layout preset's: applying one leaves them.
    expect(prefs.volume).toEqual(DEFAULT_PREFS.volume);
    expect(prefs.export.output.folder).toBe(DEFAULT_PREFS.export.output.folder);
    expect(prefs.auto.mods).toBe(DEFAULT_PREFS.auto.mods);
  });

  it('keeps the built-in classic theme following a changed accent', () => {
    const base = project();
    const prefs = { ...DEFAULT_PREFS, export: { ...DEFAULT_PREFS.export, accent: '#ff5fa2' } };
    for (const name of ['Stable+', 'No HUD']) {
      const builtin = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.name === name)!;
      const change = projectFromParts(builtin.parts, base, prefs, newState(base).editContext());
      const themes = [...elementClipsOf(change.timeline!), ...cardClipsOf(change.timeline!)].map(
        (clip) => clip.theme,
      );
      expect(themes.length, name).toBeGreaterThan(0);
      for (const theme of [...themes, ...scenesThemes(change.scenes!)]) {
        expect(theme, name).toEqual(classicThemeWithAccent('#ff5fa2'));
      }
    }
  });

  it('shows no change right after applying a classic-theme preset at another accent', () => {
    const base = project();
    const prefs = { ...DEFAULT_PREFS, export: { ...DEFAULT_PREFS.export, accent: '#ff5fa2' } };
    const builtin = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.name === 'Stable+')!;
    const context = newState(base).editContext();
    const next = { ...base, ...projectFromParts(builtin.parts, base, prefs, context) };
    const now = currentParts({ project: next, prefs, skinName: null });
    const themeChanges = (saved: LayoutPresetParts, current: typeof now) =>
      layoutPresetChanges(partsAsApplied(saved, prefs), current, tracksContext(next)).filter(
        (change) => change.label.endsWith('theme') || change.part === 'tracks',
      );
    expect(themeChanges(builtin.parts, now)).toEqual([]);
    // An accent chosen in the project afterwards is a change.
    const chosen = structuredClone(next);
    chosen.timeline = withClipTheme(chosen.timeline, classicThemeWithAccent('#00ff00'), [
      'element',
      'scene',
    ]);
    chosen.scenes = Object.fromEntries(
      SCENE_KINDS.map((kind) => [
        kind,
        chosen.scenes[kind].map((look) => ({ ...look, theme: classicThemeWithAccent('#00ff00') })),
      ]),
    ) as StudioProject['scenes'];
    expect(
      themeChanges(builtin.parts, currentParts({ project: chosen, prefs, skinName: null })).length,
    ).toBeGreaterThan(0);
    // Saved from this project and applied again: no change, and the accent is kept.
    const saved = currentParts({ project: next, prefs, skinName: null });
    const again = { ...next, ...projectFromParts(saved, next, prefs, context) };
    expect(themeChanges(saved, currentParts({ project: again, prefs, skinName: null }))).toEqual(
      [],
    );
    expect(saved.scenes!.results[0]!.theme.accent).toBe('#ff5fa2');
    expect(savedElementClips(saved.tracks!)[0]!.theme.accent).toBe('#ff5fa2');
  });

  it('keeps the classic theme following the accent', () => {
    const base = project();
    const classic = currentParts({ project: base, prefs: DEFAULT_PREFS, skinName: null });
    expect(classic.skin).toBeUndefined();
    const change = projectFromParts(classic, base, DEFAULT_PREFS, newState(base).editContext());
    expect(change.scenes).toEqual(base.scenes);
    // Another results style is chosen: on the card (the look of new cards is not what is saved).
    const chosen = structuredClone(base);
    cardClipsOf(chosen.timeline).find((card) => card.scene === 'results')!.styleId =
      'builtin:results.block';
    const showcase = currentParts({ project: chosen, prefs: DEFAULT_PREFS, skinName: null });
    expect(
      projectFromParts(showcase, base, DEFAULT_PREFS, newState(base).editContext()).scenes!
        .results[0]!.styleId,
    ).toBe('builtin:results.block');
  });

  it('gives every card the look of its kind and the background of that style under it', () => {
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
    // A second results card, split off the first: it is a card of its own, in its own style.
    const [results] = cardClipsOf(base.timeline).filter((card) => card.scene === 'results');
    results!.styleId = 'builtin:results.hairline';
    const scenes = applyBuiltinLayoutPreset(block, BUILTIN_STYLES).scenes;
    const next = {
      ...base,
      ...projectFromParts({ scenes }, base, DEFAULT_PREFS, newState(base).editContext()),
    };
    // Every card is in the style of its kind (the card restyled by hand too), the look of new
    // cards follows, and nothing about when the cards are changed.
    for (const card of cardClipsOf(next.timeline)) {
      expect({ styleId: card.styleId, options: card.options, theme: card.theme }).toEqual(
        scenes[card.scene][0],
      );
    }
    expect(next.scenes).toEqual(scenes);
    expect(next.scenes).not.toBe(scenes);
    expect(cardClipsOf(next.timeline).map((card) => [card.id, card.start, card.duration])).toEqual(
      cardClipsOf(base.timeline).map((card) => [card.id, card.start, card.duration]),
    );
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
    // A layout preset without scenes leaves the cards, their backgrounds and the look of new cards alone.
    const kept = projectFromParts({}, base, DEFAULT_PREFS, newState(base).editContext());
    expect(kept).toEqual({});
  });

  it('applied to a new project is the project the look would have made', () => {
    const block = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:block')!;
    const scenes = applyBuiltinLayoutPreset(block, BUILTIN_STYLES).scenes;
    const base = project();
    const applied = projectFromParts({ scenes }, base, DEFAULT_PREFS, newState(base).editContext());
    const built = loadProject('replay:1', scenes, projectMemory());
    // A new project draws its elements in the theme of its cards, which an applied look of the
    // cards alone leaves to the elements the project has: the clips are otherwise the same.
    expect(
      withClipTheme(applied.timeline!, block.parts.scenes.playerCard[0]!.theme, ['element']),
    ).toEqual(built.timeline);
  });

  it('saves the look of the first card of each kind, and the look of new cards for a kind with none', () => {
    const base = project();
    const [first] = cardClipsOf(base.timeline).filter((card) => card.scene === 'playerCard');
    first!.styleId = 'builtin:playerCard.block';
    const track = base.timeline.video.find((entry) => entry.clips.includes(first!))!;
    // A later card of the kind in yet another style does not count.
    track.clips.push({
      ...structuredClone(first!),
      id: 'later',
      start: first!.start + 600_000,
      styleId: 'builtin:playerCard.hairline',
    });
    // No beatmap card on the time line: the look of new cards stands in for it.
    track.clips = track.clips.filter(
      (clip) => clip.kind !== 'scene' || clip.scene !== 'beatmapCard',
    );
    const parts = currentParts({
      project: {
        ...base,
        scenes: {
          ...base.scenes,
          beatmapCard: [
            { styleId: 'builtin:beatmapCard.block', options: {}, theme: CLASSIC_THEME },
          ],
        },
      },
      prefs: DEFAULT_PREFS,
      skinName: null,
    });
    expect(parts.scenes?.playerCard[0]?.styleId).toBe('builtin:playerCard.block');
    expect(parts.scenes?.beatmapCard[0]?.styleId).toBe('builtin:beatmapCard.block');
    expect(parts.scenes?.results[0]?.styleId).toBe('builtin:results.arc');
  });

  it('saves the skin and gameplay look of the first playfield and game sound clips, and the project’s Skip intro', () => {
    const base = project();
    const [first] = playfieldClipsOf(base.timeline);
    first!.look = {
      skinId: 'imported:first',
      cursorSize: 1.3,
      automaticCursorSize: true,
      hideHit300: false,
      ignoreBeatmapColours: true,
      ignoreBeatmapSkin: true,
    };
    // A later playfield with another look does not count.
    const track = base.timeline.video.find((entry) => entry.clips.includes(first!))!;
    track.clips.push({
      ...structuredClone(first!),
      id: 'later-play',
      start: first!.start + 600_000,
      look: { ...first!.look, skinId: 'imported:later', cursorSize: 0.7 },
    });
    for (const sound of base.timeline.audio.flatMap((entry) => entry.clips)) {
      if (sound.kind === 'gameplayAudio') sound.ignoreBeatmapHitsounds = true;
    }
    const saved = currentParts({
      project: { ...base, skipIntro: false },
      prefs: DEFAULT_PREFS,
      skinName: 'First skin',
    });
    expect(saved.skin).toEqual({
      name: 'First skin',
      gameplay: {
        cursorSize: 1.3,
        automaticCursorSize: true,
        hideHit300: false,
        skipIntro: false,
        ignoreBeatmapHitsounds: true,
        ignoreBeatmapColours: true,
        ignoreBeatmapSkin: true,
      },
    });
  });

  it('is not modified right after saving a project with two different looks of one kind', () => {
    const base = project();
    const [results] = cardClipsOf(base.timeline).filter((card) => card.scene === 'results');
    const track = base.timeline.video.find((entry) => entry.clips.includes(results!))!;
    track.clips.push({
      ...structuredClone(results!),
      id: 'again',
      start: results!.start + 600_000,
      styleId: 'builtin:results.hairline',
      options: {},
    });
    const parts = (project: StudioProject) =>
      currentParts({ project, prefs: DEFAULT_PREFS, skinName: null });
    const saved = parts(base);
    // One look for each card of the kind, in the order of the cards.
    expect(saved.scenes!.results.map((look) => look.styleId)).toEqual([
      'builtin:results.arc',
      'builtin:results.hairline',
    ]);
    expect(layoutPresetChanges(saved, parts(base), tracksContext(base))).toEqual([]);
    // Applied again, every card has its own look back, and still nothing is changed.
    const again = {
      ...base,
      ...projectFromParts(saved, base, DEFAULT_PREFS, newState(base).editContext()),
    };
    expect(parts(again).scenes).toEqual(saved.scenes);
    // One of the two restyled is a change.
    results!.styleId = 'builtin:results.block';
    results!.options = {};
    expect(
      layoutPresetChanges(saved, parts(base), tracksContext(base)).map((change) => change.label),
    ).toEqual(['Results 1']);
  });

  it('gives the cards past the last look the last look, and uses only the first looks of a kind with fewer cards', () => {
    const base = project();
    const [results] = cardClipsOf(base.timeline).filter((card) => card.scene === 'results');
    const track = base.timeline.video.find((entry) => entry.clips.includes(results!))!;
    track.clips.push({
      ...structuredClone(results!),
      id: 'again',
      start: results!.start + 600_000,
    });
    const looks = (...ids: string[]) =>
      ids.map((styleId) => ({ styleId, options: {}, theme: CLASSIC_THEME }));
    const apply = (scenes: NonNullable<ReturnType<typeof currentParts>['scenes']>) =>
      projectFromParts({ scenes }, base, DEFAULT_PREFS, newState(base).editContext()).timeline!;
    const styles = (timeline: StudioProject['timeline']) =>
      cardClipsOf(timeline)
        .filter((card) => card.scene === 'results')
        .map((card) => card.styleId);
    const kept = base.scenes;
    expect(styles(apply({ ...kept, results: looks('builtin:results.block') }))).toEqual([
      'builtin:results.block',
      'builtin:results.block',
    ]);
    expect(
      styles(
        apply({
          ...kept,
          results: looks(
            'builtin:results.hairline',
            'builtin:results.arc',
            'builtin:results.block',
          ),
        }),
      ),
    ).toEqual(['builtin:results.hairline', 'builtin:results.arc']);
  });

  it('follows what was saved: the look of new cards, and the layout preset the project is made with', () => {
    const base = project();
    const parts = {
      scenes: {
        ...base.scenes,
        results: [{ styleId: 'builtin:results.block', options: {}, theme: CLASSIC_THEME }],
      },
    };
    expect(followingSaved(base, parts, 'layoutPreset:1')).toEqual({
      layoutPresetId: 'layoutPreset:1',
      scenes: parts.scenes,
    });
    expect(followingSaved(base, parts, null)).toEqual({ scenes: parts.scenes });
    // Nothing to follow.
    expect(followingSaved(base, { scenes: base.scenes }, null)).toBeNull();
    expect(followingSaved(base, {}, null)).toBeNull();
    expect(followingSaved(base, {}, 'layoutPreset:1')).toEqual({
      layoutPresetId: 'layoutPreset:1',
    });
  });

  it('puts the element tracks in their folders when a layout preset with tracks is applied', () => {
    const showcase = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:showcase')!;
    const widgetsOf = (timeline: StudioProject['timeline']): string[] =>
      timeline.video.filter((track) => track.group === 'widgets').map((track) => track.id);
    const base = project();
    const parts = { tracks: applyBuiltinLayoutPreset(showcase, BUILTIN_STYLES).tracks };
    const next = {
      ...base,
      ...projectFromParts(parts, base, DEFAULT_PREFS, newState(base).editContext()),
    };
    expect(widgetsOf(next.timeline).length).toBeGreaterThan(1);
    expect(next.timeline.groups.find((group) => group.id === 'widgets')).toMatchObject({
      name: 'Widgets',
    });
    // The clips carry their own looks: those of the preset's tracks.
    expect(elementClipsOf(next.timeline).length).toBeGreaterThan(0);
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
  it('lists the files its clips still use, so that the layout preset stays valid', () => {
    // A layout preset packing a file named by a style this version lacks: the clip keeps its
    // look as stored (it is drawn in the type's default style), so the file stays listed.
    const layoutPreset = layoutPresetWithAsset();
    const { project: next, prefs } = applied(layoutPreset);
    const now = currentParts({ project: next, prefs, skinName: 'Some Skin' });
    const saved = layoutPresetSavedTo(layoutPreset, now);
    expect(saved.assets.map((asset) => asset.name)).toEqual(['logo.png']);
    expect(checkLayoutPreset(saved)).toBeNull();
    expect(saved.manifest).toEqual(layoutPreset.manifest);
  });

  it('keeps the parts the look cannot give now, and only the parts the layout preset has', () => {
    const layoutPreset = layoutPresetWithParts(sampleLayoutPreset(), ['scenes', 'skin']);
    const now = currentParts({ project: project(), prefs: DEFAULT_PREFS, skinName: null });
    const saved = layoutPresetSavedTo(layoutPreset, now);
    expect(Object.keys(saved.parts)).toEqual(['scenes', 'skin']);
    // The skin's name is not known now: the layout preset keeps its skin part.
    expect(saved.parts.skin).toEqual(layoutPreset.parts.skin);
    expect(saved.parts.scenes).toEqual(now.scenes);
    expect(checkLayoutPreset(saved)).toBeNull();
  });
});

describe('the difference from a layout preset', () => {
  it('lists what the look changed since', () => {
    const layoutPreset = sampleLayoutPreset();
    const { project: next, prefs } = applied(layoutPreset);
    // The first element clip is taken out of the time line.
    const first = elementClipsOf(next.timeline)[0]!;
    const timeline = structuredClone(next.timeline);
    for (const track of timeline.video) {
      track.clips = track.clips.filter((clip) => clip.id !== first.id) as typeof track.clips;
    }
    // The first playfield clip shows the 300s: the saved skin part is its look.
    playfieldClipsOf(timeline)[0]!.look.hideHit300 = false;
    const edited = { ...next, timeline };
    const changes = layoutPresetChanges(
      layoutPreset.parts,
      currentParts({ project: edited, prefs, skinName: 'Some Skin' }),
      tracksContext(edited),
    );
    expect(changes.map((change) => [change.label, change.to])).toEqual([
      // The cards the project had before the layout preset was applied are its own.
      ['Player card', '5 s'],
      ['Beatmap card', '5 s'],
      ['Elements & tracks', '1 track changed'],
      ['Hide 300s', 'off'],
    ]);
  });
});

describe('a layout preset with tracks applied to a project', () => {
  /** The tracks of a project, all ticked, as a layout preset saves them. */
  function savedTracks(base: StudioProject): LayoutPresetTracks {
    return layoutPresetTracksOf(base.timeline, newState(base).editContext().frameMs);
  }

  /** The layout preset of `base`'s tracks, for another play. */
  function layoutPresetOf(_base: StudioProject, tracks: LayoutPresetTracks): LayoutPreset {
    const layoutPreset = sampleLayoutPreset();
    layoutPreset.parts = { tracks };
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
    // The project lacks that track: the layout preset adds it, and cannot place its clip.
    const target = project();
    target.timeline.video = target.timeline.video.filter((entry) => entry.id !== track.id);
    const warnings: string[] = [];
    const next = {
      ...target,
      ...projectFromParts(
        layoutPreset.parts,
        target,
        DEFAULT_PREFS,
        newState(target).editContext(),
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

  it('leaves the cards and the play where they are when the layout preset’s rules have another length', () => {
    const base = project();
    const layoutPreset = layoutPresetOf(base, savedTracks(base));
    const before = starts(base.timeline);
    // A longer player card in the rules: an open project keeps the card it has, so nothing moves.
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
    expect(starts(next.timeline)).toEqual(before);
    expect(next.timeline).toEqual(base.timeline);
  });

  it('fades the tracks it adds with the project’s cards, whatever transitions its rules have', () => {
    const base = project();
    const layoutPreset = layoutPresetOf(base, savedTracks(base));
    layoutPreset.parts.timeline = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    layoutPreset.parts.timeline.transitions.intro.out = { kind: 'crossDissolve', durationMs: 640 };
    // A project without the pp track: applying the layout preset puts it back.
    const target = project();
    target.timeline = structuredClone(target.timeline);
    target.timeline.video = target.timeline.video.filter((track) => track.id !== 'pp');
    const next = projectFromParts(
      layoutPreset.parts,
      target,
      DEFAULT_PREFS,
      newState(target).editContext(),
    );
    const added = next.timeline!.video.find((track) => track.id === 'pp')!;
    expect(added.transitions.map((t) => [t.at.edge, t.kind, t.durationMs])).toEqual([
      ['start', 'crossDissolve', INTRO_OUT_MS],
      ['end', 'crossDissolve', RESULTS_IN_MS],
    ]);
    const kept = next.timeline!.video.find((track) => track.id === 'skin-combo')!;
    expect(kept.transitions.map((t) => t.durationMs)).toEqual([INTRO_OUT_MS, RESULTS_IN_MS]);
  });

  it('fades the tracks it adds with the project’s cards when it has no rules of its own', () => {
    const base = project();
    const layoutPreset = layoutPresetOf(base, savedTracks(base));
    delete layoutPreset.parts.timeline;
    // A project without the pp track: applying the layout preset (tracks only, as the built-in
    // ones are) puts it back, faded with the transitions the project's cards have.
    const target = project();
    target.timeline = structuredClone(target.timeline);
    target.timeline.video = target.timeline.video.filter((track) => track.id !== 'pp');
    const next = projectFromParts(
      layoutPreset.parts,
      target,
      DEFAULT_PREFS,
      newState(target).editContext(),
    );
    const added = next.timeline!.video.find((track) => track.id === 'pp')!;
    expect(added.transitions.map((t) => [t.at.edge, t.kind, t.durationMs])).toEqual([
      ['start', 'crossDissolve', INTRO_OUT_MS],
      ['end', 'crossDissolve', RESULTS_IN_MS],
    ]);
  });

  it('changes nothing, and says why in plain words, when the tracks do not fit', () => {
    const base = project();
    const tracks = savedTracks(base);
    const named = tracks.video.find((entry) => 'clips' in entry)!;
    if ('clips' in named) named.name = 'n'.repeat(100);
    const layoutPreset = layoutPresetOf(base, tracks);
    layoutPreset.parts.timeline = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    layoutPreset.parts.timeline.intro.playerCard.duration = 8000;
    const target = project();
    const apply = () =>
      projectFromParts(layoutPreset.parts, target, DEFAULT_PREFS, newState(target).editContext());
    expect(apply).toThrow(LayoutPresetApplyError);
    expect(apply).toThrow(/^The layout preset could not be applied: /);
  });

  it('keeps the times of clips the user trimmed and cut, and changes their look', () => {
    const base = project();
    const target = project();
    // The pp clip is trimmed at both ends and cut in two.
    const track = target.timeline.video.find((entry) =>
      entry.clips.some((clip) => clip.kind === 'element' && clip.type === 'pp'),
    )!;
    const first = track.clips[0] as ElementClip;
    const second = structuredClone(first);
    second.id = 'pp-cut';
    first.start += 2000;
    first.duration = 10_000;
    second.start = first.start + 15_000;
    second.duration = 6000;
    second.replay = { inPoint: first.replay!.inPoint + 15_000 };
    track.clips.push(second);
    const times = track.clips.map((clip) => [clip.id, clip.start, (clip as ElementClip).duration]);
    const tracks = savedTracks(base);
    const saved = tracks.video.find((entry) => 'id' in entry && entry.id === track.id)!;
    if (!('clips' in saved)) throw new Error('no saved track');
    saved.clips[0]!.transform.opacity = { value: 0.4, keys: [] };
    const told: string[] = [];
    const next = {
      ...target,
      ...projectFromParts(
        layoutPresetOf(base, tracks).parts,
        target,
        DEFAULT_PREFS,
        newState(target).editContext(),
        undefined,
        (message) => told.push(message),
      ),
    };
    const now = next.timeline.video.find((entry) => entry.id === track.id)!;
    expect(now.clips.map((clip) => [clip.id, clip.start, (clip as ElementClip).duration])).toEqual(
      times,
    );
    for (const clip of now.clips as ElementClip[]) expect(clip.transform.opacity.value).toBe(0.4);
    expect(told).toEqual([]);
  });

  it('keeps the tracks of a project when the layout preset has none', () => {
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
      ['Scene cards', expect.stringContaining('Results: Arc')],
      [
        'Intro, outro, failure & mix',
        'Player card 2 s · Beatmap card off · Results 9 s · loudness -14 LUFS',
      ],
      [
        'Elements & tracks',
        expect.stringMatching(/^\d+ tracks · \d+ clips · \d+ groups? · 0 links$/),
      ],
      ['Skin & gameplay look', 'Some Skin · cursor 1.2×'],
      ['Auto cursor', 'natural cursor'],
      ['Video export settings', '1920×1080 · 30 fps · built-in H264 · no blur'],
      ['Thumbnail style', 'Arc · 1 layer shown'],
      ['YouTube title & description', 'Title and description templates'],
    ]);
    const software = structuredClone(layoutPreset);
    software.parts.export!.video.encoder = {
      kind: 'webcodecs',
      codec: 'h264',
      hardware: 'software',
    };
    expect(partSummary(software, 'export')).toBe(
      '1920×1080 · 30 fps · built-in H264 (software) · no blur',
    );
    const withTracks = structuredClone(layoutPreset);
    withTracks.parts.tracks = {
      video: [{ role: 'playfield', id: 'playfield' }],
      audio: [],
      groups: [],
      links: [],
    };
    expect(partSummary(withTracks, 'tracks')).toBe('0 tracks · 0 clips · 0 groups · 0 links');
    expect(partSummary(samplePairPreset(), 'skin')).toBe(
      'Some Skin · cursor 1.2× · Other Skin · cursor 1×',
    );
    // Without normalisation the master volume says how loud the mix is.
    const unnormalised = structuredClone(layoutPreset);
    unnormalised.parts.timeline!.mix.master = { volumeDb: -3, normalize: false, targetLufs: -14 };
    expect(partSummary(unnormalised, 'timeline')).toMatch(/ · master -3 dB, not normalised$/);
    expect(partSummary(layoutPresetWithParts(layoutPreset, ['skin']), 'tracks')).toBe('');
    expect(BUILTIN_LAYOUT_PRESETS.length).toBeGreaterThan(0);
  });
});

describe('what applying tracks tells', () => {
  it('counts the clips that kept keyframes and the tracks added and removed, when there are some', () => {
    expect(appliedNotes({ keptKeyframes: 0, added: 0, removed: 0 })).toEqual([]);
    expect(appliedNotes({ keptKeyframes: 1, added: 0, removed: 0 })).toEqual([
      '1 clip kept its keyframes',
    ]);
    expect(appliedNotes({ keptKeyframes: 2, added: 3, removed: 1 })).toEqual([
      '2 clips kept their keyframes',
      '3 tracks added, 1 removed',
    ]);
    expect(appliedNotes({ keptKeyframes: 0, added: 1, removed: 0 })).toEqual(['1 track added']);
    expect(appliedNotes({ keptKeyframes: 0, added: 0, removed: 4 })).toEqual(['4 tracks removed']);
  });
});
