// The decoding tests follow the ones of osu!lazer's storyboard decoder (MIT license; see
// THIRD_PARTY_NOTICES.md): its small hand-written files are written out here, with the
// same expected times.
import { describe, expect, it } from 'vitest';
import { decodeStoryboard } from '../src/storyboard/decode.ts';
import type { Storyboard, StoryboardLayer, StoryboardObject } from '../src/storyboard/types.ts';

const layerOf = (storyboard: Storyboard, name: string): StoryboardLayer =>
  storyboard.layers.find((layer) => layer.name === name)!;
const objects = (layer: StoryboardLayer): StoryboardObject[] =>
  layer.elements.filter((element): element is StoryboardObject => element.kind !== 'sample');

describe('decoding the layers', () => {
  it('has the six layers, in lazer order, with their depths and visibility', () => {
    const storyboard = decodeStoryboard('osu file format v14\n[Events]\n');
    expect(storyboard.layers.map((layer) => [layer.name, layer.depth])).toEqual([
      ['Video', 4],
      ['Background', 3],
      ['Fail', 2],
      ['Pass', 1],
      ['Foreground', 0],
      ['Overlay', -2147483648],
    ]);
    const fail = layerOf(storyboard, 'Fail');
    expect([fail.visibleWhenPassing, fail.visibleWhenFailing]).toEqual([false, true]);
    const pass = layerOf(storyboard, 'Pass');
    expect([pass.visibleWhenPassing, pass.visibleWhenFailing]).toEqual([true, false]);
    expect(layerOf(storyboard, 'Video').masking).toBe(false);
    expect(layerOf(storyboard, 'Background').masking).toBe(true);
  });

  it('draws from the back layer to the front one, the overlay last', () => {
    const storyboard = decodeStoryboard(
      [
        '[Events]',
        'Sprite,Overlay,Centre,"o.png",0,0',
        ' F,0,0,10,1',
        'Sprite,Foreground,Centre,"f.png",0,0',
        ' F,0,0,10,1',
        'Sprite,Fail,Centre,"x.png",0,0',
        ' F,0,0,10,1',
        'Sprite,Background,Centre,"b.png",0,0',
        ' F,0,0,10,1',
        'Sprite,Pass,Centre,"p.png",0,0',
        ' F,0,0,10,1',
      ].join('\n'),
    );
    expect(storyboard.objects.map((object) => object.path)).toEqual([
      'b.png',
      'x.png',
      'p.png',
      'f.png',
      'o.png',
    ]);
    expect(storyboard.objects.map((object) => object.order)).toEqual([0, 1, 2, 3, 4]);
  });

  it('accepts the layers by number, and puts an unknown number in front of the foreground', () => {
    const storyboard = decodeStoryboard(
      [
        '[Events]',
        'Sprite,0,Centre,"a.png",0,0',
        ' F,0,0,10,1',
        'Sprite,3,Centre,"b.png",0,0',
        ' F,0,0,10,1',
        'Sprite,7,Centre,"c.png",0,0',
        ' F,0,0,10,1',
        'Sprite,9,Centre,"d.png",0,0',
        ' F,0,0,10,1',
      ].join('\n'),
    );
    expect(storyboard.objects.map((object) => [object.path, object.layer])).toEqual([
      ['a.png', 'Background'],
      ['b.png', 'Foreground'],
      ['c.png', '7'],
      ['d.png', '9'],
    ]);
    expect(layerOf(storyboard, '7').depth).toBe(-1);
    expect(layerOf(storyboard, '9').depth).toBe(-2);
  });

  it('puts the objects of the .osu under those of the .osb of its layer', () => {
    const osu = [
      'osu file format v14',
      '[Events]',
      'Sprite,Background,Centre,"from-osu.png",0,0',
      ' F,0,0,10,1',
    ].join('\n');
    const osb = ['[Events]', 'Sprite,Background,Centre,"from-osb.png",0,0', ' F,0,0,10,1'].join(
      '\n',
    );
    const storyboard = decodeStoryboard(osu, osb);
    expect(storyboard.objects.map((object) => [object.path, object.source])).toEqual([
      ['from-osu.png', 'beatmap'],
      ['from-osb.png', 'shared'],
    ]);
  });

  it('reads an .osb alone, as a shared storyboard', () => {
    const storyboard = decodeStoryboard(
      null,
      ['[Events]', 'Sprite,Background,Centre,"a.png",0,0', ' F,0,0,10,1'].join('\n'),
    );
    expect(storyboard.objects.map((object) => object.source)).toEqual(['beatmap']);
  });

  it('reads the variables of the .osu in the .osb', () => {
    const osu = ['[Variables]', '$x=123', '[Events]'].join('\n');
    const osb = ['[Events]', 'Sprite,Background,Centre,"a.png",$x,0', ' F,0,0,10,1'].join('\n');
    expect(decodeStoryboard(osu, osb).objects[0]!.x).toBe(123);
  });
});

