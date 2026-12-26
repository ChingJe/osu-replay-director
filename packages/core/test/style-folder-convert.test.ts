import { describe, expect, it } from 'vitest';
import { notSaying } from '../../../test-support/scene-behind.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { sameData } from '../src/same-data.ts';
import {
  lookFolderToPreset,
  presetToLookFolder,
  trackIdOf,
} from '../src/style-folders/layout-convert.ts';
import type { FolderStyle } from '../src/style-folders/layout-convert.ts';
import { readLayoutFile } from '../src/style-folders/layout-file.ts';
import type { LayoutFile } from '../src/style-folders/layout-file.ts';
import { unheldSentence } from '../src/style-folders/unheld-names.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { sceneStyleTiming } from '../src/style-packs/scene-style-timing.ts';
import { STRUCTURE_IDS } from '../src/edit/structure-tracks.ts';
import { checkLayoutPreset } from '../src/layout-presets/check-layout-preset.ts';
import { checkFolderLayout, layoutWarnings } from '../src/style-folders/layout-check.ts';
import { LAYOUT_SCHEMA_TEXT } from '../src/style-folders/schemas.ts';
import type { LookElementType } from '../src/style-folders/names.ts';

const MADE = { appVersion: 'test', createdAt: '2026-01-01T00:00:00.000Z' };

