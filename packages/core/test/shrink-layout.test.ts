import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type {
  ClipTransform,
  Curve,
  EditTimeline,
  ElementClip,
  Vec2,
} from '../src/edit/edit-timeline.ts';
import { timelineEnd } from '../src/edit/clips.ts';
import { cropAt, numberAt, vec2At } from '../src/edit/keyframes.ts';
import { MAX_KEYS_PER_PROPERTY } from '../src/edit/limits.ts';
import { applyLayoutPresetTracks } from '../src/edit/preset-tracks-apply.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { shrunkTimeline } from '../src/edit/index.ts';
import { withHorizontalPicture, withoutHorizontalPicture } from '../src/edit/shrink-timeline.ts';
import { shrunkTracks } from '../src/edit/shrink-tracks.ts';
import {
  shrunkCard,
  shrunkElement,
  shrunkPicture,
  shrunkPlay,
  shrunkScenes,
} from '../src/edit/shrink-transform.ts';
import type { ShrinkContext } from '../src/edit/shrink-transform.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { shapeOfLayoutPreset } from '../src/layout-presets/layout-preset.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { defaultOptions } from '../src/styles/option-schema.ts';
import type { LayoutRect } from '../src/styles/reference-frame.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import {
  background,
  element,
  fail,
  gameplay,
  scene,
  timeline as projectTimeline,
  transform,
  videoTrack,
} from './edit-fixtures.ts';
import { BARE_TRACKS, PROJECT_TRACKS, projectOf } from './project-fixtures.ts';

const PLAYFIELD = { x: 384, y: 126, width: 1152, height: 864 };
const BAND = { x: 0, y: 656.25, width: 1080, height: 607.5 };
const SKIN_BOX = { x: 1500, y: 20, width: 400, height: 90 };
const LINEAR: Curve = [0, 0, 1, 1];

const context: ShrinkContext = {
  styles: BUILTIN_STYLES,
  placeOf: (id) =>
    id === 'builtin:text.plain'
      ? { placement: 'fill', defaultBox: { width: 400, height: 200 } }
      : { placement: 'box', defaultBox: { width: 100, height: 50 } },
  boxOf: () => SKIN_BOX,
  verticalBoxOf: ({ styleId }) => {
    const pack = BUILTIN_PACKS.find(({ manifest }) => manifest.id === styleId);
    if (pack === undefined) return null;
    const { box, place } = pack.manifest;
    return rect(place.x, place.y, box.width, box.height);
  },
  playfield: PLAYFIELD,
};

const rect = (x: number, y: number, width: number, height: number): LayoutRect => ({
  x,
  y,
  width,
  height,
});

/** Where the point `share` of `box` is at `at`, about `centre`. */
function placed(t: ClipTransform, box: LayoutRect, centre: Vec2, share: Vec2, at: number): Vec2 {
  const scale = numberAt(t.scale, at);
  const angle = (numberAt(t.rotation, at) * Math.PI) / 180;
  const [dx, dy] = vec2At(t.position, at);
  const x = (box.x + share[0] * box.width - centre[0]) * scale;
  const y = (box.y + share[1] * box.height - centre[1]) * scale;
  return [
    centre[0] + dx + x * Math.cos(angle) - y * Math.sin(angle),
    centre[1] + dy + x * Math.sin(angle) + y * Math.cos(angle),
  ];
}

const middle = (box: LayoutRect): Vec2 => [box.x + box.width / 2, box.y + box.height / 2];

function shows(t: ClipTransform, [u, v]: Vec2, at: number): boolean {
  const [left, top, right, bottom] = cropAt(t.crop, at);
  return u >= left && u <= 1 - right && v >= top && v <= 1 - bottom;
}

const SHARES = Array.from({ length: 21 }, (_, n) => 0.013 + n * 0.0487);

/**
 * Every point of a clip is where the horizontal picture has it, and is seen exactly when the
 * horizontal frame shows it. `loose`: it may also be seen where the frame does not show it.
 */
