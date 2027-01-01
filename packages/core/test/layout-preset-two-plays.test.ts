import { describe, expect, it } from 'vitest';
import { samplePairPreset, sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import type { LayoutPresetElementClip, LayoutPresetTrackPlace } from '../src/edit/preset-tracks.ts';
import { checkLayoutPreset } from '../src/layout-presets/check-layout-preset.ts';
import {
  LAYOUT_PRESET_PARTS,
  kindOfLayoutPreset,
  layoutPresetOfKind,
  layoutPresetOfShape,
} from '../src/layout-presets/layout-preset.ts';
import type { LayoutPreset } from '../src/layout-presets/layout-preset.ts';
import { layoutPresetWithParts } from '../src/layout-presets/layout-preset-parts.ts';
import { readLayoutPresetJson } from '../src/layout-presets/read-layout-preset.ts';
import type { Damaged } from './edit-fixtures.ts';

const problemOf = (change: (preset: Damaged) => void, preset = samplePairPreset()) => {
  const damaged = structuredClone(preset) as Damaged;
  change(damaged);
  return checkLayoutPreset(damaged);
};

const firstClip = (preset: Damaged): LayoutPresetElementClip =>
  preset.parts.tracks.video.find((track: object) => 'clips' in track).clips[0];
const secondPlace = (preset: Damaged, list: 'video' | 'audio'): LayoutPresetTrackPlace =>
  preset.parts.tracks[list].find((entry: LayoutPresetTrackPlace) => entry.play === 2);
const without = (preset: Damaged, list: 'video' | 'audio'): void => {
  const tracks = preset.parts.tracks;
  tracks[list] = tracks[list].filter((entry: object) => entry !== secondPlace(preset, list));
};

describe('a layout preset of two plays', () => {
  it('is read back as it was written, as version 3', () => {
    const preset = samplePairPreset();
    expect(preset).toMatchObject({ version: 3, plays: 2 });
    const clip = firstClip(preset as Damaged);
    Object.assign(clip, { play: 2 });
    clip.timing.end = { to: 'playEnd', play: 2, offset: -40 };
    const track = preset.parts.tracks!.video.find((entry) => 'clips' in entry)!;
    preset.parts.tracks!.groups = [{ id: 'player-2', kind: 'video', name: '', collapsed: false }];
    for (const entry of preset.parts.tracks!.video) if ('clips' in entry) entry.group = null;
    Object.assign(track, { group: 'player-2' });
    expect(readLayoutPresetJson(JSON.stringify(preset))).toEqual({
      layoutPreset: preset,
      upgraded: false,
    });
  });

  it.each<[string, string, (preset: Damaged) => void]>([
    ['a third play', 'layoutPreset.plays must be 2', (p) => (p.plays = 3)],
    ['version 3 of one play', 'layoutPreset.version must be 2', (p) => delete p.plays],
    ['version 2 of two plays', 'layoutPreset.version must be 3', (p) => (p.version = 2)],
    ['one playfield', 'parts.tracks.video must be', (p) => without(p, 'video')],
    ['the sound of one play', 'parts.tracks.audio must be', (p) => without(p, 'audio')],
    ['a place of a third play', '.play must be', (p) => (secondPlace(p, 'video').play = 3 as 2)],
    [
      'a background of the second play',
      'parts.tracks.video[0]',
      (p) => (p.parts.tracks.video[0].play = 2),
    ],
    ['a clip of a third play', '.play must be', (p) => (firstClip(p).play = 3 as 2)],
    [
      'an anchor to a third play',
      '.timing.start.play must be',
      (p) => Object.assign(firstClip(p).timing.start, { play: 3 }),
    ],
    ['one skin', 'parts.skin', (p) => delete p.parts.skin.others],
    ['no second skin in the list', 'parts.skin.others', (p) => (p.parts.skin.others = [])],
    ['the mix of one play', 'parts.timeline.mix', (p) => delete p.parts.timeline.mix.others],
    [
      'a level out of range',
      'parts.timeline.mix.others[0].stems.musicDb',
      (p) => (p.parts.timeline.mix.others[0].stems.musicDb = 99),
    ],
  ])('is refused with %s, saying where', (_what, where, change) => {
    expect(problemOf(change)).toContain(where);
  });

  it('has fields that one of one play cannot have', () => {
    const pair = samplePairPreset().parts as Damaged;
    const one = (change: (preset: Damaged) => void) => problemOf(change, sampleLayoutPreset());
    expect(one(() => {})).toBeNull();
    expect(one((p) => (firstClip(p).play = 2))).toContain('.clips[0] must');
    expect(one((p) => Object.assign(firstClip(p).timing.start, { play: 1 }))).toContain(
      '.start must',
    );
    expect(one((p) => (p.parts.tracks = pair.tracks))).toContain('parts.tracks.video');
    expect(one((p) => (p.parts.skin = pair.skin))).toContain('parts.skin');
    expect(one((p) => (p.parts.timeline = pair.timeline))).toContain('parts.timeline.mix');
    const group = { id: 'some', kind: 'video', name: '', collapsed: false };
    expect(one((p) => p.parts.tracks.groups.push(group))).toContain('.name');
    expect(problemOf((p) => p.parts.tracks.groups.push(group))).toContain('.name');
  });

  it('stays of two plays cut down to some parts and given another shape', () => {
    const some = layoutPresetWithParts(samplePairPreset(), ['skin', 'timeline']);
    expect(kindOfLayoutPreset(some)).toEqual({ shape: 'horizontal', plays: 2 });
    expect(checkLayoutPreset(some)).toBeNull();
    const whole = layoutPresetWithParts(samplePairPreset(), LAYOUT_PRESET_PARTS);
    expect(whole).toEqual(samplePairPreset());
    expect(layoutPresetOfShape(samplePairPreset(), 'vertical')).toMatchObject({
      version: 3,
      shape: 'vertical',
      plays: 2,
    });
  });
});

describe('a layout preset of one play', () => {
  it('has the same bytes whatever said that it is of one', () => {
    const preset = sampleLayoutPreset();
    const text = (one: LayoutPreset) => JSON.stringify(one, null, 2);
    expect(text(layoutPresetOfKind(preset, { shape: 'horizontal', plays: 1 }))).toBe(text(preset));
    expect(preset.version).toBe(2);
    expect(Object.keys(layoutPresetOfKind(preset, { shape: 'vertical', plays: 1 }))).toEqual([
      ...Object.keys(preset),
      'shape',
    ]);
  });
});
