/**
 * Every clip is independent: a setting is stored on the clip it belongs to, so editing it on one
 * clip changes no other clip, no thumbnail and nothing the project shares. For each kind of clip
 * (an owner), each style of its type, each property of the catalogue and each sample value, this
 * builds a time line with two clips of the kind, A and its other half B (A split in two, so that
 * they start identical), edits A, and compares everything else before and after: the stored clips
 * and what each is drawn or heard from (`clipDrawInput`) at the start, the middle and the end of B.
 *
 * The edits that are not made on a clip (the project panel, the track panel, the Mixer, the
 * thumbnail, the top bar, Auto's options, the settings) are applied the same way. What still
 * breaks the rule is in `clip-independence.known.ts`; the test fails for a violation that is not
 * there, and for one there that no longer happens.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, newThumbnailDesign, registryWithPacks } from '@ord/core';
import type { StyleDefinition, StyleRegistry } from '@ord/core';
import { PROJECT_EDITS, PROPERTY_OWNERS, clipProperties } from '@ord/core/edit';
import type { AnyClip, EditTimeline } from '@ord/core/edit';
import { clipDrawInput, thumbnailDrawInput } from '../src/project/clip-draw-input.ts';
import type { DrawSources } from '../src/project/clip-draw-input.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { skinOfPrefs } from '../src/project/project.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import {
  FRAME_MS,
  clipsOf,
  contextFor,
  durationOf,
  pairOf,
  run,
} from './clip-independence-pairs.ts';
import { KNOWN_VIOLATIONS } from './clip-independence.known.ts';
import { PROJECT_APPLIERS } from './clip-independence-world.ts';
import type { World } from './clip-independence-world.ts';

/**
 * Styles of "third party" packs, one of a type that reads the place on the leaderboard in its
 * text and one leaderboard: the catalogue lists their options without this test knowing them.
 */
const PACK_STYLES: readonly StyleDefinition[] = [
  {
    id: 'test:text.place',
    type: 'text',
    name: 'Place',
    needs: ['online'],
    options: [
      {
        key: 'line',
        kind: 'template',
        label: 'Line',
        default: '{player} {rank}',
        maxLength: 200,
        purpose: 'scene',
      },
      { key: 'tint', kind: 'colour', label: 'Tint', default: 'accent' },
    ],
  },
  {
    id: 'test:leaderboard.rows',
    type: 'leaderboard',
    name: 'Rows',
    needs: ['online'],
    // The options every leaderboard style has (what it ranks by, how many scores, which mods).
    options: BUILTIN_STYLES.get('builtin:leaderboard.arc')!.options,
  },
];

const STYLES: StyleRegistry = registryWithPacks(BUILTIN_STYLES, PACK_STYLES);
const CONTEXT = contextFor(STYLES, FACTS);

/** Everything but A that is compared: the stored clip and what it is drawn from, at three times. */
type Snapshot = Map<string, string>;

function world(timeline: EditTimeline): World {
  return {
    timeline,
    project: { theme: null, ...skinOfPrefs(DEFAULT_PREFS) },
    prefs: { export: DEFAULT_PREFS.export, auto: DEFAULT_PREFS.auto },
    auto: true,
    thumbnail: newThumbnailDesign(),
  };
}

/** The draw sources of `state`, with the frame plans of the time line made once per moment asked for. */
function sourcesOf(state: World): DrawSources {
  return {
    styles: STYLES,
    facts: FACTS,
    frameMs: FRAME_MS,
    project: state.project,
    prefs: state.prefs,
    auto: state.auto,
  };
}

/** The moments B is looked at: its first frame, its middle and its last frame. */
function momentsOf(b: AnyClip): number[] {
  const length = durationOf(b);
  return [b.start, b.start + length / 2, b.start + length - FRAME_MS];
}

function snapshotOf(
  state: World,
  a: AnyClip,
  b: AnyClip,
  ignoreLayers: ReadonlySet<string>,
): Snapshot {
  const sources = sourcesOf(state);
  const moments = momentsOf(b);
  const result: Snapshot = new Map();
  for (const clip of clipsOf(state.timeline)) {
    if (clip.id === a.id) continue;
    const inputs = moments.map((moment) => {
      const input = clipDrawInput(clip, state.timeline, sources, moment);
      return ignoreLayers.has(clip.id) ? { ...input, layer: null } : input;
    });
    result.set(`clip ${clip.id}`, JSON.stringify([clip, inputs]));
  }
  result.set(
    'thumbnail',
    JSON.stringify(thumbnailDrawInput(state.thumbnail, state.timeline, sources)),
  );
  return result;
}

/** The names of what differs between two snapshots. */
function changed(before: Snapshot, after: Snapshot): string[] {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names].filter((name) => before.get(name) !== after.get(name));
}

interface Violation {
  property: string;
  owner: string;
  /** What changed, for the message. */
  changed: string[];
}

const keyOf = (violation: Pick<Violation, 'property' | 'owner'>): string =>
  `${violation.property} @ ${violation.owner}`;