function expectSamePicture(
  before: ClipTransform,
  after: ClipTransform,
  boxes: { from: LayoutRect; to: LayoutRect; aboutFrom?: Vec2; aboutTo?: Vec2 },
  times: readonly number[] = [0],
  loose = false,
): void {
  for (const at of times) {
    for (const u of SHARES) {
      for (const v of SHARES) {
        const was = placed(before, boxes.from, boxes.aboutFrom ?? middle(boxes.from), [u, v], at);
        const is = placed(after, boxes.to, boxes.aboutTo ?? middle(boxes.to), [u, v], at);
        expect(is[0]).toBeCloseTo(was[0] * 0.5625, 6);
        expect(is[1]).toBeCloseTo(was[1] * 0.5625 + 656.25, 6);
        // Within 2 pixels of an edge a sampled crop may say either.
        if (Math.min(Math.abs(was[1]), Math.abs(was[1] - 1080)) < 2) continue;
        const seen = shows(before, [u, v], at) && was[1] > 0 && was[1] < 1080;
        if (seen || !loose) expect(shows(after, [u, v], at), `${u} ${v} at ${at}`).toBe(seen);
      }
    }
  }
}

describe('an element of a horizontal layout in a vertical video', () => {
  it.each(['auto', 'left', 'center', 'right'] as const)(
    'has a box 0.5625 as large, 656.25 lower, when it was anchored %s',
    (anchor) => {
      const clip = element('pp', 'pp', 0, 1000, {
        anchor,
        transform: transform(rect(1600, 900, 300, 80)),
      });
      const small = shrunkElement(clip, context);
      expect(small.transform.rect).toEqual(rect(900, 1162.5, 168.75, 45));
      expect(small.anchor).toBe('center');
      expect(small.transform.crop).toEqual(clip.transform.crop);
      expect({ ...small, anchor, transform: null }).toEqual({ ...clip, transform: null });
    },
  );

  it('has a box also when the horizontal one placed itself', () => {
    const clip = element('score', 'score', 0, 1000, { transform: transform(null) });
    expect(shrunkElement(clip, context).transform.rect).toEqual(rect(843.75, 667.5, 225, 50.625));
    const nowhere = shrunkElement(clip, { ...context, boxOf: () => null });
    expect(nowhere.transform.rect).toBeNull();
  });

  it('moves by as much less, and turns, grows and fades as it did', () => {
    const t = transform(rect(700, 400, 300, 200));
    t.position = {
      value: [80, -40],
      keys: [
        { id: 'a', at: 0, value: [0, 160], curve: [0.2, 0, 0.4, 1] },
        { id: 'b', at: 900, value: [-320, 0], curve: 'hold' },
      ],
    };
    t.scale = { value: 1, keys: [{ id: 's', at: 10, value: 1.2, curve: LINEAR }] };
    t.rotation = { value: 5, keys: [] };
    t.opacity = { value: 0.5, keys: [{ id: 'o', at: 20, value: 0.25, curve: LINEAR }] };
    const small = shrunkElement(element('pp', 'pp', 0, 1000, { transform: t }), context).transform;
    expect(small.position).toEqual({
      value: [45, -22.5],
      keys: [
        { id: 'a', at: 0, value: [0, 90], curve: [0.2, 0, 0.4, 1] },
        { id: 'b', at: 900, value: [-180, 0], curve: 'hold' },
      ],
    });
    expect([small.scale, small.rotation, small.opacity, small.crop]).toEqual([
      t.scale,
      t.rotation,
      t.opacity,
      t.crop,
    ]);
    expectSamePicture(t, small, { from: t.rect!, to: small.rect! }, [0, 300, 640, 900, 2000]);
  });

  it('keeps the box a text is laid out in and is scaled instead', () => {
    const t = transform(rect(100, 50, 400, 200));
    t.scale = { value: 2, keys: [{ id: 's', at: 0, value: 1, curve: LINEAR }] };
    const text = element('t', 'text', 0, 1000, { styleId: 'builtin:text.plain', transform: t });
    const small = shrunkElement(text, context).transform;
    expect([small.rect!.width, small.rect!.height]).toEqual([400, 200]);
    expect([small.scale.value, small.scale.keys[0]!.value]).toEqual([1.125, 0.5625]);
    expectSamePicture(t, small, { from: t.rect!, to: small.rect! });
  });

  it.each([
    ['over the top', rect(300, -60, 400, 200), 1, 0],
    ['over the bottom', rect(300, 1000, 400, 200), 1, 0],
    ['over both', rect(300, -200, 400, 1500), 1, 0],
    ['larger, over the top', rect(300, 40, 400, 200), 3, 0],
    ['on its side', rect(300, -100, 600, 200), 1, 90],
    ['upside down', rect(300, 1000, 600, 200), 1.5, 180],
    ['wholly below', rect(300, 1200, 400, 200), 1, 0],
    ['wholly above', rect(300, -400, 400, 200), 1, 0],
  ] as const)('is cut where the frame cut it: %s', (_, box, scale, rotation) => {
    const t = transform({ ...box });
    t.scale.value = scale;
    t.rotation.value = rotation;
    t.crop.value = [0.1, 0.05, 0, 0.02];
    const small = shrunkElement(element('pp', 'pp', 0, 1000, { transform: t }), context).transform;
    expectSamePicture(t, small, { from: t.rect!, to: small.rect! });
    expect(small.crop.value[1] + small.crop.value[3]).toBeLessThan(1);
  });

  it('loses nothing the frame showed when it is turned by another angle', () => {
    const t = transform(rect(300, -180, 400, 200));
    t.rotation.value = 30;
    const small = shrunkElement(element('pp', 'pp', 0, 1000, { transform: t }), context).transform;
    expect(small.crop).not.toEqual(t.crop);
    expectSamePicture(t, small, { from: t.rect!, to: small.rect! }, [0], true);
  });

  it('is cut as it goes over the edge, through curves and jumps', () => {
    const t = transform(rect(300, 900, 400, 200));
    t.position.keys = [
      { id: 'a', at: 0, value: [0, 400], curve: [0.7, 0, 0.2, 1] },
      { id: 'b', at: 1000, value: [0, 0], curve: 'hold' },
      { id: 'c', at: 2000, value: [0, -1000], curve: LINEAR },
      { id: 'd', at: 3000, value: [0, -300], curve: LINEAR },
    ];
    t.scale.keys = [
      { id: 'a', at: 500, value: 1, curve: LINEAR },
      { id: 'b', at: 2500, value: 1.6, curve: LINEAR },
    ];
    const clip = element('pp', 'pp', 0, 4000, { transform: t });
    const small = shrunkElement(clip, context).transform;
    const times = Array.from({ length: 161 }, (_, n) => n * 25);
    expectSamePicture(t, small, { from: t.rect!, to: small.rect! }, [...times, 1999, 2000]);
    expect(small.crop.keys.length).toBeGreaterThan(4);
    expect(small.crop.keys.length).toBeLessThan(100);
  });

  it('never gets more keys than a property has', () => {
    const t = transform(rect(300, 900, 400, 200));
    t.position.keys = Array.from({ length: MAX_KEYS_PER_PROPERTY }, (_, n) => ({
      id: `k${n}`,
      at: n * 20,
      value: [0, n % 2 === 0 ? 400 : 0] as Vec2,
      curve: [0.7, 0, 0.2, 1] as Curve,
    }));
    const small = shrunkElement(element('pp', 'pp', 0, 4000, { transform: t }), context).transform;
    expect(small.crop.keys.length).toBeLessThanOrEqual(MAX_KEYS_PER_PROPERTY);
    expect(small.crop.keys.at(-1)!.at).toBe(t.position.keys.at(-1)!.at);
  });
});