describe('what the first lines give', () => {
  it('reads the widescreen and skin flags', () => {
    const text = ['[General]', 'UseSkinSprites: 1', 'WidescreenStoryboard: 1', '[Events]'].join(
      '\n',
    );
    const storyboard = decodeStoryboard(text);
    expect([storyboard.widescreen, storyboard.useSkinSprites]).toEqual([true, true]);
    const none = decodeStoryboard('[General]\nWidescreenStoryboard: 0\n[Events]');
    expect([none.widescreen, none.useSkinSprites]).toEqual([false, false]);
  });

  it('has no visuals without a sprite, whatever else it holds', () => {
    const text = ['[Events]', 'Sample,100,0,"a.wav",50', '0,0,"bg.jpg",0,0'].join('\n');
    expect(decodeStoryboard(text).hasVisuals).toBe(false);
    expect(decodeStoryboard('').objects).toEqual([]);
  });

  it('reads a sample with its time, layer and volume', () => {
    const storyboard = decodeStoryboard(
      ['[Events]', 'Sample,1500.5,Foreground,"hit.wav",70.9', 'Sample,2000,Pass,"x.wav"'].join(
        '\n',
      ),
    );
    const samples = [
      ...layerOf(storyboard, 'Foreground').elements,
      ...layerOf(storyboard, 'Pass').elements,
    ];
    expect(samples).toEqual([
      {
        kind: 'sample',
        layer: 'Foreground',
        source: 'beatmap',
        path: 'hit.wav',
        time: 1500.5,
        volume: 70,
      },
      { kind: 'sample', layer: 'Pass', source: 'beatmap', path: 'x.wav', time: 2000, volume: 100 },
    ]);
  });
});

