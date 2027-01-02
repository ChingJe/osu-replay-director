import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { describe, expect, it } from 'vitest';
import { clipEnd } from '../src/edit/clips.ts';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { elementCategory, elementClipsOf } from '../src/edit/element-look.ts';
import { resolveClipLooks } from '../src/edit/resolve-clip-looks.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import type { LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { firstProblem } from '../src/field-checks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinLayoutPresetById } from '../src/layout-presets/builtin-two-plays-presets.ts';
import {
  applyBuiltinLayoutPreset,
  builtinAsLayoutPreset,
} from '../src/layout-presets/builtin-layout-preset.ts';
import { checkLayoutPresetTracks } from '../src/layout-presets/check-layout-preset-tracks.ts';
import { SETS } from '../src/style-packs/builtin/sets/index.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import type { SceneKind } from '../src/scene-kinds.ts';
import { checkOptionValues, defaultOptions } from '../src/styles/option-schema.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { ELEMENT_TYPE_INFO } from '../src/styles/element-types.ts';
import { DIRECTOR_THEME, checkComponentTheme } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import type { SceneLooks } from '../src/style-packs/scene-styles.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { cardClipsOf, cardLooksOf } from '../src/edit/card-look.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { layoutPresetChanges } from '../src/layout-presets/layout-preset-changes.ts';
import { facts } from './edit-fixtures.ts';
import { projectOf } from './project-fixtures.ts';
import { VERTICAL_LOOKS } from './vertical-fixtures.ts';
import { shapeOf } from '../src/edit/frame-shape.ts';

/** The saved element clip of the track `id` of a preset's tracks. */
function clipOfTrack(tracks: Readonly<LayoutPresetTracks>, id: string) {
  const track = tracks.video.find((entry) => 'id' in entry && entry.id === id);
  if (track === undefined || !('clips' in track)) throw new Error(`no track ${id}`);
  return track.clips[0]!;
}