describe('the whole pictures of a horizontal video in a vertical one', () => {
  const frame = rect(0, 0, 1920, 1080);

  /** `t` with its crop as shares of the horizontal frame, from shares of the vertical one. */
  const ofBand = (t: ClipTransform): ClipTransform => {
    const [left, top, right, bottom] = t.crop.value;
    const share = (side: number): number => (side * 1920 - 656.25) / 607.5;
    const crop = { value: [left, share(top), right, share(bottom)] as never, keys: [] };
    return { ...t, crop };
  };

  it.each([
    ['at rest', [0, 0], 1, null],
    ['moved up', [30, -200], 1, rect(500, 300, 640, 480)],
    ['larger', [0, 0], 1.7, null],
    ['smaller', [100, 50], 0.5, null],
  ] as const)('a play %s is cut to where the horizontal frame is', (_, offset, scale, box) => {
    const t = transform(box === null ? null : { ...box });
    t.position.value = [...offset];
    t.scale.value = scale;
    const small = shrunkPlay(t, PLAYFIELD);
    const place = box ?? PLAYFIELD;
    expect(small.rect).toEqual(
      rect(
        place.x * 0.5625,
        place.y * 0.5625 + 656.25,
        place.width * 0.5625,
        place.height * 0.5625,
      ),
    );
    const boxes = {
      from: frame,
      to: BAND,
      aboutFrom: middle(place),
      aboutTo: middle(small.rect!),
    };
    expectSamePicture(t, ofBand(small), boxes);
  });

  it('a card at rest is as it is, and one moved over an edge is cut there', () => {
    expect(shrunkCard(transform())).toEqual(transform());
    const t = transform();
    t.position.value = [0, 300];
    expectSamePicture(t, ofBand(shrunkCard(t)), { from: frame, to: BAND });
  });

  it('a background gets the box of the frame, with its crop of it', () => {
    const t = transform();
    t.crop.value = [0.1, 0.2, 0, 0];
    t.position.value = [0, 100];
    const small = shrunkPicture(t);
    expect(small.rect).toEqual(BAND);
    expectSamePicture(t, small, { from: frame, to: BAND });
  });
});

