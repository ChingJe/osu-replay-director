// A project that follows a look, against a model: whatever order the folder is saved, looked back
// at and applied again in, and whatever the person changes meanwhile, every clip of the link holds,
// for each unit of comparison, the version shown where the person changed nothing and the
// person's value where they did, and nothing that is not of the link is touched.
import { describe, expect, it } from 'vitest';
import { random } from '../../../test-support/random.ts';
import type { Rng } from '../../../test-support/random.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import type { EditTimeline, ElementClip, SceneClip, VideoClip } from '../src/edit/edit-timeline.ts';
import { followLook, placesOfTracks } from '../src/edit/look-follow.ts';
import type { LookProject } from '../src/edit/look-follow.ts';
import {
  PLACES,
  draftId,
  givenBy,
  inputOf,
  projectIn,
  versionOf,
} from '../../../test-support/look-follow-fixtures.ts';
import type { Place, Version, VersionSpec } from '../../../test-support/look-follow-fixtures.ts';

const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;

/** What a version of the folder is made of, at random; the values it sets are below 41, the person's above. */
function randomSpec(rng: Rng): VersionSpec {
  const places = Object.fromEntries(
    PLACES.map((place) => [
      place,
      {
        sizeDefault: pick(rng, [10, 20, 30]),
        sizeMax: pick(rng, [45, 50, 100]),
        hasGlow: rng() < 0.7,
        box: pick(rng, [200, 300]),
      },
    ]),
  ) as VersionSpec['places'];
  const sizes: VersionSpec['layout']['sizes'] = {};
  const accents: VersionSpec['layout']['accents'] = {};
  for (const place of PLACES) {
    if (rng() < 0.5) sizes[place] = pick(rng, [5, 10, 20, 25, 35, 40]);
    if (rng() < 0.3) accents[place] = pick(rng, ['#aa0000', '#00aa00', '#0000aa']);
  }
  const boxes: VersionSpec['layout']['boxes'] = {};
  for (const type of ['combo', 'pp'] as const) {
    if (rng() < 0.5) {
      boxes[type] = {
        x: pick(rng, [10, 50, 90]),
        y: pick(rng, [100, 200]),
        width: 200,
        height: 100,
      };
    }
  }
  return {
    places,
    layout: {
      accent: pick(rng, ['#111111', '#222222', '#333333', '#444444']),
      sizes,
      boxes,
      accents,
    },
  };
}

/** The units of comparison of a clip, a card, a new-card look or the thumbnail. */
type Unit = 'size' | 'glow' | 'accent' | 'box';

/** A thing of the project the model follows. */
interface Target {
  name: string;
  place: Place;
  units: readonly Unit[];
  read(project: LookProject, unit: Unit): unknown;
  write(project: LookProject, unit: Unit, value: unknown): LookProject;
}

function withClip(
  project: LookProject,
  id: string,
  change: (clip: ElementClip | SceneClip) => ElementClip | SceneClip,
): LookProject {
  const video = project.timeline.video.map((track) => ({
    ...track,
    clips: track.clips.map((clip) =>
      clip.id === id && (clip.kind === 'element' || clip.kind === 'scene') ? change(clip) : clip,
    ),
  }));
  return { ...project, timeline: { ...project.timeline, video } as EditTimeline };
}

const clipOf = (project: LookProject, id: string): ElementClip | SceneClip =>
  project.timeline.video
    .flatMap((track) => track.clips)
    .find(
      (clip): clip is ElementClip | SceneClip =>
        clip.id === id && (clip.kind === 'element' || clip.kind === 'scene'),
    )!;

/** A clip or card of the time line as a target; the card has no box. */
function clipTarget(id: string, place: Place, withBox: boolean): Target {
  return {
    name: id,
    place,
    units: withBox ? ['size', 'glow', 'accent', 'box'] : ['size', 'glow', 'accent'],
    read: (project, unit) => {
      const clip = clipOf(project, id);
      if (unit === 'accent') return clip.theme.accent;
      if (unit === 'box') return (clip as ElementClip).transform.rect;
      return clip.options[unit];
    },
    write: (project, unit, value) =>
      withClip(project, id, (clip) => {
        if (unit === 'accent')
          return { ...clip, theme: { ...clip.theme, accent: value as string } };
        if (unit === 'box') {
          const element = clip as ElementClip;
          return { ...element, transform: { ...element.transform, rect: value as never } };
        }
        return { ...clip, options: { ...clip.options, [unit]: value as never } };
      }),
  };
}

