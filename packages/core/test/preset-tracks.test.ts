import { describe, expect, it } from 'vitest';
import type { AssetRef } from '../src/asset-refs.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { firstProblem } from '../src/field-checks.ts';
import { checkLayoutPresetTracks } from '../src/layout-preset/check-layout-preset-tracks.ts';
import { anchorsOf, resolveAnchors, timelineStructure } from '../src/edit/preset-tracks.ts';
import type { LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { facts, layoutWithMedia, transform } from './edit-fixtures.ts';
import type { Damaged } from './edit-fixtures.ts';

const FRAME = 1000 / 60;

function built(
  play: Partial<PlayFacts['play']> = {},
  change: (rules: TimelineRules) => void = () => {},
): EditTimeline {
  const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  change(rules);
  return buildEditTimeline({ rules, layout: layoutWithMedia(), tracks: null, facts: facts(play) });
}

describe('timelineStructure', () => {
  it('finds the play, the cards and the end of the structure', () => {
    expect(timelineStructure(built())).toEqual({
      gameplay: { start: 10_000, end: 70_000 },
      scenes: {
        playerCard: { start: 0, end: 5000 },
        beatmapCard: { start: 5000, end: 10_000 },
        results: { start: 70_000, end: 79_000 },
      },
      videoEnd: 79_000,
    });
  });

  it('counts the failure effect into the play', () => {
    const failed = timelineStructure(built({ end: 31_000, failTime: 31_000 }));
    expect(failed.gameplay).toEqual({ start: 10_000, end: 41_500 });
    expect(failed.scenes.results).toEqual({ start: 41_500, end: 50_500 });
  });

  it('has nothing but the video’s start without the structure tracks', () => {
    expect(timelineStructure({ ...built(), video: [], audio: [] })).toEqual({
      gameplay: null,
      scenes: {},
      videoEnd: 0,
    });
  });
});

describe('anchors', () => {
  const structure = timelineStructure(built());

  it('anchor a clip over the whole play to both its ends', () => {
    expect(anchorsOf(structure, { start: 10_000, end: 70_000 }, FRAME)).toEqual({
      start: { to: 'gameplayStart', offset: 0 },
      end: { to: 'gameplayEnd', offset: 0 },
    });
    // Within a frame of the end is the end.
    expect(anchorsOf(structure, { start: 10_000, end: 69_990 }, FRAME).end).toEqual({
      to: 'gameplayEnd',
      offset: -10,
    });
  });

  it('anchor a clip inside the play to its start, with a length', () => {
    expect(anchorsOf(structure, { start: 15_000, end: 18_000 }, FRAME)).toEqual({
      start: { to: 'gameplayStart', offset: 5000 },
      end: { duration: 3000 },
    });
  });

  it('anchor a clip on a card to the card', () => {
    expect(anchorsOf(structure, { start: 70_500, end: 79_000 }, FRAME)).toEqual({
      start: { to: 'sceneStart', scene: 'results', offset: 500 },
      end: { to: 'sceneEnd', scene: 'results', offset: 0 },
    });
    expect(anchorsOf(structure, { start: 5000, end: 7000 }, FRAME)).toEqual({
      start: { to: 'sceneStart', scene: 'beatmapCard', offset: 0 },
      end: { duration: 2000 },
    });
  });

  it('anchor a clip after every structure to the end of the last one, and before all to the video', () => {
    expect(anchorsOf(structure, { start: 80_000, end: 82_000 }, FRAME)).toEqual({
      start: { to: 'sceneEnd', scene: 'results', offset: 1000 },
      end: { duration: 2000 },
    });
    const bare = timelineStructure({ ...built(), video: [], audio: [] });
    expect(anchorsOf(bare, { start: 300, end: 900 }, FRAME)).toEqual({
      start: { to: 'videoStart', offset: 300 },
      end: { duration: 600 },
    });
  });

  it('put a clip back where it was on the same play', () => {
    const clips = [
      { start: 10_000, end: 70_000 },
      { start: 15_000, end: 18_000 },
      { start: 70_500, end: 79_000 },
      { start: 2500, end: 9000 },
      { start: 80_000, end: 82_000 },
      { start: 0, end: 79_000 },
    ];
    for (const clip of clips) {
      const back = resolveAnchors(structure, anchorsOf(structure, clip, FRAME))!;
      expect(back.start).toBeCloseTo(clip.start, 9);
      expect(back.end).toBeCloseTo(clip.end, 9);
    }
  });

  it('put a clip on another play by its structure', () => {
    const longer = timelineStructure(built({ end: 121_000 }));
    const timings = [
      anchorsOf(structure, { start: 10_000, end: 70_000 }, FRAME),
      anchorsOf(structure, { start: 15_000, end: 18_000 }, FRAME),
      anchorsOf(structure, { start: 70_500, end: 79_000 }, FRAME),
    ];
    expect(timings.map((timing) => resolveAnchors(longer, timing))).toEqual([
      { start: 10_000, end: 130_000 },
      { start: 15_000, end: 18_000 },
      { start: 130_500, end: 139_000 },
    ]);
    // Without the player card the play starts sooner; without results their clips have no place.
    const shorter = timelineStructure(
      built({}, (rules) => {
        rules.intro.playerCard.enabled = false;
        rules.outro.results.enabled = false;
      }),
    );
    expect(resolveAnchors(shorter, timings[0]!)).toEqual({ start: 5000, end: 65_000 });
    expect(resolveAnchors(shorter, timings[2]!)).toBe(null);
    expect(
      resolveAnchors(shorter, { start: { to: 'videoEnd', offset: -100 }, end: { duration: 50 } }),
    ).toEqual({
      start: 64_900,
      end: 64_950,
    });
  });
});

describe('checkLayoutPresetTracks', () => {
  const ASSET: AssetRef = { sha256: 'c'.repeat(64), type: 'webm', name: 'voice.webm' };
  const context = { layout: layoutWithMedia(), assets: [ASSET] };

  function tracks(): LayoutPresetTracks {
    const audio = {
      gainDb: 0,
      fadeInMs: 0,
      fadeOutMs: 100,
      volume: [],
      inPoint: 0,
      stream: 0,
      loop: false,
    };
    return {
      video: [
        { role: 'playfield', id: 'playfield' },
        {
          id: 'cam',
          kind: 'video',
          name: 'Cam',
          group: 'g',
          locked: false,
          hidden: false,
          disabled: false,
          priority: 2,
          transitions: [],
          clips: [
            {
              id: 'e1',
              kind: 'element',
              disabled: false,
              name: null,
              fadeInMs: 0,
              fadeOutMs: 0,
              elementId: 'custom-video',
              replay: null,
              media: { inPoint: 300 },
              transform: transform(),
              timing: {
                start: { to: 'gameplayStart', offset: 0 },
                end: { to: 'gameplayEnd', offset: 0 },
              },
            },
          ],
        },
        { role: 'cards', id: 'cards' },
        { role: 'background', id: 'background' },
      ],
      audio: [
        { role: 'gameplayAudio', id: 'ga' },
        {
          id: 'sound',
          kind: 'audio',
          name: '',
          group: null,
          locked: false,
          muted: false,
          volumeDb: -3,
          clips: [
            {
              id: 'm1',
              kind: 'media',
              disabled: false,
              name: null,
              ...audio,
              source: { kind: 'element', elementId: 'custom-video' },
              timing: { start: { to: 'gameplayStart', offset: 0 }, end: { duration: 4000 } },
            },
            {
              id: 'm2',
              kind: 'media',
              disabled: false,
              name: 'Voice',
              ...audio,
              source: { kind: 'asset', asset: { ...ASSET } },
              timing: {
                start: { to: 'sceneStart', scene: 'results', offset: 10 },
                end: { duration: 2000 },
              },
            },
          ],
        },
        { role: 'cardMusic', id: 'music' },
      ],
      groups: [
        {
          id: 'g',
          kind: 'video',
          name: 'Cam',
          collapsed: false,
          locked: false,
          hidden: false,
          disabled: false,
          priority: null,
          keysFrom: { to: 'gameplayStart', offset: 0 },
          adjust: {
            pivot: [960, 540],
            opacity: { value: 1, keys: [{ id: 'k', at: -500, value: 0.5, curve: 'hold' }] },
            position: { value: [0, 0], keys: [] },
            scale: { value: 1.5, keys: [] },
            rotation: { value: 20, keys: [] },
          },
        },
      ],
      links: [{ id: 'l1', clips: ['e1', 'm1'], fadesLinked: true }],
    };
  }

  const problem = (change: (value: Damaged) => void) => {
    const value = JSON.parse(JSON.stringify(tracks()));
    change(value);
    return firstProblem(() => checkLayoutPresetTracks(value, 'tracks', context));
  };

  it('accepts saved tracks, also after a JSON round trip', () => {
    expect(problem(() => {})).toBe(null);
    expect(JSON.parse(JSON.stringify(tracks()))).toStrictEqual(tracks());
  });

  it('requires each place of the structure exactly once', () => {
    expect(problem((v) => v.video.shift())).toMatch(
      /tracks\.video must be a list with the place of playfield/,
    );
    expect(problem((v) => v.audio.pop())).toMatch(/place of cardMusic/);
    expect(problem((v) => v.video.push({ role: 'playfield', id: 'playfield2' }))).toMatch(
      /role must be a place not given before/,
    );
    expect(problem((v) => (v.video[0].role = 'cardMusic'))).toMatch(
      /video\[0\]\.role must be one of background, playfield, cards/,
    );
    expect(problem((v) => (v.video[0].group = 'g'))).toMatch(
      /video\[0\] must be an object with the fields role, id/,
    );
  });

  it('holds only element and sound clips, timed by anchors', () => {
    expect(problem((v) => (v.video[1].clips[0].kind = 'gameplay'))).toMatch(
      /kind must be one of element/,
    );
    expect(problem((v) => (v.video[1].clips[0].start = 0))).toMatch(
      /clips\[0\] must be an object with the fields/,
    );
    expect(problem((v) => (v.audio[1].clips[0].kind = 'song'))).toMatch(
      /kind must be one of media/,
    );
    expect(problem((v) => (v.video[1].clips[0].timing.start.to = 'cardStart'))).toMatch(
      /timing\.start\.to/,
    );
    expect(problem((v) => delete v.audio[1].clips[1].timing.start.scene)).toMatch(
      /timing\.start\.scene must be present/,
    );
    expect(problem((v) => (v.video[1].clips[0].timing.end.scene = 'results'))).toMatch(
      /timing\.end must be an object with the fields to, offset/,
    );
    expect(problem((v) => (v.audio[1].clips[0].timing.end = { duration: 50 }))).toMatch(
      /end\.duration must be a number from 100/,
    );
    expect(problem((v) => (v.audio[1].clips[0].fadeOutMs = 4001))).toMatch(/fadeOutMs/);
  });

  it('refuses references that are not there', () => {
    // The clip is a video, which reads nothing of the replay; the offset is a number.
    expect(problem((v) => (v.video[1].clips[0].replay = { offset: 0 }))).toMatch(
      /replay must be null/,
    );
    expect(problem((v) => (v.video[1].clips[0].replay = { offset: 'x' }))).toMatch(
      /replay\.offset must be a number/,
    );
    expect(problem((v) => (v.video[1].clips[0].elementId = 'playfield'))).toMatch(/elementId/);
    expect(problem((v) => (v.audio[1].clips[1].source.asset.sha256 = 'd'.repeat(64)))).toMatch(
      /source\.asset must be a file/,
    );
    expect(problem((v) => (v.links[0].clips = [v.links[0].clips[0], 'zz-missing']))).toMatch(
      /links\[0\]\.clips\[1\] must be a clip of the time line/,
    );
    expect(problem((v) => (v.links[0].clips = ['main', v.links[0].clips[1]]))).toMatch(
      /links\[0\]\.clips\[0\] must be a clip of the time line/,
    );
    expect(problem((v) => (v.video[1].group = 'nothing'))).toMatch(
      /video\[1\]\.group must be a video group/,
    );
    expect(problem((v) => (v.audio[1].id = 'cam'))).toMatch(
      /audio\[1\]\.id must be an id no other/,
    );
  });

  it('checks the groups as the time line’s, with key times from their anchor', () => {
    expect(problem((v) => (v.groups[0].keysFrom = { to: 'here', offset: 0 }))).toMatch(
      /keysFrom\.to/,
    );
    expect(problem((v) => delete v.groups[0].keysFrom)).toMatch(
      /groups\[0\]\.keysFrom must be present/,
    );
    expect(problem((v) => (v.groups[0].priority = 0))).toMatch(/groups\[0\]\.priority/);
    expect(problem((v) => (v.groups[0].adjust.scale.value = 0))).toMatch(/adjust\.scale\.value/);
  });

  it('requires an anchor exactly for a group that has keyframes', () => {
    // A group with keyframes needs its anchor…
    expect(problem((v) => (v.groups[0].keysFrom = null))).toMatch(
      /groups\[0\]\.keysFrom must be an anchor/,
    );
    // …and one without any must not have one.
    const unkeyed = (v: Damaged) => {
      v.groups[0].adjust.opacity.keys = [];
    };
    expect(problem(unkeyed)).toMatch(/groups\[0\]\.keysFrom must be null/);
    expect(
      problem((v) => {
        unkeyed(v);
        v.groups[0].keysFrom = null;
      }),
    ).toBe(null);
  });
});