const timelineOf = (): EditTimeline => projectOf(PROJECT_TRACKS);

function verticalOf(): EditTimeline {
  return { ...timelineOf(), shape: 'vertical' };
}

const problem = (timeline: Readonly<EditTimeline>): string | null =>
  editTimelineProblem(timeline, { looks: 'stored', assets: [] });

describe('the tracks of a horizontal layout preset for a vertical project', () => {
  it('every built-in one fits a vertical time line, which then is not modified', () => {
    const bare: EditTimeline = { ...projectOf(BARE_TRACKS), shape: 'vertical' };
    for (const { id, parts } of BUILTIN_LAYOUT_PRESETS) {
      const tracks = shrunkTracks(parts.tracks!, context);
      const { timeline, dropped } = applyLayoutPresetTracks(bare, tracks, {
        appears: {},
      });
      expect(problem(timeline), id).toBeNull();
      expect(dropped).toBe(0);
      const now = layoutPresetTracksOf(timeline, 20, () => null);
      const looks = (all: typeof tracks) =>
        all.video.flatMap((track) => ('clips' in track ? track.clips.map((c) => c.transform) : []));
      expect(looks(now), id).toEqual(looks(tracks));
    }
  });

  it('has a text above and one below, over the play and under the cards, once', () => {
    const tracks = shrunkTracks(DEFAULT_PRESET_TRACKS, context);
    const names = tracks.video.map((track) => ('role' in track ? track.role : track.id));
    const cards = names.indexOf('cards');
    expect(names.slice(cards - 2, cards)).toEqual(['vertical-title', 'vertical-player']);
    expect(names.indexOf('playfield')).toBeLessThan(cards - 2);
    const texts = tracks.video.flatMap((track) =>
      'clips' in track && track.id.startsWith('vertical-') ? track.clips : [],
    );
    expect(texts.map((clip) => clip.options.text)).toEqual([
      '{title}\n[{diff}]',
      '{player}\n+{mods} · ★{stars}',
    ]);
    expect(texts[0]!.transform.rect!.y + texts[0]!.transform.rect!.height).toBeLessThan(BAND.y);
    expect(texts[1]!.transform.rect!.y).toBeGreaterThan(BAND.y + BAND.height);
    const again = shrunkTracks(tracks, context);
    expect(again.video).toHaveLength(tracks.video.length);
  });

  /** Where the vertical styles and the added texts stand in the layout `id` made smaller. */
  const outsidePicture = (id: string): [string, LayoutRect][] => {
    const { parts } = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === id)!;
    const saved = savedElementClips(shrunkTracks(parts.tracks, context));
    const onTimeline = shrunkTimeline(projectOf(parts.tracks), context)
      .video.flatMap(({ clips }) => clips)
      .filter((clip) => clip.kind === 'element');
    const boxes = (
      clips: readonly Pick<ElementClip, 'type' | 'styleId' | 'options' | 'transform'>[],
    ) =>
      clips
        .filter(({ type, styleId }) => type === 'text' || styleId.endsWith('-vertical'))
        .map((clip): [string, LayoutRect] => [
          clip.type,
          clip.transform.rect ?? { ...context.verticalBoxOf(clip as ElementClip)! },
        ]);
    expect(boxes(onTimeline)).toEqual(boxes(saved));
    return boxes(saved);
  };

  it('keeps the texts and the vertical styles of a group clear of each other and of the picture', () => {
    const boxes = outsidePicture('builtin:arc');
    expect(boxes.map(([type]) => type).toSorted()).toEqual([
      'combo',
      'leaderboard',
      'playerInfo',
      'pp',
      'text',
    ]);
    for (const [index, [type, box]] of boxes.entries()) {
      for (const [other, second] of [...boxes.slice(index + 1), ['picture', BAND] as const]) {
        const apart =
          box.x + box.width <= second.x ||
          second.x + second.width <= box.x ||
          box.y + box.height <= second.y ||
          second.y + second.height <= box.y;
        expect(apart, `${type} and ${other}`).toBe(true);
      }
    }
  });

  it.each(['the clip', 'the track'])(
    'has the text of the player when the player info is there but turned off by %s',
    (off) => {
      const { tracks } = structuredClone(
        BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === 'builtin:arc')!.parts,
      );
      const names = (video: readonly { id: string }[]) =>
        video.map(({ id }) => id).filter((id) => id.startsWith('vertical-p'));
      const both = () => [
        names(shrunkTracks(tracks, context).video),
        names(shrunkTimeline(projectOf(tracks), context).video),
      ];
      expect(both()).toEqual([[], []]);
      for (const track of tracks.video) {
        if (!('clips' in track)) continue;
        for (const clip of track.clips.filter(({ type }) => type === 'playerInfo')) {
          if (off === 'the clip') clip.disabled = true;
          else track.disabled = true;
        }
      }
      expect(both()).toEqual([['vertical-player'], ['vertical-player']]);
    },
  );

  it('has both texts where they always were when no element is in a vertical style', () => {
    expect(outsidePicture('builtin:stable-plus')).toEqual([
      ['text', rect(60, 160, 960, 440)],
      ['text', rect(60, 1313, 960, 220)],
    ]);
  });

  it('keeps the sounds, groups, links and locks, and does not change what it is given', () => {
    const given = structuredClone(DEFAULT_PRESET_TRACKS);
    for (const track of given.video) if ('clips' in track) track.locked = true;
    const before = structuredClone(given);
    const tracks = shrunkTracks(given, context);
    expect(given).toEqual(before);
    expect([tracks.audio, tracks.groups, tracks.links]).toEqual([
      given.audio,
      given.groups,
      given.links,
    ]);
    const locks = tracks.video.flatMap((track) =>
      'clips' in track && !track.id.startsWith('vertical-') ? [track.locked] : [],
    );
    expect(locks.every(Boolean)).toBe(true);
  });
});

