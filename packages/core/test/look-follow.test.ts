// Putting a version of a look in a project that follows it (`followLook`): the style and the values
// are told apart, a clip stands on its own, and what the person changed stays theirs.
import { describe, expect, it } from 'vitest';
import { styledClipsOf } from '../src/edit/card-look.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import type { EditTimeline, ElementClip, SceneClip, VideoClip } from '../src/edit/edit-timeline.ts';
import { followLook } from '../src/edit/look-follow.ts';
import { EDIT_LIMITS } from '../src/edit/limits.ts';
import { KEPT_BOX_KEY } from '../src/styles/kept-options.ts';
import { boxAfterStyleChange } from '../src/styles/reference-frame.ts';
import { CTX, ok } from './edit-ops-fixtures.ts';
import type { SceneChoice } from '../src/style-packs/scene-styles.ts';
import type { LookProject } from '../src/edit/look-follow.ts';
import {
  PLACES,
  draftId,
  inputOf,
  projectIn,
  versionOf,
} from '../../../test-support/look-follow-fixtures.ts';
import type { Version, VersionSpec } from '../../../test-support/look-follow-fixtures.ts';

const SPEC: VersionSpec = {
  places: Object.fromEntries(
    PLACES.map((place) => [place, { sizeDefault: 10, sizeMax: 100, hasGlow: true, box: 200 }]),
  ) as VersionSpec['places'],
  layout: { accent: '#112233', sizes: {}, boxes: {}, accents: {} },
};
const spec = (change: (copy: VersionSpec) => void): VersionSpec => {
  const copy = structuredClone(SPEC);
  change(copy);
  return copy;
};
const BOX = { x: 50, y: 60, width: 200, height: 100 };

const combo = (project: LookProject): ElementClip =>
  elementClipsOf(project.timeline).find((clip) => clip.type === 'combo')!;
const pp = (project: LookProject): ElementClip =>
  elementClipsOf(project.timeline).find((clip) => clip.type === 'pp')!;
const results = (project: LookProject): SceneClip =>
  styledClipsOf(project.timeline).find(
    (clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'results',
  )!;

/** `project` with the element clip `id` changed. */
function edit(
  project: LookProject,
  id: string,
  change: (clip: ElementClip) => ElementClip,
): LookProject {
  const video = project.timeline.video.map((track) => ({
    ...track,
    clips: track.clips.map((clip) => (clip.id === id ? change(clip as ElementClip) : clip)),
  }));
  return { ...project, timeline: { ...project.timeline, video } as EditTimeline };
}

/** Moves a project from `a` to `b` of `versions`. */
function follow(
  project: LookProject,
  versions: readonly Version[],
  a: Version | null,
  b: Version,
  mode: 'merge' | 'replace' | 'compare' = 'merge',
) {
  return followLook(project, inputOf(versions, a, b, mode));
}

const v1 = versionOf('a', 1, SPEC);

describe('the style and the values are told apart', () => {
  it('draws every clip of the family in the version shown, and merges the values of the layout', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.accent = '#445566')),
    );
    const out = follow(projectIn(v1), [v1, v2], v1, v2);
    expect(combo(out.project).styleId).toBe(draftId('a', 'styles/combo', 2));
    expect(combo(out.project).theme.accent).toBe('#445566');
    expect(results(out.project).styleId).toBe(draftId('a', 'cards/results', 2));
    expect(out.project.thumbnail.styleId).toBe(draftId('a', 'thumbnail', 2));
    expect(out.project.scenes.results[0]!.styleId).toBe(draftId('a', 'cards/results', 2));
    expect(out.modified).toEqual([]);
  });

  it('draws a clip of the family on a track the layout does not name in the style, and leaves its values', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.accent = '#445566')),
    );
    const base = projectIn(v1);
    const loose = structuredClone(combo(base));
    loose.id = 'loose';
    const project: LookProject = {
      ...base,
      timeline: {
        ...base.timeline,
        video: [
          ...base.timeline.video,
          {
            id: 'mine',
            name: 'Mine',
            group: null,
            locked: true,
            kind: 'video',
            disabled: true,
            clips: [loose as VideoClip],
            transitions: [],
          },
        ],
      },
    };
    const out = follow(project, [v1, v2], v1, v2);
    const found = elementClipsOf(out.project.timeline).find((clip) => clip.id === 'loose')!;
    expect(found.styleId).toBe(draftId('a', 'styles/combo', 2));
    expect(found.theme).toEqual(loose.theme);
    expect(found.transform).toEqual(loose.transform);
  });

  it('never touches a clip that is not of the link, byte for byte', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.accent = '#445566')),
    );
    const base = projectIn(v1);
    const stranger = structuredClone(combo(base));
    stranger.id = 'stranger';
    stranger.styleId = 'builtin:combo.arc';
    const project: LookProject = {
      ...base,
      timeline: {
        ...base.timeline,
        video: base.timeline.video.map((track) =>
          track.clips.some((clip) => clip.id === combo(base).id)
            ? { ...track, clips: [...track.clips, stranger as VideoClip] }
            : track,
        ),
      },
    };
    const before = JSON.stringify(stranger);
    const out = follow(project, [v1, v2], v1, v2);
    const after = elementClipsOf(out.project.timeline).find((clip) => clip.id === 'stranger')!;
    expect(JSON.stringify(after)).toBe(before);
    expect(after).toBe(stranger);
  });

  it('gives back the same project when nothing changes', () => {
    const project = projectIn(v1);
    const again = versionOf('a', 2, SPEC);
    // The same values in another version of the styles: only the styles are drawn again.
    const out = follow(project, [v1, again], v1, again);
    expect(out.project).not.toBe(project);
    const second = follow(out.project, [v1, again], again, again);
    expect(second.project).toBe(out.project);
    expect(second.modified).toEqual([]);
  });

  it('changes only the styles when no version was applied before', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.accent = '#445566')),
    );
    const out = follow(projectIn(v1), [v1, v2], null, v2);
    expect(combo(out.project).styleId).toBe(draftId('a', 'styles/combo', 2));
    expect(combo(out.project).theme.accent).toBe('#112233');
  });
});

