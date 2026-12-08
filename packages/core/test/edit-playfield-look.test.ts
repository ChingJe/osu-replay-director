/**
 * How each playfield clip draws the play (its skin, cursor, 300s and what of the beatmap's look it
 * leaves out) and how each game sound clip chooses its hit sounds: the edits, the skin
 * environments a time line draws (and the limit on them), the first clip's look the video is
 * loaded with, and what a clip put in later starts with.
 */
import { describe, expect, it } from 'vitest';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { skinEnvironmentsOf } from '../src/edit/clip-skins.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import {
  DEFAULT_PLAYFIELD_LOOK,
  NO_BACKGROUND,
  backgroundClipAt,
  DEFAULT_PLAYFIELD_SEED,
  MAX_SKIN_ENVIRONMENTS,
  gameSoundClipsOf,
  newPlayfieldSeed,
  playfieldClipAt,
  playfieldClipsOf,
  playfieldLookAt,
  failureLook,
  gameSoundClipAt,
  primaryPlayfieldLook,
  skinEnvironmentKey,
  skinEnvironmentOf,
  storedPlayfieldSeed,
  withPlayfieldSeed,
} from '../src/edit/playfield-look.ts';
import type {
  EditTimeline,
  FailClip,
  GameplayAudioClip,
  PlayfieldLook,
} from '../src/edit/edit-timeline.ts';
import { CTX, clipOf, ok, refused } from './edit-ops-fixtures.ts';
import { failAudio } from './edit-audio-fixtures.ts';
import {
  audioTrack,
  background,
  fail,
  gameplay,
  playAudio,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';

/** What the game sound plays with at `time`, as the clip `gameSoundClipAt` names gives it (none: no skin of its own, the beatmap's samples). */
const gameSoundAt = (clips: readonly GameplayAudioClip[], time: number, part?: 'play' | 'fail') => {
  const clip = gameSoundClipAt(clips, time, part);
  return clip === null
    ? { skinId: null, ignoreBeatmapHitsounds: false }
    : { skinId: clip.skinId ?? null, ignoreBeatmapHitsounds: clip.ignoreBeatmapHitsounds };
};

/** The dim and blur behind the play at `time`, as the clip `backgroundClipAt` names gives them (none: black). */
const backgroundLookAt = (value: EditTimeline, time: number) => {
  const clip = backgroundClipAt(value, time);
  return clip === null ? NO_BACKGROUND : { dim: clip.dim, blur: clip.blur };
};

/** The skin environments the playfield clips of `value` draw. */
const drawnEnvironments = (value: EditTimeline) => [...skinEnvironmentsOf(value).drawn];

/** A look different from the default one in the way `change` says. */
const look = (change: Partial<PlayfieldLook>): PlayfieldLook => ({
  ...DEFAULT_PLAYFIELD_LOOK,
  ...change,
});

/** `count` playfield clips on one track, one after another, each with the look `looks[i]` (the default one when absent). */
function playfields(looks: readonly Partial<PlayfieldLook>[]): EditTimeline {
  const clips = looks.map((change, index) =>
    gameplay(`g${index + 1}`, index * 1000, 1000 + index * 1000, 1000 + (index + 1) * 1000, {
      look: look(change),
    }),
  );
  return timeline({
    video: [videoTrack('main', clips)],
    audio: [
      audioTrack('game', [
        playAudio('sound1', 0, 1000, 2000),
        playAudio('sound2', 1000, 2000, 3000),
      ]),
    ],
  });
}

const skinOf = (value: EditTimeline, id: string): string =>
  (clipOf(value, id) as { look: PlayfieldLook }).look.skinId;

describe('setPlayfieldLook', () => {
  it('sets the fields named on the clips named, and on no other clip', () => {
    const value = playfields([{}, {}, {}]);
    const made = ok(value, {
      op: 'setPlayfieldLook',
      clips: ['g2'],
      patch: { skinId: 'imported:other', cursorSize: 1.5, hideHit300: false },
    });
    expect(clipOf(made.timeline, 'g2')).toMatchObject({
      look: {
        ...DEFAULT_PLAYFIELD_LOOK,
        skinId: 'imported:other',
        cursorSize: 1.5,
        hideHit300: false,
      },
    });
    expect(clipOf(made.timeline, 'g1')).toEqual(clipOf(value, 'g1'));
    expect(clipOf(made.timeline, 'g3')).toEqual(clipOf(value, 'g3'));
    expect(made.label).toBe('Skin & gameplay of ‘Playfield’');
  });

  it('names a single field in its label and says how many clips with several', () => {
    const value = playfields([{}, {}]);
    expect(
      ok(value, { op: 'setPlayfieldLook', clips: ['g1'], patch: { cursorSize: 1.2 } }).label,
    ).toBe('Cursor size of ‘Playfield’');
    expect(
      ok(value, { op: 'setPlayfieldLook', clips: ['g1', 'g2'], patch: { skinId: 'imported:y' } })
        .label,
    ).toBe('Change skin of 2 clips');
  });

  it('writes one value to every clip named', () => {
    const made = ok(playfields([{}, { skinId: 'imported:b' }]), {
      op: 'setPlayfieldLook',
      clips: ['g1', 'g2'],
      patch: { ignoreBeatmapSkin: true },
    });
    expect(skinOf(made.timeline, 'g1')).toBe(DEFAULT_PLAYFIELD_LOOK.skinId);
    expect(skinOf(made.timeline, 'g2')).toBe('imported:b');
    for (const id of ['g1', 'g2']) {
      expect((clipOf(made.timeline, id) as { look: PlayfieldLook }).look.ignoreBeatmapSkin).toBe(
        true,
      );
    }
  });

  it('refuses an empty patch, a clip that is no playfield and a value no look can have, changing nothing', () => {
    const value = playfields([{}]);
    expect(refused(value, { op: 'setPlayfieldLook', clips: ['g1'], patch: {} })).toMatch(
      /nothing/i,
    );
    expect(
      refused(value, { op: 'setPlayfieldLook', clips: ['sound1'], patch: { skinId: 'x:y' } }),
    ).toMatch(/not a playfield/);
    for (const patch of [
      { cursorSize: 9 },
      { cursorSize: 0.1 },
      { skinId: 'no library id' },
      { hideHit300: 'yes' as unknown as boolean },
    ]) {
      expect(
        refused(value, { op: 'setPlayfieldLook', clips: ['g1'], patch }),
        JSON.stringify(patch),
      ).toMatch(/Not a valid skin setting/);
    }
  });

  it('refuses to switch on a clip that would be the fifth, and a time line stored with five', () => {
    const five = playfields([
      { skinId: 'imported:a' },
      { skinId: 'imported:b' },
      { skinId: 'imported:c' },
      { skinId: 'imported:d' },
      { skinId: 'imported:e' },
    ]);
    // A disabled clip draws nothing, so it does not count: the time line is valid until it is enabled.
    (clipOf(five, 'g5') as { disabled: boolean }).disabled = true;
    expect(editTimelineProblem(five, { looks: 'stored', assets: [] })).toBeNull();
    expect(refused(five, { op: 'setEnabled', clips: ['g5'], enabled: true, alone: true })).toMatch(
      /at most 4 different skins/,
    );
    // A file made by hand with five drawn is not a time line, and says why.
    (clipOf(five, 'g5') as { disabled: boolean }).disabled = false;
    expect(editTimelineProblem(five, { looks: 'stored', assets: [] })).toMatch(
      /at most 4 different skins \(counting the ignore beatmap switches\), not 5/,
    );
  });

  it('refuses a fifth skin setting, naming the limit, and takes a change inside the four', () => {
    // Five clips, four skin settings: the fifth clip shares the first's.
    const four = playfields([
      { skinId: 'imported:a' },
      { skinId: 'imported:b' },
      { skinId: 'imported:c' },
      { skinId: 'imported:d' },
      { skinId: 'imported:a' },
    ]);
    expect(editTimelineProblem(four, { looks: 'stored', assets: [] })).toBeNull();
    const reason = refused(four, {
      op: 'setPlayfieldLook',
      clips: ['g5'],
      patch: { skinId: 'imported:e' },
    });
    expect(reason).toBe(
      `A time line can use at most ${MAX_SKIN_ENVIRONMENTS} different skins (counting the ignore-beatmap switches). Use the Skin menu, or select the clips that still use the old skin too.`,
    );
    // Another switch that makes a fifth environment is refused too.
    expect(
      refused(four, {
        op: 'setPlayfieldLook',
        clips: ['g5'],
        patch: { ignoreBeatmapColours: true },
      }),
    ).toContain('at most 4');
    // A change that stays inside the four settings is taken.
    ok(four, { op: 'setPlayfieldLook', clips: ['g5'], patch: { skinId: 'imported:b' } });
    ok(four, {
      op: 'setPlayfieldLook',
      clips: ['g5'],
      patch: { cursorSize: 1.1, hideHit300: false },
    });
  });
});

describe('the skin environments a time line draws', () => {
  it('count the skin and what of the beatmap is left out, not the cursor or the 300s', () => {
    const value = playfields([
      {},
      { cursorSize: 1.7 },
      { hideHit300: false },
      { automaticCursorSize: true },
    ]);
    expect(drawnEnvironments(value)).toHaveLength(1);
    const more = playfields([
      {},
      { ignoreBeatmapSkin: true },
      { ignoreBeatmapColours: true },
      { skinId: 'imported:x' },
    ]);
    expect(drawnEnvironments(more)).toHaveLength(4);
    expect(new Set(drawnEnvironments(more).map(skinEnvironmentKey)).size).toBe(4);
  });

  it('leave out clips that are disabled and tracks that are, and list the first met first', () => {
    const value = playfields([
      { skinId: 'imported:b' },
      { skinId: 'imported:a' },
      { skinId: 'imported:c' },
    ]);
    value.video[0]!.clips[2]!.disabled = true;
    expect(drawnEnvironments(value).map((env) => env.skinId)).toEqual(['imported:b', 'imported:a']);
    value.video[0]!.disabled = true;
    expect(drawnEnvironments(value)).toEqual([]);
  });

  it('are the same for looks that differ only in how a play is drawn', () => {
    expect(skinEnvironmentKey(skinEnvironmentOf(look({ cursorSize: 2 })))).toBe(
      skinEnvironmentKey(skinEnvironmentOf(look({ cursorSize: 0.5, hideHit300: false }))),
    );
    expect(skinEnvironmentKey(skinEnvironmentOf(look({ ignoreBeatmapSkin: true })))).not.toBe(
      skinEnvironmentKey(skinEnvironmentOf(look({}))),
    );
  });
});

describe('the look the video is loaded with', () => {
  it('is that of the drawn playfield clip that starts first, the default look without one', () => {
    const value = playfields([{ skinId: 'imported:a' }, { skinId: 'imported:b' }]);
    expect(primaryPlayfieldLook(value).skinId).toBe('imported:a');
    // The first clip is disabled: the next one is what is drawn first.
    value.video[0]!.clips[0]!.disabled = true;
    expect(primaryPlayfieldLook(value).skinId).toBe('imported:b');
    // Nothing is drawn: the first clip there is, enabled or not.
    value.video[0]!.clips[1]!.disabled = true;
    expect(primaryPlayfieldLook(value).skinId).toBe('imported:a');
    expect(primaryPlayfieldLook(timeline())).toEqual(DEFAULT_PLAYFIELD_LOOK);
  });
});

describe('what a clip put in later starts with', () => {
  it('is a copy of the first clip’s look and the first game sound clip’s choice, else the fallback', () => {
    const value = playfields([{ skinId: 'imported:a', cursorSize: 1.3 }, { skinId: 'imported:b' }]);
    (clipOf(value, 'sound1') as { ignoreBeatmapHitsounds: boolean }).ignoreBeatmapHitsounds = true;
    const seed = newPlayfieldSeed(value, DEFAULT_PLAYFIELD_SEED);
    expect(seed.look).toEqual(look({ skinId: 'imported:a', cursorSize: 1.3 }));
    expect(seed.look).not.toBe((clipOf(value, 'g1') as { look: PlayfieldLook }).look);
    expect(seed.ignoreBeatmapHitsounds).toBe(true);
    const fallback = { look: look({ skinId: 'imported:fb' }), ignoreBeatmapHitsounds: true };
    expect(newPlayfieldSeed(timeline(), fallback)).toEqual(fallback);
  });

  it('is the look of the first clip that is drawn, the same clip the video is loaded with', () => {
    const value = playfields([{ skinId: 'imported:a' }, { skinId: 'imported:b' }]);
    (clipOf(value, 'g1') as { disabled: boolean }).disabled = true;
    expect(newPlayfieldSeed(value, DEFAULT_PLAYFIELD_SEED).look.skinId).toBe('imported:b');
    expect(primaryPlayfieldLook(value).skinId).toBe('imported:b');
    // With none drawn, the first of all.
    (clipOf(value, 'g2') as { disabled: boolean }).disabled = true;
    expect(newPlayfieldSeed(value, DEFAULT_PLAYFIELD_SEED).look.skinId).toBe('imported:a');
  });

  it('is taken from a stored time line that may not be one: the fallback when it gives no look', () => {
    const value = playfields([{ skinId: 'imported:a', cursorSize: 1.3 }]);
    expect(storedPlayfieldSeed(value, DEFAULT_PLAYFIELD_SEED).look).toEqual(
      look({ skinId: 'imported:a', cursorSize: 1.3 }),
    );
    expect(storedPlayfieldSeed('not a time line', DEFAULT_PLAYFIELD_SEED)).toEqual(
      DEFAULT_PLAYFIELD_SEED,
    );
    (clipOf(value, 'g1') as { look: PlayfieldLook }).look.cursorSize = 9;
    expect(storedPlayfieldSeed(value, DEFAULT_PLAYFIELD_SEED)).toEqual(DEFAULT_PLAYFIELD_SEED);
  });

  it('is given to every playfield and game sound clip, each its own copy, by an applied skin part', () => {
    const value = playfields([{}, { skinId: 'imported:b' }]);
    const seed = {
      look: look({ skinId: 'imported:s', cursorSize: 0.8 }),
      ignoreBeatmapHitsounds: true,
    };
    const applied = withPlayfieldSeed(value, seed);
    const looks = playfieldClipsOf(applied).map((clip) => clip.look);
    expect(looks).toEqual([seed.look, seed.look]);
    expect(looks[0]).not.toBe(looks[1]);
    expect(looks[0]).not.toBe(seed.look);
    expect(gameSoundClipsOf(applied).map((clip) => clip.ignoreBeatmapHitsounds)).toEqual([
      true,
      true,
    ]);
    // The time line given is as it was.
    expect(skinOf(value, 'g2')).toBe('imported:b');
    // And no clip follows the seed afterwards.
    const edited = ok(
      applied,
      { op: 'setPlayfieldLook', clips: ['g1'], patch: { cursorSize: 1.9 } },
      CTX,
    );
    expect((clipOf(edited.timeline, 'g2') as { look: PlayfieldLook }).look.cursorSize).toBe(0.8);
  });
});

describe('setHitsounds', () => {
  it('sets the choice on the game sound clips named only, as one step', () => {
    const value = playfields([{}, {}]);
    const made = ok(value, { op: 'setHitsounds', clips: ['sound2'], ignore: true });
    expect(gameSoundClipsOf(made.timeline).map((clip) => clip.ignoreBeatmapHitsounds)).toEqual([
      false,
      true,
    ]);
    expect(made.label).toMatch(/^Ignore beatmap hitsounds of/);
  });

  it('refuses a clip that is no game sound and a value that is no switch', () => {
    const value = playfields([{}]);
    expect(refused(value, { op: 'setHitsounds', clips: ['g1'], ignore: true })).toMatch(
      /not game sound/,
    );
    expect(
      refused(value, {
        op: 'setHitsounds',
        clips: ['sound1'],
        ignore: 'yes' as unknown as boolean,
      }),
    ).toMatch(/on or off/);
  });
});

describe('a split', () => {
  it('gives both halves the look of the clip, and later edits reach one of them only', () => {
    const value = playfields([{ skinId: 'imported:a', cursorSize: 1.4 }]);
    const split = applyEdit(value, { op: 'split', clips: ['g1'], at: 500, alone: true }, CTX);
    if (!split.ok) throw new Error(split.reason);
    const [first, second] = playfieldClipsOf(split.timeline);
    expect(first!.look).toEqual(second!.look);
    expect(first!.look).not.toBe(second!.look);
    const edited = ok(split.timeline, {
      op: 'setPlayfieldLook',
      clips: [first!.id],
      patch: { skinId: 'imported:z' },
    });
    expect(playfieldClipsOf(edited.timeline).map((clip) => clip.look.skinId)).toEqual([
      'imported:z',
      'imported:a',
    ]);
  });
});

describe('the look the video draws the play with at a time', () => {
  /** Two clips that split one play at beatmap time 2000: the first Clean, the second Flat. */
  const split = (): EditTimeline =>
    playfields([{ skinId: 'builtin:clean' }, { skinId: 'builtin:flat' }]);

  it('is the look of the clip that plays that time, and the first drawn one where none does', () => {
    const value = split();
    expect(playfieldLookAt(value, 1000).skinId).toBe('builtin:clean');
    expect(playfieldLookAt(value, 1999).skinId).toBe('builtin:clean');
    // The cut belongs to the clip that starts there.
    expect(playfieldLookAt(value, 2000).skinId).toBe('builtin:flat');
    expect(playfieldLookAt(value, 2999).skinId).toBe('builtin:flat');
    // Before the first clip and after the last: nothing plays, the first drawn clip's look stands.
    expect(playfieldLookAt(value, 0).skinId).toBe('builtin:clean');
    expect(playfieldLookAt(value, 5000).skinId).toBe('builtin:clean');
    expect(playfieldClipAt(value, 5000)).toBeNull();
  });

  it('is the look of the clip drawn on top when several play one time, disabled ones left out', () => {
    const value = timeline({
      video: [
        videoTrack('low', [
          gameplay('a', 0, 1000, 3000, { look: look({ skinId: 'builtin:clean' }) }),
        ]),
        videoTrack('high', [
          gameplay('b', 0, 1000, 3000, { look: look({ skinId: 'builtin:flat' }) }),
        ]),
      ],
    });
    expect(playfieldLookAt(value, 1500).skinId).toBe('builtin:flat');
    const hiddenTop = timeline({
      video: [
        value.video[0]!,
        { ...value.video[1]!, disabled: true } as (typeof value.video)[number],
      ],
    });
    expect(playfieldLookAt(hiddenTop, 1500).skinId).toBe('builtin:clean');
  });

  it('is the default look for a time line with no playfield clip', () => {
    expect(playfieldLookAt(timeline({ video: [videoTrack('t', [])] }), 100)).toEqual(
      DEFAULT_PLAYFIELD_LOOK,
    );
  });
});

describe('the game sound the video is heard with at a time', () => {
  /** The game sound clips that are mixed (enabled, on tracks that are not muted), track by track from the lowest. */
  const heard = (value: EditTimeline) => skinEnvironmentsOf(value).soundClips;

  /** Two play sounds one after another (beatmap 1000–2000, 2000–3000), each with its own skin and switch, and a failure's. */
  const twoSounds = (): EditTimeline => {
    const first = { ...playAudio('s1', 0, 1000, 2000), skinId: 'builtin:flat' };
    const second = {
      ...playAudio('s2', 1000, 2000, 3000),
      skinId: 'builtin:neon',
      ignoreBeatmapHitsounds: true,
    };
    const failing = { ...failAudio('sf', 2000, 1500), skinId: 'builtin:arcade' };
    return timeline({ audio: [audioTrack('game', [first, second, failing])] });
  };

  it('is the choice of the game sound clip that plays the moment', () => {
    const value = twoSounds();
    expect(gameSoundAt(heard(value), 1500)).toEqual({
      skinId: 'builtin:flat',
      ignoreBeatmapHitsounds: false,
    });
    expect(gameSoundAt(heard(value), 2500)).toEqual({
      skinId: 'builtin:neon',
      ignoreBeatmapHitsounds: true,
    });
  });

  it('is the choice of the topmost clip when several play the moment', () => {
    const value = twoSounds();
    const over = { ...playAudio('s3', 0, 1000, 3000), skinId: 'builtin:clean' };
    value.audio.push(audioTrack('over', [over]));
    expect(gameSoundAt(heard(value), 1500).skinId).toBe('builtin:clean');
    value.audio[1]!.clips[0]!.disabled = true;
    expect(gameSoundAt(heard(value), 1500).skinId).toBe('builtin:flat');
  });

  it('is that of the clip that starts first where no clip plays the moment', () => {
    const value = twoSounds();
    expect(gameSoundAt(heard(value), 500).skinId).toBe('builtin:flat');
    expect(gameSoundAt(heard(value), 9000).skinId).toBe('builtin:flat');
  });

  it('is the failure sound clip’s choice for the failure sound', () => {
    expect(gameSoundAt(heard(twoSounds()), 2500, 'fail').skinId).toBe('builtin:arcade');
  });

  it('leaves the clips that are not mixed out: a muted topmost clip does not hide the one below', () => {
    const value = twoSounds();
    const over = { ...playAudio('s3', 0, 1000, 3000), skinId: 'builtin:clean' };
    value.audio.push(audioTrack('over', [over], { muted: true }));
    expect(gameSoundAt(heard(value), 1500).skinId).toBe('builtin:flat');
    expect(gameSoundAt(heard(value), 2500)).toEqual({
      skinId: 'builtin:neon',
      ignoreBeatmapHitsounds: true,
    });
    // A muted track over a clip that has no switch of its own does not lend its switch either.
    over.ignoreBeatmapHitsounds = true;
    expect(gameSoundAt(heard(value), 1500).ignoreBeatmapHitsounds).toBe(false);
  });

  it('is what no clip gives where only muted clips cover the moment', () => {
    const muted = { ...playAudio('s', 0, 1000, 2000), skinId: 'builtin:flat' };
    const value = timeline({ audio: [audioTrack('game', [muted], { muted: true })] });
    expect(gameSoundAt(heard(value), 1500)).toEqual(gameSoundAt(heard(timeline()), 1500));
    expect(gameSoundAt(heard(value), 1500)).toEqual({
      skinId: null,
      ignoreBeatmapHitsounds: false,
    });
    expect(gameSoundAt(heard(value), 1500, 'fail').skinId).toBeNull();
  });

  it('is no skin and the beatmap’s samples for a time line without a game sound clip, a clip that stores no skin', () => {
    expect(gameSoundAt(heard(timeline()), 100)).toEqual({
      skinId: null,
      ignoreBeatmapHitsounds: false,
    });
    const stored = timeline({ audio: [audioTrack('game', [playAudio('s', 0, 1000, 2000)])] });
    expect(gameSoundAt(heard(stored), 1500).skinId).toBeNull();
  });
});

describe('the look the play of the failure effect is drawn with', () => {
  const failing = (start: number, skinId: string, extra: Partial<FailClip> = {}): FailClip => ({
    ...fail(`f${start}`, start),
    look: look({ skinId }),
    ...extra,
  });

  it('is that of the failure effect that starts first among those drawn', () => {
    const value = timeline({
      video: [
        videoTrack('play', [
          gameplay('g', 0, 1000, 3000, { look: look({ skinId: 'builtin:clean' }) }),
        ]),
        videoTrack('fail', [failing(5000, 'builtin:neon'), failing(4000, 'builtin:flat')]),
      ],
    });
    expect(failureLook(value)?.skinId).toBe('builtin:flat');
    value.video[1]!.clips[1]!.disabled = true;
    expect(failureLook(value)?.skinId).toBe('builtin:neon');
    value.video[1]!.disabled = true;
    expect(failureLook(value)).toBeNull();
  });

  it('is the failure effect’s own, whatever the play before it draws with', () => {
    const value = timeline({
      video: [
        videoTrack('play', [
          gameplay('g', 0, 1000, 3000, { look: look({ skinId: 'builtin:clean' }) }),
        ]),
        videoTrack('fail', [
          failing(4000, 'builtin:neon', { look: look({ skinId: 'builtin:neon', cursorSize: 2 }) }),
        ]),
      ],
    });
    expect(failureLook(value)).toMatchObject({ skinId: 'builtin:neon', cursorSize: 2 });
  });

  it('is none for a time line with no failure effect, and for one an earlier version stored with no look', () => {
    expect(failureLook(timeline())).toBeNull();
    const stored = timeline({ video: [videoTrack('fail', [fail('f', 4000)])] });
    delete (stored.video[0]!.clips[0] as { look?: unknown }).look;
    expect(failureLook(stored)).toBeNull();
  });
});

describe('the background the video draws behind the play at a time', () => {
  /** Two plays one after another (video 0–1000 and 1000–2000) and a background clip under each. */
  const twoBackgrounds = (): EditTimeline =>
    timeline({
      video: [
        videoTrack('bg', [
          background('b1', 0, 1000, { dim: 0.2, blur: 4 }),
          background('b2', 1000, 1000, { dim: 0.9, blur: 12 }),
        ]),
        videoTrack('play', [gameplay('g1', 0, 1000, 2000), gameplay('g2', 1000, 2000, 3000)]),
      ],
    });

  it('is the dim and blur of the background clip under the play being shown', () => {
    const value = twoBackgrounds();
    expect(backgroundLookAt(value, 1500)).toEqual({ dim: 0.2, blur: 4 });
    expect(backgroundLookAt(value, 2500)).toEqual({ dim: 0.9, blur: 12 });
  });

  it('is the first background clip’s where no clip covers the moment or no play shows it', () => {
    const value = twoBackgrounds();
    expect(backgroundLookAt(value, 9000)).toEqual({ dim: 0.2, blur: 4 });
    expect(backgroundLookAt(value, 0)).toEqual({ dim: 0.2, blur: 4 });
  });

  it('leaves out disabled clips and is black for a video with no background', () => {
    const value = twoBackgrounds();
    const off = timeline({
      video: [
        videoTrack('bg', [
          { ...value.video[0]!.clips[0]!, disabled: true },
          value.video[0]!.clips[1]!,
        ]),
        value.video[1]!,
      ],
    });
    expect(backgroundLookAt(off, 1500)).toEqual({ dim: 0.9, blur: 12 });
    expect(backgroundLookAt(timeline({ video: [videoTrack('t', [])] }), 100)).toEqual({
      dim: 1,
      blur: 0,
    });
  });
});