describe('a time line with a horizontal picture in the middle', () => {
  it('has its backgrounds there and one blurred picture behind them, once', () => {
    const timeline = verticalOf();
    const result = withHorizontalPicture(timeline, context);
    expect(problem(result)).toBeNull();
    const [backdrop] = result.video;
    expect(backdrop!.id).toBe('vertical-backdrop');
    expect(backdrop!.clips).toHaveLength(1);
    const [picture] = backdrop!.clips;
    expect(picture).toMatchObject({ kind: 'background', start: 0, transform: { rect: null } });
    expect((picture as { duration: number }).duration).toBe(timelineEnd(timeline));
    const own = result.video.find((track) => track.id === 'background')!.clips;
    expect(own.map((clip) => clip.transform.rect)).toEqual(own.map(() => BAND));
    expect(withHorizontalPicture(result, context)).toEqual(result);
  });

  it('makes the video no longer when a horizontal layout is applied and the last card is off', () => {
    const timeline = verticalOf();
    const last = timeline.video.flatMap(({ clips }) => clips).filter((c) => c.kind !== 'playfield');
    for (const clip of last) if (clip.start > 0) clip.disabled = true;
    timeline.audio = [];
    timeline.links = [];
    const end = timelineEnd(timeline);
    expect(end).toBeLessThan(timelineEnd({ ...verticalOf(), audio: [] }));
    const result = withHorizontalPicture(timeline, context);
    expect(timelineEnd(result)).toBe(end);
    expect(result.video[0]!.clips).toMatchObject([{ start: 0, duration: end }]);
  });

  it('is told by the saved tracks, whatever was done to the play in it', () => {
    const timeline = withHorizontalPicture(verticalOf(), context);
    for (const { clips } of timeline.video) {
      for (const clip of clips) if (clip.kind === 'playfield') clip.transform.scale.value = 1.2;
    }
    const saved = (t: EditTimeline) => layoutPresetTracksOf(t, 20, () => null);
    expect(saved(timeline).horizontalPicture).toBe(true);
    expect(saved(verticalOf())).not.toHaveProperty('horizontalPicture');
    const plain = withoutHorizontalPicture(timeline, PLAYFIELD, new Set());
    expect(saved(plain)).not.toHaveProperty('horizontalPicture');
    expect(shrunkTracks(PROJECT_TRACKS, context).horizontalPicture).toBe(true);
  });

  it('leaves the background of a card made for vertical videos over the whole frame', () => {
    const arc = BUILTIN_STYLES.get('builtin:results.arc')!;
    const vertical = { ...arc, id: 'test:results.tall', orientation: 'vertical' } as const;
    const styles = registryWithPacks(BUILTIN_STYLES, [vertical]);
    const timeline = verticalOf();
    timeline.video = [
      { ...timeline.video[0]!, id: 'background', clips: [background('b', 0, 4000)] },
      {
        ...timeline.video[0]!,
        id: 'cards',
        clips: [{ ...scene('c', 0, 4000, { scene: 'results' }), styleId: vertical.id }],
      },
    ];
    const result = withHorizontalPicture(timeline, { ...context, styles });
    const own = result.video.find((track) => track.id === 'background')!.clips;
    expect(own[0]!.transform.rect).toBeNull();
  });

  it('has the failure effect and the video of the beatmap in the middle, unless they were placed', () => {
    const own = transform(rect(100, 200, 300, 400));
    const video = (id: string, start: number, at: ClipTransform) =>
      element(id, 'video', start, 1000, { styleId: 'builtin:video.plain', transform: at });
    const line = projectTimeline({
      shape: 'vertical',
      video: [
        videoTrack(
          'v',
          [video('whole', 0, transform(rect(0, 0, 1080, 1920))), video('own', 1000, own)],
          {
            beatmapVideo: true,
          },
        ),
        videoTrack('playfield', [
          gameplay('play', 0, 1000, 5000),
          fail('failed', 4000),
          { ...fail('placed', 5500), transform: own },
        ]),
      ],
    });
    const places = (t: EditTimeline) =>
      Object.fromEntries(t.video.flatMap(({ clips }) => clips).map((c) => [c.id, c.transform]));
    const result = withHorizontalPicture(line, context);
    expect(places(result)).toMatchObject({
      whole: { rect: BAND },
      own,
      failed: shrunkPlay(transform(), PLAYFIELD),
      placed: own,
    });
    const back = withoutHorizontalPicture(result, PLAYFIELD, new Set());
    expect(places(back)).toEqual(places(line));
  });

  it('is as it was once a vertical layout takes it away', () => {
    const timeline = verticalOf();
    const { timeline: applied } = applyLayoutPresetTracks(
      withHorizontalPicture(timeline, context),
      shrunkTracks(PROJECT_TRACKS, context),
      { appears: {} },
    );
    const back = withoutHorizontalPicture(applied, PLAYFIELD, new Set());
    expect(back.video.map((track) => track.id)).toEqual(timeline.video.map((track) => track.id));
    const backgrounds = (t: EditTimeline) => t.video.find(({ id }) => id === 'background');
    expect(backgrounds(back)).toEqual(backgrounds(timeline));
    const kept = withoutHorizontalPicture(applied, PLAYFIELD, new Set(['vertical-title']));
    expect(kept.video.some((track) => track.id === 'vertical-title')).toBe(true);
  });
});

