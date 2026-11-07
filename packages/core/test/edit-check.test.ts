import { describe, expect, it } from 'vitest';
import type { AssetRef } from '../src/asset-refs.ts';
import { checkEditTimeline, editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditCheckContext } from '../src/edit/check-refs.ts';
import type { EditTimeline, Keyframe, Transition, Vec2 } from '../src/edit/edit-timeline.ts';
import { EDIT_LIMITS, MAX_KEYS_PER_PROPERTY, MAX_VOLUME_POINTS } from '../src/edit/limits.ts';
import { firstProblem } from '../src/field-checks.ts';
import {
  audioTrack,
  element,
  fail,
  gameplay,
  layoutWithMedia,
  media,
  playAudio,
  scene,
  timeline,
  videoGroup,
  videoTrack,
} from './edit-fixtures.ts';
import type { Damaged } from './edit-fixtures.ts';

const ASSET: AssetRef = { sha256: 'a'.repeat(64), type: 'mp4', name: 'voice.mp4' };
const CONTEXT: EditCheckContext = { layout: layoutWithMedia(), assets: [ASSET] };

/** A valid time line with a join, groups of both kinds, keyframes, links and both kinds of sound. */
function valid(): EditTimeline {
  const keys: Keyframe<Vec2>[] = [
    { id: 'k1', at: 0, value: [0, 0], curve: [0.32, 0, 0.67, 0] },
    { id: 'k2', at: 2000, value: [100, -50], curve: 'hold' },
  ];
  const text = element('e2', 'custom-text', 0, 5000);
  text.transform.position.keys = keys;
  return timeline({
    video: [
      videoTrack('main', [
        gameplay('g1', 0, 1000, 11_000),
        gameplay('g2', 10_000, 20_000, 30_000, {
          transitionIn: {
            kind: 'crossfade',
            durationMs: 600,
            align: 'center',
            fadeGameplaySound: false,
          },
        }),
      ]),
      videoTrack('cam', [element('e1', 'custom-video', 0, 5000, { follows: 'main' })], {
        group: 'cam-group',
        priority: 3,
      }),
      videoTrack('text', [text], { group: 'cam-group' }),
    ],
    audio: [
      audioTrack('ga', [
        playAudio('ga1', 0, 1000, 11_000),
        playAudio('ga2', 10_000, 20_000, 30_000),
      ]),
      audioTrack(
        'voice',
        [media('m1', 0, 8000, { source: { kind: 'asset', asset: { ...ASSET } }, loop: true })],
        { group: 'voices' },
      ),
      audioTrack('video-sound', [media('m2', 0, 5000)], { group: 'voices' }),
    ],
    groups: [
      videoGroup('cam-group', { priority: -2 }),
      {
        id: 'voices',
        kind: 'audio',
        name: 'Voices',
        collapsed: true,
        locked: false,
        muted: false,
        adjust: { volumeDb: { value: -6, keys: [{ id: 'v1', at: 100, value: 0, curve: 'hold' }] } },
      },
    ],
    links: [
      { id: 'l-e1', video: 'e1', audio: 'm2', sync: 0, fadesLinked: true },
      { id: 'l-g1', video: 'g1', audio: 'ga1', sync: 0, fadesLinked: true },
      { id: 'l-g2', video: 'g2', audio: 'ga2', sync: 0, fadesLinked: true },
    ],
  });
}

/** The problem of `valid()` changed by `change` (a JSON copy, so anything can be put in). */
function problem(change: (value: Damaged) => void, context = CONTEXT): string | null {
  const value = JSON.parse(JSON.stringify(valid()));
  change(value);
  return editTimelineProblem(value, context);
}