describe('the built-in presets', () => {
  it('are Stable+, Showcase, a preset for each set of styles, No HUD and the vertical ones, with tracks that keep the playfield', () => {
    expect(BUILTIN_LAYOUT_PRESETS.map((preset) => preset.id)).toEqual([
      'builtin:stable-plus',
      'builtin:showcase',
      ...SETS.map((tokens) => `builtin:${tokens.id}`),
      'builtin:no-hud',
      ...VERTICAL_LOOKS.map((look) => `builtin:${look}-vertical`),
    ]);
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      const { tracks, scenes } = preset.parts;
      expect(
        firstProblem(() =>
          checkLayoutPresetTracks(tracks, 'tracks', { looks: 'stored', assets: [] }),
        ),
      ).toBeNull();
      for (const theme of themesOf(preset.parts)) {
        expect(firstProblem(() => checkComponentTheme(theme, 'theme'))).toBeNull();
      }
      // One look: every clip, card and the thumbnail of a preset have the same theme.
      expect(new Set(themesOf(preset.parts).map((theme) => JSON.stringify(theme))).size).toBe(1);
      expect(Object.keys(scenes).sort()).toEqual([...SCENE_KINDS].sort());
      expect(tracks.video.some((entry) => 'role' in entry && entry.role === 'playfield')).toBe(
        true,
      );
      // Track ids are kebab-case, and the countdown is in every preset.
      const ids = tracks.video.flatMap((entry) => ('clips' in entry ? [entry.id] : []));
      for (const id of ids) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(ids).toContain('countdown');
    }
  });

  it('apply as resolved looks an export job accepts', () => {
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      const applied = applyBuiltinLayoutPreset(preset, BUILTIN_STYLES);
      expect(
        firstProblem(() =>
          checkLayoutPresetTracks(applied.tracks, 'tracks', { looks: 'stored', assets: [] }),
        ),
      ).toBeNull();
      expect(applied.tracks).toEqual(preset.parts.tracks);
      for (const kind of SCENE_KINDS) {
        const style = BUILTIN_STYLES.get(applied.scenes[kind][0]!.styleId);
        expect(style?.type, `${preset.id} ${kind}`).toBe(kind);
        expect(
          firstProblem(() =>
            checkOptionValues(style!.options, applied.scenes[kind][0]!.options, `scenes.${kind}`),
          ),
        ).toBeNull();
      }
    }
  });

  it('draw every element and scene in the style they name', () => {
    const preset = (id: string) => BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === id)!;
    const [stablePlus, showcase, noHud] = ['stable-plus', 'showcase', 'no-hud'].map((id) =>
      preset(`builtin:${id}`),
    );
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      // On a time line the clips resolve with nothing to say: every style is one this version has.
      const timeline = projectOf(preset.parts.tracks);
      const resolved = resolveClipLooks(timeline, BUILTIN_STYLES);
      expect(resolved.warnings, preset.id).toEqual([]);
      expect(
        elementClipsOf(resolved.timeline).map((clip) => clip.styleId),
        preset.id,
      ).toEqual(savedElementClips(preset.parts.tracks).map((clip) => clip.styleId));
    }
    const plus = applyBuiltinLayoutPreset(stablePlus!, BUILTIN_STYLES);
    expect(clipOfTrack(plus.tracks, 'pp')).toMatchObject({
      styleId: 'builtin:pp.plain',
      options: { size: 36, decimals: 0, plate: true },
      transform: { rect: { x: 1736, y: 136 } },
    });
    expect(plus.warnings.scenes).toEqual([]);
    expect(themesOf(plus).map((theme) => theme.baseId)).toEqual(
      themesOf(plus).map(() => 'classic'),
    );

    const show = applyBuiltinLayoutPreset(showcase!, BUILTIN_STYLES);
    expect(clipOfTrack(show.tracks, 'map-info')).toMatchObject({
      type: 'mapInfo',
      styleId: 'builtin:mapInfo.broadcast',
      options: { corners: true, player: true },
    });
    expect(clipOfTrack(show.tracks, 'leaderboard').styleId).toBe('builtin:leaderboard.avatar');
    expect(show.warnings.scenes).toEqual([]);
    expect(show.scenes.results[0]!.styleId).toBe('builtin:results.arc');
    expect(show.scenes.playerCard[0]!.styleId).toBe('builtin:playerCard.arc');
    for (const theme of themesOf(show)) expect(theme).toEqual(DIRECTOR_THEME);

    // A set: the information elements (not the mods, which a user adds), each in the pack of its type, with the cards of its look.
    for (const tokens of SETS) {
      const shown = applyBuiltinLayoutPreset(preset(`builtin:${tokens.id}`), BUILTIN_STYLES);
      expect(
        savedElementClips(shown.tracks)
          .filter((clip) => !['playfield', 'skip', 'countdown'].includes(clip.type))
          .map((clip) => clip.styleId),
        tokens.id,
      ).toEqual(
        [
          'health',
          'playerInfo',
          'stars',
          'bpm',
          'score',
          'accuracy',
          'strainGraph',
          'leaderboard',
          'keys',
          'combo',
          'hitError',
          'pp',
        ].map((type) => `builtin:${type}.${tokens.id}`),
      );
      expect(shown.warnings.scenes, tokens.id).toEqual([]);
      // The set's cards are the cards of its own look, with their options at the defaults.
      for (const kind of ['playerCard', 'beatmapCard', 'results'] as const) {
        expect(shown.scenes[kind][0]!.styleId, `${tokens.id} ${kind}`).toBe(
          `builtin:${kind}.${tokens.id}`,
        );
      }
      for (const theme of themesOf(shown)) expect(theme, tokens.id).toEqual(tokens.theme);
      // And the thumbnail of its own look, with the style's options at their defaults but the
      // mods row, which is 72 high (a thumbnail that stores none has 52).
      const style = BUILTIN_STYLES.get(`builtin:thumbnail.${tokens.id}`)!;
      expect(shown.thumb, tokens.id).toEqual({
        styleId: `builtin:thumbnail.${tokens.id}`,
        options: { ...defaultOptions(style.options), modsSize: 72 },
        styleHidden: false,
        layers: [],
        fields: {},
        theme: tokens.theme,
      });
    }
    // The other presets have no thumbnail of their own: a project keeps the default one.
    for (const id of ['builtin:stable-plus', 'builtin:showcase', 'builtin:no-hud']) {
      expect(applyBuiltinLayoutPreset(preset(id), BUILTIN_STYLES).thumb, id).toBeNull();
    }

    // No HUD: the playfield (with the cursor) and the beatmap's countdown, nothing else.
    const bare = applyBuiltinLayoutPreset(noHud!, BUILTIN_STYLES);
    expect(savedElementClips(bare.tracks).map((clip) => clip.type)).toEqual(['countdown']);
    expect(bare.warnings.scenes).toEqual([]);
    for (const theme of themesOf(bare)) expect(theme.baseId).toBe('classic');
  });

  it('make a project whose cards show no change from the preset, and one restyled card shows one', () => {
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      const looks = preset.parts.scenes!;
      const made = buildEditTimeline({
        cards: {
          playerCard: looks.playerCard[0]!,
          beatmapCard: looks.beatmapCard[0]!,
          results: looks.results[0]!,
        },
        rules: DEFAULT_TIMELINE_RULES,
        tracks: DEFAULT_PRESET_TRACKS,
        facts: facts({}),
      });
      const now = { scenes: cardLooksOf(made, looks) };
      const context = { structure: timelineStructure(made), frameMs: 20, shape: shapeOf(made) };
      expect(layoutPresetChanges({ scenes: looks }, now, context), preset.id).toEqual([]);
      const [card] = cardClipsOf(made).filter((entry) => entry.scene === 'results');
      card!.styleId =
        card!.styleId === 'builtin:results.arc' ? 'builtin:results.block' : 'builtin:results.arc';
      card!.options = {};
      const restyled = { scenes: cardLooksOf(made, looks) };
      expect(
        layoutPresetChanges({ scenes: looks }, restyled, context).map((change) => change.label),
        preset.id,
      ).toContain('Results');
    }
  });

  it('draw nothing over their own scenes: every clip runs from the start of the play to its end', () => {
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      for (const clip of savedElementClips(preset.parts.tracks)) {
        expect([preset.id, clip.id, clip.timing]).toEqual([
          preset.id,
          clip.id,
          {
            start: { to: 'gameplayStart', offset: 0 },
            end: { to: 'playEnd', offset: 0 },
          },
        ]);
      }
    }
  });

  it('are frozen all the way down', () => {
    const preset = BUILTIN_LAYOUT_PRESETS[0]!;
    const clips = savedElementClips(preset.parts.tracks);
    expect(Object.isFrozen(clips[1]!.options)).toBe(true);
    expect(Object.isFrozen(preset.parts.scenes.results)).toBe(true);
    expect(() => {
      (clips[0] as { disabled: boolean }).disabled = true;
    }).toThrow(TypeError);
  });

  it('share nothing with what applying them gives', () => {
    const preset = BUILTIN_LAYOUT_PRESETS[0]!;
    const applied = applyBuiltinLayoutPreset(preset, BUILTIN_STYLES);
    savedElementClips(applied.tracks)[0]!.disabled = true;
    savedElementClips(applied.tracks)[0]!.theme.accent = '#000000';
    applied.scenes.results[0]!.theme.accent = '#000000';
    expect(savedElementClips(preset.parts.tracks)[0]!.disabled).toBe(false);
    expect(savedElementClips(preset.parts.tracks)[0]!.theme.accent).toBe('#7cc4ff');
    expect(preset.parts.scenes.results[0]!.theme.accent).toBe('#7cc4ff');
  });
});