describe('the lines that are read and the ones that are skipped', () => {
  const sprite = (...lines: string[]): StoryboardObject =>
    decodeStoryboard(['[Events]', 'Sprite,Background,Centre,"a.png",320,240', ...lines].join('\n'))
      .objects[0]!;

  it('takes the spaces and underscores before a command as its depth', () => {
    const object = sprite('_F,0,0,100,0,1', ' MX,0,0,100,0,50');
    expect(object.main.lists[6]?.count).toBe(1);
    expect(object.main.lists[0]?.count).toBe(1);
  });

  it('skips comments and blank lines', () => {
    const object = sprite(
      '// whole line',
      '',
      ' F,0,0,100,0,1 // a comment',
      '   ',
      ' MX,0,0,100,0,50',
    );
    expect(object.main.lists[6]?.count).toBe(1);
    expect(object.main.lists[0]?.count).toBe(1);
  });

  it('skips a line that cannot be read and goes on', () => {
    const object = sprite(' F,0,0,100,oops,1', ' F,0,0,100', ' Q,0,0,100,1', ' F,0,0,100,0,1');
    expect(object.main.lists[6]?.count).toBe(1);
  });

  it('skips a sprite whose line is wrong, with the commands under it', () => {
    const storyboard = decodeStoryboard(
      [
        '[Events]',
        'Sprite,Nowhere,Centre,"a.png",320,240',
        ' F,0,0,100,0,1',
        'Sprite,Background,Centre,"b.png",9999999,240',
        ' F,0,0,100,0,1',
        'Sprite,Background,Centre,"c.png",0,0',
        ' F,0,0,100,0,1',
      ].join('\n'),
    );
    expect(storyboard.objects.map((object) => object.path)).toEqual(['c.png']);
  });

  it('keeps the last command of an unknown section out', () => {
    const storyboard = decodeStoryboard(
      [
        '[Events]',
        'Sprite,Background,Centre,"a.png",0,0',
        ' F,0,0,10,1',
        '[HitObjects]',
        ' F,0,0,10,1',
      ].join('\n'),
    );
    expect(storyboard.objects[0]!.main.lists[6]?.count).toBe(1);
  });

  it('reads the origin by name or number, and a number it does not know as the top left', () => {
    const read = (origin: string) =>
      decodeStoryboard(
        ['[Events]', `Sprite,Background,${origin},"a.png",0,0`, ' F,0,0,10,1'].join('\n'),
      ).objects[0]!.origin;
    expect(read('Centre')).toEqual({ x: 0.5, y: 0.5 });
    expect(read('1')).toEqual({ x: 0.5, y: 0.5 });
    expect(read('TopRight')).toEqual({ x: 1, y: 0 });
    expect(read('BottomLeft')).toEqual({ x: 0, y: 1 });
    expect(read('BottomCentre')).toEqual({ x: 0.5, y: 1 });
    expect(read('CentreRight')).toEqual({ x: 1, y: 0.5 });
    expect(read('Custom')).toEqual({ x: 0, y: 0 });
    expect(read('42')).toEqual({ x: 0, y: 0 });
  });

  it('cleans the path: quotes, doubled backslashes, and separators', () => {
    const read = (path: string) =>
      decodeStoryboard(
        ['[Events]', `Sprite,Background,Centre,${path},0,0`, ' F,0,0,10,1'].join('\n'),
      ).objects[0]!.path;
    expect(read('"SB\\shapes\\a.png"')).toBe('SB/shapes/a.png');
    expect(read('"SB\\\\shapes\\\\a.png"')).toBe('SB/shapes/a.png');
    expect(read('a.png')).toBe('a.png');
    expect(read('""a"b.png""')).toBe('a"b.png');
    expect(read('""')).toBe('');
  });

  it('reads a command with the end time left out as one that is instant', () => {
    const object = sprite(' F,0,500,,0.25,1');
    const list = object.main.lists[6]!;
    expect([...list.data]).toEqual([500, 500, 0, 0.25, 1]);
  });

  it('reads numbers as 32-bit floats, and times as doubles', () => {
    const object = sprite(' F,0,0.1,0.3,0.1,0.7');
    const data = object.main.lists[6]!.data;
    expect(data[0]).toBe(0.1);
    expect(data[1]).toBe(0.3);
    expect(data[3]).toBe(Math.fround(0.1));
    expect(data[4]).toBe(Math.fround(0.7));
  });

  it('turns a rotation in radians into degrees', () => {
    const object = sprite(' R,0,0,100,0,3.14159265');
    const data = object.main.lists[4]!.data;
    expect(data[4]).toBeCloseTo(180, 4);
  });

  it('turns a colour into 0 to 1', () => {
    const object = sprite(' C,0,0,100,255,0,51');
    const data = [...object.main.lists[5]!.data];
    expect(data.slice(3)).toEqual([1, 0, Math.fround(51 / 255), 1, 0, Math.fround(51 / 255)]);
  });

  it('adds both axes for a move, and one for MX and MY', () => {
    const object = sprite(' M,0,0,100,1,2,3,4', ' MX,0,200,300,5', ' MY,0,200,300,6,7');
    expect([...object.main.lists[0]!.data]).toEqual([0, 100, 0, 1, 3, 200, 300, 0, 5, 5]);
    expect([...object.main.lists[1]!.data]).toEqual([0, 100, 0, 2, 4, 200, 300, 0, 6, 7]);
  });

  it('sets the end of a parameter command by whether it is instant', () => {
    const object = sprite(' P,0,100,200,A', ' P,0,300,300,H', ' P,0,400,500,V');
    expect([...object.main.lists[7]!.data]).toEqual([100, 200, 0, 1, 0]);
    expect([...object.main.lists[8]!.data]).toEqual([300, 300, 0, 1, 1]);
    expect([...object.main.lists[9]!.data]).toEqual([400, 500, 0, 1, 0]);
  });

  it('puts a command that ends before it starts at its start', () => {
    const object = sprite(' F,0,500,100,0,1');
    expect([...object.main.lists[6]!.data].slice(0, 2)).toEqual([500, 500]);
  });

  it('keeps the commands sorted by start and then end, those of a tie in the lazer order', () => {
    const object = sprite(
      ' F,0,300,400,0,1',
      ' F,0,100,400,0,2',
      ' F,0,100,200,0,3',
      ' F,0,100,200,0,4',
    );
    const data = [...object.main.lists[6]!.data];
    const starts = [];
    for (let i = 0; i < data.length; i += 5) starts.push([data[i], data[i + 1], data[i + 4]]);
    expect(starts).toEqual([
      [100, 200, 4],
      [100, 200, 3],
      [100, 400, 2],
      [300, 400, 1],
    ]);
  });

  it('keeps the commands of a trigger and does not draw an object that has only those', () => {
    const storyboard = decodeStoryboard(
      [
        '[Events]',
        'Sprite,Background,Centre,"a.png",0,0',
        ' T,HitSound,100,200,2',
        '  F,0,0,100,0,1',
        'Sprite,Background,Centre,"b.png",0,0',
        ' T,Passing',
        '  F,0,0,100,0,1',
        ' F,0,0,100,0,1',
      ].join('\n'),
    );
    const [first, second] = objects(layerOf(storyboard, 'Background'));
    expect(first!.drawable).toBe(false);
    expect(first!.triggers[0]).toMatchObject({
      triggerName: 'HitSound',
      triggerStart: 100,
      triggerEnd: 200,
      groupNumber: -2,
      hasCommands: true,
    });
    expect(second!.drawable).toBe(true);
    expect(second!.triggers[0]).toMatchObject({
      triggerName: 'Passing',
      triggerStart: -Number.MAX_VALUE,
      triggerEnd: Number.MAX_VALUE,
      groupNumber: 0,
    });
    expect(storyboard.objects).toHaveLength(1);
  });
});

