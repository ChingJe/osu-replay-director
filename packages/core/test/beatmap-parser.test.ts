import { beforeAll, describe, expect, it } from 'vitest';
import { BeatmapParseError, parseBeatmap } from '../src/beatmap/parser.ts';
import { HitSoundFlags } from '../src/beatmap/types.ts';
import type { Beatmap, HitObjectData, SliderData } from '../src/beatmap/types.ts';
import { SampleSet } from '../src/types.ts';
import {
  LOCAL_FILES,
  describeWithLocalData,
  localPath,
  realMapExpectation,
} from '../../../test-support/local-data.ts';
import { readZipTextEntries } from './zip-reader.ts';

function countKinds(objects: HitObjectData[]): { circle: number; slider: number; spinner: number } {
  const counts = { circle: 0, slider: 0, spinner: 0 };
  for (const object of objects) counts[object.kind] += 1;
  return counts;
}

describeWithLocalData(
  'parseBeatmap: the local real map (local data)',
  [LOCAL_FILES.realMapOsz],
  () => {
    const expected = realMapExpectation('realMapOsz', { meta: true, counts: true });
    const byVersion = new Map<string, Beatmap>();

    beforeAll(async () => {
      const files = await readZipTextEntries(localPath(LOCAL_FILES.realMapOsz), (name) =>
        name.endsWith('.osu'),
      );
      for (const text of files.values()) {
        const beatmap = parseBeatmap(text, 'stable');
        byVersion.set(beatmap.metadata.version, beatmap);
      }
    });

    it('reads the preview time of every difficulty', () => {
      expect([...byVersion.values()].map((beatmap) => beatmap.general.previewTime)).toEqual(
        expected.difficulties.map(() => expected.previewTime),
      );
    });

    it('finds every difficulty', () => {
      expect([...byVersion.keys()].sort()).toEqual(
        expected.difficulties.map((difficulty) => difficulty.version).sort(),
      );
    });

    it.each(
      expected.difficulties.map((d): [string, number, number, number, number] => [
        d.version,
        d.total,
        d.circles,
        d.sliders,
        d.spinners,
      ]),
    )('%s has the expected object counts', (version, total, circles, sliders, spinners) => {
      const beatmap = byVersion.get(version)!;
      expect(beatmap.hitObjects).toHaveLength(total);
      expect(countKinds(beatmap.hitObjects)).toEqual({
        circle: circles,
        slider: sliders,
        spinner: spinners,
      });
    });

    it('shares format, mode and metadata across difficulties', () => {
      for (const beatmap of byVersion.values()) {
        expect(beatmap.formatVersion).toBe(14);
        expect(beatmap.general.mode).toBe(0);
        expect(beatmap.general.audioFilename).toBe('audio.mp3');
        expect(beatmap.metadata.title).toBe(expected.title);
        expect(beatmap.metadata.artist).toBe(expected.artist);
        // One mapper made the set: every difficulty names the same host.
        expect(beatmap.metadata.creator).not.toBe('');
        expect(beatmap.metadata.creator).toBe([...byVersion.values()][0]!.metadata.creator);
        expect(beatmap.timingPoints.length).toBeGreaterThan(0);
        expect(beatmap.timingPoints.some((point) => point.uninherited)).toBe(true);
      }
    });

    it('keeps every slider structurally consistent', () => {
      for (const beatmap of byVersion.values()) {
        for (const object of beatmap.hitObjects) {
          expect(Number.isFinite(object.x) && Number.isFinite(object.y)).toBe(true);
          if (object.kind === 'slider') {
            expect(object.curve[0]!.points.length).toBeGreaterThan(0);
            expect(object.slides).toBeGreaterThanOrEqual(1);
            expect(object.length).toBeGreaterThan(0);
            expect(object.edgeSounds.length).toBeLessThanOrEqual(object.slides + 1);
            expect(object.edgeSets.length).toBeLessThanOrEqual(object.slides + 1);
          } else if (object.kind === 'spinner') {
            expect(object.endTime).toBeGreaterThan(object.time);
          }
        }
        const times = beatmap.hitObjects.map((object) => object.time);
        expect([...times].sort((a, b) => a - b)).toEqual(times);
      }
    });

    it('parses the Normal difficulty in detail', () => {
      const normal = byVersion.get('Normal')!;

      expect(normal.general).toEqual({
        audioFilename: 'audio.mp3',
        audioLeadIn: 0,
        previewTime: 129848,
        sampleSet: SampleSet.Soft,
        stackLeniency: 0.5,
        mode: 0,
      });
      expect(normal.difficulty).toEqual({
        hpDrainRate: 3,
        circleSize: 2.7,
        overallDifficulty: 4,
        approachRate: 5.5,
        sliderMultiplier: 1.3,
        sliderTickRate: 1,
      });
      expect(normal.events.background).toEqual({ filename: 'kiyoi.png', xOffset: 0, yOffset: 0 });
      expect(normal.events.breaks).toEqual([
        { startTime: 34310, endTime: 43477 },
        { startTime: 88080, endTime: 97248 },
        { startTime: 131032, endTime: 140526 },
      ]);

      expect(normal.timingPoints[0]).toEqual({
        time: 668,
        beatLength: 327.868852459016,
        meter: 4,
        sampleSet: SampleSet.Soft,
        sampleIndex: 1,
        volume: 60,
        uninherited: true,
        effects: 0,
      });
      expect(normal.timingPoints[2]).toMatchObject({
        time: 18373,
        beatLength: -100,
        volume: 70,
        uninherited: false,
      });

      expect(normal.colours.combo).toHaveLength(8);
      expect(normal.colours.combo[0]).toEqual({ r: 255, g: 128, b: 0 });
      expect(normal.colours.combo[7]).toEqual({ r: 255, g: 87, b: 87 });
      expect(normal.colours.sliderBorder).toBeNull();
      expect(normal.colours.sliderTrackOverride).toBeNull();

      // 159,379,13127,6,0,L|127:246,1,130,6|8,3:2|0:2,0:0:0:0:
      expect(normal.hitObjects[0]).toEqual({
        kind: 'slider',
        x: 159,
        y: 379,
        time: 13127,
        newCombo: true,
        comboColourSkip: 0,
        hitSound: 0,
        hitSample: { normalSet: 0, additionSet: 0, index: 0, volume: 0, filename: '' },
        curve: [{ type: 'L', points: [{ x: 127, y: 246 }] }],
        slides: 1,
        length: 130,
        edgeSounds: [HitSoundFlags.Whistle | HitSoundFlags.Finish, HitSoundFlags.Clap],
        edgeSets: [
          { normalSet: SampleSet.Drum, additionSet: SampleSet.Soft },
          { normalSet: SampleSet.None, additionSet: SampleSet.Soft },
        ],
      });

      // 168,218,13619,1,2,0:2:0:0:
      expect(normal.hitObjects[1]).toEqual({
        kind: 'circle',
        x: 168,
        y: 218,
        time: 13619,
        newCombo: false,
        comboColourSkip: 0,
        hitSound: HitSoundFlags.Whistle,
        hitSample: { normalSet: 0, additionSet: SampleSet.Soft, index: 0, volume: 0, filename: '' },
      });

      // 168,218,13783,2,0,P|191:167|185:146,2,65,2|2|0,0:0|0:2|0:0,0:0:0:0:
      const repeating = normal.hitObjects[2] as SliderData;
      expect(repeating.curve).toEqual([
        {
          type: 'P',
          points: [
            { x: 191, y: 167 },
            { x: 185, y: 146 },
          ],
        },
      ]);
      expect(repeating.slides).toBe(2);
      expect(repeating.edgeSounds).toEqual([2, 2, 0]);

      // 233,298,14438,102,0,L|366:330,1,130,... -> type 102 = slider + new combo + skip 6
      expect(normal.hitObjects[3]).toMatchObject({
        kind: 'slider',
        newCombo: true,
        comboColourSkip: 6,
      });
    });
  },
);