/** Every theme a preset (or what applying it gives) has: each element clip, each card look, the thumbnail. */
function themesOf(parts: {
  tracks: LayoutPresetTracks;
  scenes: SceneLooks | Record<SceneKind, readonly { theme: ComponentTheme }[]>;
  thumb?: { theme: ComponentTheme } | null;
}): ComponentTheme[] {
  return [
    ...savedElementClips(parts.tracks).map((clip) => clip.theme),
    ...SCENE_KINDS.flatMap((kind) => parts.scenes[kind].map((look) => look.theme)),
    ...(parts.thumb ? [parts.thumb.theme] : []),
  ];
}

/** The video's tracks of a time line other than the structure's three, in order. */
function elementTracks(timeline: EditTimeline) {
  return timeline.video.filter((track) => !['background', 'playfield', 'cards'].includes(track.id));
}

/** Every preset's tracks, and the default look's. */
const LOOKS: [string, Readonly<LayoutPresetTracks>][] = [
  ...BUILTIN_LAYOUT_PRESETS.map((preset): [string, Readonly<LayoutPresetTracks>] => [
    preset.id,
    preset.parts.tracks,
  ]),
  ['the default look', DEFAULT_PRESET_TRACKS],
];

describe('a new time line from the built-in tracks', () => {
  const plays = {
    'a play with its cards': facts({}),
    'a play that failed': facts({ end: 31_000, failTime: 31_000 }),
  };

  for (const [look, tracks] of LOOKS) {
    for (const [play, playFacts] of Object.entries(plays)) {
      it(`${look} has its tracks in order, named after their types, in folders (${play})`, () => {
        const timeline = projectOf(tracks, { facts: playFacts });
        const saved = savedElementClips(tracks);
        const savedTracks = tracks.video.flatMap((entry) => ('clips' in entry ? [entry] : []));
        // The order: the background, the playfield, the elements over it, the cards.
        const ids = timeline.video.map((track) => track.id);
        expect(ids.slice(0, 2)).toEqual(['background', 'playfield']);
        expect(ids.at(-1)).toBe('cards');
        expect(elementTracks(timeline).map((track) => track.id)).toEqual(
          savedTracks.map((track) => track.id),
        );
        // Named after the type, not after the id.
        for (const track of elementTracks(timeline)) {
          expect(track.name).toBe(ELEMENT_TYPE_INFO[(track.clips[0] as ElementClip).type].name);
        }
        // A folder for a category of two tracks or more, collapsed; none for fewer.
        const counts = new Map<string, number>();
        for (const clip of saved) {
          const category = elementCategory(clip);
          counts.set(category, (counts.get(category) ?? 0) + 1);
        }
        const folders = (['skinHud', 'widgets', 'overlays'] as const).filter(
          (category) => (counts.get(category) ?? 0) >= 2,
        );
        expect(folders).not.toContain('overlays');
        const expectedFolders = folders.map((category) =>
          category === 'skinHud' ? 'skin-hud' : category,
        );
        expect(timeline.groups.map((group) => group.id)).toEqual(expectedFolders);
        for (const group of timeline.groups) expect(group.collapsed).toBe(true);
        for (const track of elementTracks(timeline)) {
          const category = elementCategory(track.clips[0] as ElementClip);
          const folder = category === 'skinHud' ? 'skin-hud' : category;
          expect(track.group, track.id).toBe(expectedFolders.includes(folder) ? folder : null);
        }
      });

      it(`${look} spans its element clips from the start of the play to its end (${play})`, () => {
        const timeline = projectOf(tracks, { facts: playFacts });
        const playClips = timeline.video
          .find((track) => track.id === 'playfield')!
          .clips.filter((clip) => clip.kind === 'playfield');
        const start = playClips[0]!.start;
        const end = clipEnd(playClips.at(-1)!, timeline.clockRate);
        const clips = elementClipsOf(timeline);
        expect(clips.length).toBe(savedElementClips(tracks).length);
        for (const clip of clips) {
          expect([clip.id, clip.start, clip.start + clip.duration]).toEqual([clip.id, start, end]);
        }
        if (playFacts.play.failTime !== null) {
          // Where the replay ends, before the failure effect.
          const fail = timeline.video
            .flatMap((track) => track.clips)
            .find((c) => c.kind === 'fail')!;
          expect(end).toBeCloseTo(fail.start, 6);
        }
      });
    }
  }

  it('puts the user’s own kinds over the cards, in an open folder when there are two or more', () => {
    const timeline = projectOf();
    const ids = timeline.video.map((track) => track.id);
    expect(ids.slice(ids.indexOf('cards') + 1)).toEqual(['video', 'text', 'note']);
    expect(timeline.groups.find((group) => group.id === 'overlays')).toMatchObject({
      name: 'Overlays',
      collapsed: false,
    });
  });
});

