// A card stored before `Exit` existed fades out as it did, a new one leaves its own way, and fading
// is not told as a change of the built-in layout preset such a project was made with.
import { describe, expect, it } from 'vitest';
import type { SceneClip } from '../src/edit/edit-timeline.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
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
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { createStyleRegistry } from '../src/styles/registry.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';
import { scene, timeline, videoTrack } from './edit-fixtures.ts';

const CONTEXT = {
  structure: { gameplay: null, scenes: {}, videoEnd: 0 },
  frameMs: 1000 / 60,
  shape: 'horizontal' as const,
};
const KEY = 'exit';

type Look = { styleId: string; options: Record<string, unknown> };

/** Every look in `value` whose style has `Exit`. */
function leaving(value: unknown): Look[] {
  if (Array.isArray(value)) return value.flatMap(leaving);
  if (typeof value !== 'object' || value === null) return [];
  const { styleId, options } = value as Partial<Look>;
  if (typeof styleId === 'string' && options !== undefined) {
    const style = BUILTIN_STYLES.get(styleId);
    return style?.options.some((spec) => spec.key === KEY) ? [value as Look] : [];
  }
  return Object.values(value).flatMap(leaving);
}

const exits = (value: unknown): unknown[] => leaving(value).map((look) => look.options[KEY]);

const newExit = (styleId: string): unknown =>
  BUILTIN_STYLES.get(styleId)!.options.find((spec) => spec.key === KEY)!.default;

function before(parts: LayoutPresetParts): LayoutPresetParts {
  const copy = structuredClone(parts) as LayoutPresetParts;
  for (const look of leaving(copy)) delete look.options[KEY];
  return copy;
}

const projectOf = (parts: LayoutPresetParts) => ({
  timeline: { video: parts.tracks!.video, audio: [] },
  scenes: parts.scenes,
});

interface Read {
  readonly timeline: { video: NonNullable<LayoutPresetParts['tracks']>['video'] };
  readonly scenes: LayoutPresetParts['scenes'];
  readonly madeChanges?: MadeChanges;
}

const partsOf = (parts: LayoutPresetParts, read: Read): LayoutPresetParts => ({
  ...parts,
  tracks: { ...parts.tracks!, video: read.timeline.video },
  scenes: read.scenes!,
});

const changes = (saved: LayoutPresetParts, now: LayoutPresetParts, made: MadeChanges | null) =>
  layoutPresetChanges(saved, now, CONTEXT, BUILTIN_STYLES, made).map(({ label }) => label);

describe.each(BUILTIN_LAYOUT_PRESETS.map((preset) => [preset.id, preset] as const))(
  '%s',
  (_, preset) => {
    const { parts } = preset;
    const old = before(parts);
    const read = projectWithAddedOptions(projectOf(old), BUILTIN_STYLES) as Read;
    const now = partsOf(parts, read);

    it('gives a new card the exit of its own', () => {
      expect(leaving(parts).length).toBeGreaterThanOrEqual(2);
      for (const { styleId, options } of leaving(parts)) {
        expect(options[KEY], styleId).toBe(newExit(styleId));
        expect(options[KEY], styleId).not.toBe('fade');
      }
    });

    it('reads a project, a layout preset and an export job stored without it as fading', () => {
      expect(exits(read)).toHaveLength(exits(parts).length);
      expect(new Set(exits(read))).toEqual(new Set(['fade']));
      const stored = layoutPresetPartsWithAddedOptions({ ...old }, BUILTIN_STYLES);
      expect(new Set(exits(stored))).toEqual(new Set(['fade']));
      const job = jobTracksWithAddedOptions(old.tracks!.video, BUILTIN_STYLES);
      expect(exits(job)).toHaveLength(exits(old.tracks!.video).length);
      expect(new Set(exits(job)).has(undefined)).toBe(false);
      const first = upgradeStoredProject(projectOf(old), 1, {
        styles: BUILTIN_STYLES,
        accent: CLASSIC_THEME.accent,
        auto: null,
      }) as Read;
      expect(new Set(exits(first))).toEqual(new Set(['fade']));
    });

    it('does not tell such a project as modified, but does tell a new one that fades', () => {
      expect(changes(parts, now, null)).not.toEqual([]);
      expect(changes(parts, now, readMadeChanges(read.madeChanges))).toEqual([]);
      const chosen = structuredClone(parts) as LayoutPresetParts;
      for (const look of leaving(chosen)) look.options[KEY] = 'fade';
      expect(changes(parts, chosen, null)).not.toEqual([]);
    });

    it('keeps a record made before the option existed', () => {
      const older = createStyleRegistry(
        BUILTIN_STYLES.styles.map((style) => ({
          ...style,
          options: style.options.filter((spec) => spec.key !== KEY),
        })),
      );
      // The project differed from the layout preset when it was made: a card option was changed.
      const stored = structuredClone(old);
      const [card] = stored.scenes!.results;
      const options = card!.options as Record<string, unknown>;
      options.showMods = options.showMods === false;
      const record = madeChangesOf(before(parts), stored, CONTEXT, older);
      const later = projectWithAddedOptions(
        { ...projectOf(stored), madeChanges: record },
        BUILTIN_STYLES,
      ) as Read;
      expect(changes(parts, partsOf(parts, later), readMadeChanges(later.madeChanges))).toEqual([]);
    });

    it('writes the exit into a look folder, and reads a folder that says nothing as fading', () => {
      const made = { appVersion: 'x', createdAt: 'y' };
      const styles = new Map();
      const { layout } = presetToLookFolder(builtinAsLayoutPreset(preset));
      const written = lookFolderToPreset({ layout, styles }, made);
      expect(exits(written.parts.scenes)).toEqual(exits(parts.scenes));
      const silent = structuredClone(layout);
      for (const entry of Object.values(silent.cards)) {
        delete (entry?.options as Record<string, unknown> | undefined)?.[KEY];
      }
      expect(readLayoutFile(silent).problems).toEqual([]);
      const again = lookFolderToPreset({ layout: silent, styles }, made);
      expect(exits(again.parts.scenes).length).toBeGreaterThan(0);
      expect(new Set(exits(again.parts.scenes))).toEqual(new Set(['fade']));
    });
  },
);

describe('two results cards', () => {
  const card = (id: string) =>
    scene(id, 0, 7000, {
      scene: 'results',
      styleId: 'builtin:results.arc',
      options: { [KEY]: 'rewind' },
    });
  const both = timeline({
    video: [videoTrack('one', [card('a')]), videoTrack('two', [card('b')])],
  });
  const exitOf = (of: typeof both, id: string) => (clipOf(of, id) as SceneClip).options[KEY];

  it('leaves the other as it was when the exit of one is chosen', () => {
    const edited = ok(both, {
      op: 'setLook',
      clips: ['a'],
      option: { key: KEY, value: 'sink' },
    }).timeline;
    expect(exitOf(edited, 'a')).toBe('sink');
    expect(clipOf(edited, 'b')).toEqual(clipOf(both, 'b'));
  });

  it('sets both when both are chosen', () => {
    const edited = ok(both, {
      op: 'setLook',
      clips: ['a', 'b'],
      option: { key: KEY, value: 'fade' },
    }).timeline;
    expect([exitOf(edited, 'a'), exitOf(edited, 'b')]).toEqual(['fade', 'fade']);
  });

  it('gives a card put into another style the exit of that style', () => {
    const edited = ok(both, {
      op: 'setLook',
      clips: ['a'],
      styleId: 'builtin:results.riso',
    }).timeline;
    expect(exitOf(edited, 'a')).toBe(newExit('builtin:results.riso'));
  });
});
