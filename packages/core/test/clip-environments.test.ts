/**
 * Which skin environment each clip draws or plays with. The limit on environments, the renderers
 * of a preview, an export and the playback screen, and the sample sets of the game sound all
 * ask `skinEnvironmentsOf`, so what is counted is what is loaded.
 */
import { describe, expect, it } from 'vitest';
import {
  gameSoundSkinIds,
  skinEnvironmentsOf,
  skinClipsOf,
  usedSkinEnvironments,
} from '../src/edit/clip-skins.ts';
import { skinEnvironmentKey } from '../src/edit/playfield-look.ts';
import type {
  AudioClip,
  EditTimeline,
  PlayfieldLook,
  VideoClip,
} from '../src/edit/edit-timeline.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  audioTrack,
  element,
  fail,
  gameplay,
  playAudio,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';

const BASE = gameplay('x', 0, 0, 1).look;
const lookOf = (skinId: string, extra: Partial<PlayfieldLook> = {}): PlayfieldLook => ({
  ...BASE,
  skinId,
  ...extra,
});

/** A play in Flat (its colours ignored), then Neon, with elements, a failure and sound clips in several skins. */
function mixed(): EditTimeline {
  const score = element('score', 'score', 0, 40_000, { styleId: 'builtin:score.skin' });
  const combo = element('combo', 'combo', 0, 40_000, { styleId: 'builtin:combo.skin' });
  const health = element('health', 'health', 0, 40_000, { styleId: 'builtin:health.skin' });
  Object.assign(score, { skinId: 'builtin:flat', ignoreBeatmapSkin: false });
  Object.assign(combo, { skinId: 'builtin:clean', ignoreBeatmapSkin: false });
  Object.assign(health, { skinId: 'builtin:flat', ignoreBeatmapSkin: true });
  const failing = fail('fail', 40_000);
  failing.look = lookOf('builtin:neon');
  const soundFlat = playAudio('snd1', 0, 1000, 21_000);
  soundFlat.skinId = 'builtin:flat';
  const soundArcade = playAudio('snd2', 20_000, 21_000, 41_000);
  soundArcade.skinId = 'builtin:arcade';
  return timeline({
    video: [
      videoTrack('playfield', [
        gameplay('g1', 0, 1000, 21_000, {
          look: lookOf('builtin:flat', { ignoreBeatmapColours: true }),
        }),
        gameplay('g2', 20_000, 21_000, 41_000, { look: lookOf('builtin:neon') }),
        failing,
      ]),
      videoTrack('hud', [score, combo, health]),
    ],
    audio: [audioTrack('game', [soundFlat, soundArcade])],
  });
}