describe('the variables', () => {
  it('puts the text of a variable in before the line is read, the suffix of it too', () => {
    const storyboard = decodeStoryboard(
      [
        '[Variables]',
        '$var=34',
        '[Events]',
        'Sprite,Background,TopCentre,"img.jpg",$var56,240',
        ' F,0,0,10,1',
      ].join('\n'),
    );
    expect(storyboard.objects[0]!.x).toBe(3456);
  });

  it('puts each variable in once, so a variable that names itself ends', () => {
    const storyboard = decodeStoryboard(
      [
        '[Variables]',
        '$self=x$self',
        '[Events]',
        'Sprite,Foreground,TopCentre,"selfref.jpg",$self,240',
        ' F,0,0,10,1',
        'Sprite,Background,TopCentre,"normal.jpg",320,240',
        ' F,0,0,10,1',
      ].join('\n'),
    );
    expect(layerOf(storyboard, 'Foreground').elements).toHaveLength(0);
    const background = objects(layerOf(storyboard, 'Background'));
    expect(background).toHaveLength(1);
    expect(background[0]!.x).toBe(320);
  });

  it('replaces in the order the variables were declared', () => {
    const storyboard = decodeStoryboard(
      [
        '[Variables]',
        '$a=$b',
        '$b=77',
        '[Events]',
        'Sprite,Background,Centre,"i.png",$a,0',
        ' F,0,0,10,1',
      ].join('\n'),
    );
    expect(storyboard.objects[0]!.x).toBe(77);
  });

  it('does not take a dollar sign in the replacement as a pattern', () => {
    const storyboard = decodeStoryboard(
      [
        '[Variables]',
        '$a=$&1',
        '[Events]',
        'Sprite,Background,Centre,"$a.png",0,0',
        ' F,0,0,10,1',
      ].join('\n'),
    );
    expect(storyboard.objects[0]!.path).toBe('$&1.png');
  });
});

