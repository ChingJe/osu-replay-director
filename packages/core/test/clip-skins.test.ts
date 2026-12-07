/**
 * The skin each clip keeps of its own: the clips that have a `Skin`, what an earlier version's
 * time line is read as (`withClipSkins`), what a clip put in starts with, and that editing the
 * skin of one clip changes no other clip.
 */
import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import {
  clipHasSkin,
  skinClipsOf,
  usedSkinEnvironments,
  withClipSkins,
} from '../src/edit/clip-skins.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { gameSoundClipsOf, playfieldClipsOf } from '../src/edit/playfield-look.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/scenes/scene-styles.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { styleDrawsSkin } from '../src/styles/skin-reads.ts';
import {
  audioTrack,
  element,
  facts,
  fail,
  gameplay,
  playAudio,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';
import { CTX, clipOf, ok, refused } from './edit-ops-fixtures.ts';

const FLAT = { skinId: 'builtin:flat' };
const NEON = { skinId: 'builtin:neon' };

/** A time line two playfield clips (Flat, then Neon ignoring the beatmap's skin) with one of each other skin-drawing kind, as an earlier version stored them. */
function legacyTimeline(): EditTimeline {
  return timeline({
    video: [
      videoTrack('playfield', [
        gameplay('g1', 0, 1000, 21_000, {
          look: { ...gameplay('x', 0, 0, 1).look, ...FLAT, ignoreBeatmapSkin: true },
        }),
        gameplay('g2', 20_000, 21_000, 41_000, {
          look: { ...gameplay('x', 0, 0, 1).look, ...NEON },
        }),
        fail('fail', 40_000),
      ]),
      videoTrack('hud-1', [
        element('score', 'score', 0, 40_000, { styleId: 'builtin:score.skin' }),
      ]),
      videoTrack('hud-2', [element('count', 'countdown', 0, 3000)]),
      videoTrack('hud-3', [element('pp', 'pp', 0, 40_000)]),
      // A leaderboard's choice of mod icons is not a skin it draws with.
      videoTrack('hud-4', [element('board', 'leaderboard', 0, 40_000, { skinId: 'builtin:flat' })]),
    ],
    audio: [
      audioTrack('game', [
        playAudio('snd1', 0, 1000, 21_000),
        playAudio('snd2', 20_000, 21_000, 41_000),
      ]),
    ],
  });
}

describe('the clips that have a skin', () => {
  it('are the playfield clips, the failure effects, the game sound clips and the elements that draw the skin’s images', () => {
    const ids = skinClipsOf(legacyTimeline(), BUILTIN_STYLES).map((clip) => clip.id);
    expect(ids.sort()).toEqual(['count', 'fail', 'g1', 'g2', 'snd1', 'snd2', 'score'].sort());
  });

  it('are told by the style an element is drawn in, a style that is missing being the type’s default', () => {
    const skinStyle = element('a', 'score', 0, 1000, { styleId: 'builtin:score.skin' });
    const missing = element('b', 'score', 0, 1000, { styleId: 'pack:score.gone' });
    const text = element('c', 'text', 0, 1000);
    expect(clipHasSkin(skinStyle, BUILTIN_STYLES)).toBe(true);
    expect(clipHasSkin(missing, BUILTIN_STYLES)).toBe(
      styleDrawsSkin(BUILTIN_STYLES.defaultOf('score')!),
    );
    expect(clipHasSkin(text, BUILTIN_STYLES)).toBe(false);
  });
});

describe('a time line an earlier version stored', () => {
  it('gives the skin elements, game sound clips and failure effects the look of the first playfield clip', () => {
    const stored = legacyTimeline();
    const read = withClipSkins(stored, BUILTIN_STYLES);
    const first = playfieldClipsOf(stored)[0]!.look;
    for (const id of ['score', 'count']) {
      const clip = elementClipsOf(read).find((c) => c.id === id)!;
      expect({ skinId: clip.skinId, ignore: clip.ignoreBeatmapSkin }, id).toEqual({
        skinId: 'builtin:flat',
        ignore: true,
      });
    }
    for (const sound of gameSoundClipsOf(read)) expect(sound.skinId).toBe(first.skinId);
    const failure = clipOf(read, 'fail');
    expect(failure?.kind === 'fail' && failure.look).toEqual(first);
  });

  it('leaves what draws no skin, and the playfield clips, as they are', () => {
    const read = withClipSkins(legacyTimeline(), BUILTIN_STYLES);
    const pp = elementClipsOf(read).find((c) => c.id === 'pp')!;
    expect(Object.hasOwn(pp, 'skinId')).toBe(false);
    expect(Object.hasOwn(pp, 'ignoreBeatmapSkin')).toBe(false);
    // The leaderboard keeps the choice of its mod icons and gets no switch.
    const board = elementClipsOf(read).find((c) => c.id === 'board')!;
    expect(board.skinId).toBe('builtin:flat');
    expect(Object.hasOwn(board, 'ignoreBeatmapSkin')).toBe(false);
    expect(playfieldClipsOf(read).map((c) => c.look)).toEqual(
      playfieldClipsOf(legacyTimeline()).map((c) => c.look),
    );
  });

  it('is not changed, and gives back the very time line when every clip has its skin', () => {
    const stored = legacyTimeline();
    const before = JSON.stringify(stored);
    const read = withClipSkins(stored, BUILTIN_STYLES);
    expect(JSON.stringify(stored)).toBe(before);
    expect(read).not.toBe(stored);
    expect(withClipSkins(read, BUILTIN_STYLES)).toBe(read);
  });

  it('takes the first drawn playfield clip’s look, not that of a disabled one that starts earlier', () => {
    const stored = legacyTimeline();
    const [early] = playfieldClipsOf(stored);
    early!.disabled = true;
    const read = withClipSkins(stored, BUILTIN_STYLES);
    expect(gameSoundClipsOf(read)[0]!.skinId).toBe('builtin:neon');
  });

  it('gives a skin element that kept only the skin of mod icons the playfield’s skin and switch', () => {
    const stored = legacyTimeline();
    elementClipsOf(stored).find((c) => c.id === 'score')!.skinId = 'builtin:neon';
    const read = withClipSkins(stored, BUILTIN_STYLES);
    const score = elementClipsOf(read).find((c) => c.id === 'score')!;
    expect(score).toMatchObject({ skinId: 'builtin:flat', ignoreBeatmapSkin: true });
  });
});

describe('a clip put in', () => {
  const FACTS_FAILED = facts({ failTime: 50_000 });
  const build = (look: Partial<ReturnType<typeof gameplay>['look']> = {}): EditTimeline =>
    buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts: FACTS_FAILED,
      seed: {
        look: { ...gameplay('x', 0, 0, 1).look, ...look },
        ignoreBeatmapHitsounds: false,
      },
    });

  it('has, in a new project, the start’s skin on every skin element, game sound clip and failure effect', () => {
    const made = build({ skinId: 'builtin:flat', ignoreBeatmapSkin: true });
    const skinElements = skinClipsOf(made, BUILTIN_STYLES).filter(
      (clip) => clip.kind === 'element',
    );
    expect(skinElements.length).toBeGreaterThan(3);
    for (const clip of skinElements) {
      expect(clip, clip.id).toMatchObject({ skinId: 'builtin:flat', ignoreBeatmapSkin: true });
    }
    expect(gameSoundClipsOf(made).map((clip) => clip.skinId)).toEqual([
      'builtin:flat',
      'builtin:flat',
    ]);
    const failure = made.video.flatMap((t) => t.clips).find((c) => c.kind === 'fail');
    expect(failure?.kind === 'fail' && failure.look?.skinId).toBe('builtin:flat');
    // Nothing is shared: each clip has a copy.
    const looks = made.video.flatMap((t) =>
      t.clips.flatMap((c) => (c.kind === 'fail' || c.kind === 'playfield' ? [c.look] : [])),
    );
    expect(new Set(looks).size).toBe(looks.length);
  });

  it('is made from a stored time line that checks and has no clip following another', () => {
    const made = build({ skinId: 'builtin:neon' });
    expect(withClipSkins(made, BUILTIN_STYLES)).toBe(made);
  });

  it('takes, for an element added, the skin and switch of the playfield clip it covers', () => {
    const base = withClipSkins(legacyTimeline(), BUILTIN_STYLES);
    // Over the second playfield clip (Neon).
    const added = ok(base, { op: 'addElement', type: 'skip', at: 30_000 });
    const score = added.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element' && clip.type === 'skip');
    expect(score).toMatchObject({ skinId: 'builtin:neon', ignoreBeatmapSkin: false });
  });

  it('takes, for an element that comes to a style of the skin, the skin of the playfield clip it covers', () => {
    const base = withClipSkins(legacyTimeline(), BUILTIN_STYLES);
    const text = element('t', 'score', 30_000, 3000, { styleId: 'builtin:score.classic' });
    base.video.push(videoTrack('late', [text]));
    const changed = ok(base, { op: 'setLook', clips: ['t'], styleId: 'builtin:score.skin' });
    expect(clipOf(changed.timeline, 't')).toMatchObject({
      skinId: 'builtin:neon',
      ignoreBeatmapSkin: false,
    });
  });
});