describe('what the person changed stays theirs', () => {
  it('takes the new value for an option left alone and keeps the one the person set, told as modified', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.sizes = { 'styles/combo': 30, 'styles/pp': 30 })),
    );
    const base = projectIn(v1);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
    }));
    const out = follow(mine, [v1, v2], v1, v2);
    expect(combo(out.project).options.size).toBe(44);
    expect(pp(out.project).options.size).toBe(30);
    expect(out.modified).toEqual(['options.size']);
    expect(out.modifiedClips).toBe(1);
  });

  it('merges the theme value by value: a changed font does not stop the new accent', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.accent = '#445566')),
    );
    const base = projectIn(v1);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      theme: { ...clip.theme, fonts: { ...clip.theme.fonts, display: 'inter' } },
    }));
    const out = follow(mine, [v1, v2], v1, v2);
    expect(combo(out.project).theme.accent).toBe('#445566');
    expect(combo(out.project).theme.fonts.display).toBe('inter');
    expect(out.modified).toEqual(['theme.fonts.display']);
  });

  it('keeps where the person put a clip, and moves one they left', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.boxes = { combo: BOX, pp: BOX })),
    );
    const base = projectIn(v1);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      transform: { ...clip.transform, rect: { x: 5, y: 5, width: 200, height: 100 } },
    }));
    const out = follow(mine, [v1, v2], v1, v2);
    expect(combo(out.project).transform.rect).toEqual({ x: 5, y: 5, width: 200, height: 100 });
    expect(pp(out.project).transform.rect).toEqual(BOX);
    expect(out.modified).toEqual(['place']);
  });

  it('puts a clip at the box the layout gives even when the style’s natural size changed', () => {
    const wide = spec((s) => {
      s.layout.boxes = { combo: BOX };
      s.places['styles/combo'].box = 300;
    });
    const v2 = versionOf('a', 2, wide);
    const v0 = versionOf(
      'a',
      1,
      spec((s) => (s.layout.boxes = { combo: { ...BOX, x: 7 } })),
    );
    const out = follow(projectIn(v0), [v0, v2], v0, v2);
    expect(combo(out.project).transform.rect).toEqual(BOX);
  });

  it('leaves a clip nobody moved at the box the layout gives when only the style’s natural size changes', () => {
    const boxed = spec((s) => (s.layout.boxes = { combo: BOX }));
    const wide = structuredClone(boxed);
    wide.places['styles/combo'].box = 300;
    const moved = structuredClone(wide);
    moved.layout.boxes = { combo: { ...BOX, x: 90 } };
    const [a, b, c] = [boxed, wide, moved].map((one, index) => versionOf('a', index + 1, one)) as [
      Version,
      Version,
      Version,
    ];
    const versions = [a, b, c];
    const resized = follow(projectIn(a), versions, a, b);
    expect(combo(resized.project).transform.rect).toEqual(BOX);
    expect(combo(resized.project).options[KEPT_BOX_KEY]).toBeUndefined();
    expect(follow(resized.project, versions, b, b, 'compare').modified).toEqual([]);
    const next = follow(resized.project, versions, b, c);
    expect(combo(next.project).transform.rect).toEqual({ ...BOX, x: 90 });
  });

  it('does the same for a clip of an older version than the one applied last', () => {
    const sized = (n: number, box: number) =>
      versionOf(
        'a',
        n,
        spec((s) => {
          s.layout.boxes = { combo: BOX };
          s.places['styles/combo'].box = box;
        }),
      );
    const versions = [sized(1, 200), sized(2, 300), sized(3, 300)];
    // As pasted from before version 2: versions 2 and 3 are alike, version 1 is not.
    const out = follow(projectIn(versions[0]!), versions, versions[1]!, versions[2]!);
    expect(combo(out.project).transform.rect).toEqual(BOX);
  });

  it('does not make a clip bigger that the person moved but did not size', () => {
    const boxed = spec((s) => (s.layout.boxes = { combo: BOX }));
    const wide = structuredClone(boxed);
    wide.places['styles/combo'].box = 300;
    const [a, b] = [versionOf('a', 1, boxed), versionOf('a', 2, wide)];
    const base = projectIn(a);
    const position = { value: [70, 30] as [number, number], keys: [] };
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      transform: { ...clip.transform, position },
    }));
    const out = follow(mine, [a, b], a, b);
    expect(combo(out.project).transform).toMatchObject({ rect: BOX, position });
    expect(out.modified).toEqual(['place']);
  });

  it.each<[string, [number, number | null][], number[]]>([
    [
      'one version changes both',
      [
        [200, 200],
        [300, 400],
      ],
      [1, 0, 1],
    ],
    [
      'one version takes the box out',
      [
        [200, 200],
        [300, null],
      ],
      [1, 0, 1],
    ],
    [
      'the box changes before the style',
      [
        [200, 200],
        [200, 400],
        [300, 400],
      ],
      [1, 2, 1, 0, 2],
    ],
    [
      'the box goes before the style changes',
      [
        [200, 200],
        [200, null],
        [300, null],
      ],
      [1, 2, 0],
    ],
  ])(
    'keeps the size of a clip the person only moved over many versions: %s',
    (_name, sizes, trip) => {
      const versions = sizes.map(([natural, width], index) =>
        versionOf(
          'a',
          index + 1,
          spec((s) => {
            s.places['styles/combo'].box = natural;
            s.layout.boxes = width === null ? {} : { combo: { ...BOX, width } };
          }),
        ),
      );
      const first = projectIn(versions[0]!);
      const position = { value: [70, 30] as [number, number], keys: [] };
      let project = edit(first, combo(first).id, (clip) => ({
        ...clip,
        transform: { ...clip.transform, position },
      }));
      let at = versions[0]!;
      for (const index of trip) {
        const to = versions[index]!;
        project = follow(project, versions, at, to).project;
        expect(combo(project).transform, `version ${to.n}`).toMatchObject({ rect: BOX, position });
        at = to;
      }
      // From here on the size is the person's too.
      const sized = edit(project, combo(project).id, (clip) => ({
        ...clip,
        transform: { ...clip.transform, rect: { ...BOX, width: 120 } },
      }));
      const other = versions.find(
        ({ spec: { places } }) => places['styles/combo'].box !== at.spec.places['styles/combo'].box,
      )!;
      const natural = (version: Version) => version.spec.places['styles/combo'].box;
      expect(combo(follow(sized, versions, at, other).project).transform.rect?.width).toBe(
        (120 * natural(other)) / natural(at),
      );
    },
  );

  it.each([
    ['its options are reset', { resetOptions: true }],
    ['its style is chosen again', { styleId: draftId('a', 'styles/combo', 2) }],
  ] as const)('keeps the size of a clip the person only moved after %s', (_name, change) => {
    const boxed = versionOf(
      'a',
      1,
      spec((s) => (s.layout.boxes = { combo: BOX })),
    );
    const wide = versionOf(
      'a',
      2,
      spec((s) => {
        s.places['styles/combo'].box = 300;
        s.layout.boxes = { combo: { ...BOX, width: 400 } };
      }),
    );
    const versions = [boxed, wide];
    const position = { value: [70, 30] as [number, number], keys: [] };
    const base = projectIn(boxed);
    const moved = edit(base, combo(base).id, (clip) => ({
      ...clip,
      transform: { ...clip.transform, position },
    }));
    const { project } = follow(moved, versions, boxed, wide);
    const { styles, placeOf } = inputOf(versions, boxed, wide).context;
    const boxOnStyleChange = (from: string, to: string) =>
      boxAfterStyleChange(placeOf(from), placeOf(to));
    const { timeline } = ok(
      project.timeline,
      { op: 'setLook', clips: [combo(project).id], ...change },
      { ...CTX, styles, boxOnStyleChange },
    );
    const back = follow({ ...project, timeline }, versions, wide, boxed).project;
    expect(combo(back).transform).toMatchObject({ rect: BOX, position });
    const other = ok(
      project.timeline,
      {
        op: 'setLook',
        clips: [combo(project).id],
        styleId: boxed.styles['styles/combo'].manifest.id,
      },
      { ...CTX, styles, boxOnStyleChange },
    );
    expect(combo({ ...project, timeline: other.timeline }).options).not.toHaveProperty(
      KEPT_BOX_KEY,
    );
  });

  it('keeps what the layout says of an option when only the style’s default changes', () => {
    const said = spec((s) => {
      for (const place of PLACES) s.layout.sizes[place] = 10;
    });
    const other = structuredClone(said);
    for (const place of PLACES) other.places[place].sizeDefault = 20;
    const [a, b] = [versionOf('a', 1, said), versionOf('a', 2, other)];
    const { project } = follow(projectIn(a), [a, b], a, b);
    const looks = [combo(project), results(project), project.scenes.results[0]!, project.thumbnail];
    expect(looks.map(({ options }) => options.size)).toEqual([10, 10, 10, 10]);
  });

  it.each([
    ['another default', 20],
    ['the default the person’s value is', 10],
  ])('keeps a value the person set to the style’s default when the style gets %s', (_name, now) => {
    const said = spec((s) => (s.layout.sizes = { 'styles/combo': 30, thumbnail: 30 }));
    const later = structuredClone(said);
    for (const place of PLACES) later.places[place].sizeDefault = now;
    later.layout.sizes = { 'styles/combo': 35, thumbnail: 35 };
    const [a, b] = [versionOf('a', 1, said), versionOf('a', 2, later)];
    const base = projectIn(a);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 10 },
    }));
    mine.thumbnail = { ...mine.thumbnail, options: { ...mine.thumbnail.options, size: 10 } };
    const out = follow(mine, [a, b], a, b);
    expect(combo(out.project).options.size).toBe(10);
    expect(out.project.thumbnail.options.size).toBe(10);
    expect(out.modified).toEqual(['options.size']);
  });

  it('tells nothing of a value the person changed to what the new version gives', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.sizes = { 'styles/combo': 30 })),
    );
    const base = projectIn(v1);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 30 },
    }));
    const out = follow(mine, [v1, v2], v1, v2);
    expect(combo(out.project).options.size).toBe(30);
    expect(out.modified).toEqual([]);
  });

  it('counts a value the person set that an older version gives as left alone (nothing records who set it)', () => {
    // At version 2 (size 30) the person sets 10, which is what version 1 gives: at version 1 the
    // clip holds 10, and when version 2 comes back it follows the folder to 30.
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.sizes = { 'styles/combo': 30 })),
    );
    const base = projectIn(v2);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 10 },
    }));
    const there = follow(mine, [v1, v2], v2, v1);
    expect(combo(there.project).options.size).toBe(10);
    const back = follow(there.project, [v1, v2], v1, v2);
    expect(combo(back.project).options.size).toBe(30);
  });

  it('forgets such a value also at a version that cannot take it', () => {
    const said = (n: number, change: (copy: VersionSpec) => void) =>
      versionOf('a', n, spec(change));
    const large = said(2, (s) => (s.layout.sizes = { 'styles/combo': 30 }));
    const narrow = said(3, (s) => {
      s.places['styles/combo'].sizeDefault = 5;
      s.places['styles/combo'].sizeMax = 8;
    });
    const versions = [v1, large, narrow];
    const base = projectIn(large);
    let project = edit(base, combo(base).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 10 },
    }));
    const sizes = [];
    for (const [from, to] of [
      [large, v1],
      [v1, narrow],
      [narrow, large],
    ] as const) {
      project = follow(project, versions, from, to).project;
      sizes.push(combo(project).options.size);
    }
    expect(sizes).toEqual([10, 5, 30]);
  });

  it('tells a value of the person’s that the style shown cannot take as theirs, and returns it when one can', () => {
    const roomy = versionOf(
      'a',
      2,
      spec((s) => (s.layout.sizes = { 'styles/combo': 20 })),
    );
    const narrow = versionOf(
      'a',
      3,
      spec((s) => {
        s.places['styles/combo'].sizeMax = 45;
        s.places['styles/combo'].sizeDefault = 20;
      }),
    );
    const base = projectIn(roomy);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 48 },
    }));
    const versions = [roomy, narrow];
    const squeezed = follow(mine, versions, roomy, narrow);
    // The version gives the default there (20), which is what the base gave: the clip still
    // keeps what the person set, for a version that can take it.
    expect(combo(squeezed.project).options.size).toBe(20);
    const again = follow(squeezed.project, versions, narrow, roomy);
    expect(combo(again.project).options.size).toBe(48);
  });

  it('merges the options and theme of a card, the new-card look and the thumbnail as it does a clip', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => {
        s.layout.sizes = { 'cards/results': 30, thumbnail: 30 };
        s.layout.accent = '#445566';
      }),
    );
    const base = projectIn(v1);
    const card = results(base);
    const video = base.timeline.video.map((track) => ({
      ...track,
      clips: track.clips.map((clip) =>
        clip.id === card.id ? { ...card, options: { ...card.options, size: 44 } } : clip,
      ),
    }));
    const project: LookProject = {
      ...base,
      timeline: { ...base.timeline, video } as EditTimeline,
      thumbnail: { ...base.thumbnail, options: { ...base.thumbnail.options, size: 44 } },
    };
    const out = follow(project, [v1, v2], v1, v2);
    expect(results(out.project).options.size).toBe(44);
    expect(out.project.thumbnail.options.size).toBe(44);
    expect(out.project.scenes.results[0]!.options.size).toBe(30);
    expect(results(out.project).theme.accent).toBe('#445566');
    expect(out.project.thumbnail.theme.accent).toBe('#445566');
    expect(out.modified).toEqual(['options.size']);
    expect(out.modifiedClips).toBe(2);
    // By the place of the folder, so that the studio can name the element.
    expect([...out.modifiedPlaces].sort((a, b) => a.place.localeCompare(b.place))).toEqual([
      { place: 'cards/results', items: ['options.size'] },
      { place: 'thumbnail', items: ['options.size'] },
    ]);
  });

  it('never gives a skin', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.accent = '#445566')),
    );
    const base = projectIn(v1);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      skinId: 'mine',
      ignoreBeatmapSkin: true,
    }));
    const out = follow(mine, [v1, v2], v1, v2);
    expect(combo(out.project).skinId).toBe('mine');
    expect(combo(out.project).ignoreBeatmapSkin).toBe(true);
    // A skin is no value of the look: it is never told as one the person changed.
    expect(out.modified).toEqual([]);
    const whole = follow(mine, [v1, v2], v1, v2, 'replace');
    expect(combo(whole.project).skinId).toBe('mine');
  });
});