describe('a layout preset as a look folder and back', () => {
  for (const builtin of BUILTIN_LAYOUT_PRESETS) {
    it(`${builtin.name} comes back as it was, with nothing left out`, () => {
      const preset = builtinAsLayoutPreset(builtin);
      const { layout, unheld } = presetToLookFolder(preset);
      expect(unheld).toEqual([]);
      // The file is what a person edits: it goes through JSON and the strict reader.
      const read = readLayoutFile(JSON.parse(JSON.stringify(layout)));
      expect(read.problems).toEqual([]);
      expect(checkFolderLayout(layout, new Map(), new Set())).toEqual([]);
      const again = lookFolderToPreset({ layout: read.layout!, styles: new Map() }, MADE);
      expect(sameData(again.parts.tracks, preset.parts.tracks)).toBe(true);
      expect(sameData(again.parts.scenes, notSaying(preset.parts.scenes!))).toBe(true);
      expect(sameData(again.parts.thumb, preset.parts.thumb)).toBe(true);
      expect(again.stylePacks).toEqual([]);
    });
  }

  it('says that it cannot hold what a card does to the play, where that is not as its style has it', () => {
    const vertical = BUILTIN_LAYOUT_PRESETS.find(({ shape }) => shape === 'vertical')!;
    const unheld = (behind: { dim: number; blur: number }) => {
      const preset = builtinAsLayoutPreset(vertical);
      preset.parts.scenes!.results[0]!.behind = behind;
      return presetToLookFolder(preset).unheld;
    };
    expect(unheld({ dim: 0, blur: 0 })).toEqual([]);
    expect(unheld({ dim: 0, blur: 10 })).toEqual([]);
    expect(unheld({ dim: 0.7, blur: 28 })).toEqual(['details of the look of Results']);
    expect(unheld({ dim: 0.1, blur: 3 })).toEqual(['details of the look of Results']);
  });

  it('says it of a horizontal look by what its style does there', () => {
    const horizontal = BUILTIN_LAYOUT_PRESETS.find(({ shape }) => shape !== 'vertical')!;
    const unheld = (behind: { dim: number; blur: number }) => {
      const preset = builtinAsLayoutPreset(horizontal);
      preset.parts.scenes!.results[0]!.behind = behind;
      return presetToLookFolder(preset).unheld;
    };
    const { styleId } = horizontal.parts.scenes.results[0]!;
    const { dim, blur } = sceneStyleTiming(styleId, [])!.background;
    expect(unheld({ dim, blur })).toEqual([]);
    expect(unheld({ dim: 0, blur: 10 })).toEqual(['details of the look of Results']);
  });

  it('says it of an installed style by what that style does', () => {
    const own = BUILTIN_PACKS.find(
      ({ manifest }) => manifest.id === 'builtin:results.arc-vertical',
    )!;
    const id = 'acme:results.fancy';
    const { scene } = own.manifest;
    const background = { dim: 0.35, blur: 6, colour: '#102030' };
    const held = new Map<string, FolderStyle>([
      [
        id,
        {
          // A draft goes by another id than the layout preset names it with.
          manifest: { ...own.manifest, id: 'mine:results.fancy', scene: { ...scene!, background } },
          needs: own.needs,
          sha256: 'a'.repeat(64),
        },
      ],
    ]);
    const vertical = BUILTIN_LAYOUT_PRESETS.find(({ shape }) => shape === 'vertical')!;
    const unheld = (behind: { dim: number; blur: number }) => {
      const preset = builtinAsLayoutPreset(vertical);
      Object.assign(preset.parts.scenes!.results[0]!, { styleId: id, behind });
      return presetToLookFolder(preset, held).unheld;
    };
    expect(unheld({ dim: 0.35, blur: 6 })).toEqual([]);
    expect(unheld({ dim: 0, blur: 10 })).toEqual(['details of the look of Results']);
  });

  it('says what the folder cannot hold instead of dropping it', () => {
    const preset = builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[2]!);
    const [first] = preset.parts.tracks!.video.filter((track) => 'clips' in track);
    if (first === undefined || !('clips' in first)) throw new Error('no element track');
    first.clips[0]!.timing = {
      start: { to: 'gameplayStart', offset: 5000 },
      end: { duration: 3000 },
    };
    preset.parts.export = {
      video: {} as never,
      fileNameTemplate: '{player}',
    };
    preset.parts.scenes!.results.push({ ...preset.parts.scenes!.results[0]! });
    const { unheld } = presetToLookFolder(preset);
    // By the names the studio uses, grouped; never an id, never a quoted part.
    expect(unheld).toEqual([
      expect.stringMatching(/^timing and keyframes of /),
      'export settings',
      'the looks of Results after the first',
    ]);
    expect(unheld.join('\n')).not.toMatch(/"|combo|results has/);
    expect(unheldSentence(unheld)).toMatch(
      /^Not kept in the folder: timing and keyframes of .*; export settings; the looks of Results after the first\.$/,
    );
  });

  it('names a second element of a kind, a part the folder has none for, and what several lose in a short list', () => {
    const preset = builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!);
    const elements = preset.parts.tracks!.video.filter((track) => 'clips' in track);
    const progress = elements.find((track) => track.clips[0]!.type === 'progress');
    if (progress === undefined || !('clips' in progress)) throw new Error('no progress track');
    // A second Song progress on a track of its own, and the timing of every element changed.
    preset.parts.tracks!.video.push({
      ...structuredClone(progress),
      id: 'second-progress',
      name: 'Second',
    });
    for (const track of elements) {
      if (!('clips' in track)) continue;
      track.clips[0]!.timing = {
        start: { to: 'gameplayStart', offset: 1234 },
        end: { duration: 3000 },
      };
    }
    preset.parts.skin = { name: null } as never;
    preset.parts.cursor = { visible: true } as never;
    preset.parts.youtube = {} as never;
    const { unheld } = presetToLookFolder(preset);
    expect(unheld[0]).toMatch(/^timing and keyframes of [A-Za-z ]+, [A-Za-z ]+ and \d+ more$/);
    expect(unheld).toContain('a second Song progress');
    expect(unheld).toContain('the skin, cursor and YouTube texts');
  });

  it('lists a moved playfield, an audio track and a style that is not built in', () => {
    const preset = builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!);
    const playfield = preset.parts.tracks!.video.find(
      (track) => 'role' in track && track.role === 'playfield',
    );
    if (playfield === undefined || !('transform' in playfield)) throw new Error('no playfield');
    playfield.transform = { ...playfield.transform!, scale: 0.5 } as never;
    const audio = preset.parts.tracks!.audio[0]!;
    (audio as unknown as { volume: number }).volume = 0.3;
    const lines = presetToLookFolder(preset).unheld.join('\n');
    expect(lines).toMatch(/timing and keyframes of .*Playfield/);
    expect(lines).toMatch(/Gameplay audio|Card music/);

    const other = builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!);
    const [element] = other.parts.tracks!.video.filter((track) => 'clips' in track);
    if (element === undefined || !('clips' in element)) throw new Error('no element');
    element.clips[0]!.styleId = 'mine:combo.custom';
    expect(presetToLookFolder(other).unheld).toEqual([
      expect.stringMatching(/^a style that is not built in \(/),
    ]);
  });
});