describe('animations', () => {
  it('reads the loop type by name or number, and one that is not defined as forever', () => {
    const storyboard = decodeStoryboard(
      [
        'osu file format v14',
        '[Events]',
        'Animation,Foreground,Centre,"forever-string.png",330,240,10,108,LoopForever',
        ' F,0,0,10,1',
        'Animation,Foreground,Centre,"once-string.png",330,240,10,108,LoopOnce',
        ' F,0,0,10,1',
        'Animation,Foreground,Centre,"forever-number.png",330,240,10,108,0',
        ' F,0,0,10,1',
        'Animation,Foreground,Centre,"once-number.png",330,240,10,108,1',
        ' F,0,0,10,1',
        'Animation,Foreground,Centre,"undefined-number.png",330,240,10,108,16',
        ' F,0,0,10,1',
        'Animation,Foreground,Centre,"omitted.png",330,240,10,108',
        ' F,0,0,10,1',
      ].join('\n'),
    );
    expect(
      objects(layerOf(storyboard, 'Foreground')).map((object) => object.frames?.loopOnce),
    ).toEqual([false, true, false, true, false, false]);
  });

  it('converts the frame delay of a file older than version 6, as stable does', () => {
    const line = 'Animation,Foreground,Centre,"a.png",0,0,3,100';
    const read = (header: string) =>
      decodeStoryboard([header, '[Events]', line, ' F,0,0,10,1'].join('\n')).objects[0]!.frames!
        .delay;
    expect(read('osu file format v14')).toBe(100);
    // round(0.015 * 100) = 2 (1.5 goes to the even number), 2 * 1.186 * (1000 / 60 as a float)
    expect(read('osu file format v5')).toBeCloseTo(2 * 1.186 * Math.fround(1000 / 60), 12);
    expect(read('osu file format v5')).toBeCloseTo(39.5, 1);
  });
});