describe('a skin element put in a time line with no gameplay clip', () => {
  // What a new project starts with, as for a game sound put in with no gameplay clip.
  const START = {
    look: { ...gameplay('x', 0, 0, 1).look, skinId: 'builtin:neon', ignoreBeatmapSkin: true },
    ignoreBeatmapHitsounds: false,
  };
  const ctx = { ...CTX, fallbackSkin: START };
  const bare = (): EditTimeline =>
    timeline({
      video: [
        videoTrack('late', [element('t', 'score', 0, 3000, { styleId: 'builtin:score.classic' })]),
      ],
    });

  it('takes the skin and switch a new project starts with, when added', () => {
    const added = ok(bare(), { op: 'addElement', type: 'skip', at: 1000 }, ctx);
    const skip = added.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element' && clip.type === 'skip');
    expect(skip).toMatchObject({ skinId: 'builtin:neon', ignoreBeatmapSkin: true });
  });

  it('takes them too when it comes to a style of the skin', () => {
    const changed = ok(bare(), { op: 'setLook', clips: ['t'], styleId: 'builtin:score.skin' }, ctx);
    expect(clipOf(changed.timeline, 't')).toMatchObject({
      skinId: 'builtin:neon',
      ignoreBeatmapSkin: true,
    });
  });
});