describe('the tracks a horizontal picture adds', () => {
  it('keep what the user put on them when the picture goes', () => {
    const timeline = withHorizontalPicture(verticalOf(), context);
    timeline.video[0]!.clips.push(element('mine', 'image', 0, 1000));
    const { video } = withoutHorizontalPicture(timeline, PLAYFIELD, new Set());
    expect([video[0]!.id, video[0]!.clips.map((clip) => clip.id)]).toEqual([
      'vertical-backdrop',
      ['mine'],
    ]);
  });

  it('keep the texts the user wrote, on a new clip or on the one that was added', () => {
    const timeline = shrunkTimeline(projectOf(), context);
    const texts = (id: string) => timeline.video.find((track) => track.id === id)!.clips;
    const [title, player] = [texts('vertical-title')[0]!, texts('vertical-player')[0]!];
    texts('vertical-title').push({
      ...structuredClone(title),
      id: 'cut',
      start: title.start + 1000,
    });
    const mine = { ...structuredClone(title), id: 'mine', options: { text: 'My own words' } };
    texts('vertical-title').push(mine as typeof title);
    (player as unknown as { options: { text: string } }).options.text = 'A better name';
    const { video } = withoutHorizontalPicture(timeline, PLAYFIELD, new Set());
    const left = video.filter((track) => track.id.startsWith('vertical-'));
    expect(left.map((track) => track.clips.map((clip) => clip.id))).toEqual([
      ['mine'],
      ['vertical-player-text'],
    ]);
  });
});

