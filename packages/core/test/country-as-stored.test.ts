// A look stored before a country could be a flag writes the code, a new one draws the flag (but in
// Hairline), and writing the code is not told as a change of the layout preset it was made with.
import { describe, expect, it } from 'vitest';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { layoutPresetChanges, madeChangesOf } from '../src/layout-presets/layout-preset-changes.ts';
import type { LayoutPresetParts } from '../src/layout-presets/layout-preset.ts';
import { readMadeChanges } from '../src/layout-presets/made-changes.ts';
import type { MadeChanges } from '../src/layout-presets/made-changes.ts';
import { upgradeStoredProject } from '../src/project-format/upgrade.ts';
import {
  jobTracksWithAddedOptions,
  layoutPresetPartsWithAddedOptions,
  projectWithAddedOptions,
} from '../src/stored-looks/added-options.ts';
import { lookFolderToPreset, presetToLookFolder } from '../src/style-folders/layout-convert.ts';
import { readLayoutFile } from '../src/style-folders/layout-file.ts';
import type { LayoutFile } from '../src/style-folders/layout-file.ts';
import { newFolderFromPreset } from '../src/style-folders/new-folder.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { createStyleRegistry } from '../src/styles/registry.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';

const KEY = 'countryAs';
const CONTEXT = {
  structure: { gameplay: null, scenes: {}, videoEnd: 0 },
  frameMs: 1000 / 60,
  shape: 'horizontal' as const,
};

const presetOf = (id: string) => BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === id)!;

type Look = { styleId: string; options: Record<string, unknown> };

/** Every look of `value` whose style can draw a country as its flag. */
function countryLooks(value: unknown): Look[] {
  if (Array.isArray(value)) return value.flatMap(countryLooks);
  if (typeof value !== 'object' || value === null) return [];
  const { styleId, options } = value as Partial<Look>;
  if (typeof styleId === 'string' && options !== undefined) {
    const style = BUILTIN_STYLES.get(styleId);
    return style?.options.some((spec) => spec.key === KEY) ? [value as Look] : [];
  }
  return Object.values(value).flatMap(countryLooks);
}

function before(parts: LayoutPresetParts): LayoutPresetParts {
  const copy = structuredClone(parts) as LayoutPresetParts;
  for (const look of countryLooks(copy)) delete look.options[KEY];
  return copy;
}

const shown = (value: unknown): unknown[] => countryLooks(value).map((look) => look.options[KEY]);

const projectOf = (parts: LayoutPresetParts) => ({
  timeline: { video: parts.tracks!.video, audio: [] },
  scenes: parts.scenes,
  ...(parts.thumb === undefined ? {} : { thumbnail: parts.thumb }),
});

interface Read {
  readonly timeline: { video: NonNullable<LayoutPresetParts['tracks']>['video'] };
  readonly scenes: LayoutPresetParts['scenes'];
  readonly thumbnail?: LayoutPresetParts['thumb'];
  readonly madeChanges?: MadeChanges;
}

const partsOf = (parts: LayoutPresetParts, read: Read): LayoutPresetParts => ({
  ...parts,
  tracks: { ...parts.tracks!, video: read.timeline.video },
  scenes: read.scenes!,
  ...(read.thumbnail === undefined ? {} : { thumb: read.thumbnail }),
});

const changes = (saved: LayoutPresetParts, now: LayoutPresetParts, made: MadeChanges | null) =>
  layoutPresetChanges(saved, now, CONTEXT, BUILTIN_STYLES, made).map(({ label }) => label);

/** Every built-in layout preset with a look that shows a country. */
const PRESETS = BUILTIN_LAYOUT_PRESETS.filter((preset) => shown(preset.parts).length > 0).map(
  (preset) => preset.id,
);

it('has layout presets of every kind of look that shows a country', () => {
  const types = PRESETS.flatMap((id) =>
    countryLooks(presetOf(id).parts).map((look) => BUILTIN_STYLES.get(look.styleId)!.type),
  );
  expect(new Set(types)).toEqual(new Set(['playerInfo', 'playerCard', 'thumbnail']));
});