describe('the times of an object (lazer tests)', () => {
  const background = (text: string): StoryboardObject[] =>
    objects(layerOf(decodeStoryboard(text), 'Background'));

  it('ends an animation whose loop has no explicit end where its loop ends, and shows it for the loops', () => {
    const [animation] = background(
      [
        '[Events]',
        'Animation,Background,Centre,"img.jpg",320,240,2,150,LoopForever',
        ' F,0,2000,,0,1',
        ' L,2000,10',
        '  F,18,0,1000,1,0',
      ].join('\n'),
    );
    expect(animation!.startTime).toBe(2000);
    expect(animation!.earliestTransformTime).toBe(2000);
    expect(animation!.endTime).toBe(3000);
    expect(animation!.endTimeForDisplay).toBe(12000);
  });

  it('starts an animation from its earliest command, the object from its first visible fade', () => {
    const [animation] = background(
      [
        '[Events]',
        'Animation,Background,Centre,"img.jpg",320,240,2,150,LoopForever',
        ' S,0,1000,1500,0.08',
        ' F,0,2000,,0,1',
      ].join('\n'),
    );
    expect(animation!.startTime).toBe(2000);
    expect(animation!.earliestTransformTime).toBe(1000);
  });

  it('ignores a fade from 0 to 0 for the start', () => {
    const [first, second] = background(
      [
        '[Events]',
        'Sprite,Background,TopCentre,"img.jpg",320,240',
        ' F,0,1000,1000,0,0',
        ' F,0,1500,1600,0,1',
        'Sprite,Background,TopCentre,"img.jpg",320,240',
        ' F,0,1000,1000,0,0',
        ' F,0,1500,1600,1,1',
      ].join('\n'),
    );
    expect([first!.startTime, second!.startTime]).toEqual([1500, 1500]);
  });

  it('does not need the sprites to be in order of start', () => {
    const storyboard = decodeStoryboard(
      [
        '[Events]',
        'Sprite,Background,TopCentre,"img.jpg",320,240',
        ' F,0,1500,1600,0,1',
        'Sprite,Background,TopCentre,"img.jpg",320,240',
        ' F,0,1000,1100,0,1',
      ].join('\n'),
    );
    const [first, second] = objects(layerOf(storyboard, 'Background'));
    expect([first!.startTime, second!.startTime]).toEqual([1500, 1000]);
    expect(storyboard.earliestEventTime).toBe(1000);
  });

  it('starts at the first visible fade, also when it is in a loop', () => {
    const storyboard = decodeStoryboard(
      [
        '[Events]',
        'Sprite,Background,TopCentre,"img.jpg",320,240',
        ' L,1000,1',
        '  F,0,0,,1',
        ' F,0,0,2000,0',
        'Sprite,Background,TopCentre,"img.jpg",320,240',
        ' L,2000,1',
        '  F,0,0,24,0',
        '  F,0,24,48,1',
        ' F,0,1000,,1',
      ].join('\n'),
    );
    const [first, second] = objects(layerOf(storyboard, 'Background'));
    expect([first!.startTime, second!.startTime]).toEqual([1000, 1000]);
    expect(storyboard.earliestEventTime).toBe(1000);
  });

  it('counts a loop once for the end of an object, and as often as it plays for how long it is shown', () => {
    const storyboard = decodeStoryboard(
      [
        '[Events]',
        'Sprite,Background,TopCentre,"zero-times.png",320,240',
        ' L,1000,0',
        '  F,0,0,1000,0,1',
        '  F,0,1000,2000,1,0',
        'Sprite,Background,TopCentre,"one-time.png",320,240',
        ' L,4000,1',
        '  F,0,0,1000,0,1',
        '  F,0,1000,2000,1,0',
        'Sprite,Background,TopCentre,"many-times.png",320,240',
        ' L,9000,40',
        '  F,0,0,1000,0,1',
        '  F,0,1000,2000,1,0',
      ].join('\n'),
    );
    const byPath = new Map(storyboard.objects.map((object) => [object.path, object]));
    expect(byPath.get('zero-times.png')!.endTime).toBe(3000);
    expect(byPath.get('one-time.png')!.endTime).toBe(6000);
    expect(byPath.get('many-times.png')!.endTime).toBe(11000);
    expect(byPath.get('zero-times.png')!.loops[0]!.totalIterations).toBe(1);
    expect(byPath.get('one-time.png')!.loops[0]!.totalIterations).toBe(1);
    expect(byPath.get('many-times.png')!.loops[0]!.totalIterations).toBe(40);
    expect(byPath.get('many-times.png')!.endTimeForDisplay).toBe(9000 + 2000 * 40);
    expect(byPath.get('many-times.png')!.startTime).toBe(9000);
  });

  it('gives the video its offset as start, and keeps video and background events out of the bounds', () => {
    for (const text of [
      ['osu file format v14', '[Events]', 'Video,-5678,"Video.avi",0,0', ' F,0,1500,1600,0,1'].join(
        '\n',
      ),
      [
        'osu file format v14',
        '[Events]',
        '0,-1234,"BG.jpg",0,0',
        'Video,-5678,"Video.avi",0,0',
      ].join('\n'),
    ]) {
      const storyboard = decodeStoryboard(text);
      const video = layerOf(storyboard, 'Video').elements;
      expect(video).toHaveLength(1);
      expect(video[0]).toMatchObject({ kind: 'video', path: 'Video.avi', startTime: -5678 });
      expect(storyboard.earliestEventTime).toBeNull();
      expect(storyboard.latestEventTime).toBeNull();
    }
    const withFade = decodeStoryboard(
      ['[Events]', 'Video,-5678,"Video.avi",0,0', ' F,0,1500,1600,0,1'].join('\n'),
    );
    const [video] = objects(layerOf(withFade, 'Video'));
    expect([...video!.main.lists[6]!.data].slice(0, 2)).toEqual([1500, 1600]);
  });

  it('reads a video by its extension in any case, and a picture named as a video is none', () => {
    const read = (file: string) =>
      layerOf(
        decodeStoryboard(['[Events]', '0,0,"BG.jpg",0,0', `Video,0,"${file}",0,0`].join('\n')),
        'Video',
      ).elements;
    expect(read('Video.avi')).toHaveLength(1);
    expect(read('Video.AVI')).toHaveLength(1);
    expect(read('BG.jpg')).toHaveLength(0);
  });
});