describe('parseBeatmap: synthetic input', () => {
  const minimal = (body: string): string => `osu file format v14\n${body}`;

  it('rejects content without a format header', () => {
    expect(() => parseBeatmap('', 'stable')).toThrow(BeatmapParseError);
    expect(() => parseBeatmap('[General]\nMode: 0\n', 'stable')).toThrow(BeatmapParseError);
  });

  it('handles a BOM, CRLF line endings and comments', () => {
    const beatmap = parseBeatmap(
      '﻿osu file format v9\r\n\r\n[General]\r\n// a comment\r\nAudioFilename: a b.mp3\r\nMode: 0\r\n',
      'stable',
    );
    expect(beatmap.formatVersion).toBe(9);
    expect(beatmap.general.audioFilename).toBe('a b.mp3');
  });

  it('parses PreviewTime as integer milliseconds', () => {
    const preview = (line: string): number =>
      parseBeatmap(minimal(`[General]\nAudioFilename: a.mp3\n${line}\nMode: 0\n`), 'stable').general
        .previewTime;
    expect(preview('PreviewTime: 12345')).toBe(12345);
    expect(preview('PreviewTime:678')).toBe(678);
    expect(preview('PreviewTime: 0')).toBe(0);
    expect(preview('PreviewTime: -1')).toBe(-1);
    // A fraction is dropped; something that is not a number counts as absent.
    expect(preview('PreviewTime: 1234.9')).toBe(1234);
    expect(preview('PreviewTime: soon')).toBe(-1);
    expect(preview('PreviewTime:')).toBe(-1);
    // Absent.
    expect(preview('AudioLeadIn: 500')).toBe(-1);
  });

  it('reads PreviewTime only from [General]', () => {
    const beatmap = parseBeatmap(minimal('[Metadata]\nPreviewTime: 5000\n'), 'stable');
    expect(beatmap.general.previewTime).toBe(-1);
  });

  it('applies defaults for missing values', () => {
    const beatmap = parseBeatmap(minimal(''), 'stable');
    expect(beatmap.general).toEqual({
      audioFilename: '',
      audioLeadIn: 0,
      previewTime: -1,
      sampleSet: SampleSet.Normal,
      stackLeniency: 0.7,
      mode: 0,
    });
    expect(beatmap.difficulty).toEqual({
      hpDrainRate: 5,
      circleSize: 5,
      overallDifficulty: 5,
      approachRate: 5,
      sliderMultiplier: 1.4,
      sliderTickRate: 1,
    });
    expect(beatmap.events).toEqual({ background: null, video: null, breaks: [] });
    expect(beatmap.hitObjects).toEqual([]);
  });

  it('uses OD as AR when ApproachRate is absent, regardless of key order', () => {
    const beatmap = parseBeatmap(
      minimal('[Difficulty]\nCircleSize:4\nOverallDifficulty:8\n'),
      'stable',
    );
    expect(beatmap.difficulty.approachRate).toBe(8);

    const explicit = parseBeatmap(
      minimal('[Difficulty]\nApproachRate:9.3\nOverallDifficulty:8\n'),
      'stable',
    );
    expect(explicit.difficulty.approachRate).toBe(9.3);
  });

  it('keeps colons inside metadata values', () => {
    const beatmap = parseBeatmap(
      minimal('[Metadata]\nTitle:Re:Start // not a comment\nVersion:A:B\n'),
      'stable',
    );
    expect(beatmap.metadata.title).toBe('Re:Start // not a comment');
    expect(beatmap.metadata.version).toBe('A:B');
  });

  it('keeps the website ids of the metadata, none for unsubmitted ones', () => {
    const beatmap = parseBeatmap(
      minimal('[Metadata]\nBeatmapID:2345\nBeatmapSetID: 678\n'),
      'stable',
    );
    expect(beatmap.metadata.beatmapId).toBe(2345);
    expect(beatmap.metadata.beatmapSetId).toBe(678);
    const unsubmitted = parseBeatmap(
      minimal('[Metadata]\nBeatmapID:0\nBeatmapSetID:-1\n'),
      'stable',
    );
    expect(unsubmitted.metadata.beatmapId).toBeNull();
    expect(unsubmitted.metadata.beatmapSetId).toBeNull();
    expect(parseBeatmap(minimal(''), 'stable').metadata.beatmapSetId).toBeNull();
  });

  it('parses events, ignoring storyboard lines', () => {
    const beatmap = parseBeatmap(
      minimal(
        [
          '[Events]',
          'Video,0,"intro.mp4"',
          '1,0,"other.avi"',
          '0,0,"bg image.jpg",10,-20',
          'Break,100,200',
          '2,300,400',
          'Sprite,Background,Centre,"sb.png",320,240',
          ' F,0,0,1000,0,1',
          'Sample,5,0,"clap.wav",80',
        ].join('\n'),
      ),
      'stable',
    );
    expect(beatmap.events.background).toEqual({
      filename: 'bg image.jpg',
      xOffset: 10,
      yOffset: -20,
    });
    expect(beatmap.events.breaks).toEqual([
      { startTime: 100, endTime: 200 },
      { startTime: 300, endTime: 400 },
    ]);
  });

  describe('video events', () => {
    const events = (...lines: string[]) =>
      parseBeatmap(minimal(['[Events]', ...lines].join('\n')), 'stable').events;

    it('reads the named form with its offset', () => {
      expect(events('Video,-250,"intro.mp4"').video).toEqual({
        filename: 'intro.mp4',
        offset: -250,
      });
    });

    it('reads the numbered form', () => {
      expect(events('1,1500,"clip.avi",0,0').video).toEqual({ filename: 'clip.avi', offset: 1500 });
    });

    it('keeps the background and the video apart', () => {
      const found = events('0,0,"bg.jpg",0,0', 'Video,40,"v.flv"');
      expect(found.background?.filename).toBe('bg.jpg');
      expect(found.video).toEqual({ filename: 'v.flv', offset: 40 });
    });

    it('accepts any case of the extension and backslashes', () => {
      expect(events('Video,0,"Video\\Clip.MP4"').video).toEqual({
        filename: 'Video/Clip.MP4',
        offset: 0,
      });
    });

    it('takes a missing or garbled offset as zero', () => {
      expect(events('Video,,"a.mp4"').video?.offset).toBe(0);
      expect(events('Video,abc,"a.mp4"').video?.offset).toBe(0);
    });

    it('is null without a video event or with no file', () => {
      expect(events('0,0,"bg.jpg"').video).toBeNull();
      expect(events('Video,0').video).toBeNull();
      expect(events('Video,0,""').video).toBeNull();
    });

    it('takes a video event of a picture for the background, as osu!lazer does', () => {
      const found = events('Video,0,"old-background.jpg"');
      expect(found.video).toBeNull();
      expect(found.background).toEqual({ filename: 'old-background.jpg', xOffset: 0, yOffset: 0 });
    });
  });

  it('converts backslashes in file references to forward slashes', () => {
    const beatmap = parseBeatmap(
      minimal('[General]\nAudioFilename: music\\song.mp3\n[Events]\n0,0,"SB\\bg.jpg",0,0\n'),
      'stable',
    );
    expect(beatmap.general.audioFilename).toBe('music/song.mp3');
    expect(beatmap.events.background?.filename).toBe('SB/bg.jpg');
  });

  it('reads numbers as decimals only', () => {
    const beatmap = parseBeatmap(
      minimal(
        [
          '[Difficulty]',
          'CircleSize:0x4',
          'OverallDifficulty:Infinity',
          'HPDrainRate: 6.5 ',
          'SliderMultiplier:1.8e0',
          'SliderTickRate:.5',
          '[HitObjects]',
          '0x10,0,1000,1,0',
          '0b11,0,1000,1,0',
          '-8,+12.5,2000,1,0',
        ].join('\n'),
      ),
      'stable',
    );
    expect(beatmap.difficulty).toMatchObject({
      circleSize: 5,
      overallDifficulty: 5,
      hpDrainRate: 6.5,
      sliderMultiplier: 1.8,
      sliderTickRate: 0.5,
    });
    expect(beatmap.hitObjects.map((object) => [object.x, object.y])).toEqual([[-8, 12.5]]);
  });

  it('keeps a green line whose beat length is NaN, but no red one', () => {
    const beatmap = parseBeatmap(
      minimal('[TimingPoints]\n0,500\n1000,NaN,4,1,0,40,0,1\n2000, nan ,4,1,0,40,0,0\n3000,NaN\n'),
      'stable',
    );
    expect(beatmap.timingPoints.map(({ time, beatLength }) => [time, beatLength])).toEqual([
      [0, 500],
      [1000, Number.NaN],
      [2000, Number.NaN],
    ]);
  });

  // [line, meter and whether it is a red line in lazer; null where lazer drops the line]
  it.each<[string, [number, boolean] | null]>([
    ['1000,500,-1,1,0,100,1,0', null],
    ['1000,-50,-4,1,0,100,0,0', null],
    ['1000,500,-0,1,0,100,1,0', null],
    ['1000,500, 0,1,0,100,1,0', null],
    ['1000,500,,1,0,100,1,0', null],
    ['1000,500,4.5,1,0,100,1,0', null],
    ['1000,500,four,1,0,100,1,0', null],
    ['1000,500,2147483648,1,0,100,1,0', null],
    ['1000,500,0,1,0,100,1,0', [4, true]],
    ['1000,500,0.5,1,0,100,1,0', [4, true]],
    ['1000,500,08,1,0,100,1,0', [4, true]],
    ['1000,500, +3 ,1,0,100,1,0', [3, true]],
    ['1000,500,4,1.5,0,100,1,0', null],
    ['1000,500,4,1,x,100,1,0', null],
    ['1000,500,4,1,0,,1,0', null],
    ['1000,500,4,1,0,100,,0', null],
    ['1000,500,4,1,0,100,1,', null],
    ['1000,500,4,1,0,100,2,0', [4, false]],
    ['1000,500,4,1,0,100,1,0 // note', [4, true]],
    ['1000,500,4,1,0,100,1, // note', null],
    ['2147483648,500,4,1,0,100,1,0', null],
    ['1000,2147483648,4,1,0,100,1,0', null],
    ['1000,500', [4, true]],
    ['1000,NaN,4,1,0,100,1,0', null],
    ['1000,NaN,4,1,0,100,0,0', [4, false]],
  ])('reads the timing line %j as lazer does', (line, expected) => {
    const { timingPoints } = parseBeatmap(minimal(`[TimingPoints]\n${line}\n`), 'lazer');
    expect(timingPoints.map(({ meter, uninherited }) => [meter, uninherited])).toEqual(
      expected === null ? [] : [expected],
    );
  });

  it("keeps timing lines only lazer refuses with stable's rules", () => {
    const { timingPoints } = parseBeatmap(
      minimal('[TimingPoints]\n0,500,-1,1,0,100,1,0\n1000,-50,,1.5,x,,0,\n'),
      'stable',
    );
    expect(timingPoints.map((point) => point.time)).toEqual([0, 1000]);
  });

  it('fills defaults for short timing point lines from old formats', () => {
    const beatmap = parseBeatmap(
      minimal('[TimingPoints]\n1000,500\n2000,-50,3,2,5,40,0,1\nbroken\n'),
      'stable',
    );
    expect(beatmap.timingPoints).toEqual([
      {
        time: 1000,
        beatLength: 500,
        meter: 4,
        sampleSet: SampleSet.None,
        sampleIndex: 0,
        volume: 100,
        uninherited: true,
        effects: 0,
      },
      {
        time: 2000,
        beatLength: -50,
        meter: 3,
        sampleSet: SampleSet.Soft,
        sampleIndex: 5,
        volume: 40,
        uninherited: false,
        effects: 1,
      },
    ]);
  });

  it('orders combo colours by index and reads slider colours', () => {
    const beatmap = parseBeatmap(
      minimal(
        '[Colours]\nCombo2 : 0,255,0\nCombo1 : 255,0,0\nSliderBorder : 1,2,3\nSliderTrackOverride : 4,5,6,128\nBogus : 9,9,9\n',
      ),
      'stable',
    );
    expect(beatmap.colours).toEqual({
      combo: [
        { r: 255, g: 0, b: 0 },
        { r: 0, g: 255, b: 0 },
      ],
      sliderBorder: { r: 1, g: 2, b: 3 },
      sliderTrackOverride: { r: 4, g: 5, b: 6 },
    });
  });

  it('parses hit objects of each type and drops other types', () => {
    const beatmap = parseBeatmap(
      minimal(
        [
          '[HitObjects]',
          '256,192,1000,5,8,1:2:3:70:custom.wav',
          '256,192,2000,12,4,3000,0:0:0:0:',
          '0,0,4000,2,0,B|10:10|10:10|20:0,3,80.5',
          '64,192,5000,128,0,5500:0:0:0:0:',
          '100,100,6000,1,0',
          'garbage',
          '1,2',
        ].join('\n'),
      ),
      'stable',
    );
    expect(beatmap.hitObjects).toEqual([
      {
        kind: 'circle',
        x: 256,
        y: 192,
        time: 1000,
        newCombo: true,
        comboColourSkip: 0,
        hitSound: 8,
        hitSample: {
          normalSet: SampleSet.Normal,
          additionSet: SampleSet.Soft,
          index: 3,
          volume: 70,
          filename: 'custom.wav',
        },
      },
      {
        kind: 'spinner',
        x: 256,
        y: 192,
        time: 2000,
        newCombo: true,
        comboColourSkip: 0,
        hitSound: 4,
        endTime: 3000,
        hitSample: { normalSet: 0, additionSet: 0, index: 0, volume: 0, filename: '' },
      },
      {
        kind: 'slider',
        x: 0,
        y: 0,
        time: 4000,
        newCombo: false,
        comboColourSkip: 0,
        hitSound: 0,
        hitSample: { normalSet: 0, additionSet: 0, index: 0, volume: 0, filename: '' },
        curve: [
          {
            type: 'B',
            points: [
              { x: 10, y: 10 },
              { x: 10, y: 10 },
              { x: 20, y: 0 },
            ],
          },
        ],
        slides: 3,
        length: 80.5,
        edgeSounds: [],
        edgeSets: [],
      },
      {
        kind: 'circle',
        x: 100,
        y: 100,
        time: 6000,
        newCombo: false,
        comboColourSkip: 0,
        hitSound: 0,
        hitSample: { normalSet: 0, additionSet: 0, index: 0, volume: 0, filename: '' },
      },
    ]);
  });

  it('drops an object placed absurdly far away, and reads the rest', () => {
    const beatmap = parseBeatmap(
      minimal(
        [
          '[HitObjects]',
          // The far points of real beatmaps stay well inside the limit.
          '100,100,1000,2,0,B|-160000:0|0:160000,1,320000',
          '100,100,2000,2,0,L|1000001:0,1,100',
          '100,100,2500,2,0,B|1e18:0|0:1e18|1e18:1e18,1,100',
          '100,100,3000,2,0,L|0:-1000001,1,100',
          '100,100,4000,2,0,L|200:100,1,1000001',
          '100,100,4500,2,0,L|200:100,1,1e300',
          '1000001,100,5000,1,0',
          '100,-1000001,6000,12,0,7000',
          '100,-1e18,6500,12,0,7000',
          '100,100,8000,1,0',
        ].join('\n'),
      ),
      'stable',
    );
    expect(beatmap.hitObjects.map((object) => object.time)).toEqual([1000, 8000]);
  });

  it("leaves out what is beyond lazer's limit with lazer's rules only", () => {
    const text = minimal(
      [
        '[HitObjects]',
        '100,100,1000,2,0,B|-131072:0|0:131072,1,131072',
        '100,100,2000,2,0,L|131073:0,1,100',
        '100,100,3000,2,0,B|100:0|0:-131073|200:0,1,100',
        '100,100,4000,2,0,L|200:100,1,131073',
        '131073,100,5000,1,0',
        '100,-131073,6000,12,0,7000',
        '100,100,7000,2,0,L|200:100,1,-131073',
        '100,100,8000,2,0,L|200:100,1,-131072',
      ].join('\n'),
    );
    const times = (beatmap: Beatmap) => beatmap.hitObjects.map((object) => object.time);
    expect(times(parseBeatmap(text, 'lazer'))).toEqual([1000, 8000]);
    expect(times(parseBeatmap(text, 'stable'))).toEqual([
      1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000,
    ]);
  });

  it('keeps the sounds and sets of the edges the file lists, and of no others', () => {
    const beatmap = parseBeatmap(
      minimal(
        [
          '[HitObjects]',
          '0,0,1000,2,2,L|100:0,9000,100,8||x,3:1,2:3:0:0:',
          '0,0,2000,2,2,L|100:0,1,100,1|2|4|8,1:1|2:2|3:3,0:0:0:0:',
        ].join('\n'),
      ),
      'stable',
    );
    const [long, short] = beatmap.hitObjects as SliderData[];
    // What cannot be read is the slider's own sound.
    expect(long!.edgeSounds).toEqual([8, 2, 2]);
    expect(long!.edgeSets).toEqual([{ normalSet: SampleSet.Drum, additionSet: SampleSet.Normal }]);
    // A slider without repeats has two edges.
    expect(short!.edgeSounds).toEqual([1, 2]);
    expect(short!.edgeSets).toHaveLength(2);
  });
});