const sceneTarget: Target = {
  name: 'new-card look',
  place: 'cards/results',
  units: ['size', 'glow', 'accent'],
  read: (project, unit) =>
    unit === 'accent'
      ? project.scenes.results[0]!.theme.accent
      : project.scenes.results[0]!.options[unit],
  write: (project, unit, value) => {
    const first = project.scenes.results[0]!;
    const next =
      unit === 'accent'
        ? { ...first, theme: { ...first.theme, accent: value as string } }
        : { ...first, options: { ...first.options, [unit]: value as never } };
    return {
      ...project,
      scenes: { ...project.scenes, results: [next, ...project.scenes.results.slice(1)] },
    };
  },
};

const thumbnailTarget: Target = {
  name: 'thumbnail',
  place: 'thumbnail',
  units: ['size', 'glow', 'accent'],
  read: (project, unit) =>
    unit === 'accent'
      ? project.thumbnail.theme.accent
      : (project.thumbnail.options as Record<string, unknown>)[unit],
  write: (project, unit, value) => ({
    ...project,
    thumbnail:
      unit === 'accent'
        ? { ...project.thumbnail, theme: { ...project.thumbnail.theme, accent: value as string } }
        : {
            ...project.thumbnail,
            options: { ...project.thumbnail.options, [unit]: value as never },
          },
  }),
};

/** What `version` gives `unit` of a thing at `place`: the value the clip holds when the person changed nothing. */
function given(version: Version, place: Place, unit: Unit): unknown {
  const { layout, places } = version.spec;
  switch (unit) {
    case 'size':
      return layout.sizes[place] ?? places[place].sizeDefault;
    case 'glow':
      return places[place].hasGlow ? false : undefined;
    case 'accent':
      return layout.accents[place] ?? layout.accent;
    case 'box':
      return layout.boxes[place === 'styles/combo' ? 'combo' : 'pp'] ?? null;
  }
}

const UNIT_NAME: Record<Unit, string> = {
  size: 'options.size',
  glow: 'options.glow',
  accent: 'theme.accent',
  box: 'place',
};

/** A value for `unit` that no version gives (the versions set sizes up to 40 and accents from a fixed list). */
function personsValue(unit: Unit, count: number, sizeMax: number): unknown {
  switch (unit) {
    case 'size':
      return Math.min(sizeMax, 41 + (count % 9));
    case 'glow':
      return true;
    case 'accent':
      return `#ee00${String(10 + (count % 80))}`;
    case 'box':
      return { x: 300 + count, y: 300, width: 200, height: 100 };
  }
}

interface World {
  project: LookProject;
  versions: Version[];
  shown: Version;
  /** The version applied last: the base of the next merge. */
  applied: Version;
  /** What the person set, by target and unit. */
  persons: Map<string, unknown>;
  targets: Target[];
  count: number;
}

const LINK = 'a';