describe('a line with variables that is long once they are put in', () => {
  /** A sprite whose line has `length` characters with its variable put in, and what follows it. */
  function named(length: number) {
    const around = 'Sprite,Background,Centre,"",0,0'.length;
    return decodeStoryboard(
      [
        '[Variables]',
        `$long=${'a'.repeat(length - around)}`,
        '[Events]',
        'Sprite,Background,Centre,"before.png",0,0',
        ' F,0,0,10,1',
        'Sprite,Background,Centre,"$long",0,0',
        ' F,0,0,20,1',
        'Sprite,Background,Centre,"after.png",0,0',
        ' F,0,0,30,1',
      ].join('\n'),
    ).objects.map((object) => [object.path.length, object.endTime]);
  }

  it('is read up to 4096 characters', () => {
    expect(named(4096)).toEqual([
      [10, 10],
      [4096 - 31, 20],
      [9, 30],
    ]);
  });

  it('is skipped above that, with the commands under it, and the rest is read', () => {
    expect(named(4097)).toEqual([
      [10, 10],
      [9, 30],
    ]);
  });

  it('is skipped when it is that long before its variables are put in', () => {
    const sb = decodeStoryboard(
      [
        '[Variables]',
        `$long${'g'.repeat(100)}=a`,
        '[Events]',
        `Sprite,Background,Centre,"${'b'.repeat(4096 - 40)}$long${'g'.repeat(100)}",0,0`,
        ' F,0,0,10,1',
      ].join('\n'),
    );
    expect(sb.objects).toEqual([]);
  });

  it('is skipped alone when it is a command', () => {
    const [object] = decodeStoryboard(
      [
        '[Variables]',
        `$long=${'0'.repeat(4096)}`,
        '[Events]',
        'Sprite,Background,Centre,"a.png",0,0',
        ' F,0,0,$long10,1',
        ' F,0,20,30,1',
      ].join('\n'),
    ).objects;
    expect([object!.startTime, object!.endTime]).toEqual([20, 30]);
  });
});

describe('a variable that stands twice in one line', () => {
  it('is replaced both times', () => {
    const sb = decodeStoryboard(
      [
        '[Variables]',
        '$a=x.png',
        '[Events]',
        'Sprite,Background,Centre,"$a$a",0,0',
        ' F,0,0,10,1',
      ].join('\n'),
    );
    expect(sb.objects[0]!.path).toBe('x.pngx.png');
  });
});