describe('a folder with the cards in it', () => {
  /** A project whose `cards` share a folder with a track of the user's, `below` or above them. */
  function withFolder(below: boolean): EditTimeline {
    const timeline = projectOf(BARE_TRACKS);
    const at = timeline.video.findIndex(({ id }) => id === 'cards');
    timeline.video[at]!.group = 'mine';
    const own = videoTrack('own', [element('note', 'text', 0, 1000)], { group: 'mine' });
    timeline.video.splice(below ? at : at + 1, 0, own);
    timeline.groups.push({ id: 'mine', kind: 'video', name: 'Mine', collapsed: false });
    expect(problem(timeline)).toBeNull();
    return timeline;
  }
  const order = (timeline: EditTimeline) => timeline.video.map(({ id }) => id);

  it('has the added texts right under the cards when they are its lowest track', () => {
    const result = shrunkTimeline(withFolder(false), context);
    expect(problem(result)).toBeNull();
    const at = order(result).indexOf('vertical-title');
    expect(order(result).slice(at, at + 4)).toEqual([
      'vertical-title',
      'vertical-player',
      'cards',
      'own',
    ]);
  });

  it('has the added texts over it when another track is under the cards', () => {
    const result = shrunkTimeline(withFolder(true), context);
    expect(problem(result)).toBeNull();
    const at = order(result).indexOf('own');
    expect(order(result).slice(at, at + 4)).toEqual([
      'own',
      'cards',
      'vertical-title',
      'vertical-player',
    ]);
  });

  it.each([
    ['below', true, ['own', 'cards']],
    ['above', false, ['cards', 'own']],
  ] as const)(
    'stays whole under every built-in layout preset, with the own track %s',
    (_, below, folder) => {
      const wide = withFolder(below);
      const tall = shrunkTimeline(wide, context);
      for (const preset of BUILTIN_LAYOUT_PRESETS) {
        const { id, parts } = preset;
        const vertical = shapeOfLayoutPreset(preset) === 'vertical';
        for (const [timeline, tracks] of [
          ...(vertical ? [] : [[wide, parts.tracks] as const]),
          [tall, vertical ? parts.tracks : shrunkTracks(parts.tracks, context)] as const,
        ]) {
          const result = applyLayoutPresetTracks(timeline, tracks, { appears: {} }).timeline;
          const members = result.video.filter(({ group }) => group === 'mine');
          expect(
            members.map((track) => track.id),
            id,
          ).toEqual(folder);
          const text = order(result).indexOf('vertical-player');
          // Only a horizontal preset made smaller leaves room for the two lines of text.
          if (vertical)
            expect(tracks.video.some((track) => track.id === 'vertical-player')).toBe(false);
          else if (timeline === tall) expect(text).toBe(order(result).indexOf(folder[0]) - 1);
        }
      }
    },
  );
});

describe('a horizontal time line made vertical', () => {
  it('has the same clips at the same times, all in the middle', () => {
    const timeline = timelineOf();
    const before = structuredClone(timeline);
    const result = shrunkTimeline(timeline, context);
    expect(timeline).toEqual(before);
    expect(result.shape).toBe('vertical');
    expect(problem(result)).toBeNull();
    expect([result.audio, result.groups, result.links]).toEqual([
      timeline.audio,
      timeline.groups,
      timeline.links,
    ]);
    const times = (t: Readonly<EditTimeline>) =>
      t.video
        .filter((track) => !track.id.startsWith('vertical-'))
        .map((track) => [track.id, track.clips.map((clip) => [clip.id, clip.kind, clip.start])]);
    expect(times(result)).toEqual(times(timeline));
    const added = result.video.filter((track) => track.id.startsWith('vertical-'));
    expect(added.map((track) => track.id)).toEqual([
      'vertical-backdrop',
      'vertical-title',
      'vertical-player',
    ]);
  });

  it('has a card in the vertical style of its group, cut only where the user cut it', () => {
    const own = BUILTIN_STYLES.get('builtin:results.block')!;
    const tall = { ...own, id: 'test:results.arc-vertical', orientation: 'vertical' } as const;
    const styles = registryWithPacks(BUILTIN_STYLES, [
      { ...own, id: 'test:results.arc' },
      { ...own, id: 'test:results.plain' },
      tall,
    ]);
    const at = transform();
    at.position.value = [0, 320];
    const card = (id: string, start: number, styleId: string) =>
      scene(id, start, 1000, { scene: 'results', styleId, transform: at });
    const line = projectTimeline({
      video: [
        videoTrack('cards', [
          card('a', 0, 'test:results.arc'),
          card('b', 1000, 'test:results.plain'),
        ]),
      ],
    });
    const result = shrunkTimeline(line, { ...context, styles });
    const cards = result.video.find(({ id }) => id === 'cards')!.clips;
    expect(cards.map((clip) => ('styleId' in clip ? clip.styleId : null))).toEqual([
      tall.id,
      'test:results.plain',
    ]);
    const moved = { ...at.position, value: [0, 180] };
    expect(cards[0]!.transform).toEqual({ ...at, position: moved });
    expect(cards[1]!.transform).toEqual({ ...shrunkCard(at), position: moved });
    expect(cards[1]!.transform.crop).not.toEqual(at.crop);
  });

  it('adds nothing past the end of a video whose play is off', () => {
    const timeline = timelineOf();
    timeline.audio = [];
    timeline.links = [];
    for (const clip of timeline.video.flatMap(({ clips }) => clips)) {
      if (clip.start > 0) clip.disabled = true;
    }
    const end = timelineEnd(timeline);
    expect(end).toBeGreaterThan(0);
    expect(timelineEnd(shrunkTimeline(timeline, context))).toBe(end);
  });

  it('is what it was when it is vertical already', () => {
    const vertical = verticalOf();
    expect(shrunkTimeline(vertical, context)).toBe(vertical);
  });
});