function start(rng: Rng): World {
  const v1 = versionOf(LINK, 1, randomSpec(rng));
  const project = projectIn(v1);
  const comboClips = elementClipsOf(project.timeline).filter((clip) => clip.type === 'combo');
  const ppClips = elementClipsOf(project.timeline).filter((clip) => clip.type === 'pp');
  const card = project.timeline.video
    .flatMap((track) => track.clips)
    .find((clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'results');
  const targets: Target[] = [
    clipTarget(comboClips[0]!.id, 'styles/combo', true),
    clipTarget(ppClips[0]!.id, 'styles/pp', true),
    sceneTarget,
    thumbnailTarget,
  ];
  if (card !== undefined) targets.push(clipTarget(card.id, 'cards/results', false));
  return { project, versions: [v1], shown: v1, applied: v1, persons: new Map(), targets, count: 0 };
}

/** A box the person gave a clip, and the natural width of the style it had then. */
interface SizedBox {
  rect: { x: number; y: number; width: number; height: number };
  natural: number;
}

const keyOf = (target: Target, unit: Unit): string => `${target.name}:${unit}`;

/** The value `unit` of `target` must hold in `world`: the person's where they set one, else the version shown. */
function expectedValue(world: World, target: Target, unit: Unit): unknown {
  const key = keyOf(target, unit);
  if (world.persons.has(key)) {
    // A value the shown version cannot take is kept for a version that can (the clip draws the default).
    if (unit === 'glow' && !world.shown.spec.places[target.place].hasGlow) return undefined;
    // A size the version shown does not accept is drawn as its default (and kept for another).
    const spec = world.shown.spec.places[target.place];
    if (unit === 'size' && (world.persons.get(key) as number) > spec.sizeMax)
      return spec.sizeDefault;
    if (unit === 'box') {
      // The box the person sized goes with the style's own size; it is near the left edge and above the middle.
      const { rect, natural } = world.persons.get(key) as SizedBox;
      return { ...rect, width: (rect.width * spec.box) / natural };
    }
    return world.persons.get(key);
  }
  return given(world.shown, target.place, unit);
}

function check(world: World, where: string): void {
  for (const target of world.targets) {
    for (const unit of target.units) {
      expect(target.read(world.project, unit), `${where}: ${target.name} ${unit}`).toEqual(
        expectedValue(world, target, unit),
      );
    }
  }
}

/** What the people are told is Modified: each unit set by the person that the shown version gives otherwise. */
function expectedModified(world: World): string[] {
  const names = new Set<string>();
  for (const target of world.targets) {
    for (const unit of target.units) {
      const key = keyOf(target, unit);
      if (!world.persons.has(key)) continue;
      if (unit === 'glow' && !world.shown.spec.places[target.place].hasGlow) continue;
      if (expectedValue(world, target, unit) !== given(world.shown, target.place, unit)) {
        names.add(UNIT_NAME[unit]);
      }
    }
  }
  return [...names].sort();
}

function follow(world: World, to: Version, mode: 'merge' | 'replace'): void {
  const out = followLook(world.project, inputOf(world.versions, world.applied, to, mode));
  world.project = out.project;
  world.shown = to;
  world.applied = to;
  if (mode === 'replace') world.persons.clear();
}

/** One step of a random history. */
function step(world: World, rng: Rng): string {
  const roll = rng();
  if (roll < 0.3) {
    const next = versionOf(LINK, world.versions.length + 1, randomSpec(rng));
    world.versions.push(next);
    follow(world, next, 'merge');
    return `save ${next.n}`;
  }
  if (roll < 0.55) {
    const to = pick(rng, world.versions);
    follow(world, to, 'merge');
    return `show ${to.n}`;
  }
  if (roll < 0.9) {
    const target = pick(rng, world.targets);
    // An option the version shown lacks cannot be set.
    const settable = target.units.filter(
      (unit) => unit !== 'glow' || world.shown.spec.places[target.place].hasGlow,
    );
    const unit = pick(rng, settable);
    world.count++;
    const value = personsValue(unit, world.count, world.shown.spec.places[target.place].sizeMax);
    world.project = target.write(world.project, unit, value);
    world.persons.set(
      keyOf(target, unit),
      unit === 'box' ? { rect: value, natural: world.shown.spec.places[target.place].box } : value,
    );
    return `person ${target.name} ${unit}`;
  }
  follow(world, world.shown, 'replace');
  return 'apply folder changes';
}

/**
 * `value` without the reserved keys a clip keeps values under (`zKept…`): they are never drawn,
 * listed or compared, and a first trip to a version that cannot take a value (or to a thumbnail's
 * data options, which are kept whatever they hold) adds them, so they are what a trip may leave.
 */
function withoutReserved(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value), function (this: unknown, key: string, entry: unknown) {
    return /^zKept/.test(key) ? undefined : entry;
  });
}

