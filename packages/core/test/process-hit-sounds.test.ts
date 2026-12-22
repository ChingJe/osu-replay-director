import { describe, expect, it } from 'vitest';
import { HitSoundFlags } from '../src/beatmap/types.ts';
import type { HitObject } from '../src/objects/types.ts';
import { SampleSet } from '../src/types.ts';
import { process, sliderAt } from './process-fixture.ts';
import type { OsuOptions } from './process-fixture.ts';

describe('processBeatmap: hit sounds', () => {
  function sounds(options: OsuOptions): readonly HitObject[] {
    return process(options).hitObjects;
  }

  it('inherits sample set, index and volume from the timing point', () => {
    const [circle] = sounds({
      timingPoints: ['0,500,4,2,3,60,1,0'],
      hitObjects: ['100,100,1000,1,8,0:0:0:0:'],
    });
    expect(circle!.hitSound).toEqual({
      hitSound: HitSoundFlags.Clap,
      normalSet: SampleSet.Soft,
      additionSet: SampleSet.Soft,
      index: 3,
      volume: 60,
      filename: '',
    });
  });

  it("prefers the object's own settings", () => {
    const [circle] = sounds({
      timingPoints: ['0,500,4,2,3,60,1,0'],
      hitObjects: ['100,100,1000,1,2,3:1:5:25:custom.wav'],
    });
    expect(circle!.hitSound).toEqual({
      hitSound: HitSoundFlags.Whistle,
      normalSet: SampleSet.Drum,
      additionSet: SampleSet.Normal,
      index: 5,
      volume: 25,
      filename: 'custom.wav',
    });
  });

  it('uses the normal set for additions when no addition set is given', () => {
    const [circle] = sounds({
      timingPoints: ['0,500,4,2,0,60,1,0'],
      hitObjects: ['100,100,1000,1,4,3:0:0:0:'],
    });
    expect(circle!.hitSound).toMatchObject({
      normalSet: SampleSet.Drum,
      additionSet: SampleSet.Drum,
    });
  });

  it('falls back to the beatmap sample set, then to normal', () => {
    const timingPoints = ['0,500,4,0,0,100,1,0'];
    const hitObjects = ['100,100,1000,1,0,0:0:0:0:'];
    const [withDefault] = sounds({
      general: ['SampleSet: Drum'],
      timingPoints,
      hitObjects,
    });
    expect(withDefault!.hitSound.normalSet).toBe(SampleSet.Drum);
    const [withoutDefault] = sounds({ general: ['SampleSet: None'], timingPoints, hitObjects });
    expect(withoutDefault!.hitSound.normalSet).toBe(SampleSet.Normal);
  });

  it('follows timing point changes over time', () => {
    const objects = sounds({
      timingPoints: ['0,500,4,1,0,100,1,0', '2000,-100,4,2,1,50,0,0'],
      hitObjects: ['100,100,1000,1,0', '200,100,2000,1,0'],
    });
    expect(objects[0]!.hitSound).toMatchObject({
      normalSet: SampleSet.Normal,
      index: 0,
      volume: 100,
    });
    expect(objects[1]!.hitSound).toMatchObject({ normalSet: SampleSet.Soft, index: 1, volume: 50 });
  });

  it('applies a timing point up to 5 ms after the object, like stable', () => {
    const timingPoints = ['0,500,4,1,0,100,1,0', '2005,-100,4,2,0,50,0,0'];
    const [onTime] = sounds({ timingPoints, hitObjects: ['100,100,2000,1,0'] });
    expect(onTime!.hitSound.normalSet).toBe(SampleSet.Soft);
    const [early] = sounds({ timingPoints, hitObjects: ['100,100,1999,1,0'] });
    expect(early!.hitSound.normalSet).toBe(SampleSet.Normal);
  });

  it('resolves a spinner at its end time', () => {
    const [spinner] = sounds({
      timingPoints: ['0,500,4,1,0,100,1,0', '3000,-100,4,2,0,50,0,0'],
      hitObjects: ['256,192,1000,12,4,3000'],
    });
    expect(spinner!.hitSound).toMatchObject({
      hitSound: HitSoundFlags.Finish,
      normalSet: SampleSet.Soft,
      volume: 50,
    });
  });

  it('resolves each slider edge against the timing point at its own time', () => {
    const beatmap = process({
      timingPoints: [
        '0,500,4,1,0,100,1,0',
        '1500,-100,4,2,2,70,0,0', // at the repeat
        '2000,-100,4,3,0,40,0,0', // at the tail
      ],
      hitObjects: ['100,100,1000,2,0,L|240:100,2,140,2|8|4,0:0|0:1|2:0,0:0:0:0:'],
    });
    const slider = sliderAt(beatmap, 0);
    expect(slider.edgeSounds).toEqual([
      {
        hitSound: HitSoundFlags.Whistle,
        normalSet: SampleSet.Normal,
        additionSet: SampleSet.Normal,
        index: 0,
        volume: 100,
        filename: '',
      },
      {
        hitSound: HitSoundFlags.Clap,
        normalSet: SampleSet.Soft,
        additionSet: SampleSet.Normal,
        index: 2,
        volume: 70,
        filename: '',
      },
      {
        hitSound: HitSoundFlags.Finish,
        normalSet: SampleSet.Soft,
        additionSet: SampleSet.Soft,
        index: 0,
        volume: 40,
        filename: '',
      },
    ]);
    // The body uses the slider's own sound and the timing point at its start.
    expect(slider.hitSound).toMatchObject({
      hitSound: 0,
      normalSet: SampleSet.Normal,
      index: 0,
      volume: 100,
    });
  });

  it("gives edges the slider's own sound and sets when none are listed", () => {
    const slider = sliderAt(
      process({ hitObjects: ['100,100,1000,2,2,L|240:100,2,140,,,2:3:0:0:'] }),
      0,
    );
    expect(slider.edgeSounds).toHaveLength(3);
    for (const edge of slider.edgeSounds) {
      expect(edge).toMatchObject({
        hitSound: HitSoundFlags.Whistle,
        normalSet: SampleSet.Soft,
        additionSet: SampleSet.Drum,
      });
    }
    expect(slider.hitSound).toMatchObject({
      hitSound: HitSoundFlags.Whistle,
      normalSet: SampleSet.Soft,
      additionSet: SampleSet.Drum,
    });
  });

  it("gives the edges after the listed ones the slider's own sound and sets", () => {
    const beatmap = process({
      hitObjects: [
        '100,100,1000,2,2,L|240:100,3,140,8,3:1,2:3:0:0:',
        // Without a length its repeats are dropped: its first and last edges remain.
        '100,100,5000,2,2,L|100:100,3,0,8|1|1|4,3:1|1:1|1:1|1:2,2:3:0:0:',
      ],
    });
    const edges = (index: number): number[][] =>
      sliderAt(beatmap, index).edgeSounds.map((edge) => [
        edge.hitSound,
        edge.normalSet,
        edge.additionSet,
      ]);
    const own = [HitSoundFlags.Whistle, SampleSet.Soft, SampleSet.Drum];
    const listed = [HitSoundFlags.Clap, SampleSet.Drum, SampleSet.Normal];
    expect(edges(0)).toEqual([listed, own, own, own]);
    expect(edges(1)).toEqual([listed, [HitSoundFlags.Finish, SampleSet.Normal, SampleSet.Soft]]);
  });

  it("ignores index, volume and filename in a slider's sample settings, like stable", () => {
    const slider = sliderAt(
      process({
        timingPoints: ['0,500,4,1,1,80,1,0'],
        hitObjects: ['100,100,1000,2,0,L|240:100,1,140,0|0,0:0|0:0,0:0:7:30:custom.wav'],
      }),
      0,
    );
    for (const sound of [slider.hitSound, ...slider.edgeSounds]) {
      expect(sound).toMatchObject({ index: 1, volume: 80, filename: '' });
    }
  });
});
