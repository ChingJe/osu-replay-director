import { describe, expect, it } from 'vitest';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { playfieldClipsOf } from '../src/edit/playfield-look.ts';
import { playOf } from '../src/edit/plays.ts';
import type { PlayNumber } from '../src/edit/plays.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { savedElementClips, timelineStructure } from '../src/edit/preset-tracks.ts';
import { withoutPlayerNames } from '../src/edit/two-plays-names.ts';
import type { PlayNames } from '../src/edit/two-plays-names.ts';
import { layoutPresetChanges, madeChangesOf } from '../src/layout-presets/layout-preset-changes.ts';
import type { LayoutPresetParts } from '../src/layout-presets/layout-preset.ts';
import { samplePairPreset } from '../../../test-support/layout-presets.ts';
import { facts } from './edit-fixtures.ts';
import { newVideo } from './two-plays-fixtures.ts';
import { shapeOf } from '../src/edit/frame-shape.ts';

const PLAYERS = ['Made Up', 'Invented'] as const;
const video = (): EditTimeline => newVideo(facts({}), facts({ start: 2500, end: 47_000 }));
const partsOf = (timeline: EditTimeline): LayoutPresetParts => ({
  tracks: withoutPlayerNames(layoutPresetTracksOf(timeline, 20), PLAYERS),
});
const contextOf = (timeline: EditTimeline) => ({
  structure: timelineStructure(timeline),
  frameMs: 20,
  timeline,
  shape: shapeOf(timeline),
});
const saved = partsOf(video());

function changed(change: (timeline: EditTimeline) => void) {
  const timeline = video();
  change(timeline);
  return [saved, partsOf(timeline), contextOf(timeline)] as const;
}

const fieldOf = (timeline: EditTimeline, play: PlayNumber) =>
  playfieldClipsOf(timeline).find((clip) => playOf(clip) === play)!;
const accuracyOf = (timeline: EditTimeline, play: PlayNumber) =>
  elementClipsOf(timeline).find((clip) => clip.type === 'accuracy' && playOf(clip) === play)!;

describe('what a video of two plays changed of its layout preset', () => {
  it('is nothing in a video just made', () => {
    expect(layoutPresetChanges(...changed(() => {}))).toEqual([]);
  });

  it.each([1, 2] as const)('is told of the playfield of play %s', (play) => {
    const moved = changed((timeline) => {
      fieldOf(timeline, play).transform.crop.value = [0.1, 0, 0, 0];
    });
    expect(layoutPresetChanges(...moved)).toMatchObject([{ part: 'tracks' }]);
    const made = madeChangesOf(...moved);
    expect(Object.keys(made)).toEqual([
      play === 1 ? 'tracks:playfield' : 'tracks:playfield:2',
      'tracks:order',
    ]);
    expect(layoutPresetChanges(...moved, undefined, made)).toEqual([]);
    const other = changed((timeline) => {
      for (const one of [1, 2] as const) {
        fieldOf(timeline, one).transform.crop.value = [0.1, 0, 0, 0];
      }
    });
    expect(layoutPresetChanges(...other, undefined, made)).toMatchObject([{ part: 'tracks' }]);
  });

  it('is nothing where skin elements that name no switch have that of the first play', () => {
    const timeline = newVideo(facts({ start: 2500, end: 47_000 }), facts({}));
    fieldOf(timeline, 1).look.ignoreBeatmapSkin = true;
    const clip = accuracyOf(timeline, 1);
    Object.assign(clip, { styleId: 'builtin:accuracy.skin', ignoreBeatmapSkin: true });
    const now = partsOf(timeline);
    const was = structuredClone(now);
    for (const one of savedElementClips(was.tracks!)) delete one.ignoreBeatmapSkin;
    expect(was).not.toEqual(now);
    expect(layoutPresetChanges(was, now, contextOf(timeline))).toEqual([]);
  });

  it('is told of an element that reads the other play', () => {
    const swapped = changed((timeline) => {
      const first = accuracyOf(timeline, 1);
      delete accuracyOf(timeline, 2).play;
      first.play = 2;
    });
    expect(layoutPresetChanges(...swapped)).toEqual([
      expect.objectContaining({ part: 'tracks', to: '2 tracks changed' }),
    ]);
  });

  it('is told of the sound and the skin of each play', () => {
    const { timeline, skin } = samplePairPreset().parts;
    const was = { timeline: timeline!, skin: skin! };
    const context = contextOf(video());
    for (const play of [1, 2] as const) {
      const is = structuredClone(was);
      const mix = play === 1 ? is.timeline.mix.gameplay : is.timeline.mix.others![0]!;
      const look = play === 1 ? is.skin : is.skin.others![0]!;
      mix.volumeDb = -20;
      mix.stems.effectsDb = -21;
      look.name = 'Another Skin';
      look.gameplay.cursorSize = 1.7;
      const labels = (players?: PlayNames) =>
        layoutPresetChanges(was, is, { ...context, players }).map(({ label }) => label);
      const plain = ['Game sound level', 'Effects level', 'Skin', 'Cursor size'];
      expect(labels()).toEqual(plain);
      expect(labels(PLAYERS)).toEqual(plain.map((label) => `${PLAYERS[play - 1]!}: ${label}`));
      const of = play === 1 ? '' : '2:';
      const made = madeChangesOf(was, is, context);
      expect(Object.keys(made).toSorted()).toEqual(
        [
          `skin:${of}cursorSize`,
          `skin:${of}name`,
          `timeline:${of}effectsVolume`,
          `timeline:${of}gameplayVolume`,
        ].toSorted(),
      );
      expect(layoutPresetChanges(was, is, context, undefined, made)).toEqual([]);
    }
  });

  it('is told without a name of what is of both plays', () => {
    const { timeline, skin } = samplePairPreset().parts;
    const was: LayoutPresetParts = { timeline: timeline!, skin: skin! };
    const is = structuredClone(was);
    is.skin!.gameplay.skipIntro = !is.skin!.gameplay.skipIntro;
    is.timeline!.mix.master.volumeDb -= 3;
    is.timeline!.mix.cardMusic.volumeDb -= 3;
    const context = { ...contextOf(video()), players: PLAYERS };
    const labels = layoutPresetChanges(was, is, context).map(({ label }) => label);
    expect(labels).toEqual(['Card music level', 'Master volume', 'Skip the intro']);
  });
});