/** What every property of every owner and every project edit does to what it should not touch. */
function findViolations(): {
  violations: Map<string, Violation>;
  cases: number;
  ineffective: string[];
  applied: Set<string>;
} {
  const violations = new Map<string, Violation>();
  const ineffective: string[] = [];
  const applied = new Set<string>();
  let cases = 0;
  const note = (violation: Violation): void => {
    if (!violations.has(keyOf(violation))) violations.set(keyOf(violation), violation);
  };
  const properties = clipProperties(STYLES);
  for (const owner of PROPERTY_OWNERS) {
    const type = owner.includes(':') ? owner.slice(owner.indexOf(':') + 1) : null;
    const styleIds =
      type === null ? [null] : STYLES.stylesOf(type as never).map((style) => style.id);
    for (const styleId of styleIds) {
      const { timeline, a, b } = pairOf(newTimeline(), CONTEXT, owner, styleId);
      const state = world(timeline);
      const before = snapshotOf(state, a, b, new Set());
      for (const property of properties) {
        if (!property.owners.includes(owner) || !property.applies(a, STYLES)) continue;
        const track = [...timeline.video, ...timeline.audio].find((candidate) =>
          candidate.clips.some((clip) => clip.id === a.id),
        )!;
        for (const sample of property.samples(a, STYLES)) {
          cases++;
          applied.add(property.id);
          const edit = property.edit({ clip: a, track }, sample);
          const edited = run(timeline, edit, CONTEXT);
          // A sample that changes nothing proves nothing.
          if (JSON.stringify(edited) === JSON.stringify(timeline)) {
            ineffective.push(`${property.id} @ ${owner} (${styleId ?? 'no style'})`);
          }
          const after = snapshotOf({ ...state, timeline: edited }, a, b, new Set());
          const differs = changed(before, after);
          if (differs.length > 0) note({ property: property.id, owner, changed: differs });
        }
      }
    }
  }
  const { timeline, a, b } = pairOf(newTimeline(), CONTEXT, 'element:pp', null);
  const state = world(timeline);
  for (const edit of PROJECT_EDITS) {
    const applier = PROJECT_APPLIERS[edit.id];
    if (applier === undefined || typeof applier === 'string') continue;
    cases++;
    const applied = applier(state, CONTEXT, { a, b });
    const exempt = new Set(applied.mayChange);
    const before = snapshotOf(state, a, b, exempt);
    const after = snapshotOf(applied.state, a, b, exempt);
    if (applied.thumbnail === true) {
      before.delete('thumbnail');
      after.delete('thumbnail');
    }
    const differs = changed(before, after);
    if (differs.length > 0) note({ property: edit.id, owner: 'project', changed: differs });
  }
  return { violations, cases, ineffective, applied };
}

describe('clip independence', () => {
  const found = findViolations();
  const known = new Map(KNOWN_VIOLATIONS.map((entry) => [keyOf(entry), entry]));

  it('covers every kind of clip, every style and every property, with samples', () => {
    expect(found.cases).toBeGreaterThan(1000);
    const properties = clipProperties(STYLES);
    for (const owner of PROPERTY_OWNERS) {
      expect(
        properties.some((property) => property.owners.includes(owner)),
        `a property of ${owner}`,
      ).toBe(true);
    }
    // An option of a style that is not built in is in the catalogue without the test knowing it.
    const ids = properties.map((property) => property.id);
    expect(ids).toContain('option:line');
    expect(ids).toContain('option:tint');
  });

  it('applies every property of the catalogue to some clip', () => {
    const never = clipProperties(STYLES)
      .map((property) => property.id)
      .filter((id) => !found.applied.has(id));
    expect(never).toEqual([]);
  });

  it('edits the clip with every sample (none is the clip’s own value already)', () => {
    expect(found.ineffective).toEqual([]);
  });

  it('lists a violation only for what is still shared, and misses none', () => {
    const unlisted = [...found.violations.values()].filter((entry) => !known.has(keyOf(entry)));
    expect(
      unlisted.map((entry) => `${keyOf(entry)} changed ${entry.changed.join(', ')}`),
      'edits that change another clip (fix them, or list them in clip-independence.known.ts)',
    ).toEqual([]);
    const stale = [...known.values()].filter((entry) => !found.violations.has(keyOf(entry)));
    expect(
      stale.map((entry) => keyOf(entry)),
      'listed violations that no longer happen (delete them from clip-independence.known.ts)',
    ).toEqual([]);
  });

  it('applies every edit of the project catalogue, or says why not', () => {
    for (const edit of PROJECT_EDITS) {
      expect(PROJECT_APPLIERS, edit.id).toHaveProperty([edit.id]);
    }
    for (const id of Object.keys(PROJECT_APPLIERS)) {
      expect(
        PROJECT_EDITS.map((edit) => edit.id),
        id,
      ).toContain(id);
    }
  });

  it('tags exactly the project edits that break the rule as violations', () => {
    const tagged = new Set(
      PROJECT_EDITS.filter((edit) => edit.category === 'violation').map((edit) => edit.id),
    );
    const observed = new Set(
      [...found.violations.values()]
        .filter((entry) => entry.owner === 'project')
        .map((entry) => entry.property),
    );
    expect([...observed].sort()).toEqual([...tagged].sort());
  });

  it('keeps the known list free of private identifiers', () => {
    for (const entry of KNOWN_VIOLATIONS) {
      expect(entry.reason).not.toMatch(/\b[A-Z]{1,3}-\d+\b/);
      expect(entry.reason.length).toBeGreaterThan(20);
    }
  });
});
