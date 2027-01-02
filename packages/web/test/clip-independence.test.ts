/**
 * Every clip is independent: a setting is stored on the clip it belongs to, so editing it on one
 * clip changes no other clip, no thumbnail and nothing the project shares. For each kind of clip,
 * each option of each style of its type, the change of style from and to each, every other property
 * in one of the styles, and each sample value, this builds a time line with two clips of the kind,
 * A and its other half B, edits A, and compares everything else before and after: the stored clips
 * and `clipDrawInputs` of B at its start, middle and end. That is a model in this folder, not the
 * renderers: `e2e/clip-independence.e2e.ts` proves the pictures. The edits that are not made on a
 * clip are applied the same way. What still breaks the rule is in `clip-independence.known.ts`; the
 * test fails for a violation that is not there, and for one there that no longer happens.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, defaultOptions, newThumbnailDesign, registryWithPacks } from '@ord/core';
import type { StyleDefinition, StyleRegistry } from '@ord/core';
import {
  PROJECT_EDITS,
  PROPERTY_OWNERS,
  clipProperties,
  ownerOf,
  shapeOf,
  thumbnailProperties,
} from '@ord/core/edit';
import type { AnyClip, EditTimeline } from '@ord/core/edit';
import { clipDrawInputs, layersAt, thumbnailDrawInput } from './clip-draw-input.ts';
import type { DrawSources } from './clip-draw-input.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { PropertyOwner } from '@ord/core/edit';
import { FACTS, newTimeline } from './project-fixtures.ts';
import {
  FRAME_MS,
  clipsOf,
  contextFor,
  durationOf,
  pairOf,
  run,
} from './clip-independence-pairs.ts';
import type { Pair } from './clip-independence-pairs.ts';
import { KNOWN_VIOLATIONS } from './clip-independence.known.ts';
import { PROJECT_APPLIERS, toSecondPlay, withSecondPlay } from './clip-independence-world.ts';
import type { World } from './clip-independence-world.ts';

/**
 * Styles of "third party" packs, one of a type that reads the place on the leaderboard in its
 * text, one results card that reads the pp gain and one leaderboard: the catalogue lists their options without this test knowing them.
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
    // A results card that reads the pp this play adds: the card's own figure, which a clip can type.
    id: 'test:results.gain',
    type: 'results',
    name: 'Gain',
    needs: ['online'],
    players: ['ppGain'],
    options: [],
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
    project: { skipIntro: DEFAULT_PREFS.playback.skipIntro, auto: DEFAULT_PREFS.auto },
    prefs: { export: DEFAULT_PREFS.export },
    thumbnail: newThumbnailDesign(),
  };
}

/** What the draw inputs are read from besides the time line. */
function sourcesOf(): DrawSources {
  return {
    styles: STYLES,
    facts: { first: FACTS, others: [{ play: 2, facts: FACTS }] },
    frameMs: FRAME_MS,
  };
}

/** The moments B is looked at: its first frame, its middle and its last frame. */
function momentsOf(b: AnyClip): number[] {
  const length = durationOf(b);
  return [b.start, b.start + length / 2, b.start + length - FRAME_MS];
}

/**
 * What is compared, by name (`<kind of clip>|<id>`, or `thumbnail`): the stored clip with what it
 * is drawn from at the moments of B, for every clip but A.
 */
function snapshotOf(
  state: World,
  a: AnyClip,
  b: AnyClip,
  ignoreLayers: ReadonlySet<string>,
): Snapshot {
  const sources = sourcesOf();
  // One frame plan for each moment, read for every clip.
  const frames = momentsOf(b).map((moment) => layersAt(state.timeline, sources, moment));
  const result: Snapshot = new Map();
  for (const clip of clipsOf(state.timeline)) {
    if (clip.id === a.id) continue;
    const inputs = clipDrawInputs(clip, shapeOf(state.timeline), frames, sources).map((input) =>
      ignoreLayers.has(clip.id) ? { ...input, layer: null } : input,
    );
    result.set(`${ownerOf(clip)}|${clip.id}`, JSON.stringify([clip, inputs]));
  }
  result.set('thumbnail', JSON.stringify(thumbnailDrawInput(state.thumbnail, sources)));
  return result;
}

/** The names of what differs between two snapshots. */
function changed(before: Snapshot, after: Snapshot): string[] {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names].filter((name) => before.get(name) !== after.get(name));
}

/** The kinds of things in `names` (`element:pp|pp-1` is an `element:pp`). */
const kindsOf = (names: readonly string[]): string[] => [
  ...new Set(names.map((name) => name.split('|')[0]!)),
];

interface Violation {
  property: string;
  owner: string;
  /** The kinds of clips (and `thumbnail`) that changed, over all the cases of the property. */
  changes: Set<string>;
}

const keyOf = (violation: Pick<Violation, 'property' | 'owner'>): string =>
  `${violation.property} @ ${violation.owner}`;