describe('the failure effect and the game sound put back from the Media tab', () => {
  const PARAMS = {
    cards: builtinSceneChoices(),
    rules: DEFAULT_TIMELINE_RULES,
    gameplayBackground: { dim: 0.7, blur: 0, colour: null },
  };
  const failedFacts = facts({ failTime: 50_000 });
  const withNeonPlay = (): EditTimeline => {
    const made = buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts: failedFacts,
    });
    for (const clip of playfieldClipsOf(made)) clip.look = { ...clip.look, skinId: 'builtin:neon' };
    return made;
  };

  it('puts the failure effect and its sound back with the look of the playfield clip that comes before it', () => {
    const made = withNeonPlay();
    const failure = made.video.flatMap((t) => t.clips).find((c) => c.kind === 'fail')!;
    const without = ok(
      made,
      { op: 'delete', clips: [failure.id, 'fail-audio'], alone: true },
      { ...CTX, facts: failedFacts },
    );
    const start = failure.start;
    const back = ok(
      without.timeline,
      {
        op: 'placeMedia',
        item: { kind: 'project', item: 'failure' },
        at: start,
        track: null,
        params: PARAMS,
      },
      { ...CTX, facts: failedFacts },
    );
    const put = back.timeline.video.flatMap((t) => t.clips).find((c) => c.kind === 'fail');
    expect(put?.kind === 'fail' && put.look?.skinId).toBe('builtin:neon');
    const sound = gameSoundClipsOf(back.timeline).find((c) => c.part === 'fail');
    expect(sound?.skinId).toBe('builtin:neon');
    // It is a copy: a change to the playfield clip's look leaves it alone.
    expect(put?.kind === 'fail' && put.look).not.toBe(playfieldClipsOf(back.timeline)[0]!.look);
  });
});

