// A look stored before `Gem facets` existed is flat, a new one is a gem, and being flat is not told
// as a change of the built-in layout preset such a project was made with.
import { describe, expect, it } from 'vitest';
import { jobTracksWithAddedOptions } from '../src/stored-looks/added-options.ts';
import {
  layoutPresetPartsWithAddedOptions,
  projectWithAddedOptions,
} from '../src/stored-looks/added-options.ts';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { layoutPresetChanges, madeChangesOf } from '../src/layout-presets/layout-preset-changes.ts';
import type { LayoutPresetParts } from '../src/layout-presets/layout-preset.ts';
import { readMadeChanges } from '../src/layout-presets/made-changes.ts';
import type { MadeChanges } from '../src/layout-presets/made-changes.ts';
import { upgradeStoredProject } from '../src/project-format/upgrade.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { lookFolderToPreset, presetToLookFolder } from '../src/style-folders/layout-convert.ts';
import { readLayoutFile } from '../src/style-folders/layout-file.ts';
import { createStyleRegistry } from '../src/styles/registry.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';
import { GEM_KEY } from './gem-facets-cases.ts';

const CONTEXT = { structure: { gameplay: null, scenes: {}, videoEnd: 0 }, frameMs: 1000 / 60 };

const facet = (id: string) => BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === id)!;
const PRESETS = ['builtin:facet', 'builtin:facet-vertical'];

type Look = { styleId: string; options: Record<string, unknown> };

/** Every look in `value` (clips of tracks, cards) of a style that has the option. */
function gemLooks(value: unknown): Look[] {
  if (Array.isArray(value)) return value.flatMap(gemLooks);
  if (typeof value !== 'object' || value === null) return [];
  const { styleId, options } = value as Partial<Look>;
  if (typeof styleId === 'string' && options !== undefined) {
    const style = BUILTIN_STYLES.get(styleId);
    return style?.options.some((spec) => spec.key === GEM_KEY) ? [value as Look] : [];
  }
  return Object.values(value).flatMap(gemLooks);
}

/** `parts` as a version without the option stored them. */
function before(parts: LayoutPresetParts): LayoutPresetParts {
  const copy = structuredClone(parts) as LayoutPresetParts;
  for (const look of gemLooks(copy)) delete look.options[GEM_KEY];
  return copy;
}

const gems = (value: unknown): unknown[] => gemLooks(value).map((look) => look.options[GEM_KEY]);

/** The project of a video with the look of `parts`, as far as its looks go. */
const projectOf = (parts: LayoutPresetParts) => ({
  timeline: { video: parts.tracks!.video, audio: [] },
  scenes: parts.scenes,
});

interface Read {
  readonly timeline: { video: NonNullable<LayoutPresetParts['tracks']>['video'] };
  readonly scenes: LayoutPresetParts['scenes'];
  readonly madeChanges?: MadeChanges;
}

/** The parts of the look of a project that was read. */
const partsOf = (parts: LayoutPresetParts, read: Read): LayoutPresetParts => ({
  ...parts,
  tracks: { ...parts.tracks!, video: read.timeline.video },
  scenes: read.scenes!,
});

const changes = (saved: LayoutPresetParts, now: LayoutPresetParts, made: MadeChanges | null) =>
  layoutPresetChanges(saved, now, CONTEXT, BUILTIN_STYLES, made).map(({ label }) => label);