interface Found {
  violations: Map<string, Violation>;
  cases: number;
  /** Cases whose edit changed nothing. */
  ineffective: string[];
  /** The ids of the catalogue's properties that were applied to some clip. */
  applied: Set<string>;
  appliedThumbnail: Set<string>;
}

/** Whether `styleId` is a card of two plays, which only changes with its like. */
const isOfTwo = (styleId: string | null): boolean =>
  styleId !== null && STYLES.get(styleId)?.plays === 2;

const OF_A_PLAY: readonly PropertyOwner[] = ['playfield', 'gameplayAudio'];

/**
 * The clips A and B for `owner`; a results card twice, as it has properties of its own showing
 * the replay (as made new) and showing the result.
 */
function pairsOf(owner: PropertyOwner, styleId: string | null): Pair[] {
  const needsTwo = owner === 'element:comparison' || isOfTwo(styleId);
  const base = needsTwo ? withSecondPlay(newTimeline()) : newTimeline();
  const pair = pairOf(base, CONTEXT, owner, styleId);
  if (OF_A_PLAY.includes(owner) && styleId === null) {
    const timeline = toSecondPlay(withSecondPlay(pair.timeline), pair.a.id);
    const a = clipsOf(timeline).find((clip) => clip.id === pair.a.id)!;
    return [pair, { timeline, a, b: pair.b }];
  }
  if (owner !== 'scene:results') return [pair];
  const clips = [pair.a.id, pair.b.id];
  const timeline = run(
    pair.timeline,
    { op: 'setReplay', clips, patch: { source: 'result' } },
    CONTEXT,
  );
  const now = (id: string) => clipsOf(timeline).find((clip) => clip.id === id)!;
  return [pair, { timeline, a: now(pair.a.id), b: now(pair.b.id) }];
}

/** What every property of every owner, of the thumbnail and every project edit does to what it should not touch. */
function findViolations(): Found {
  const violations = new Map<string, Violation>();
  const ineffective: string[] = [];
  const applied = new Set<string>();
  const appliedThumbnail = new Set<string>();
  let cases = 0;
  const note = (property: string, owner: string, names: readonly string[]): void => {
    const key = keyOf({ property, owner });
    const entry = violations.get(key) ?? { property, owner, changes: new Set<string>() };
    for (const kind of kindsOf(names)) entry.changes.add(kind);
    violations.set(key, entry);
  };
  const properties = clipProperties(STYLES);
  for (const owner of PROPERTY_OWNERS) {
    const type = owner.includes(':') ? owner.slice(owner.indexOf(':') + 1) : null;
    const styleIds =
      type === null ? [null] : STYLES.stylesOf(type as never).map((style) => style.id);
    // Only an option of a style and a change of style depend on the style.
    const inOneStyle = new Set<string>();
    for (const styleId of styleIds) {
      const first = styleIds.find((id) => isOfTwo(id) === isOfTwo(styleId));
      for (const [index, { timeline, a, b }] of pairsOf(owner, styleId).entries()) {
        const state = world(timeline);
        const before = snapshotOf(state, a, b, new Set());
        const unedited = JSON.stringify(timeline);
        for (const property of properties) {
          if (!property.owners.includes(owner) || !property.applies(a, STYLES, shapeOf(timeline)))
            continue;
          if (!property.id.startsWith('option:') && property.id !== 'style') {
            const once = `${property.id} ${index} ${isOfTwo(styleId)}`;
            if (inOneStyle.has(once)) continue;
            inOneStyle.add(once);
          }
          const track = [...timeline.video, ...timeline.audio].find((candidate) =>
            candidate.clips.some((clip) => clip.id === a.id),
          )!;
          for (const sample of property.samples(a, STYLES)) {
            // From the first style to each, and from each to the first.
            if (property.id === 'style' && styleId !== first && sample !== first) continue;
            cases++;
            applied.add(property.id);
            const edit = property.edit({ clip: a, track }, sample);
            const edited = run(timeline, edit, CONTEXT);
            // A sample that changes nothing proves nothing.
            if (JSON.stringify(edited) === unedited) {
              ineffective.push(`${property.id} @ ${owner} (${styleId ?? 'no style'})`);
            }
            const after = snapshotOf({ ...state, timeline: edited }, a, b, new Set());
            const differs = changed(before, after);
            if (differs.length > 0) note(property.id, owner, differs);
          }
        }
      }
    }
  }
  // The thumbnail's style and options, in each thumbnail style: no clip may change.
  const base = pairOf(newTimeline(), CONTEXT, 'element:pp', null);
  const plain = world(base.timeline);
  for (const style of STYLES.stylesOf('thumbnail')) {
    const styled = {
      ...plain,
      thumbnail: { ...plain.thumbnail, styleId: style.id, options: defaultOptions(style.options) },
    };
    const before = snapshotOf(styled, base.a, base.b, new Set());
    for (const property of thumbnailProperties(STYLES)) {
      if (!property.applies(styled.thumbnail, STYLES)) continue;
      for (const sample of property.samples(styled.thumbnail, STYLES)) {
        cases++;
        appliedThumbnail.add(property.id);
        const thumbnail = property.edit(styled.thumbnail, sample, STYLES);
        if (JSON.stringify(thumbnail) === JSON.stringify(styled.thumbnail)) {
          ineffective.push(`${property.id} @ thumbnail (${style.id})`);
        }
        const after = snapshotOf({ ...styled, thumbnail }, base.a, base.b, new Set());
        // The thumbnail itself is what was edited.
        before.delete('thumbnail');
        after.delete('thumbnail');
        const differs = changed(before, after);
        if (differs.length > 0) note(property.id, 'thumbnail', differs);
        before.set('thumbnail', '');
      }
    }
  }
  for (const edit of PROJECT_EDITS) {
    const applier = PROJECT_APPLIERS[edit.id];
    if (applier === undefined || typeof applier === 'string') continue;
    cases++;
    const result = applier(plain, CONTEXT, { a: base.a, b: base.b });
    // An edit that changes nothing proves nothing (a value that is already the default).
    if (JSON.stringify(result.state) === JSON.stringify(plain)) ineffective.push(edit.id);
    const exempt = new Set(result.mayChange);
    const before = snapshotOf(plain, base.a, base.b, exempt);
    const after = snapshotOf(result.state, base.a, base.b, exempt);
    if (result.thumbnail === true) {
      before.delete('thumbnail');
      after.delete('thumbnail');
    }
    const differs = changed(before, after);
    if (differs.length > 0) note(edit.id, 'project', differs);
  }
  return { violations, cases, ineffective, applied, appliedThumbnail };
}