describe('a project that follows a look', () => {
  it('holds, at every step, the version shown or the person’s value, for every unit', () => {
    let steps = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rng = random(7_000 + seed);
      const world = start(rng);
      check(world, `seed ${seed} start`);
      const log: string[] = [];
      for (let i = 0; i < 30; i++) {
        log.push(step(world, rng));
        check(world, `seed ${seed} after ${log.join(', ')}`);
        const told = followLook(
          world.project,
          inputOf(world.versions, world.applied, world.shown, 'compare'),
        );
        expect([...told.modified].sort(), `seed ${seed} modified after ${log.join(', ')}`).toEqual(
          expectedModified(world),
        );
        steps++;
      }
    }
    expect(steps).toBe(1200);
  });

  it('gives exactly the project there was after looking at other versions and back', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rng = random(9_000 + seed);
      const world = start(rng);
      for (let i = 0; i < 6; i++) step(world, rng);
      const before = structuredClone(world.project);
      const home = world.shown;
      const trip = Array.from({ length: 1 + Math.floor(rng() * 5) }, () =>
        pick(rng, world.versions),
      );
      for (const version of [...trip, home]) follow(world, version, 'merge');
      expect(
        withoutReserved(world.project),
        `seed ${seed} via ${trip.map((v) => v.n).join(', ')}`,
      ).toEqual(withoutReserved(before));
    }
  });

  it('changes nothing that is not of the link, whatever the folder and the person do', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const rng = random(11_000 + seed);
      const world = start(rng);
      // A combo clip in a built-in style on a track of its own, and a card in a built-in style.
      const stranger = structuredClone(
        elementClipsOf(world.project.timeline).find((clip) => clip.type === 'combo')!,
      ) as ElementClip;
      stranger.id = 'stranger';
      stranger.styleId = 'builtin:combo.arc';
      stranger.options = { x: 1 };
      stranger.theme = { ...stranger.theme, accent: '#abcdef' };
      const timeline: EditTimeline = {
        ...world.project.timeline,
        video: [
          ...world.project.timeline.video,
          {
            id: 'strangers',
            name: 'Strangers',
            group: null,
            locked: false,
            kind: 'video',
            disabled: false,
            clips: [stranger as VideoClip],
            transitions: [],
          },
        ],
      };
      world.project = { ...world.project, timeline };
      const strangers = (project: LookProject) =>
        project.timeline.video.find((track) => track.id === 'strangers');
      const before = structuredClone(strangers(world.project));
      for (let i = 0; i < 25; i++) {
        step(world, rng);
        expect(strangers(world.project), `seed ${seed} step ${i}`).toEqual(before);
      }
    }
  });

  it('draws a clip of the family that no track of the layout names in the version shown, values kept', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const rng = random(13_000 + seed);
      const world = start(rng);
      const clip = structuredClone(
        elementClipsOf(world.project.timeline).find((entry) => entry.type === 'combo')!,
      ) as ElementClip;
      clip.id = 'loose';
      // In the style's own place: a box of its own would go with the style's size.
      clip.transform.rect = null;
      const timeline: EditTimeline = {
        ...world.project.timeline,
        video: [
          ...world.project.timeline.video,
          {
            id: 'mine',
            name: 'Mine',
            group: 'g',
            locked: true,
            kind: 'video',
            disabled: true,
            clips: [clip as VideoClip],
            transitions: [],
          },
        ],
        groups: [
          ...world.project.timeline.groups,
          { id: 'g', name: 'G', collapsed: true, kind: 'video' } as never,
        ],
      };
      world.project = { ...world.project, timeline };
      for (let i = 0; i < 20; i++) {
        step(world, rng);
        const found = clipOf(world.project, 'loose');
        // Its style follows the folder whatever its track; its values are what carrying gives, never the layout's.
        expect(found.styleId, `seed ${seed} step ${i}`).toBe(
          draftId(LINK, 'styles/combo', world.shown.n),
        );
        expect(found.theme).toEqual(clip.theme);
        expect((found as ElementClip).transform).toEqual(clip.transform);
      }
    }
  });
});

/** A version of the folder with the track of the pp element taken out, or kept. */
function withPpTrack(n: number, spec: VersionSpec, has: boolean): Version {
  const made = versionOf(LINK, n, spec);
  if (has) return made;
  const tracks = made.parts.tracks!;
  return {
    ...made,
    parts: {
      ...made.parts,
      tracks: {
        ...tracks,
        video: tracks.video.filter((entry) => !('clips' in entry && entry.id === 'pp')),
      },
    },
  };
}

const hasPpTrack = (project: LookProject): boolean =>
  project.timeline.video.some((track) => track.id === 'pp');

/** The project without the pp track, as the person's deleting it leaves it. */
const withoutPpTrack = (project: LookProject): LookProject => ({
  ...project,
  timeline: {
    ...project.timeline,
    video: project.timeline.video.filter((track) => track.id !== 'pp'),
  },
});