describe('builtinAsLayoutPreset', () => {
  it('wraps every built-in preset with copies of its parts, as a deep clone would give', () => {
    for (const builtin of BUILTIN_LAYOUT_PRESETS) {
      const wrapped = builtinAsLayoutPreset(builtin);
      expect(wrapped.manifest).toMatchObject({
        name: builtin.name,
        description: builtin.description,
        baseLayoutPreset: builtin.id,
        appVersion: 'builtin',
      });
      expect(wrapped.assets).toEqual([]);
      expect(wrapped.stylePacks).toEqual([]);
      const { tracks, scenes, thumb } = builtin.parts;
      expect(wrapped.parts).toStrictEqual(
        structuredClone({ tracks, scenes, ...(thumb === undefined ? {} : { thumb }) }),
      );
      expect(wrapped.parts.tracks).not.toBe(builtin.parts.tracks);
    }
  });
});

describe('builtinLayoutPresetById', () => {
  it('finds a preset by its id, and nothing for an unknown or missing one', () => {
    for (const builtin of BUILTIN_LAYOUT_PRESETS) {
      expect(builtinLayoutPresetById(builtin.id)).toBe(builtin);
    }
    expect(builtinLayoutPresetById('builtin:nope')).toBeUndefined();
    expect(builtinLayoutPresetById(null)).toBeUndefined();
    expect(builtinLayoutPresetById(undefined)).toBeUndefined();
  });
});