describe('the track an element of a look folder names', () => {
  /** The first built-in look as a folder whose elements, by their order, are on `tracks`. */
  const withTracks = (...tracks: (string | ((first: string) => string))[]) => {
    const { layout } = presetToLookFolder(builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!));
    const types = Object.keys(layout.elements) as LookElementType[];
    const first = layout.elements[types[0]!]!.track ?? trackIdOf(types[0]!);
    const elements = { ...layout.elements };
    tracks.forEach((track, at) => {
      elements[types[at]!] = {
        ...elements[types[at]!]!,
        track: typeof track === 'string' ? track : track(first),
      };
    });
    const read = readLayoutFile({ ...JSON.parse(JSON.stringify(layout)), elements });
    return { layout: read.layout!, type: types[tracks.length - 1]! };
  };
  const problemPaths = (layout: LayoutFile) =>
    checkFolderLayout(layout, new Map(), new Set()).map(({ path }) => path);

  const trackWarnings = (layout: LayoutFile) =>
    layoutWarnings(layout).filter(({ path }) => path.startsWith('elements.'));
  /** The element track ids of the layout preset `layout` makes. */
  const presetTracks = (layout: LayoutFile) =>
    lookFolderToPreset({ layout, styles: new Map() }, MADE)
      .parts.tracks!.video.filter((track) => 'clips' in track)
      .map((track) => track.id);

  it.each([...Object.values(STRUCTURE_IDS), 'skin-hud', 'widgets', 'overlays'])(
    'may be "%s", which the look makes itself, and the element then gets a free track with a warning',
    (track) => {
      const { layout: base } = presetToLookFolder(
        builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!),
      );
      const types = Object.keys(base.elements) as LookElementType[];
      for (const kept of [1, 2, types.length]) {
        for (const type of types) {
          const others = types.filter((other) => other !== type).slice(0, kept - 1);
          const elements = Object.fromEntries(
            [type, ...others].map((at) => [
              at,
              { ...base.elements[at], ...(at === type ? { track } : {}) },
            ]),
          );
          const read = readLayoutFile(JSON.parse(JSON.stringify({ ...base, elements })));
          const layout = read.layout!;
          expect(checkFolderLayout(layout, new Map(), new Set())).toEqual([]);
          expect(
            checkLayoutPreset(lookFolderToPreset({ layout, styles: new Map() }, MADE)),
          ).toBeNull();
          const warned = trackWarnings(layout).map(({ path }) => path);
          const moved = !presetTracks(layout).includes(track);
          expect(warned).toEqual(moved ? [`elements.${type}.track`] : []);
        }
      }
    },
  );

  it('keeps the id it names when the look makes no track or folder of that id', () => {
    const { layout } = withTracks('overlays');
    expect(trackWarnings(layout)).toEqual([]);
    expect(presetTracks(layout)).toContain('overlays');
  });

  it('gives up a structure track id for the next free one, as a project names it', () => {
    const { layout, type } = withTracks('cards');
    expect(trackWarnings(layout)).toEqual([
      {
        path: `elements.${type}.track`,
        message: expect.stringContaining('put on the track "cards-2"'),
      },
    ]);
    expect(presetTracks(layout)).toContain('cards-2');
  });

  it.each([
    [
      'the id of the clip of another element',
      () =>
        withTracks(
          (first) => first,
          (first) => `${first}-1`,
        ),
    ],
    ['too long to leave room for the id of its clip', () => withTracks(`a${'b'.repeat(30)}`)],
  ])('cannot be %s, which no layout preset may hold', (_, made) => {
    const { layout, type } = made();
    expect(
      checkLayoutPreset(lookFolderToPreset({ layout, styles: new Map() }, MADE)),
    ).not.toBeNull();
    expect(problemPaths(layout)).toEqual([`elements.${type}.track`]);
  });

  it('may be as long in the schema of layout.json as the check lets it be, and no longer', () => {
    const schema = JSON.parse(LAYOUT_SCHEMA_TEXT) as {
      properties: { elements: { properties: Record<string, unknown> } };
    };
    const track = JSON.stringify(schema.properties.elements.properties).match(
      /"track":\{"type":"string","pattern":"([^"]+)"\}/,
    );
    const pattern = new RegExp(track![1]!);
    for (const length of [29, 30, 31, 32]) {
      const id = `a${'b'.repeat(length - 1)}`;
      expect(pattern.test(id)).toBe(problemPaths(withTracks(id).layout).length === 0);
    }
  });

  it('may be a name of its own, and the look then makes a usable layout preset', () => {
    const { layout } = withTracks('my-element');
    expect(checkFolderLayout(layout, new Map(), new Set())).toEqual([]);
    expect(checkLayoutPreset(lookFolderToPreset({ layout, styles: new Map() }, MADE))).toBeNull();
  });
});