describe('the tracks of a project that follows a look', () => {
  /**
   * The model: the track of the pp element is in the project when the link has put it there and
   * the person has not deleted it since; the link puts it there once only (when a version it
   * applies has it and it was never given), and `Apply folder changes` puts it back; undoing the
   * person's deleting brings it back too.
   */
  it('adds the track of a place once only, whatever the folder and the person do', () => {
    let steps = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rng = random(15_000 + seed);
      const v1 = withPpTrack(1, randomSpec(rng), rng() < 0.5);
      const versions = [v1];
      let applied = v1;
      let shown = v1;
      let project = projectIn(v1);
      let given = givenBy(v1);
      let present = hasPpTrack(project);
      let everGiven = present;
      let undo: { project: LookProject; present: boolean } | null = null;
      const log: string[] = [];
      const move = (to: Version, mode: 'merge' | 'replace'): void => {
        const input = inputOf(versions, applied, to, mode, given);
        const out = followLook(project, input);
        project = out.project;
        given = new Set([
          ...given,
          ...out.gave,
          ...(mode === 'replace' ? placesOfTracks(to.parts, input.placeOf) : []),
        ]);
        const gives = to.parts.tracks!.video.some((entry) => 'clips' in entry && entry.id === 'pp');
        if (gives && !present && (mode === 'replace' || !everGiven)) {
          present = true;
          everGiven = true;
        } else if (gives && mode === 'replace') everGiven = true;
        applied = to;
        shown = to;
      };
      for (let i = 0; i < 30; i++) {
        const roll = rng();
        if (roll < 0.25) {
          const next = withPpTrack(versions.length + 1, randomSpec(rng), rng() < 0.5);
          versions.push(next);
          move(next, 'merge');
          log.push(`save ${next.n}${hasPpTrack(projectIn(next)) ? '' : ' (lean)'}`);
          undo = null;
        } else if (roll < 0.55) {
          const to = pick(rng, versions);
          move(to, 'merge');
          log.push(`show ${to.n}`);
          undo = null;
        } else if (roll < 0.75) {
          if (present) {
            undo = { project, present };
            project = withoutPpTrack(project);
            present = false;
          }
          log.push('delete pp');
        } else if (roll < 0.9) {
          if (undo !== null) {
            project = undo.project;
            present = undo.present;
            undo = null;
          }
          log.push('undo');
        } else {
          move(shown, 'replace');
          undo = null;
          log.push('apply folder changes');
        }
        expect(hasPpTrack(project), `seed ${seed} after ${log.join(', ')}`).toBe(present);
        steps++;
      }
    }
    expect(steps).toBe(1200);
  });

  it('brings a track back when the folder drops the element and brings it back, never after the person deleted it', () => {
    const rng = random(77);
    const spec = randomSpec(rng);
    const v1 = withPpTrack(1, spec, true);
    const v2 = withPpTrack(2, spec, false);
    const v3 = withPpTrack(3, spec, true);
    const versions = [v1, v2, v3];
    // Nobody deleted it: it is there all along.
    let project = projectIn(v1);
    let given = givenBy(v1);
    for (const [base, to] of [
      [v1, v2],
      [v2, v3],
    ] as const) {
      const out = followLook(project, inputOf(versions, base, to, 'merge', given));
      project = out.project;
      given = new Set([...given, ...out.gave]);
      expect(hasPpTrack(project)).toBe(true);
    }
    // The person deleted it while the folder had dropped the element: v3 does not bring it back.
    project = withoutPpTrack(projectIn(v1));
    given = givenBy(v1);
    const dropped = followLook(project, inputOf(versions, v1, v2, 'merge', given));
    expect(hasPpTrack(dropped.project)).toBe(false);
    const back = followLook(dropped.project, inputOf(versions, v2, v3, 'merge', given));
    expect(hasPpTrack(back.project)).toBe(false);
    expect(back.gave).toEqual([]);
  });

  it('adds a track only while the project holds something of the link', () => {
    const rng = random(78);
    const spec = randomSpec(rng);
    const lean = withPpTrack(1, spec, false);
    const full = withPpTrack(2, spec, true);
    const versions = [lean, full];
    const mine = projectIn(lean);
    // Drawn in a style of the link: the track of the new place is added.
    const added = followLook(mine, inputOf(versions, lean, full, 'merge', givenBy(lean)));
    expect(hasPpTrack(added.project)).toBe(true);
    expect(added.gave).toEqual(['styles/pp']);
    // Every clip, card and the thumbnail drawn in a style that is not the link's: nothing is added.
    const strangers = projectIn(lean);
    const otherLook = {
      ...strangers,
      timeline: {
        ...strangers.timeline,
        video: strangers.timeline.video.map((track) => ({
          ...track,
          clips: track.clips.map((clip) =>
            clip.kind === 'element' || clip.kind === 'scene'
              ? {
                  ...clip,
                  styleId: `builtin:${clip.kind === 'scene' ? clip.scene : clip.type}.arc`,
                }
              : clip,
          ),
        })),
      } as EditTimeline,
      scenes: Object.fromEntries(
        Object.entries(strangers.scenes).map(([kind, looks]) => [
          kind,
          (looks as { styleId: string }[]).map((look) => ({
            ...look,
            styleId: `builtin:${kind}.arc`,
          })),
        ]),
      ) as LookProject['scenes'],
      thumbnail: { ...strangers.thumbnail, styleId: 'builtin:thumbnail.arc' },
    };
    const none = followLook(otherLook, inputOf(versions, lean, full, 'merge', givenBy(lean)));
    expect(none.added).toEqual([]);
    expect(none.gave).toEqual([]);
    expect(hasPpTrack(none.project)).toBe(false);
  });
});