describe('Apply folder changes and what Modified says', () => {
  it('gives the new version’s values whole, the person’s changes given up', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.sizes = { 'styles/combo': 30 })),
    );
    const base = projectIn(v1);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
      transform: { ...clip.transform, rect: BOX },
    }));
    const merged = follow(mine, [v1, v2], v1, v2);
    expect(merged.modified.sort()).toEqual(['options.size', 'place']);
    const whole = follow(merged.project, [v1, v2], v2, v2, 'replace');
    expect(combo(whole.project).options.size).toBe(30);
    expect(combo(whole.project).transform.rect).toEqual(combo(projectIn(v2)).transform.rect);
    expect(follow(whole.project, [v1, v2], v2, v2, 'compare').modified).toEqual([]);
  });

  it('compares without changing anything', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.sizes = { 'styles/combo': 30 })),
    );
    const base = projectIn(v2);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
    }));
    const told = follow(mine, [v1, v2], v2, v2, 'compare');
    expect(told.project).toBe(mine);
    expect(told.modified).toEqual(['options.size']);
  });
});

describe('tracks', () => {
  /** A version with the track of the pp element taken out. */
  const withoutPp = (n: number): Version => {
    const made = versionOf('a', n, SPEC);
    return {
      ...made,
      parts: {
        ...made.parts,
        tracks: {
          ...made.parts.tracks!,
          video: made.parts.tracks!.video.filter(
            (entry) => !('clips' in entry && entry.id === 'pp'),
          ),
        },
      },
    };
  };

  it('keeps the clips of a kind of element the new version lacks, and adds a track it has anew', () => {
    const lean = withoutPp(2);
    const leaner = follow(projectIn(v1), [v1, lean], v1, lean);
    expect(pp(leaner.project)).toBeDefined();
    expect(leaner.added).toEqual([]);
    // A project that never had the track gets it when the version gives it anew.
    const bare = projectIn(lean);
    expect(elementClipsOf(bare.timeline).some((clip) => clip.type === 'pp')).toBe(false);
    const v3 = versionOf('a', 3, SPEC);
    const added = follow(bare, [lean, v3], lean, v3);
    expect(added.added).toEqual(['pp']);
    expect(pp(added.project).styleId).toBe(draftId('a', 'styles/pp', 3));
  });

  it('does not bring back a track the person deleted, unless the version is put in whole', () => {
    const base = projectIn(v1);
    const without: LookProject = {
      ...base,
      timeline: {
        ...base.timeline,
        video: base.timeline.video.filter((track) => track.id !== 'pp'),
      },
    };
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.accent = '#445566')),
    );
    const out = follow(without, [v1, v2], v1, v2);
    expect(out.added).toEqual([]);
    expect(out.project.timeline.video.some((track) => track.id === 'pp')).toBe(false);
    const whole = follow(out.project, [v1, v2], v2, v2, 'replace');
    expect(whole.added).toEqual(['pp']);
  });
  it('adds nothing and says so when the project has no room for the track', () => {
    const lean = withoutPp(2);
    const bare = projectIn(lean);
    const filler = bare.timeline.video[0]!;
    // Fills the time line with tracks up to the limit.
    const full: LookProject = {
      ...bare,
      timeline: {
        ...bare.timeline,
        video: [
          ...bare.timeline.video,
          ...Array.from(
            { length: EDIT_LIMITS.videoTracks - bare.timeline.video.length },
            (_, i) => ({
              ...filler,
              id: `filler-${i}`,
              name: `Filler ${i}`,
              clips: [],
            }),
          ),
        ],
      },
    };
    const v3 = versionOf('a', 3, SPEC);
    const out = follow(full, [lean, v3], lean, v3);
    expect(out.added).toEqual([]);
    expect(out.limited).toBe(true);
    expect(out.project.timeline.video.some((track) => track.id === 'pp')).toBe(false);
    // With room, nothing is said.
    expect(follow(bare, [lean, v3], lean, v3).limited).toBe(false);
  });

  it('adds no track when no version was applied before', () => {
    const lean = withoutPp(2);
    const bare = projectIn(lean);
    const v3 = versionOf('a', 3, SPEC);
    const out = follow(bare, [lean, v3], null, v3);
    expect(out.added).toEqual([]);
    expect(elementClipsOf(out.project.timeline).some((clip) => clip.type === 'pp')).toBe(false);
  });
});