describe('the environment a clip uses', () => {
  it('counts exactly what usedSkinEnvironments counts', () => {
    const line = mixed();
    const found = skinEnvironmentsOf(line, BUILTIN_STYLES);
    expect(found.all.map(skinEnvironmentKey)).toEqual(
      usedSkinEnvironments(line, BUILTIN_STYLES).map(skinEnvironmentKey),
    );
  });

  it('is the playfield clip’s own for a playfield clip and a failure effect', () => {
    const found = skinEnvironmentsOf(mixed(), BUILTIN_STYLES);
    const keys = (id: string): string => skinEnvironmentKey(found.of(clip(mixed(), id))!);
    expect(keys('g1')).toBe(
      skinEnvironmentKey({
        skinId: 'builtin:flat',
        ignoreBeatmapSkin: false,
        ignoreBeatmapColours: true,
      }),
    );
    expect(keys('fail')).toBe(
      skinEnvironmentKey({
        skinId: 'builtin:neon',
        ignoreBeatmapSkin: false,
        ignoreBeatmapColours: false,
      }),
    );
  });

  it('is a playfield’s environment for a skin element with its skin and switch, whatever the playfield does with the colours', () => {
    const line = mixed();
    const found = skinEnvironmentsOf(line, BUILTIN_STYLES);
    // The score is Flat with the beatmap's skin kept: Flat's environment of the first play, whose colours are ignored.
    expect(found.of(clip(line, 'score'))).toEqual({
      skinId: 'builtin:flat',
      ignoreBeatmapSkin: false,
      ignoreBeatmapColours: true,
    });
  });

  it('is an environment of its own for a skin element no playfield clip has the skin and switch of', () => {
    const line = mixed();
    const found = skinEnvironmentsOf(line, BUILTIN_STYLES);
    expect(found.of(clip(line, 'combo'))).toEqual({
      skinId: 'builtin:clean',
      ignoreBeatmapSkin: false,
      ignoreBeatmapColours: false,
    });
    // Flat with the beatmap's skin ignored is not Flat as the first play has it.
    expect(found.of(clip(line, 'health'))).toEqual({
      skinId: 'builtin:flat',
      ignoreBeatmapSkin: true,
      ignoreBeatmapColours: false,
    });
  });

  it('lists the environments that are drawn apart from the ones only game sound uses', () => {
    const line = mixed();
    const found = skinEnvironmentsOf(line, BUILTIN_STYLES);
    const skins = (list: readonly { skinId: string }[]): string[] => list.map((e) => e.skinId);
    expect(skins(found.all)).toEqual([
      'builtin:flat',
      'builtin:neon',
      'builtin:clean',
      'builtin:flat',
      'builtin:arcade',
    ]);
    // Arcade is only a sound: counted against the limit, never drawn.
    expect(skins(found.drawn)).toEqual([
      'builtin:flat',
      'builtin:neon',
      'builtin:clean',
      'builtin:flat',
    ]);
    expect(found.of(clip(line, 'snd1'))?.skinId).toBe('builtin:flat');
    expect(found.of(clip(line, 'snd2'))).toEqual({
      skinId: 'builtin:arcade',
      ignoreBeatmapSkin: false,
      ignoreBeatmapColours: false,
    });
  });

  it('is null for a clip that has no skin', () => {
    const line = mixed();
    line.video[1]!.clips.push(element('text', 'text', 0, 1000));
    const found = skinEnvironmentsOf(line, BUILTIN_STYLES);
    expect(found.of(clip(line, 'text'))).toBeNull();
  });

  it('gives every skin clip an environment the count has', () => {
    const line = mixed();
    const found = skinEnvironmentsOf(line, BUILTIN_STYLES);
    const counted = new Set(found.all.map(skinEnvironmentKey));
    for (const each of skinClipsOf(line, BUILTIN_STYLES)) {
      expect(counted.has(skinEnvironmentKey(found.of(each)!)), each.id).toBe(true);
    }
  });
});

describe('the game sound that is counted is the game sound that is loaded', () => {
  it('leaves out the clips of a muted track and the disabled clips, in `sounds` and in the count', () => {
    const line = mixed();
    const muted = playAudio('snd3', 0, 1000, 21_000);
    muted.skinId = 'builtin:neon';
    const off = playAudio('snd4', 0, 1000, 21_000);
    off.skinId = 'builtin:line';
    off.disabled = true;
    line.audio.push(audioTrack('muted', [muted], { muted: true }), audioTrack('off', [off]));
    const found = skinEnvironmentsOf(line, BUILTIN_STYLES);
    // Neon is the failure effect's, so only its sound use is in question: Line is in neither.
    expect(found.sounds).toEqual(['builtin:flat', 'builtin:arcade']);
    expect(found.soundClips.map((c) => c.id)).toEqual(['snd1', 'snd2']);
    expect(found.all.map((e) => e.skinId)).not.toContain('builtin:line');
    expect(gameSoundSkinIds(line, BUILTIN_STYLES)).toEqual(['builtin:flat', 'builtin:arcade']);
  });

  it('does not count a skin only a muted track plays, so a fifth one there is allowed and never loaded', () => {
    const line = mixed();
    expect(usedSkinEnvironments(line, BUILTIN_STYLES)).toHaveLength(5);
    const muted = playAudio('snd3', 0, 1000, 21_000);
    muted.skinId = 'imported:fifth';
    line.audio.push(audioTrack('muted', [muted], { muted: true }));
    expect(usedSkinEnvironments(line, BUILTIN_STYLES)).toHaveLength(5);
    expect(gameSoundSkinIds(line, BUILTIN_STYLES)).not.toContain('imported:fifth');
  });
});

function clip(line: EditTimeline, id: string): VideoClip | AudioClip {
  const found = [...line.video.flatMap((t) => t.clips), ...line.audio.flatMap((t) => t.clips)].find(
    (c: VideoClip | AudioClip) => c.id === id,
  );
  if (found === undefined) throw new Error(`No clip ${id}`);
  return found;
}