describe('editing the skin of one clip', () => {
  /** Two clips of each kind that have a skin, all in Flat. */
  function pairs(): EditTimeline {
    const flat = { ...gameplay('x', 0, 0, 1).look, ...FLAT };
    return withClipSkins(
      timeline({
        video: [
          videoTrack('playfield', [
            gameplay('g1', 0, 1000, 21_000, { look: flat }),
            gameplay('g2', 20_000, 21_000, 41_000, { look: flat }),
            fail('f1', 40_000),
            fail('f2', 45_000),
          ]),
          videoTrack('hud', [
            element('s1', 'score', 0, 20_000, { styleId: 'builtin:score.skin' }),
            element('s2', 'score', 20_000, 20_000, { styleId: 'builtin:score.skin' }),
          ]),
          videoTrack('boards', [
            element('b1', 'leaderboard', 0, 20_000, { skinId: 'builtin:flat' }),
            element('b2', 'leaderboard', 20_000, 20_000, { skinId: 'builtin:flat' }),
          ]),
        ],
        audio: [
          audioTrack('game', [
            playAudio('p1', 0, 1000, 21_000),
            playAudio('p2', 20_000, 21_000, 41_000),
          ]),
        ],
      }),
      BUILTIN_STYLES,
    );
  }

  it('lists the skin of elements and game sound clips and the look of failure effects as properties', async () => {
    const { clipProperties } = await import('../src/edit/clip-properties.ts');
    const ids = clipProperties(BUILTIN_STYLES).map((p) => [p.id, [...p.owners]] as const);
    const owners = (id: string) => ids.find(([name]) => name === id)?.[1] ?? [];
    expect(owners('skin')).toEqual(expect.arrayContaining(['element:score', 'gameplayAudio']));
    expect(owners('skin:ignoreBeatmapSkin')).toContain('element:score');
    expect(owners('playfield:skinId')).toEqual(['playfield', 'fail']);
  });

  for (const [owner, a, b] of [
    ['an element', 's1', 's2'],
    ['a game sound clip', 'p1', 'p2'],
    ['a failure effect', 'f1', 'f2'],
    ['a playfield clip', 'g1', 'g2'],
  ] as const) {
    it(`does not change the other of two clips of ${owner}`, () => {
      const base = pairs();
      const edit: TimelineEdit =
        owner === 'a failure effect' || owner === 'a playfield clip'
          ? { op: 'setPlayfieldLook', clips: [a], patch: { skinId: 'builtin:neon' } }
          : { op: 'setClipSkin', clips: [a], skinId: 'builtin:neon' };
      const changed = ok(base, edit);
      expect(JSON.stringify(clipOf(changed.timeline, b))).toBe(JSON.stringify(clipOf(base, b)));
      expect(JSON.stringify(clipOf(changed.timeline, a))).not.toBe(JSON.stringify(clipOf(base, a)));
    });
  }

  it('changes with a playfield clip’s skin no skin element, game sound clip, failure effect or mod icon', () => {
    const base = pairs();
    const changed = ok(base, {
      op: 'setPlayfieldLook',
      clips: ['g1', 'g2'],
      patch: { skinId: 'builtin:neon', ignoreBeatmapSkin: true },
    });
    for (const id of ['s1', 's2', 'b1', 'b2', 'p1', 'p2', 'f1', 'f2']) {
      expect(JSON.stringify(clipOf(changed.timeline, id)), id).toBe(
        JSON.stringify(clipOf(base, id)),
      );
    }
  });

  it('writes the skin to the clips named that have one, and no mod icons', () => {
    const base = pairs();
    const changed = ok(base, {
      op: 'setClipSkin',
      clips: ['g1', 'f1', 's1', 'p1', 's2'],
      skinId: 'builtin:neon',
    });
    for (const id of ['s1', 's2', 'p1']) {
      expect(clipOf(changed.timeline, id), id).toMatchObject({ skinId: 'builtin:neon' });
    }
    expect(clipOf(changed.timeline, 'g1')).toMatchObject({ look: { skinId: 'builtin:neon' } });
    expect(clipOf(changed.timeline, 'f1')).toMatchObject({ look: { skinId: 'builtin:neon' } });
    expect(clipOf(changed.timeline, 'b1')).toMatchObject({ skinId: 'builtin:flat' });
    expect(changed.label).toBe('Change skin of 5 clips');
  });

  it('writes the switch to the clips that have it and leaves a game sound clip alone', () => {
    const base = pairs();
    const changed = ok(base, {
      op: 'setClipSkin',
      clips: ['g1', 'f1', 's1', 'p1'],
      ignoreBeatmapSkin: true,
    });
    expect(clipOf(changed.timeline, 'g1')).toMatchObject({ look: { ignoreBeatmapSkin: true } });
    expect(clipOf(changed.timeline, 'f1')).toMatchObject({ look: { ignoreBeatmapSkin: true } });
    expect(clipOf(changed.timeline, 's1')).toMatchObject({ ignoreBeatmapSkin: true });
    expect(JSON.stringify(clipOf(changed.timeline, 'p1'))).toBe(JSON.stringify(clipOf(base, 'p1')));
  });

  it('refuses a clip that has no skin, and a switch for game sound alone', () => {
    const base = pairs();
    expect(refused(base, { op: 'setClipSkin', clips: ['b1'], skinId: 'builtin:neon' })).toMatch(
      /has no skin/,
    );
    expect(refused(base, { op: 'setClipSkin', clips: ['p1'], ignoreBeatmapSkin: true })).toMatch(
      /ignore the beatmap skin/,
    );
    expect(refused(base, { op: 'setClipSkin', clips: ['s1'] })).toMatch(/nothing to set/);
  });

  it('is refused when it would make the time line use more than four skins, game sound and skin elements counted', () => {
    // Four skins already: Flat and Neon on the playfield clips, two more on a failure effect and a game sound clip.
    let base = pairs();
    base = ok(base, { op: 'setClipSkin', clips: ['g2'], skinId: 'builtin:neon' }).timeline;
    base = ok(base, { op: 'setClipSkin', clips: ['f1'], skinId: 'builtin:clean' }).timeline;
    base = ok(base, { op: 'setClipSkin', clips: ['p2'], skinId: 'builtin:arcade' }).timeline;
    expect(usedSkinEnvironments(base, BUILTIN_STYLES).map((e) => e.skinId)).toEqual(
      expect.arrayContaining(['builtin:flat', 'builtin:neon', 'builtin:clean', 'builtin:arcade']),
    );
    // A fifth, on a skin element.
    const reason = refused(base, { op: 'setClipSkin', clips: ['s2'], skinId: 'builtin:other' });
    expect(reason).toMatch(/at most 4 different skins/);
    // A skin element with the skin and switch of an environment that is there adds none.
    ok(base, { op: 'setClipSkin', clips: ['s2'], skinId: 'builtin:neon' });
  });
});

