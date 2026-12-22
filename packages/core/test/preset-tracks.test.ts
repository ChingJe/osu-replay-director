import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { describe, expect, it } from 'vitest';
import type { AssetRef } from '../src/asset-refs.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { firstProblem } from '../src/field-checks.ts';
import { checkLayoutPresetTracks } from '../src/layout-presets/check-layout-preset-tracks.ts';
import { anchorsOf, resolveAnchors, timelineStructure } from '../src/edit/preset-tracks.ts';
import type { LayoutPresetTracks, TimelineStructure } from '../src/edit/preset-tracks.ts';
import { facts, transform } from './edit-fixtures.ts';
import type { Damaged } from './edit-fixtures.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';

const FRAME = 1000 / 60;

function built(
  play: Partial<PlayFacts['play']> = {},
  change: (rules: TimelineRules) => void = () => {},
): EditTimeline {
  const rules = structuredClone(LONG_INTRO_RULES) as TimelineRules;
  change(rules);
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: facts(play),
  });
}

describe('timelineStructure', () => {
  it('finds the play, the cards and the end of the structure', () => {
    expect(timelineStructure(built())).toEqual({
      gameplay: { start: 10_000, end: 70_000, playEnd: 70_000 },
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
    // The play stops at the fail time; the failure effect follows it.
    expect(failed.gameplay).toEqual({ start: 10_000, end: 41_500, playEnd: 40_000 });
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
    expect(anchorsOf(structure, { start: 10_000, duration: 60_000 }, FRAME)).toEqual({
      start: { to: 'gameplayStart', offset: 0 },
      end: { to: 'playEnd', offset: 0 },
    });
    // Within a frame of the end is the end.
    expect(anchorsOf(structure, { start: 10_000, duration: 59_990 }, FRAME).end).toEqual({
      to: 'playEnd',
      offset: -10,
    });
  });

  it('anchor the end of a clip on a failed play to where the play stops, or the failure effect’s end', () => {
    const failed = timelineStructure(built({ end: 31_000, failTime: 31_000 }));
    expect(anchorsOf(failed, { start: 10_000, duration: 30_000 }, FRAME).end).toEqual({
      to: 'playEnd',
      offset: 0,
    });
    expect(anchorsOf(failed, { start: 10_000, duration: 31_500 }, FRAME).end).toEqual({
      to: 'gameplayEnd',
      offset: 0,
    });
    // The clip is laid again on a play that fails sooner: it ends where that play stops.
    const sooner = timelineStructure(built({ end: 21_000, failTime: 21_000 }));
    expect(
      resolveAnchors(sooner, anchorsOf(failed, { start: 10_000, duration: 30_000 }, FRAME)),
    ).toEqual({ start: 10_000, end: 30_000 });
  });

  it('anchor an end that falls on the end of a later card to that card, and on the video’s end to it', () => {
    expect(anchorsOf(structure, { start: 10_000, duration: 69_000 }, FRAME).end).toEqual({
      to: 'sceneEnd',
      scene: 'results',
      offset: 0,
    });
    const bare: TimelineStructure = { gameplay: null, scenes: {}, videoEnd: 900 };
    expect(anchorsOf(bare, { start: 300, duration: 600 }, FRAME).end).toEqual({
      to: 'videoEnd',
      offset: 0,
    });
    // Nothing is within a frame of it: a length.
    expect(anchorsOf(structure, { start: 12_000, duration: 38_000 }, FRAME).end).toEqual({
      duration: 38_000,
    });
  });

  it('anchor a clip inside the play to its start, with a length', () => {
    expect(anchorsOf(structure, { start: 15_000, duration: 3_000 }, FRAME)).toEqual({
      start: { to: 'gameplayStart', offset: 5000 },
      end: { duration: 3000 },
    });
  });

  it('anchor a clip on a card to the card', () => {
    expect(anchorsOf(structure, { start: 70_500, duration: 8_500 }, FRAME)).toEqual({
      start: { to: 'sceneStart', scene: 'results', offset: 500 },
      end: { to: 'sceneEnd', scene: 'results', offset: 0 },
    });
    expect(anchorsOf(structure, { start: 5000, duration: 2_000 }, FRAME)).toEqual({
      start: { to: 'sceneStart', scene: 'beatmapCard', offset: 0 },
      end: { duration: 2000 },
    });
  });

  it('anchor a clip after every structure to the end of the last one, and before all to the video', () => {
    expect(anchorsOf(structure, { start: 80_000, duration: 2_000 }, FRAME)).toEqual({
      start: { to: 'sceneEnd', scene: 'results', offset: 1000 },
      end: { duration: 2000 },
    });
    const bare = timelineStructure({ ...built(), video: [], audio: [] });
    expect(anchorsOf(bare, { start: 300, duration: 600 }, FRAME)).toEqual({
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
      const back = resolveAnchors(
        structure,
        anchorsOf(structure, { start: clip.start, duration: clip.end - clip.start }, FRAME),
      )!;
      expect(back.start).toBeCloseTo(clip.start, 9);
      expect(back.end).toBeCloseTo(clip.end, 9);
    }
  });

  it('put a clip on another play by its structure', () => {
    const longer = timelineStructure(built({ end: 121_000 }));
    const timings = [
      anchorsOf(structure, { start: 10_000, duration: 60_000 }, FRAME),
      anchorsOf(structure, { start: 15_000, duration: 3_000 }, FRAME),
      anchorsOf(structure, { start: 70_500, duration: 8_500 }, FRAME),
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
  const context = { looks: 'stored' as const, assets: [ASSET] };

  function tracks(): LayoutPresetTracks {
    const audio = {
      gainDb: 0,
      fadeInMs: 0,
      fadeOutMs: 100,
      volume: [],
      inPoint: 0,
      stream: 0,
      loop: false,
      speed: 1,
      keepPitch: true,
    };
    return {
      video: [
        { role: 'playfield', id: 'playfield', transform: transform() },
        {
          id: 'cam',
          kind: 'video',
          name: 'Cam',
          group: 'g',
          locked: false,
          disabled: false,
          transitions: [],
          clips: [
            {
              id: 'e1',
              kind: 'element',
              disabled: false,
              name: null,
              fadeInMs: 0,
              fadeOutMs: 0,
              type: 'video',
              styleId: 'builtin:video.plain',
              options: {},
              theme: CLASSIC_THEME,
              anchor: 'auto',
              replay: null,
              media: { inPoint: 300, speed: 1 },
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
              source: { kind: 'asset', asset: { ...ASSET } },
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
    expect(
      problem((v) =>
        v.video.push({ role: 'playfield', id: 'playfield2', transform: v.video[0].transform }),
      ),
    ).toMatch(/role must be a place not given before/);
    expect(problem((v) => (v.video[2].role = 'cardMusic'))).toMatch(
      /video\[2\]\.role must be one of background, playfield, cards/,
    );
    expect(problem((v) => (v.video[2].group = 'g'))).toMatch(
      /video\[2\] must be an object with the fields role, id/,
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
    expect(problem((v) => (v.video[1].clips[0].type = 'playfield'))).toMatch(/type/);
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

  it('checks the groups as the time line’s: a folder of an id, a kind, a name and its fold', () => {
    expect(problem((v) => (v.groups[0].keysFrom = null))).toMatch(
      /groups\[0\] must be an object with the fields/,
    );
    expect(problem((v) => (v.groups[0].priority = 1))).toMatch(
      /groups\[0\] must be an object with the fields/,
    );
    expect(problem((v) => delete v.groups[0].collapsed)).toMatch(
      /groups\[0\]\.collapsed must be present/,
    );
    expect(problem((v) => (v.groups[0].name = ''))).toMatch(/groups\[0\]\.name/);
  });
});
