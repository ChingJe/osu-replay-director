import { describe, expect, it } from 'vitest';
import type { AssetRef } from '../src/asset-refs.ts';
import { checkEditTimeline, editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditCheckContext } from '../src/edit/check-refs.ts';
import type { EditTimeline, Keyframe, Vec2 } from '../src/edit/edit-timeline.ts';
import { EDIT_LIMITS, MAX_KEYS_PER_PROPERTY, MAX_VOLUME_POINTS } from '../src/edit/limits.ts';
import { newElementLook } from '../src/edit/element-look.ts';
import { firstProblem } from '../src/field-checks.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  audioTrack,
  element,
  gameplay,
  media,
  playAudio,
  timeline,
  videoGroup,
  videoTrack,
} from './edit-fixtures.ts';
import type { Damaged } from './edit-fixtures.ts';

const ASSET: AssetRef = { sha256: 'a'.repeat(64), type: 'mp4', name: 'voice.mp4' };
const CONTEXT: EditCheckContext = { looks: 'stored', assets: [ASSET] };

/** A valid time line with two touching plays, groups of both kinds, keyframes, links and both kinds of sound. */
function valid(): EditTimeline {
  const keys: Keyframe<Vec2>[] = [
    { id: 'k1', at: 0, value: [0, 0], curve: [0.32, 0, 0.67, 0] },
    { id: 'k2', at: 2000, value: [100, -50], curve: 'hold' },
  ];
  const text = element('e2', 'text', 0, 5000);
  text.transform.position.keys = keys;
  return timeline({
    video: [
      videoTrack('main', [gameplay('g1', 0, 1000, 11_000), gameplay('g2', 10_000, 20_000, 30_000)]),
      videoTrack('cam', [element('e1', 'video', 0, 5000, { options: { file: ASSET.sha256 } })], {
        group: 'cam-group',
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
      audioTrack(
        'video-sound',
        [media('m2', 0, 5000, { source: { kind: 'asset', asset: { ...ASSET } } })],
        {
          group: 'voices',
        },
      ),
    ],
    groups: [
      videoGroup('cam-group'),
      { id: 'voices', kind: 'audio', name: 'Voices', collapsed: true },
    ],
    links: [
      { id: 'l-e1', clips: ['e1', 'm2'], fadesLinked: true },
      { id: 'l-g1', clips: ['g1', 'ga1'], fadesLinked: true },
      { id: 'l-g2', clips: ['g2', 'ga2'], fadesLinked: true },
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
    expect(problem((v) => (v.groups[0].adjust = {}))).toMatch(/groups\[0\] must be an object/);
    expect(problem((v) => (v.groups[0].priority = 1))).toMatch(/groups\[0\] must be an object/);
    expect(problem((v) => (v.groups[1].locked = false))).toMatch(/groups\[1\] must be an object/);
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
        v.video[1].clips = many(1500, (i) => element(`c${i}`, 'video', i * 100, 100));
        v.video[2].clips = many(600, (i) => element(`d${i}`, 'text', i * 100, 100));
        v.links = [];
      }),
    ).toMatch(/video\[2\]\.clips must be a list of at most 498/);
    expect(
      problem((v) => {
        v.links = many(EDIT_LIMITS.links + 1, (i) => ({
          id: `l${i}`,
          clips: ['g1', 'ga1'],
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
          const clip = element(`c${c}`, 'video', c * 100, 100);
          const own = clip.transform as Damaged;
          own.scale.keys = keys(c);
          own.rotation.keys = keys(c).map((k) => ({ ...k, value: 0 }));
          own.opacity.keys = keys(c);
          own.position.keys = keys(c).map((k) => ({ ...k, value: [0, 0] }));
          own.crop.keys = keys(c).map((k) => ({ ...k, value: [0, 0, 0, 0] }));
          return clip;
        });
        v.links = v.links.filter((l: { clips: string[] }) => !l.clips.includes('e1'));
      }),
    ).toMatch(/within 20000 keys in all/);
  });

  it('holds a media clip to a stream and a list of distinct streams that starts with it', () => {
    const m = (v: Damaged) => v.audio[1].clips[0];
    expect(problem((v) => delete m(v).stream)).toMatch(/stream must be present/);
    expect(problem((v) => (m(v).stream = 16))).toMatch(/stream must be a number from 0 to 15/);
    expect(problem((v) => (m(v).stream = 1.5))).toMatch(/stream/);
    expect(problem((v) => Object.assign(m(v), { stream: 1, streams: [1, 0] }))).toBe(null);
    expect(problem((v) => Object.assign(m(v), { streams: [0] }))).toMatch(/streams/);
    expect(problem((v) => Object.assign(m(v), { streams: [0, 0] }))).toMatch(/streams/);
    expect(problem((v) => Object.assign(m(v), { streams: [1, 0] }))).toMatch(/streams/);
  });

  it('refuses wrong kinds', () => {
    expect(problem((v) => (v.video[0].clips[0].kind = 'song'))).toMatch(
      /clips\[0\]\.kind must be one of background, storyboard, playfield, scene, fail, element/,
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
    expect(problem((v) => (v.audio[1].clips[0].source.kind = 'url'))).toMatch(
      /source\.kind must be asset/,
    );
    expect(problem((v) => (v.video[0].clips[0].name = 5))).toMatch(/name must be a text/);
  });

  it('refuses ids not of the form, and ids used twice', () => {
    expect(problem((v) => (v.video[0].id = 'Main'))).toMatch(/video\[0\]\.id must be an id/);
    expect(problem((v) => (v.video[0].clips[0].id = 'x'.repeat(33)))).toMatch(/must be an id/);
    // Groups, tracks, clips and links share one name space.
    expect(problem((v) => (v.video[1].id = 'g1'))).toMatch(
      /an id no other group, track, clip, transition or link has/,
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
        v.video[1].clips.unshift(element('e0', 'video', 6000, 1000));
      }),
    ).toMatch(/video\[1\]\.clips\[1\]\.start must be at or after the end/);
    expect(problem((v) => (v.video[0].clips[1].start = 9999))).toMatch(
      /clips\[1\]\.start must be at or after/,
    );
    expect(
      problem((v) => {
        v.video[1].clips.push(element('e3', 'video', 4000, 1000));
      }),
    ).toMatch(/video\[1\]\.clips\[1\]\.start must be at or after/);
    expect(
      problem((v) => {
        v.video[1].clips.push(element('e3', 'video', 5000, 1000));
      }),
    ).toBe(null);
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

  it('refuses the beatmap video flag unless true, and on audio tracks', () => {
    // The beatmap video track's flag: true only, on a video track only.
    expect(problem((v) => (v.video[1].beatmapVideo = true))).toBe(null);
    expect(problem((v) => (v.video[1].beatmapVideo = false))).toMatch(/video\[1\]\.beatmapVideo/);
    expect(problem((v) => (v.audio[0].beatmapVideo = true))).toMatch(/audio\[0\]/);
    // Audio tracks and groups have none.
    expect(problem((v) => (v.video[1].priority = 1))).toMatch(
      /video\[1\] must be an object with the fields/,
    );
  });

  it('refuses transforms out of range', () => {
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
    // A playfield clip lasts its range over the clock rate.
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
    expect(problem((v) => (v.audio[0].clips[0].stems.musicDb = -61))).toMatch(
      /audio\[0\]\.clips\[0\]\.stems\.musicDb/,
    );
    expect(problem((v) => (v.audio[0].clips[0].stems.effectsDb = 24.5))).toMatch(
      /stems\.effectsDb/,
    );
    expect(problem((v) => delete v.audio[0].clips[0].stems)).toMatch(/stems/);
    // A sound track has no levels of its own, and only game sound clips have any.
    expect(
      problem((v) => (v.audio[0].stems = { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 })),
    ).toMatch(/audio\[0\]/);
    expect(
      problem((v) => (v.audio[1].clips[0].stems = { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 })),
    ).toMatch(/audio\[1\]\.clips\[0\]/);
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

  it('refuses links of fewer than two clips, of clips that are not there, or in an order or twice', () => {
    expect(problem((v) => (v.links[0].clips = ['e1']))).toMatch(
      /links\[0\]\.clips must be at least two clips/,
    );
    expect(problem((v) => (v.links[0].clips = []))).toMatch(/links\[0\]\.clips must be/);
    expect(problem((v) => (v.links[0].clips = ['e1', 'missing']))).toMatch(
      /links\[0\]\.clips\[1\] must be a clip of the time line/,
    );
    // A track or a group is no clip.
    expect(problem((v) => (v.links[0].clips = ['cam', 'e1']))).toMatch(
      /links\[0\]\.clips\[0\] must be a clip of the time line/,
    );
    expect(problem((v) => (v.links[0].clips = ['m2', 'e1']))).toMatch(
      /links\[0\]\.clips\[1\] must be after the clip before it/,
    );
    expect(problem((v) => (v.links[0].clips = ['e1', 'e1']))).toMatch(
      /links\[0\]\.clips\[1\] must be after the clip before it/,
    );
    expect(problem((v) => (v.links[1].clips = ['ga1', 'm2']))).toMatch(
      /links\[1\]\.clips\[1\] must be a clip in no other link/,
    );
    // Any number of clips of either kind is one link.
    expect(problem((v) => (v.links[0].clips = ['e1', 'e2', 'ga1', 'm2']))).toMatch(
      /links\[1\]\.clips\[1\] must be a clip in no other link/,
    );
    expect(problem((v) => (v.links = [{ ...v.links[0], clips: ['e1', 'e2', 'm2'] }]))).toBe(null);
    expect(problem((v) => v.links.reverse())).toMatch(
      /links\[1\]\.id must be after the link before it/,
    );
    expect(problem((v) => (v.links[1].id = 'l-e1'))).toMatch(
      /links\[1\]\.id must be an id no other/,
    );
  });

  it('refuses references to types, tracks and files that are not there', () => {
    expect(problem((v) => (v.video[1].clips[0].type = 'nothing'))).toMatch(/type must be one of/);
    expect(problem((v) => (v.video[1].clips[0].type = 'playfield'))).toMatch(
      /other than the playfield/,
    );
    // A video reads nothing of the replay; a text can.
    expect(problem((v) => (v.video[1].clips[0].replay = { inPoint: 1000 }))).toMatch(
      /replay must be null: a clip of this type reads nothing of the replay/,
    );
    expect(problem((v) => (v.video[2].clips[0].replay = { inPoint: 1000 }))).toBe(null);
    expect(problem((v) => (v.video[2].clips[0].replay = { inPoint: 'x' }))).toMatch(
      /replay\.inPoint must be a number/,
    );
    expect(problem((v) => (v.video[2].clips[0].replay = { at: 1 }))).toMatch(
      /replay must be an object with the fields inPoint/,
    );
    expect(problem((v) => (v.video[2].clips[0].media.inPoint = 10))).toBe(null);
    // A text clip has no file, so its content anchor may be negative; a video clip's may not.
    expect(problem((v) => (v.video[2].clips[0].media.inPoint = -10))).toBe(null);
    expect(problem((v) => (v.video[1].clips[0].media.inPoint = -10))).toMatch(/media\.inPoint/);
    expect(problem((v) => (v.video[1].clips[0].media.inPoint = 10))).toBe(null);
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

  it('refuses more than four replays playing at once', () => {
    // Each from a different place of the replay: a playback of its own.
    const plays = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        videoTrack(`p${i}`, [gameplay(`pg${i}`, 0, 5000 * (i + 1) + 77, 5000 * (i + 1) + 1077)]),
      );
    expect(problem((v) => v.video.push(...plays(4)))).toMatch(/at most 4 replays at once/);
    expect(problem((v) => v.video.push(...plays(3)))).toBe(null);
    // A clip that reads the replay from the same origin is the same playback; one slipped is not.
    const reading = (inPoint: number) =>
      videoTrack('hud', [element('h', 'text', 0, 1000, { replay: { inPoint } })]);
    expect(problem((v) => v.video.push(...plays(3), reading(5077)))).toBe(null);
    expect(problem((v) => v.video.push(...plays(3), reading(5577)))).toMatch(
      /at most 4 replays at once/,
    );
    // Disabled clips, tracks and groups are not drawn.
    expect(
      problem((v) => {
        const extra = plays(4);
        extra[0]!.disabled = true;
        v.video.push(...extra);
      }),
    ).toBe(null);
    // Touching clips are not drawn together.
    expect(
      problem((v) => {
        v.video.push(...plays(3));
        v.video[1].clips = [];
        v.video[2].clips = [];
        v.links = [];
        v.video[0].clips = [gameplay('a', 0, 1100, 2100), gameplay('b', 1000, 3000, 4000)];
        v.audio[0].clips = [];
      }),
    ).toBe(null);
  });
});

describe('checkEditTimeline: the looks of the element clips', () => {
  const FILE: AssetRef = { sha256: 'e'.repeat(64), type: 'png', name: 'logo.png' };
  /** A time line of one element clip with `change` applied to it. */
  const withClip = (clip: ReturnType<typeof element>) =>
    timeline({ video: [videoTrack('t', [clip])] });
  const stored: EditCheckContext = { looks: 'stored', assets: [] };
  const resolved = (assets: AssetRef[] = []): EditCheckContext => ({
    looks: 'resolved',
    styles: BUILTIN_STYLES,
    assets,
  });
  const check = (value: EditTimeline, context: EditCheckContext) =>
    editTimelineProblem(value, context);

  it('accepts a style this version does not have when the looks are stored, and refuses it when resolved', () => {
    const later = withClip(element('e1', 'text', 0, 1000, { styleId: 'builtin:text.later' }));
    expect(check(later, stored)).toBeNull();
    expect(check(later, resolved())).toMatch(/styleId must be a style this version has/);
  });

  it('accepts sparse options when stored, and wants every option when resolved', () => {
    const sparse = withClip(element('e1', 'text', 0, 1000, { options: {} }));
    expect(check(sparse, stored)).toBeNull();
    expect(check(sparse, resolved())).toMatch(/options\.[a-zA-Z]+ must be present/);
    const complete = withClip(element('e1', 'text', 0, 1000, { ...newElementLook('text')! }));
    expect(check(complete, resolved())).toBeNull();
  });

  it('refuses an option value its style does not accept when resolved; stored values are plain data', () => {
    const look = newElementLook('pp')!;
    const key = Object.keys(look.options)[0]!;
    const bad = withClip(
      element('e1', 'pp', 0, 1000, { ...look, options: { ...look.options, [key]: {} as never } }),
    );
    expect(check(bad, resolved())).toMatch(new RegExp(`options\\.${key} must be`));
    // A layout preset's check holds stored values to their styles; this check holds them to plain values.
    expect(check(bad, stored)).toMatch(
      new RegExp(`options\\.${key} must be a number, true, false or a text`),
    );
  });

  it('wants the file an asset option names among the job’s assets, when resolved', () => {
    const look = newElementLook('image', FILE)!;
    const picture = withClip(element('e1', 'image', 0, 1000, look));
    expect(check(picture, resolved([FILE]))).toBeNull();
    expect(check(picture, resolved())).toMatch(/options must be a file of the job's assets/);
    // Stored looks name files a layout preset packs: no list to hold them to.
    expect(check(picture, stored)).toBeNull();
  });

  it('refuses a picture or a video that reads the replay, and a counter that cannot', () => {
    const picture = withClip(
      element('e1', 'image', 0, 1000, { ...newElementLook('image')!, replay: { inPoint: 2000 } }),
    );
    expect(check(picture, stored)).toMatch(
      /replay must be null: a clip of this type reads nothing of the replay/,
    );
    expect(check(picture, resolved())).toMatch(/replay must be null/);
  });
});