describe('what a version leaves as it was is not worked out', () => {
  it('merges only the clips of the places the version changes', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.sizes = { 'styles/combo': 30 })),
    );
    const project = projectIn(v1);
    const memo = new WeakMap();
    followLook(project, { ...inputOf([v1, v2], v1, v2, 'merge'), memo });
    expect(memo.has(combo(project))).toBe(true);
    expect(memo.has(pp(project))).toBe(false);
  });
});

describe('the box a clip keeps for another style', () => {
  it('stays with a place the person kept, and goes with one the new version gave', () => {
    // The new version's styles are wider than the old ones were: a clip put where the person
    // wanted it keeps the box it had, and one the layout places is put at the layout's box.
    const wider = spec((s) => {
      s.layout.boxes = { combo: BOX, pp: BOX };
      for (const place of PLACES) s.places[place].box = 300;
    });
    const v2 = versionOf('a', 2, wider);
    const base = projectIn(v1);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      transform: { ...clip.transform, rect: { x: 5, y: 5, width: 200, height: 100 } },
    }));
    const out = follow(mine, [v1, v2], v1, v2);
    expect(combo(out.project).options[KEPT_BOX_KEY]).toBeDefined();
    expect(pp(out.project).options[KEPT_BOX_KEY]).toBeUndefined();
    expect(pp(out.project).transform.rect).toEqual(BOX);
  });
});