describe.each(PRESETS)('%s', (id) => {
  const { parts } = facet(id);
  const old = before(parts);
  const read = projectWithAddedOptions(projectOf(old), BUILTIN_STYLES) as Read;
  const now = partsOf(parts, read);

  it('gives gems', () => {
    expect(gems(parts).length).toBeGreaterThanOrEqual(3);
    expect(new Set(gems(parts))).toEqual(new Set([true]));
  });

  it('reads a project, a layout preset and an export job stored without the option as flat', () => {
    expect(gems(read)).toHaveLength(gems(parts).length);
    expect(new Set(gems(read))).toEqual(new Set([false]));
    const preset = layoutPresetPartsWithAddedOptions({ ...old }, BUILTIN_STYLES);
    expect(new Set(gems(preset))).toEqual(new Set([false]));
    const job = jobTracksWithAddedOptions(old.tracks!.video, BUILTIN_STYLES);
    expect(gems(job).length).toBeGreaterThan(0);
    expect(new Set(gems(job))).toEqual(new Set([false]));
  });

  it('reads a project of the first file format as flat, with the note', () => {
    const upgraded = upgradeStoredProject(projectOf(old), 1, {
      styles: BUILTIN_STYLES,
      accent: CLASSIC_THEME.accent,
      auto: null,
    }) as Read;
    expect(new Set(gems(upgraded))).toEqual(new Set([false]));
    expect(readMadeChanges(upgraded.madeChanges)).toHaveProperty([`predates:${GEM_KEY}`]);
  });

  it('does not tell a project made with it before as modified', () => {
    expect(changes(parts, now, null)).not.toEqual([]);
    expect(changes(parts, now, readMadeChanges(read.madeChanges))).toEqual([]);
  });

  it('does not tell it either after its gems are turned on, and keeps telling other changes', () => {
    const made = readMadeChanges(read.madeChanges);
    const on = structuredClone(now);
    for (const look of gemLooks(on)) look.options[GEM_KEY] = true;
    expect(changes(parts, on, made)).toEqual([]);
    const other = structuredClone(now);
    const [card] = other.scenes!.results;
    const spec = BUILTIN_STYLES.get(card!.styleId)!.options.find(
      (entry) => entry.kind === 'boolean' && entry.key !== GEM_KEY,
    )!;
    const options = card!.options as Record<string, unknown>;
    options[spec.key] = !options[spec.key];
    expect(changes(parts, other, made)).toEqual(['Results options']);
  });

  it('tells a new project whose gems are turned off', () => {
    const off = structuredClone(parts) as LayoutPresetParts;
    for (const look of gemLooks(off)) look.options[GEM_KEY] = false;
    expect(changes(parts, off, null)).not.toEqual([]);
  });

  it('keeps a record made before the option existed', () => {
    const older = createStyleRegistry(
      BUILTIN_STYLES.styles.map((style) => ({
        ...style,
        options: style.options.filter((spec) => spec.key !== GEM_KEY),
      })),
    );
    // The project differed from the layout preset when it was made: a card option was changed.
    const stored = structuredClone(old);
    const [card] = stored.scenes!.results;
    const options = card!.options as Record<string, unknown>;
    const spec = BUILTIN_STYLES.get(card!.styleId)!.options.find(
      (entry) => entry.kind === 'boolean' && entry.key !== GEM_KEY,
    )!;
    options[spec.key] = !options[spec.key];
    const record = madeChangesOf(before(parts), stored, CONTEXT, older);
    const later = projectWithAddedOptions(
      { ...projectOf(stored), madeChanges: record },
      BUILTIN_STYLES,
    ) as Read;
    expect(changes(parts, partsOf(parts, later), readMadeChanges(later.madeChanges))).toEqual([]);
  });

  it('writes the gems into a look folder, and reads a folder that says nothing as flat', () => {
    const { layout } = presetToLookFolder(builtinAsLayoutPreset(facet(id)));
    const cards = [layout.elements.pp, layout.elements.leaderboard, layout.cards.results];
    for (const entry of cards) expect(entry?.options).toHaveProperty(GEM_KEY, true);
    const styles = new Map();
    const made = { appVersion: 'x', createdAt: 'y' };
    const written = lookFolderToPreset({ layout, styles }, made);
    expect(new Set(gems(written.parts))).toEqual(new Set([true]));
    const silent = structuredClone(layout);
    for (const entry of [silent.elements.pp, silent.elements.leaderboard, silent.cards.results]) {
      delete entry!.options![GEM_KEY];
    }
    expect(readLayoutFile(silent).problems).toEqual([]);
    const again = lookFolderToPreset({ layout: silent, styles }, made);
    expect(gems(again.parts).length).toBeGreaterThanOrEqual(3);
    expect(new Set(gems(again.parts))).toEqual(new Set([false]));
  });
});

describe('two pp clips', () => {
  const clip = (id: string) =>
    element(id, 'pp', 0, 1000, {
      styleId: 'builtin:pp.facet',
      options: { [GEM_KEY]: true },
    });
  const both = timeline({
    video: [videoTrack('one', [clip('a')]), videoTrack('two', [clip('b')])],
  });

  it('leaves the other as it was when the gem of one is turned off', () => {
    const edited = ok(both, {
      op: 'setLook',
      clips: ['a'],
      option: { key: GEM_KEY, value: false },
    }).timeline;
    expect((clipOf(edited, 'a') as ElementClip).options).toMatchObject({ [GEM_KEY]: false });
    expect(clipOf(edited, 'b')).toEqual(clipOf(both, 'b'));
  });

  it('turns both off when both are chosen', () => {
    const edited = ok(both, {
      op: 'setLook',
      clips: ['a', 'b'],
      option: { key: GEM_KEY, value: false },
    }).timeline;
    for (const id of ['a', 'b']) {
      expect((clipOf(edited, id) as ElementClip).options).toMatchObject({ [GEM_KEY]: false });
    }
  });

  it('gives a clip put into the style the gem', () => {
    const plain = timeline({ video: [videoTrack('one', [element('a', 'pp', 0, 1000)])] });
    const edited = ok(plain, { op: 'setLook', clips: ['a'], styleId: 'builtin:pp.facet' }).timeline;
    expect((clipOf(edited, 'a') as ElementClip).options).toMatchObject({ [GEM_KEY]: true });
  });
});