describe('clip independence', () => {
  let found: Found;
  const known = new Map(KNOWN_VIOLATIONS.map((entry) => [keyOf(entry), entry]));

  // Run once, here rather than while the file is collected, so that a failure is a failed test.
  beforeAll(() => {
    found = findViolations();
  }, 120_000);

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

  it('applies every property of the catalogue, and of the thumbnail, to something', () => {
    const never = clipProperties(STYLES)
      .map((property) => property.id)
      .filter((id) => !found.applied.has(id));
    expect(never).toEqual([]);
    const neverThumbnail = thumbnailProperties(STYLES)
      .map((property) => property.id)
      .filter((id) => !found.appliedThumbnail.has(id));
    expect(neverThumbnail).toEqual([]);
  });

  it('edits with every sample, and every project edit changes something', () => {
    expect(found.ineffective).toEqual([]);
  });

  it('lists a violation only for what is still shared, with what it changes, and misses none', () => {
    const unlisted = [...found.violations.values()].filter((entry) => !known.has(keyOf(entry)));
    expect(
      unlisted.map((entry) => `${keyOf(entry)} changed ${[...entry.changes].join(', ')}`),
      'edits that change another clip (fix them, or list them in clip-independence.known.ts)',
    ).toEqual([]);
    const stale = [...known.values()].filter((entry) => !found.violations.has(keyOf(entry)));
    expect(
      stale.map((entry) => keyOf(entry)),
      'listed violations that no longer happen (delete them from clip-independence.known.ts)',
    ).toEqual([]);
    // What changes is what is listed: a known violation must not hide a new one.
    const differing = [...known.values()].flatMap((entry) => {
      const seen = [...(found.violations.get(keyOf(entry))?.changes ?? [])].sort();
      const listed = [...entry.changes].sort();
      return JSON.stringify(seen) === JSON.stringify(listed)
        ? []
        : [`${keyOf(entry)}: changes ${seen.join(', ')}; listed ${listed.join(', ')}`];
    });
    expect(differing, 'what a listed violation changes').toEqual([]);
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

  it.each<PropertyOwner>([...OF_A_PLAY, 'fail', 'element:pp', 'element:text'])(
    'gives a clip a play of its own: %s',
    (owner) => {
      const { timeline, a, b } = pairOf(newTimeline(), CONTEXT, owner, null);
      const before = withSecondPlay(timeline);
      const after = toSecondPlay(before, a.id);
      const none = new Set<string>();
      expect(
        changed(snapshotOf(world(before), a, b, none), snapshotOf(world(after), a, b, none)),
      ).toEqual([]);
      const own = (value: EditTimeline) =>
        snapshotOf(world(value), b, a, none).get(`${owner}|${a.id}`);
      expect(own(after)).not.toBe(own(before));
      expect(own(after)).toContain('"play":2');
    },
  );

  it('keeps the known list free of private identifiers', () => {
    for (const entry of KNOWN_VIOLATIONS) {
      expect(entry.reason).not.toMatch(/\b[A-Z]{1,3}-\d+\b/);
      expect(entry.reason.length).toBeGreaterThan(20);
    }
  });
});