describe('a time line already at four skins', () => {
  /** Four playfield clips in four skins, with a failure effect, a skin element and game sound as an earlier version stored them. */
  function atTheLimit(): EditTimeline {
    const skins = ['builtin:flat', 'builtin:neon', 'builtin:clean', 'builtin:arcade'];
    return withClipSkins(
      timeline({
        video: [
          videoTrack(
            'playfield',
            skins.map((skinId, index) =>
              gameplay(
                `g${index + 1}`,
                index * 10_000,
                1000 + index * 10_000,
                11_000 + index * 10_000,
                {
                  look: { ...gameplay('x', 0, 0, 1).look, skinId },
                },
              ),
            ),
          ),
          videoTrack('hud', [
            element('score', 'score', 0, 40_000, { styleId: 'builtin:score.skin' }),
          ]),
          videoTrack('failing', [fail('fail', 40_000)]),
        ],
        audio: [audioTrack('game', [playAudio('snd1', 0, 1000, 11_000)])],
      }),
      BUILTIN_STYLES,
    );
  }

  it('reads with its first skin on the failure effect, skin element and game sound, and no fifth skin', () => {
    const base = atTheLimit();
    expect(usedSkinEnvironments(base, BUILTIN_STYLES)).toHaveLength(4);
    expect(clipOf(base, 'score')).toMatchObject({ skinId: 'builtin:flat' });
  });

  it('refuses a new skin for the first clip alone, saying how to get out', () => {
    // The first clip’s skin is also the one of the failure effect, the skin element and the sound.
    const reason = refused(atTheLimit(), {
      op: 'setClipSkin',
      clips: ['g1'],
      skinId: 'builtin:other',
    });
    expect(reason).toMatch(/at most 4 different skins/);
    expect(reason).toMatch(
      /Use the Skin menu, or select the clips that still use the old skin too/,
    );
  });

  it('allows it when the clips that still use the old skin are selected too', () => {
    const base = atTheLimit();
    const done = ok(base, {
      op: 'setClipSkin',
      clips: ['g1', 'fail', 'score', 'snd1'],
      skinId: 'builtin:other',
    });
    expect(usedSkinEnvironments(done.timeline, BUILTIN_STYLES)).toHaveLength(4);
  });
});