describe('an element whose group has a vertical style', () => {
  const own = BUILTIN_STYLES.get('builtin:combo.block')!;
  const tall = {
    ...own,
    id: 'test:combo.arc-vertical',
    options: own.options.slice(0, 1),
    orientation: 'vertical',
  } as const;
  const styles = registryWithPacks(BUILTIN_STYLES, [
    { ...own, id: 'test:combo.arc' },
    { ...own, id: 'test:combo.plain' },
    tall,
  ]);
  const { key } = tall.options[0]!;
  const clip = element('e', 'combo', 0, 1000, {
    styleId: 'test:combo.arc',
    options: { ...defaultOptions(own.options) },
    transform: transform(rect(100, 1000, 300, 200)),
  });
  clip.transform.position = {
    value: [0, 0],
    keys: [{ id: 'a', at: 0, value: [-320, 0], curve: LINEAR }],
  };

  it('is drawn in it at the place of that style, moving by as much less', () => {
    const result = shrunkElement(clip, { ...context, styles });
    expect(result.styleId).toBe(tall.id);
    expect(result.options).toEqual({ [key]: clip.options[key] });
    expect(result.theme).toEqual(clip.theme);
    expect(result.transform).toEqual({
      ...clip.transform,
      rect: null,
      position: { value: [0, 0], keys: [{ id: 'a', at: 0, value: [-180, 0], curve: LINEAR }] },
    });
  });

  it('is made smaller in its own style where the group has none', () => {
    const plain = shrunkElement({ ...clip, styleId: 'test:combo.plain' }, { ...context, styles });
    expect(plain.styleId).toBe('test:combo.plain');
    expect(plain.options).toEqual(clip.options);
    expect(plain.transform.rect).toEqual(rect(56.25, 1218.75, 168.75, 112.5));
  });
});

describe('the looks of the cards', () => {
  const own = BUILTIN_STYLES.get('builtin:results.arc')!;
  const vertical = {
    ...own,
    id: 'test:results.arc-vertical',
    options: own.options.slice(0, 1),
    orientation: 'vertical',
  } as const;
  const styles = registryWithPacks(BUILTIN_STYLES, [{ ...own, id: 'test:results.arc' }, vertical]);
  const scenes = structuredClone(BUILTIN_LAYOUT_PRESETS[0]!.parts.scenes!);

  it('are in the vertical style of their group, with the options both have', () => {
    scenes.results[0]!.styleId = 'test:results.arc';
    const shrunk = shrunkScenes(scenes, styles);
    expect(shrunk.results[0]!.styleId).toBe(vertical.id);
    expect(Object.keys(shrunk.results[0]!.options)).toEqual(vertical.options.map((o) => o.key));
    expect(shrunk.results[0]!.theme).toEqual(scenes.results[0]!.theme);
  });

  it('stay as they are where the group has none', () => {
    const card = BUILTIN_STYLES.get('builtin:beatmapCard.block')!;
    const plain = { ...card, id: 'test:beatmapCard.plain' };
    scenes.beatmapCard[0]!.styleId = plain.id;
    const shrunk = shrunkScenes(scenes, registryWithPacks(BUILTIN_STYLES, [plain]));
    expect(shrunk.playerCard).toEqual(scenes.playerCard);
    expect(shrunk.beatmapCard).toEqual(scenes.beatmapCard);
  });
});