describe.each(PRESETS)('%s', (id) => {
  const { parts } = presetOf(id);
  const old = before(parts);
  const read = projectWithAddedOptions(projectOf(old), BUILTIN_STYLES) as Read;
  const now = partsOf(parts, read);
  const code = shown(parts).map(() => 'code');

  it('draws the flag in a new project, but in Hairline', () => {
    for (const look of countryLooks(parts)) {
      expect(look.options[KEY], look.styleId).toBe(
        look.styleId.endsWith('.hairline') ? 'code' : 'flag',
      );
    }
  });

  it('reads a project, a layout preset and an export job stored without the option as the code', () => {
    expect(shown(now)).toEqual(code);
    const preset = layoutPresetPartsWithAddedOptions({ ...old }, BUILTIN_STYLES);
    expect(shown(preset)).toEqual(code);
    const job = jobTracksWithAddedOptions(old.tracks!.video, BUILTIN_STYLES);
    expect(shown(job)).toEqual(shown(old.tracks!.video).map(() => 'code'));
  });

  it('reads a project of the first file format as the code, with the note', () => {
    const upgraded = upgradeStoredProject(projectOf(old), 1, {
      styles: BUILTIN_STYLES,
      accent: CLASSIC_THEME.accent,
      auto: null,
    }) as Read;
    expect(new Set(shown(upgraded.timeline))).toEqual(
      new Set(shown(parts.tracks).map(() => 'code')),
    );
    if (shown(upgraded.timeline).length > 0) {
      expect(readMadeChanges(upgraded.madeChanges)).toHaveProperty([`predates:${KEY}`], 'code');
    }
  });

  it('does not tell a project made with it before as modified', () => {
    expect(changes(parts, now, readMadeChanges(read.madeChanges))).toEqual([]);
  });

  it('keeps a record made before the option existed', () => {
    const older = createStyleRegistry(
      BUILTIN_STYLES.styles.map((style) => ({
        ...style,
        options: style.options.filter((spec) => spec.key !== KEY),
      })),
    );
    const record = madeChangesOf(old, structuredClone(old), CONTEXT, older);
    const later = projectWithAddedOptions(
      { ...projectOf(structuredClone(old)), madeChanges: record },
      BUILTIN_STYLES,
    ) as Read;
    expect(changes(parts, partsOf(parts, later), readMadeChanges(later.madeChanges))).toEqual([]);
  });

  it('writes the choice into a look folder, and reads a folder that says nothing as the code', () => {
    const made = { appVersion: 'x', createdAt: 'y' };
    const styles = new Map();
    const { layout } = presetToLookFolder(builtinAsLayoutPreset(presetOf(id)));
    const written = lookFolderToPreset({ layout, styles }, made);
    expect(shown(written.parts)).toEqual(shown(parts));
    const silent = structuredClone(layout);
    for (const entry of folderEntries(silent)) delete entry.options?.[KEY];
    expect(readLayoutFile(silent).problems).toEqual([]);
    const again = lookFolderToPreset({ layout: silent, styles }, made);
    expect(shown(again.parts).length).toBeGreaterThan(0);
    expect(new Set(shown(again.parts))).toEqual(new Set(['code']));
  });
});

function folderEntries(layout: LayoutFile): { options?: Record<string, unknown> }[] {
  return [
    ...Object.values(layout.elements),
    ...Object.values(layout.cards),
    ...(layout.thumbnail === undefined ? [] : [layout.thumbnail]),
  ] as { options?: Record<string, unknown> }[];
}

describe('a look folder with styles of its own', () => {
  /** What the folder made from `preset` says of the country in each of its own styles. */
  function ownStyles(parts: LayoutPresetParts): Record<string, unknown> {
    const preset = { ...builtinAsLayoutPreset(presetOf('builtin:arc')), parts };
    const { files } = newFolderFromPreset(preset, () => undefined);
    const layout = JSON.parse(files.get('layout.json')!) as LayoutFile;
    const found: Record<string, unknown> = {};
    for (const [path, text] of files) {
      if (!path.endsWith('/style.json')) continue;
      const manifest = JSON.parse(text) as { params?: { key: string; default: unknown }[] };
      const param = manifest.params?.find((entry) => entry.key === KEY);
      if (param === undefined) continue;
      const folder = path.slice(0, -'/style.json'.length);
      const [kind, name] = folder.split('/');
      const entry =
        kind === 'styles'
          ? layout.elements[name as keyof LayoutFile['elements']]
          : kind === 'cards'
            ? layout.cards[name as keyof LayoutFile['cards']]
            : layout.thumbnail;
      found[folder] =
        (entry?.options as Record<string, unknown> | undefined)?.[KEY] ?? param.default;
    }
    return found;
  }

  it.each(['code', 'flag'])('reads each of them as the look was: %s', (value) => {
    const parts = structuredClone(presetOf('builtin:arc').parts) as LayoutPresetParts;
    for (const look of countryLooks(parts)) look.options[KEY] = value;
    const found = ownStyles(parts);
    expect(Object.keys(found).length).toBeGreaterThanOrEqual(3);
    expect(new Set(Object.values(found))).toEqual(new Set([value]));
  });
});

describe('two player info clips', () => {
  const clip = (id: string) =>
    element(id, 'playerInfo', 0, 1000, {
      styleId: 'builtin:playerInfo.arc',
      options: { [KEY]: 'flag' },
    });
  const both = timeline({
    video: [videoTrack('one', [clip('a')]), videoTrack('two', [clip('b')])],
  });
  const set = (clips: string[]) =>
    ok(both, { op: 'setLook', clips, option: { key: KEY, value: 'code' } }).timeline;

  it('leaves the other as it was when one is set to write the code', () => {
    const edited = set(['a']);
    expect((clipOf(edited, 'a') as ElementClip).options).toMatchObject({ [KEY]: 'code' });
    expect(clipOf(edited, 'b')).toEqual(clipOf(both, 'b'));
  });

  it('sets both when both are chosen', () => {
    const edited = set(['a', 'b']);
    for (const id of ['a', 'b']) {
      expect((clipOf(edited, id) as ElementClip).options).toMatchObject({ [KEY]: 'code' });
    }
  });
});