describe('checkEditTimeline', () => {
  it('accepts a valid time line, also after a JSON round trip', () => {
    expect(editTimelineProblem(valid(), CONTEXT)).toBe(null);
    const copy = JSON.parse(JSON.stringify(valid()));
    expect(copy).toStrictEqual(valid());
    expect(editTimelineProblem(copy, CONTEXT)).toBe(null);
    expect(firstProblem(() => checkEditTimeline(timeline(), 'job.timeline', CONTEXT))).toBe(null);
  });

  it('refuses what is not a time line, and fields missing or extra', () => {
    expect(editTimelineProblem(null, CONTEXT)).toMatch(/^timeline must be an object/);
    expect(editTimelineProblem([], CONTEXT)).toMatch(/^timeline must be an object/);
    expect(editTimelineProblem(new (class {})(), CONTEXT)).toMatch(/^timeline must be an object/);
    expect(problem((v) => delete v.links)).toMatch(/^timeline\.links must be present/);
    expect(problem((v) => (v.extra = 1))).toMatch(/^timeline must be an object with the fields/);
    expect(problem((v) => (v.video[0].clips[0].extra = 1))).toMatch(
      /video\[0\]\.clips\[0\] must be/,
    );
    expect(problem((v) => (v.groups[0].adjust.extra = 1))).toMatch(/groups\[0\]\.adjust must be/);
  });

  it('refuses prototype keys anywhere', () => {
    const hostile = (json: string) => editTimelineProblem(JSON.parse(json), CONTEXT);
    const base = JSON.stringify(valid());
    expect(hostile(base.replace('{"clockRate"', '{"__proto__":{"x":1},"clockRate"'))).toMatch(
      /^timeline must be an object with the fields/,
    );
    expect(hostile(base.replace('{"id":"g1"', '{"__proto__":{},"id":"g1"'))).toMatch(
      /clips\[0\] must be an object with the fields/,
    );
    expect(hostile(base.replace('{"id":"k1"', '{"constructor":{},"id":"k1"'))).toMatch(
      /keys\[0\] must be an object with the fields/,
    );
  });

  it('refuses numbers that are not finite or out of range, and numbers as text', () => {
    expect(problem((v) => (v.clockRate = 0))).toMatch(/clockRate must be a number/);
    expect(problem((v) => (v.clockRate = -1))).toMatch(/clockRate/);
    expect(problem((v) => (v.clockRate = '1'))).toMatch(/clockRate/);
    // The rate is bounded to 0.1–10, both ends allowed.
    expect(problem((v) => (v.clockRate = 0.09))).toMatch(/clockRate must be a number/);
    expect(problem((v) => (v.clockRate = 10.5))).toMatch(/clockRate must be a number/);
    expect(problem((v) => (v.clockRate = 1e300))).toMatch(/clockRate/);
    const nan = valid() as Damaged;
    nan.video[0].clips[0].start = Number.NaN;
    expect(editTimelineProblem(nan, CONTEXT)).toMatch(/clips\[0\]\.start must be a number/);
    const infinite = valid() as Damaged;
    infinite.links[0].sync = Number.POSITIVE_INFINITY;
    expect(editTimelineProblem(infinite, CONTEXT)).toMatch(/links\[0\]\.sync/);
    expect(problem((v) => (v.video[0].clips[0].start = -1))).toMatch(/start must be a number/);
    expect(problem((v) => (v.video[1].clips[0].duration = 99))).toMatch(/duration/);
    expect(problem((v) => (v.video[0].clips[0].outPoint = 1499))).toMatch(
      /outPoint must be at least/,
    );
    expect(problem((v) => (v.video[1].clips[0].start = 6 * 3600 * 1000))).toMatch(
      /clip ending within/,
    );
  });

  it('refuses lists beyond their limits', () => {
    const many = <T>(count: number, make: (i: number) => T) =>
      Array.from({ length: count }, (_, i) => make(i));
    expect(
      problem((v) => (v.video = many(EDIT_LIMITS.videoTracks + 1, (i) => videoTrack(`t${i}`, [])))),
    ).toMatch(/^timeline\.video must be a list of at most 64/);
    expect(
      problem((v) => (v.audio = many(EDIT_LIMITS.audioTracks + 1, (i) => audioTrack(`a${i}`, [])))),
    ).toMatch(/^timeline\.audio must be a list of at most 32/);
    expect(
      problem((v) => (v.groups = many(EDIT_LIMITS.groups + 1, (i) => videoGroup(`x${i}`)))),
    ).toMatch(/^timeline\.groups must be a list of at most 32/);
    // All tracks' clips together.
    expect(
      problem((v) => {
        v.video[1].clips = many(1500, (i) => element(`c${i}`, 'custom-video', i * 100, 100));
        v.video[2].clips = many(600, (i) => element(`d${i}`, 'custom-text', i * 100, 100));
        v.links = [];
      }),
    ).toMatch(/video\[2\]\.clips must be a list of at most 498/);
    expect(
      problem((v) => {
        v.links = many(EDIT_LIMITS.links + 1, (i) => ({
          id: `l${i}`,
          video: 'g1',
          audio: 'ga1',
          sync: 0,
          fadesLinked: true,
        }));
      }),
    ).toMatch(/links must be a list of at most 1000/);
    expect(
      problem((v) => {
        v.video[2].clips[0].transform.scale.keys = many(MAX_KEYS_PER_PROPERTY + 1, (i) => ({
          id: `k${i}`,
          at: i,
          value: 1,
          curve: 'hold',
        }));
      }),
    ).toMatch(/scale\.keys must be a list of at most 500/);
    expect(
      problem((v) => {
        v.audio[1].clips[0].volume = many(MAX_VOLUME_POINTS + 1, (i) => ({
          id: `p${i}`,
          at: i,
          db: 0,
        }));
      }),
    ).toMatch(/volume must be a list of at most 500/);
    // A huge array is refused by its length, before its entries are read.
    const huge = valid() as Damaged;
    huge.video[0].clips = new Array(10_000_000);
    expect(editTimelineProblem(huge, CONTEXT)).toMatch(/clips must be a list of at most/);
  });

  it('refuses more keyframes than the time line holds in all', () => {
    expect(
      problem((v) => {
        const keys = (n: number) =>
          Array.from({ length: 450 }, (_, i) => ({
            id: `k${n}-${i}`,
            at: i,
            value: 1,
            curve: 'hold',
          }));
        v.video[1].clips = Array.from({ length: 10 }, (_, c) => {
          const clip = element(`c${c}`, 'custom-video', c * 100, 100);
          const own = clip.transform as Damaged;
          own.scale.keys = keys(c);
          own.rotation.keys = keys(c).map((k) => ({ ...k, value: 0 }));
          own.opacity.keys = keys(c);
          own.position.keys = keys(c).map((k) => ({ ...k, value: [0, 0] }));
          own.crop.keys = keys(c).map((k) => ({ ...k, value: [0, 0, 0, 0] }));
          return clip;
        });
        v.links = v.links.filter((l: { video: string }) => l.video !== 'e1');
      }),
    ).toMatch(/within 20000 keys in all/);
  });

  it('refuses wrong kinds', () => {
    expect(problem((v) => (v.video[0].clips[0].kind = 'song'))).toMatch(
      /clips\[0\]\.kind must be one of gameplay, scene, fail, element/,
    );
    expect(problem((v) => (v.audio[0].clips[0].kind = 'gameplay'))).toMatch(
      /kind must be one of gameplayAudio, song, media/,
    );
    expect(problem((v) => (v.audio[0].clips[0].part = 'intro'))).toMatch(
      /part must be one of play, fail/,
    );
    expect(problem((v) => (v.video[0].kind = 'audio'))).toMatch(
      /video\[0\] must be an object|video\[0\]\.kind/,
    );
    expect(problem((v) => (v.groups[0].kind = 'picture'))).toMatch(
      /groups\[0\]\.kind must be one of video, audio/,
    );
    expect(problem((v) => (v.video[0].clips[1].transitionIn = { kind: 'wipe' }))).toMatch(
      /transitionIn\.kind/,
    );
    expect(problem((v) => (v.audio[1].clips[0].source.kind = 'url'))).toMatch(
      /source\.kind must be one of asset, element/,
    );
    expect(problem((v) => (v.hudContinuity = 'keep'))).toMatch(
      /hudContinuity must be one of continue, hide/,
    );
    expect(problem((v) => (v.video[0].clips[0].name = 5))).toMatch(/name must be a text/);
  });

  it('refuses ids not of the form, and ids used twice', () => {
    expect(problem((v) => (v.video[0].id = 'Main'))).toMatch(/video\[0\]\.id must be an id/);
    expect(problem((v) => (v.video[0].clips[0].id = 'x'.repeat(33)))).toMatch(/must be an id/);
    // Groups, tracks, clips and links share one name space.
    expect(problem((v) => (v.video[1].id = 'g1'))).toMatch(
      /an id no other group, track, clip or link has/,
    );
    expect(problem((v) => (v.links[0].id = 'cam'))).toMatch(
      /links\[0\]\.id must be an id no other/,
    );
    expect(problem((v) => (v.groups[1].id = 'cam-group'))).toMatch(
      /groups\[1\]\.id must be an id no other/,
    );
    expect(problem((v) => (v.video[2].clips[0].transform.position.keys[1].id = 'k1'))).toMatch(
      /keys\[1\]\.id must be an id not used before in the property/,
    );
    expect(
      problem(
        (v) =>
          (v.audio[1].clips[0].volume = [
            { id: 'p', at: 0, db: 0 },
            { id: 'p', at: 1, db: 0 },
          ]),
      ),
    ).toMatch(/volume\[1\]\.id must be an id not used before in the clip/);
  });

  it('refuses clips out of order or overlapping on a track; touching is fine', () => {
    expect(
      problem((v) => {
        v.video[1].clips.unshift(element('e0', 'custom-video', 6000, 1000));
      }),
    ).toMatch(/video\[1\]\.clips\[1\]\.start must be at or after the end/);
    expect(problem((v) => (v.video[0].clips[1].start = 9999))).toMatch(
      /clips\[1\]\.start must be at or after/,
    );
    expect(
      problem((v) => {
        v.video[1].clips.push(element('e3', 'custom-video', 4000, 1000));
      }),
    ).toMatch(/video\[1\]\.clips\[1\]\.start must be at or after/);
    expect(
      problem((v) => {
        v.video[1].clips.push(element('e3', 'custom-video', 5000, 1000));
      }),
    ).toBe(null);
  });

  it('requires a join exactly where two gameplay clips touch', () => {
    expect(problem((v) => (v.video[0].clips[1].transitionIn = null))).toMatch(
      /clips\[1\]\.transitionIn must be a transition: the gameplay clip before it joins it/,
    );
    expect(problem((v) => (v.video[0].clips[0].transitionIn = { kind: 'cut' }))).toMatch(
      /clips\[0\]\.transitionIn must be null/,
    );
    expect(
      problem((v) => {
        v.video[0].clips[1].start = 10_001;
        v.audio[0].clips[1].start = 10_001;
      }),
    ).toMatch(/clips\[1\]\.transitionIn must be null/);
    expect(problem((v) => (v.video[0].clips[1].transitionIn.durationMs = 100))).toMatch(
      /durationMs must be a number from 200/,
    );
    expect(
      problem((v) => (v.video[0].clips[1].transitionIn = { kind: 'timeJump', durationMs: 5001 })),
    ).toMatch(/durationMs/);
    expect(
      problem((v) => (v.video[0].clips[1].transitionIn = { kind: 'fastForward', speed: 10 })),
    ).toMatch(/speed must be one of 8, 16, 32/);
    expect(
      problem((v) => (v.video[0].clips[1].transitionIn = { kind: 'cut', durationMs: 1 })),
    ).toMatch(/transitionIn must be an object with the fields kind/);
    expect(
      problem((v) => (v.video[0].clips[1].transitionIn = { kind: 'fastForward', speed: 16 })),
    ).toBe(null);
  });

  describe('card joins', () => {
    const CARD: Transition = {
      kind: 'crossfade',
      durationMs: 800,
      align: 'card',
      fadeGameplaySound: false,
    };
    /** A card, a play, the failure effect, a failure card and the results, each where the one before ends. */
    function cards(): EditTimeline {
      return timeline({
        video: [
          videoTrack('main', [
            scene('c1', 0, 3000, { scene: 'beatmapCard' }),
            gameplay('g1', 3000, 1000, 11_000, { transitionIn: { ...CARD } }),
            fail('f1', 13_000),
            scene('c2', 14_500, 3000, { scene: 'failCard', transitionIn: { ...CARD } }),
            scene('c3', 17_500, 3000, { scene: 'results', transitionIn: { kind: 'cut' } }),
          ]),
        ],
      });
    }
    const cardProblem = (change: (value: Damaged) => void) => {
      const value = JSON.parse(JSON.stringify(cards()));
      change(value);
      return editTimelineProblem(value, CONTEXT);
    };

    it('accepts a join at every card next to a play, a failure effect or another card', () => {
      expect(editTimelineProblem(cards(), CONTEXT)).toBe(null);
    });

    it('requires a join exactly where a card touches a play, a failure effect or another card', () => {
      expect(cardProblem((v) => (v.video[0].clips[1].transitionIn = null))).toMatch(
        /clips\[1\]\.transitionIn must be a transition: the scene clip before it joins it/,
      );
      expect(cardProblem((v) => (v.video[0].clips[3].transitionIn = null))).toMatch(
        /clips\[3\]\.transitionIn must be a transition: the fail clip before it joins it/,
      );
      expect(cardProblem((v) => (v.video[0].clips[4].transitionIn = null))).toMatch(
        /clips\[4\]\.transitionIn must be a transition: the scene clip before it joins it/,
      );
      // The first clip, a gap, the play after a failure effect and a card cut in two have no join.
      expect(cardProblem((v) => (v.video[0].clips[0].transitionIn = { kind: 'cut' }))).toMatch(
        /clips\[0\]\.transitionIn must be null/,
      );
      expect(
        cardProblem((v) => {
          v.video[0].clips[3].start = 14_600;
          v.video[0].clips[4].start = 17_600;
        }),
      ).toMatch(/clips\[3\]\.transitionIn must be null/);
      expect(
        cardProblem((v) => {
          v.video[0].clips[4].scene = 'failCard';
        }),
      ).toMatch(/clips\[4\]\.transitionIn must be null/);
    });

    it('refuses a fast-forward or a time skip at a card', () => {
      expect(
        cardProblem((v) => (v.video[0].clips[1].transitionIn = { kind: 'fastForward', speed: 8 })),
      ).toMatch(/clips\[1\]\.transitionIn\.kind must be cut, fade or crossfade/);
      expect(
        cardProblem(
          (v) => (v.video[0].clips[3].transitionIn = { kind: 'timeJump', durationMs: 1000 }),
        ),
      ).toMatch(/clips\[3\]\.transitionIn\.kind must be cut, fade or crossfade/);
    });

    it('takes the card side and the gameplay sound at a join with a play, not between two cards', () => {
      const sound = { ...CARD, fadeGameplaySound: true };
      expect(cardProblem((v) => (v.video[0].clips[1].transitionIn = sound))).toBe(null);
      expect(cardProblem((v) => (v.video[0].clips[3].transitionIn = sound))).toBe(null);
      // Two cards: the window is centred and there is no gameplay sound.
      expect(cardProblem((v) => (v.video[0].clips[4].transitionIn = { ...CARD }))).toMatch(
        /clips\[4\]\.transitionIn\.align must be center at a join between cards/,
      );
      expect(
        cardProblem(
          (v) =>
            (v.video[0].clips[4].transitionIn = {
              ...CARD,
              align: 'center',
              fadeGameplaySound: true,
            }),
        ),
      ).toMatch(
        /clips\[4\]\.transitionIn\.fadeGameplaySound must be false at a join between cards/,
      );
    });

    it('refuses the card side and the gameplay sound at a join between plays', () => {
      expect(problem((v) => (v.video[0].clips[1].transitionIn.align = 'card'))).toMatch(
        /clips\[1\]\.transitionIn\.align must be center at a join between plays/,
      );
      expect(problem((v) => (v.video[0].clips[1].transitionIn.fadeGameplaySound = true))).toMatch(
        /clips\[1\]\.transitionIn\.fadeGameplaySound must be false at a join between plays/,
      );
    });

    it('refuses a transition without its align or gameplay sound field', () => {
      expect(cardProblem((v) => delete v.video[0].clips[1].transitionIn.align)).toMatch(
        /transitionIn\.align must be present/,
      );
      expect(cardProblem((v) => delete v.video[0].clips[1].transitionIn.fadeGameplaySound)).toMatch(
        /transitionIn\.fadeGameplaySound must be present/,
      );
      expect(cardProblem((v) => (v.video[0].clips[1].transitionIn.align = 'left'))).toMatch(
        /transitionIn\.align must be one of center, card/,
      );
    });
  });

  it('counts the play held in the window of a join with a card, which a cut does not draw', () => {
    const plays = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        videoTrack(`p${i}`, [gameplay(`pg${i}`, 0, 0, 1000)]),
      );
    const withCard = (transition: object) =>
      problem((v) => {
        v.video.push(...plays(4));
        v.video[1].clips = [];
        v.video[2].clips = [];
        v.video[0].clips = [
          scene('k', 0, 1000),
          gameplay('b', 1000, 2000, 3000, { transitionIn: transition as never }),
        ];
        v.audio[0].clips = [];
        v.links = [];
      });
    // Four plays end at 1000, where the fifth would start; its window starts 400 ms before.
    expect(withCard({ kind: 'cut' })).toBe(null);
    expect(
      withCard({ kind: 'crossfade', durationMs: 400, align: 'card', fadeGameplaySound: false }),
    ).toMatch(/at most 4 gameplay clips/);
  });

  it('refuses groups that are missing, of the other kind, empty or not adjacent', () => {
    expect(problem((v) => (v.video[1].group = 'nowhere'))).toMatch(
      /video\[1\]\.group must be a video group/,
    );
    expect(problem((v) => (v.video[1].group = 'voices'))).toMatch(
      /video\[1\]\.group must be a video group/,
    );
    expect(problem((v) => (v.audio[0].group = 'cam-group'))).toMatch(
      /audio\[0\]\.group must be a audio group/,
    );
    expect(
      problem((v) => {
        v.video[1].group = null;
        v.video[2].group = null;
      }),
    ).toMatch(/groups\[0\] must be a group with at least one track/);
    expect(
      problem((v) => {
        v.video.push(videoTrack('late', [], { group: 'cam-group' }));
        v.video.splice(2, 0, videoTrack('between', []));
      }),
    ).toMatch(/group must be next to the other tracks of group cam-group/);
    expect(problem((v) => (v.groups[0].name = ''))).toMatch(
      /groups\[0\]\.name must be a text of 1 to 40/,
    );
    expect(problem((v) => (v.video[0].name = 'x'.repeat(41)))).toMatch(
      /video\[0\]\.name must be a text of 0 to 40/,
    );
  });

  it('refuses priorities of 0, out of range or not whole', () => {
    for (const priority of [0, 100, -100, 1.5, '1', true]) {
      expect(problem((v) => (v.video[1].priority = priority))).toMatch(/video\[1\]\.priority/);
      expect(problem((v) => (v.groups[0].priority = priority))).toMatch(/groups\[0\]\.priority/);
    }
    expect(problem((v) => (v.video[1].priority = 99))).toBe(null);
    expect(problem((v) => (v.groups[0].priority = -99))).toBe(null);
    // Audio tracks and groups have none.
    expect(problem((v) => (v.audio[0].priority = 1))).toMatch(
      /audio\[0\] must be an object with the fields/,
    );
  });

  it('refuses transforms and adjustments out of range', () => {
    const t = (v: Damaged) => v.video[1].clips[0].transform;
    expect(problem((v) => (t(v).opacity.value = 1.01))).toMatch(
      /opacity\.value must be a number from 0 to 1/,
    );
    expect(problem((v) => (t(v).scale.value = 0))).toMatch(
      /scale\.value must be a number from 0.01 to 20/,
    );
    expect(problem((v) => (t(v).rotation.value = 3601))).toMatch(/rotation\.value/);
    expect(problem((v) => (t(v).position.value = [19_201, 0]))).toMatch(/position\.value\[0\]/);
    expect(problem((v) => (t(v).position.value = [0, 0, 0]))).toMatch(
      /position\.value must be a list of at most 2/,
    );
    expect(problem((v) => (t(v).crop.value = [0.5, 0, 0.5, 0]))).toMatch(
      /left and right leave part/,
    );
    expect(problem((v) => (t(v).crop.value = [0, 0.6, 0, 0.4]))).toMatch(
      /top and bottom leave part/,
    );
    expect(problem((v) => (t(v).rect = { x: 0, y: 0, width: 0, height: 10 }))).toMatch(
      /rect\.width/,
    );
    expect(
      problem((v) => (v.video[2].clips[0].transform.position.keys[0].curve = [0, 2, 1, 1])),
    ).toMatch(/curve\[1\]/);
    expect(
      problem((v) => (v.video[2].clips[0].transform.position.keys[0].curve = [1.5, 0, 1, 1])),
    ).toMatch(/curve\[0\]/);
    expect(
      problem((v) => (v.video[2].clips[0].transform.position.keys[0].curve = 'linear')),
    ).toMatch(/curve/);
    expect(problem((v) => (v.video[2].clips[0].transform.position.keys[1].at = 0))).toMatch(
      /keys\[1\]\.at must be later/,
    );
    expect(problem((v) => (v.groups[0].adjust.pivot = [0, 20_000]))).toMatch(/adjust\.pivot\[1\]/);
    expect(problem((v) => (v.groups[0].adjust.pivot = [960, 540]))).toBe(null);
    expect(problem((v) => (v.groups[0].adjust.scale.value = 21))).toMatch(/adjust\.scale\.value/);
    expect(problem((v) => (v.groups[1].adjust.volumeDb.value = 13))).toMatch(
      /adjust\.volumeDb\.value must be a number from -60 to 12/,
    );
    // A group's keys are in video time: not before the video.
    expect(problem((v) => (v.groups[1].adjust.volumeDb.keys[0].at = -1))).toMatch(
      /volumeDb\.keys\[0\]\.at/,
    );
  });

  it('refuses video clips whose fades are out of range or longer than the clip together', () => {
    // g1 lasts 10 s, e1 5 s, e2 5 s.
    expect(problem((v) => (v.video[0].clips[0].fadeInMs = 10_001))).toMatch(/clips\[0\]\.fadeInMs/);
    expect(problem((v) => (v.video[0].clips[0].fadeInMs = -1))).toMatch(/fadeInMs/);
    expect(problem((v) => (v.video[1].clips[0].fadeOutMs = 5001))).toMatch(/fadeOutMs/);
    expect(
      problem((v) => {
        v.video[1].clips[0].fadeInMs = 3000;
        v.video[1].clips[0].fadeOutMs = 2001;
      }),
    ).toMatch(/fadeOutMs must be with the fade in at most the clip/);
    expect(
      problem((v) => {
        v.video[0].clips[0].fadeInMs = 4000;
        v.video[0].clips[0].fadeOutMs = 6000;
      }),
    ).toBe(null);
    // A gameplay clip lasts its range over the clock rate.
    expect(
      problem((v) => {
        v.clockRate = 2;
        v.video[0].clips[0].fadeInMs = 5001;
      }),
    ).toMatch(/clips\[0\]\.fadeInMs/);
    expect(problem((v) => delete v.video[0].clips[0].fadeInMs)).toMatch(
      /clips\[0\] must be an object with the fields|fadeInMs must be present/,
    );
  });

  it('refuses a master bus out of range or of the wrong shape', () => {
    expect(problem((v) => (v.master.volumeDb = 12))).toBe(null);
    expect(problem((v) => (v.master.volumeDb = 12.1))).toMatch(/master\.volumeDb/);
    expect(problem((v) => (v.master.volumeDb = -61))).toMatch(/master\.volumeDb/);
    expect(problem((v) => (v.master.targetLufs = -30))).toMatch(/master\.targetLufs/);
    expect(problem((v) => (v.master.targetLufs = -9))).toBe(null);
    expect(problem((v) => (v.master.normalize = 'on'))).toMatch(/master\.normalize/);
    expect(problem((v) => delete v.master)).toMatch(/timeline\.master must be present/);
    expect(problem((v) => (v.master.ceiling = -1))).toMatch(/master must be an object/);
  });

  it('refuses a link whose fades are not linked or unlinked', () => {
    expect(problem((v) => (v.links[0].fadesLinked = false))).toBe(null);
    expect(problem((v) => (v.links[0].fadesLinked = 1))).toMatch(/links\[0\]\.fadesLinked/);
    expect(problem((v) => delete v.links[0].fadesLinked)).toMatch(/fadesLinked must be present/);
  });

  it('refuses audio clips whose fades, gains or volume points are out of range', () => {
    expect(problem((v) => (v.audio[1].clips[0].fadeInMs = 8001))).toMatch(/fadeInMs/);
    expect(
      problem((v) => {
        v.audio[1].clips[0].fadeInMs = 5000;
        v.audio[1].clips[0].fadeOutMs = 3001;
      }),
    ).toMatch(/fadeOutMs must be with the fade in at most the clip/);
    expect(problem((v) => (v.audio[1].clips[0].gainDb = 25))).toMatch(/gainDb/);
    expect(problem((v) => (v.audio[0].clips[0].stems.musicDb = -61))).toMatch(/stems\.musicDb/);
    expect(problem((v) => (v.audio[0].volumeDb = 12.5))).toMatch(/audio\[0\]\.volumeDb/);
    expect(
      problem(
        (v) =>
          (v.audio[1].clips[0].volume = [
            { id: 'p', at: 5, db: 0 },
            { id: 'q', at: 5, db: 0 },
          ]),
      ),
    ).toMatch(/volume\[1\]\.at must be later/);
  });

  it('refuses links that do not join an existing video clip and audio clip once each', () => {
    expect(problem((v) => (v.links[0].video = 'missing'))).toMatch(
      /links\[0\]\.video must be a video clip/,
    );
    expect(problem((v) => (v.links[0].video = 'm1'))).toMatch(
      /links\[0\]\.video must be a video clip/,
    );
    expect(problem((v) => (v.links[0].audio = 'e2'))).toMatch(
      /links\[0\]\.audio must be a audio clip/,
    );
    expect(problem((v) => (v.links[0].video = 'cam'))).toMatch(
      /links\[0\]\.video must be a video clip/,
    );
    expect(problem((v) => (v.links[1].audio = 'm2'))).toMatch(
      /links\[1\]\.audio must be a clip in no other link/,
    );
    expect(problem((v) => v.links.reverse())).toMatch(
      /links\[1\]\.id must be after the link before it/,
    );
    expect(problem((v) => (v.links[1].id = 'l-e1'))).toMatch(
      /links\[1\]\.id must be an id no other/,
    );
  });

  it('refuses references to elements, tracks and files that are not there', () => {
    expect(problem((v) => (v.video[1].clips[0].elementId = 'nothing'))).toMatch(
      /elementId must be an element of the layout other than the playfield/,
    );
    expect(problem((v) => (v.video[1].clips[0].elementId = 'playfield'))).toMatch(
      /other than the playfield/,
    );
    expect(problem((v) => (v.video[1].clips[0].follows = 'nowhere'))).toMatch(
      /follows must be another video track/,
    );
    expect(problem((v) => (v.video[1].clips[0].follows = 'cam'))).toMatch(
      /follows must be another video track/,
    );
    expect(problem((v) => (v.video[1].clips[0].follows = 'ga'))).toMatch(
      /follows must be another video track/,
    );
    expect(problem((v) => (v.video[2].clips[0].media.inPoint = 10))).toBe(null);
    // A text clip has no file, so its content anchor may be negative; a video clip's may not.
    expect(problem((v) => (v.video[2].clips[0].media.inPoint = -10))).toBe(null);
    expect(problem((v) => (v.video[1].clips[0].media.inPoint = -10))).toMatch(/media\.inPoint/);
    expect(problem((v) => (v.video[1].clips[0].media.inPoint = 10))).toBe(null);
    expect(problem((v) => (v.audio[2].clips[0].source.elementId = 'custom-text'))).toMatch(
      /source\.elementId must be a video element/,
    );
    expect(problem((v) => (v.audio[1].clips[0].source.asset.sha256 = 'b'.repeat(64)))).toMatch(
      /source\.asset must be a file of the job/,
    );
    expect(problem((v) => (v.audio[1].clips[0].source.asset.type = 'webm'))).toMatch(
      /source\.asset must be a file of the job/,
    );
    expect(problem(() => {}, { ...CONTEXT, assets: [] })).toMatch(
      /source\.asset must be a file of the job/,
    );
  });

  it('refuses more than four gameplay clips drawn at once, counting crossfade windows', () => {
    const plays = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        videoTrack(`p${i}`, [gameplay(`pg${i}`, 0, 0, 1000)]),
      );
    expect(problem((v) => v.video.push(...plays(4)))).toMatch(/at most 4 gameplay clips at once/);
    expect(problem((v) => v.video.push(...plays(3)))).toBe(null);
    // Disabled clips, tracks and groups are not drawn.
    expect(
      problem((v) => {
        const extra = plays(4);
        extra[0]!.disabled = true;
        v.video.push(...extra);
      }),
    ).toBe(null);
    // Touching clips are not drawn together; a crossfade's window draws both of its clips.
    const touching = (transition: object) =>
      problem((v) => {
        v.video.push(...plays(3));
        v.video[1].clips = [];
        v.video[2].clips = [];
        v.links = v.links.filter((l: { video: string }) => l.video !== 'e1');
        v.video[0].clips = [
          gameplay('a', 0, 0, 1000),
          gameplay('b', 1000, 2000, 3000, { transitionIn: transition as never }),
        ];
        v.audio[0].clips = [];
        v.links = [];
      });
    expect(touching({ kind: 'cut' })).toBe(null);
    expect(
      touching({ kind: 'crossfade', durationMs: 400, align: 'center', fadeGameplaySound: false }),
    ).toMatch(/at most 4 gameplay clips/);
  });

  it('counts a play drawn beside a card only for the time it is drawn outside its own range', () => {
    // Four plays on other tracks drawn during [from, to); the track `main` holds a card and a play
    // that meet at 1000, or a play and a card, joined by `transition` (400 ms).
    const crowded = (opening: boolean, transition: Transition, from: number, to: number) =>
      problem((v) => {
        v.video.push(
          ...Array.from({ length: 4 }, (_, i) =>
            videoTrack(`p${i}`, [gameplay(`pg${i}`, from, 0, to - from)]),
          ),
        );
        v.video[1].clips = [];
        v.video[2].clips = [];
        v.video[0].clips = opening
          ? [scene('card', 0, 1000), gameplay('b', 1000, 2000, 3000, { transitionIn: transition })]
          : [gameplay('a', 0, 0, 1000), scene('card', 1000, 1000, { transitionIn: transition })];
        v.audio[0].clips = [];
        v.links = [];
      });
    const FIVE = /at most 4 gameplay clips/;
    const crossfade: Transition = {
      kind: 'crossfade',
      durationMs: 400,
      align: 'card',
      fadeGameplaySound: false,
    };
    const fade = (align: 'card' | 'center'): Transition => ({
      kind: 'fade',
      durationMs: 400,
      align,
      fadeGameplaySound: false,
    });
    // A crossfade on the card's side draws the play held from 600; a fade only from 800.
    expect(crowded(true, crossfade, 0, 700)).toMatch(FIVE);
    expect(crowded(true, fade('card'), 0, 700)).toBe(null);
    expect(crowded(true, fade('card'), 0, 850)).toMatch(FIVE);
    // A fade centred on the cut shows the play only within its own time.
    expect(crowded(true, fade('center'), 0, 900)).toBe(null);
    expect(crowded(false, fade('center'), 1100, 2000)).toBe(null);
    expect(crowded(false, { ...crossfade, align: 'center' }, 1100, 2000)).toMatch(FIVE);
  });
});