describe('what the merge does with clips that share an object, lists of looks and the box kept', () => {
  const accentV2 = spec((s) => (s.layout.accent = '#445566'));

  it('merges a clip again when it stands on another track, though a step before shares the clip', () => {
    // The history of a project shares its clips; one that is on another track in a step is merged
    // for that track: the layout has no combo on the pp track, so its values stay.
    const v2 = versionOf('a', 2, accentV2);
    const p1 = projectIn(v1);
    const clip = combo(p1);
    const moved: LookProject = {
      ...p1,
      timeline: {
        ...p1.timeline,
        video: p1.timeline.video.map((track) => {
          if (track.clips.includes(clip))
            return { ...track, clips: track.clips.filter((c) => c !== clip) };
          return track.id === 'pp' ? { ...track, clips: [...track.clips, clip] } : track;
        }),
      } as EditTimeline,
    };
    const input = { ...inputOf([v1, v2], v1, v2), memo: new WeakMap() };
    expect(combo(followLook(p1, input).project).theme.accent).toBe('#445566');
    const out = followLook(moved, input).project;
    expect(combo(out).styleId).toBe(draftId('a', 'styles/combo', 2));
    expect(combo(out).theme.accent).toBe('#112233');
  });

  it('tells the same modified items for a clip merged before, as every step of a history is told', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.sizes = { 'styles/combo': 30 })),
    );
    const base = projectIn(v1);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
    }));
    const input = { ...inputOf([v1, v2], v1, v2), memo: new WeakMap() };
    const first = followLook(mine, input);
    const again = followLook(mine, input);
    expect(first.modified).toEqual(['options.size']);
    expect(again.modified).toEqual(first.modified);
    expect(again.modifiedClips).toBe(first.modifiedClips);
  });

  it('compares with the version shown when none was applied before', () => {
    const v2 = versionOf(
      'a',
      2,
      spec((s) => (s.layout.sizes = { 'styles/combo': 30 })),
    );
    const base = projectIn(v1);
    const mine = edit(base, combo(base).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
    }));
    const told = followLook(mine, inputOf([v1, v2], null, v2, 'compare'));
    expect(told.modified).toEqual(['options.size']);
    expect(told.modifiedClips).toBe(1);
    expect(told.project).toBe(mine);
  });

  it('takes the look of a new-card list by the index, the last look when the list is shorter', () => {
    const accents = (n: number) => ['#aa0000', '#00aa00', '#0000aa'].slice(0, n);
    const looksWith = (version: Version, list: string[]): Version => {
      const first = version.parts.scenes!.results[0]!;
      return {
        ...version,
        parts: {
          ...version.parts,
          scenes: {
            ...version.parts.scenes!,
            results: list.map(
              (accent) => ({ ...first, theme: { ...first.theme, accent } }) as SceneChoice,
            ),
          },
        },
      };
    };
    const base = looksWith(v1, ['#112233', '#112233']);
    const next = looksWith(versionOf('a', 2, SPEC), accents(2));
    const project = projectIn(v1);
    const first = project.scenes.results[0]!;
    const three: LookProject = {
      ...project,
      scenes: { ...project.scenes, results: [first, first, first] },
    };
    const out = followLook(three, inputOf([v1, next], base, next));
    expect(out.project.scenes.results.map((look) => look.theme.accent)).toEqual([
      '#aa0000',
      '#00aa00',
      '#00aa00',
    ]);
  });

  it('merges a card again in a step whose time line differs, though a step before shares the clip', () => {
    // The n-th card of a kind takes the n-th look: a card that is the first in one step and the
    // second in another (a card was added before it) is told apart by the time line of the step.
    const looksWith = (version: Version, accents: string[]): Version => {
      const first = version.parts.scenes!.results[0]!;
      return {
        ...version,
        parts: {
          ...version.parts,
          scenes: {
            ...version.parts.scenes!,
            results: accents.map(
              (accent) => ({ ...first, theme: { ...first.theme, accent } }) as SceneChoice,
            ),
          },
        },
      };
    };
    const base = looksWith(v1, ['#112233', '#112233']);
    const next = looksWith(versionOf('a', 2, SPEC), ['#aa0000', '#00aa00']);
    const input = { ...inputOf([v1, next], base, next), memo: new WeakMap() };
    const alone = projectIn(v1);
    const card = results(alone);
    const earlier = { ...structuredClone(card), id: 'earlier', start: card.start - 1000 };
    const after: LookProject = {
      ...alone,
      timeline: {
        ...alone.timeline,
        video: alone.timeline.video.map((track) =>
          track.clips.includes(card)
            ? { ...track, clips: [earlier as VideoClip, ...track.clips] }
            : track,
        ),
      } as EditTimeline,
    };
    expect(results(followLook(alone, input).project).theme.accent).toBe('#aa0000');
    const second = styledClipsOf(followLook(after, input).project.timeline).find(
      (clip) => clip.id === card.id,
    );
    expect(second?.theme.accent).toBe('#00aa00');
  });

  it('drops the box a clip keeps when the new version gives its place, and keeps it for a place the person set', () => {
    const wider = spec((s) => {
      s.layout.boxes = { combo: BOX, pp: BOX };
      for (const place of PLACES) s.places[place].box = 300;
    });
    const v2 = versionOf('a', 2, wider);
    const kept = JSON.stringify({
      origin: { x: 1, y: 2, width: 50, height: 60 },
      place: null,
      shown: null,
    });
    const base = projectIn(v1);
    // The pp clip is where the version applied last put it, and still holds a box from a look back.
    const withKept = edit(base, pp(base).id, (clip) => ({
      ...clip,
      options: { ...clip.options, [KEPT_BOX_KEY]: kept },
    }));
    const out = follow(withKept, [v1, v2], v1, v2);
    expect(pp(out.project).transform.rect).toEqual(BOX);
    expect(pp(out.project).options[KEPT_BOX_KEY]).toBeUndefined();
  });
});
