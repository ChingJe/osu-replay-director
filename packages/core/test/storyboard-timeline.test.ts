// The loop and flip cases follow the playback tests of osu!lazer's storyboard commands (MIT
// license; see THIRD_PARTY_NOTICES.md), the values are the ones its tests expect. The others are
// worked out by hand in the comments.
import { describe, expect, it } from 'vitest';
import { decodeStoryboard } from '../src/storyboard/decode.ts';
import { createSpriteState, spriteStateAt } from '../src/storyboard/state.ts';
import { propertyValue } from '../src/storyboard/timeline.ts';
import { PROPERTY_INDEX } from '../src/storyboard/types.ts';
import type { SpriteState, StoryboardObject } from '../src/storyboard/types.ts';

/** A sprite at 320,240 in the middle of the background with these lines under it. */
function sprite(...lines: string[]): StoryboardObject {
  return decodeStoryboard(
    ['[Events]', 'Sprite,Background,Centre,"a.png",320,240', ...lines].join('\n'),
  ).objects[0]!;
}

/** The sprite lazer's tests use: alive from 0 to 2500 with everything else left alone. */
function alive(...lines: string[]): StoryboardObject {
  return sprite(' S,0,0,2500,0.5,0.5', ' F,0,0,2500,1,1', ...lines);
}

/**
 * A sprite kept alive from 0 to 6000 by a rotation that stays 0 (`R` is the property a test of
 * its own would use `alive` for), with these lines.
 */
function held(...lines: string[]): StoryboardObject {
  return sprite(' R,0,0,6000,0,0', ...lines);
}

function stateAt(object: StoryboardObject, time: number): SpriteState {
  return spriteStateAt(object, time, createSpriteState());
}

function value(
  object: StoryboardObject,
  property: keyof typeof PROPERTY_INDEX,
  time: number,
): number[] {
  const out = new Float64Array(3);
  if (!propertyValue(object, PROPERTY_INDEX[property], time, out)) return [];
  return [...out].slice(0, property === 'colour' ? 3 : property === 'vectorScale' ? 2 : 1);
}

describe('a move or fade over time', () => {
  it('goes from the start value to the end value over its time, linearly', () => {
    const object = sprite(' F,0,1000,2000,0,1');
    // 1250 is a quarter of the way: 0 + 0.25 * (1 - 0)
    expect(value(object, 'alpha', 500)).toEqual([0]);
    expect(value(object, 'alpha', 1000)).toEqual([0]);
    expect(value(object, 'alpha', 1250)).toEqual([0.25]);
    expect(value(object, 'alpha', 1500)).toEqual([0.5]);
    expect(value(object, 'alpha', 2000)).toEqual([1]);
    expect(value(object, 'alpha', 9000)).toEqual([1]);
  });

  it('applies the easing of the command to the progress', () => {
    // halfway: OutQuad 0.5 * (2 - 0.5) = 0.75, InQuad 0.25, OutBounce below the first bounce 7.5625 * 0.25
    expect(value(sprite(' F,4,0,1000,0,1'), 'alpha', 500)).toEqual([0.75]);
    expect(value(sprite(' F,1,0,1000,0,1'), 'alpha', 500)).toEqual([0.75]);
    expect(value(sprite(' F,3,0,1000,0,1'), 'alpha', 500)).toEqual([0.25]);
    expect(value(sprite(' F,2,0,1000,0,1'), 'alpha', 500)).toEqual([0.25]);
    // 250 of 1000: OutBounce(0.25) = 7.5625 * 0.0625 = 0.47265625; and the value is a float32
    expect(value(sprite(' F,33,0,1000,0,1'), 'alpha', 250)[0]).toBe(Math.fround(0.47265625));
  });

  it('holds the start value before it, the end value after it, and the last end value between two', () => {
    const object = sprite(' MX,0,100,200,10,20', ' MX,0,300,400,50,60');
    expect(value(object, 'x', 0)).toEqual([10]);
    expect(value(object, 'x', 150)).toEqual([15]);
    expect(value(object, 'x', 250)).toEqual([20]);
    expect(value(object, 'x', 350)).toEqual([55]);
    expect(value(object, 'x', 500)).toEqual([60]);
  });

  it('keeps the declared position for an axis no command moves', () => {
    const object = alive(' MX,0,0,1000,100,200');
    expect(stateAt(object, 500)).toMatchObject({ x: 150, y: 240 });
  });

  it('moves both axes with M', () => {
    const object = alive(' M,0,0,1000,100,200,300,400');
    expect(stateAt(object, 500)).toMatchObject({ x: 200, y: 300 });
  });

  it('is instant for a command with no end time, and for one whose end is its start', () => {
    const object = sprite(' MX,0,500,,10,20', ' MY,0,500,500,5,6');
    expect(value(object, 'x', 499)).toEqual([10]);
    expect(value(object, 'x', 500)).toEqual([20]);
    expect(value(object, 'y', 499)).toEqual([5]);
    expect(value(object, 'y', 500)).toEqual([6]);
  });

  it('takes the start value as the end value when the end value is left out', () => {
    const object = sprite(' F,0,0,1000,0.5');
    expect(value(object, 'alpha', 700)).toEqual([0.5]);
  });

  it('scales, and scales by a vector', () => {
    // 250 of 1000: 1 + 0.25 * (3 - 1) = 1.5; vector: 1 + 0.5 * (3 - 1) = 2 and 2 + 0.5 * (4 - 2) = 3
    expect(value(sprite(' S,0,0,1000,1,3'), 'scale', 250)).toEqual([1.5]);
    expect(value(sprite(' V,0,0,1000,1,2,3,4'), 'vectorScale', 500)).toEqual([2, 3]);
    const object = held(' S,0,0,1000,2,2', ' V,0,0,1000,1,-3,1,-3');
    expect(stateAt(object, 500)).toMatchObject({ scaleX: 2, scaleY: -6 });
  });

  it('rotates in degrees', () => {
    // Half a turn written in radians: 90 degrees at the half way
    const object = sprite(' R,0,0,1000,0,3.14159265', ' MX,0,0,6000,0,0');
    expect(stateAt(object, 500).rotation).toBeCloseTo(90, 3);
    expect(stateAt(object, 5000).rotation).toBeCloseTo(180, 3);
  });

  it('mixes colours in linear light', () => {
    const object = alive(' C,0,0,1000,255,0,0,0,255,0');
    // 0.5 in linear light is 1.055 * 0.5^(1/2.4) - 0.055 = 0.7354 in sRGB
    const state = stateAt(object, 500);
    expect(state.red).toBeCloseTo(0.7354, 3);
    expect(state.green).toBeCloseTo(0.7354, 3);
    expect(state.blue).toBe(0);
    expect(stateAt(object, 1000)).toMatchObject({ red: 0, green: 1, blue: 0 });
    expect(stateAt(object, 0)).toMatchObject({ red: 1, green: 0, blue: 0 });
  });

  it('is white and fully opaque with no colour or fade command', () => {
    const object = sprite(' MX,0,0,1000,0,1');
    expect(stateAt(object, 500)).toMatchObject({
      red: 1,
      green: 1,
      blue: 1,
      alpha: 1,
      scaleX: 1,
      scaleY: 1,
    });
  });
});

describe('opacity', () => {
  it('shows what is above one as the part over a whole, as stable does', () => {
    expect(stateAt(held(' F,0,0,2500,1.5,1.5'), 100).alpha).toBe(0.5);
    expect(stateAt(held(' F,0,0,2500,3.25,3.25'), 100).alpha).toBe(0.25);
    // a whole number is nothing at all
    const flicker = stateAt(held(' F,0,0,2500,2,2'), 100);
    expect(flicker.alpha).toBe(0);
    expect(flicker.present).toBe(false);
    expect(stateAt(held(' F,0,0,2500,1,1'), 100).alpha).toBe(1);
  });

  it('does not draw what is fainter than 0.0001', () => {
    expect(stateAt(held(' F,0,0,2500,0.00005,0.00005'), 100).present).toBe(false);
    expect(stateAt(held(' F,0,0,2500,0.001,0.001'), 100).present).toBe(true);
  });
});

describe('a later command of the same property', () => {
  it('takes over from one that is still running', () => {
    const object = sprite(' F,0,0,1000,0,1', ' F,0,500,600,0.2,0.2');
    expect(value(object, 'alpha', 400)[0]).toBeCloseTo(0.4, 6);
    expect(value(object, 'alpha', 500)[0]).toBeCloseTo(0.2, 6);
    expect(value(object, 'alpha', 800)[0]).toBeCloseTo(0.2, 6);
  });

  it('lets the one that starts later win when they start together, and the one declared first of equals', () => {
    const together = sprite(' F,0,100,300,0,1', ' F,0,100,200,0,0.5');
    // sorted by start, then by end: the shorter first, the longer takes over
    expect(value(together, 'alpha', 150)).toEqual([0.5 * 0 + (50 / 200) * 1]);
    const equal = sprite(' F,0,100,200,0,3', ' F,0,100,200,0,4');
    // two the same: lazer sorts the one declared later before the other, which then decides
    expect(value(equal, 'alpha', 150)).toEqual([1.5]);
  });

  it('lets a loop win over a command outside it that starts at the same time', () => {
    // lazer applies the commands in order of start, those outside the loops first
    const object = sprite(' F,0,500,500,0.3,0.3', ' L,500,2', '  F,0,0,0,0.9,0.9');
    expect(value(object, 'alpha', 499)[0]).toBeCloseTo(0.3, 6);
    expect(value(object, 'alpha', 500)[0]).toBeCloseTo(0.9, 6);
  });

  it('knows nothing of the commands of another property', () => {
    const object = sprite(' F,0,0,1000,0,1', ' MX,0,500,600,1,2');
    expect(value(object, 'alpha', 700)[0]).toBeCloseTo(0.7, 6);
    expect(value(object, 'x', 700)).toEqual([2]);
    expect(value(object, 'rotation', 700)).toEqual([]);
  });
});

describe('commands played on a sprite (lazer tests)', () => {
  const y = (object: StoryboardObject, time: number): number => stateAt(object, time).y;

  it('plays commands one after the other', () => {
    const object = alive(' MY,33,500,900,100,240', ' MY,13,1100,1500,240,100');
    for (const [time, expected] of [
      [0, 100],
      [500, 100],
      [1000, 240],
      [1500, 100],
      [2500 - 1, 100],
      [1500, 100],
      [1000, 240],
      [500, 100],
      [0, 100],
    ] as const) {
      expect(y(object, time), `t = ${time}`).toBe(expected);
    }
  });

  it('plays the commands of a loop again for each pass', () => {
    const object = alive(' L,250,2', '  MY,33,0,400,100,240', '  MY,13,600,1000,240,100');
    for (const [time, expected] of [
      [0, 100],
      [250, 100],
      [850, 240],
      [1250, 100],
      [1850, 240],
      [2250, 100],
      [2499, 100],
      [2250, 100],
      [1850, 240],
      [1250, 100],
      [850, 240],
      [250, 100],
      [0, 100],
    ] as const) {
      expect(y(object, time), `t = ${time}`).toBe(expected);
    }
  });

  it('plays a loop with no length once', () => {
    const object = alive(' L,0,10001', '  MY,0,0,0,100,240');
    for (const time of [1000, 2499, 0]) expect(y(object, time), `t = ${time}`).toBe(240);
  });

  it('keeps the start value of a loop with no length before the loop starts', () => {
    const object = alive(' L,1000,10001', '  MY,0,0,0,100,240');
    for (const [time, expected] of [
      [0, 100],
      [999, 100],
      [1000, 240],
      [2000, 240],
      [1000, 240],
      [999, 100],
      [0, 100],
    ] as const) {
      expect(y(object, time), `t = ${time}`).toBe(expected);
    }
  });

  it('flips for the time of a parameter command', () => {
    const object = alive(' P,0,1000,1500,V');
    const flipped = (time: number) => stateAt(object, time).scaleY < 0;
    expect(flipped(0)).toBe(false);
    expect(flipped(1000)).toBe(true);
    expect(flipped(1250)).toBe(true);
    expect(flipped(1499)).toBe(true);
    expect(flipped(1500)).toBe(false);
    expect(flipped(2000)).toBe(false);
  });

  it('flips for good for a parameter command that is instant, also before it starts', () => {
    const object = alive(' P,0,1000,1000,V');
    const flipped = (time: number) => stateAt(object, time).scaleY < 0;
    expect(flipped(0)).toBe(true);
    expect(flipped(1250)).toBe(true);
    expect(flipped(2000)).toBe(true);
  });
});

describe('loops', () => {
  it('lays the passes one after the other and stops after the last', () => {
    // Three passes of one second from 1000: fade in 0 to 500, fade out 500 to 1000
    const object = sprite(' L,1000,3', '  F,0,0,500,0,1', '  F,0,500,1000,1,0');
    expect(value(object, 'alpha', 500)).toEqual([0]);
    expect(value(object, 'alpha', 1250)).toEqual([0.5]);
    expect(value(object, 'alpha', 1750)).toEqual([0.5]);
    expect(value(object, 'alpha', 2250)).toEqual([0.5]);
    expect(value(object, 'alpha', 2750)).toEqual([0.5]);
    expect(value(object, 'alpha', 3250)).toEqual([0.5]);
    // after the third pass the end value stays
    expect(value(object, 'alpha', 4000)).toEqual([0]);
    expect(value(object, 'alpha', 12000)).toEqual([0]);
  });

  it('starts a pass at the start of the loop even when its commands start later', () => {
    // the commands run 200 to 400, so a pass is 200 long: passes at 200-400, 400-600
    const object = sprite(' L,0,2', '  F,0,200,400,0,1');
    expect(value(object, 'alpha', 300)).toEqual([0.5]);
    expect(value(object, 'alpha', 500)).toEqual([0.5]);
    expect(value(object, 'alpha', 700)).toEqual([1]);
  });

  it('lets a command outside the loop take over from it', () => {
    const object = sprite(' L,0,3', '  F,0,0,1000,0,1', ' F,0,1500,1500,0.9');
    expect(value(object, 'alpha', 1250)).toEqual([0.25]);
    expect(value(object, 'alpha', 1500)[0]).toBeCloseTo(0.9, 6);
  });
});

describe('what an object looks like when it is mirrored', () => {
  it('moves the origin to the other side of a flipped sprite so that it covers the same box', () => {
    const left = decodeStoryboard(
      [
        '[Events]',
        'Sprite,Background,TopLeft,"a.png",0,0',
        ' F,0,0,1000,1,1',
        ' P,0,0,1000,H',
      ].join('\n'),
    ).objects[0]!;
    expect(stateAt(left, 500)).toMatchObject({ originX: 1, originY: 0, scaleX: -1, scaleY: 1 });
    expect(stateAt(left, 1000 - 1)).toMatchObject({ originX: 1 });
    const centre = alive(' P,0,0,1000,H');
    expect(stateAt(centre, 500)).toMatchObject({ originX: 0.5, scaleX: -0.5 });
  });

  it('turns the origin for a negative vector scale, and not twice with a flip', () => {
    const base = ['[Events]', 'Sprite,Background,BottomRight,"a.png",0,0', ' F,0,0,1000,1,1'];
    const negative = decodeStoryboard([...base, ' V,0,0,1000,-1,2'].join('\n')).objects[0]!;
    expect(stateAt(negative, 500)).toMatchObject({ originX: 0, originY: 1, scaleX: -1, scaleY: 2 });
    const both = decodeStoryboard([...base, ' V,0,0,1000,-1,2', ' P,0,0,1000,H'].join('\n'))
      .objects[0]!;
    expect(stateAt(both, 500)).toMatchObject({ originX: 1, originY: 1, scaleX: 1 });
  });

  it('is additive for the time of a blend command', () => {
    const object = alive(' P,0,100,200,A', ' P,0,500,500,A');
    expect(stateAt(object, 99).additive).toBe(false);
    expect(stateAt(object, 150).additive).toBe(true);
    expect(stateAt(object, 200).additive).toBe(false);
    expect(stateAt(object, 500).additive).toBe(true);
    expect(stateAt(object, 2000).additive).toBe(true);
  });
});

describe('when an object is alive', () => {
  it('is present from its first visible fade to the end of its last command', () => {
    const object = sprite(' F,0,1000,1000,0,0', ' F,0,1500,2000,0,1');
    expect(stateAt(object, 1400).present).toBe(false);
    expect(stateAt(object, 1500).present).toBe(false); // starts at alpha 0
    expect(stateAt(object, 1600).present).toBe(true);
    expect(stateAt(object, 1999).present).toBe(true);
    expect(stateAt(object, 2000).present).toBe(false);
  });
});

describe('an animation', () => {
  const animation = (extra: string): StoryboardObject =>
    decodeStoryboard(
      [
        '[Events]',
        `Animation,Background,Centre,"a.png",320,240,4,100${extra}`,
        ' F,0,1000,5000,1,1',
      ].join('\n'),
    ).objects[0]!;

  it('shows a frame for each delay from its earliest command, and loops', () => {
    const object = animation(',LoopForever');
    expect(stateAt(object, 1000).frame).toBe(0);
    expect(stateAt(object, 1099).frame).toBe(0);
    expect(stateAt(object, 1100).frame).toBe(1);
    expect(stateAt(object, 1399).frame).toBe(3);
    expect(stateAt(object, 1400).frame).toBe(0);
    expect(stateAt(object, 1750).frame).toBe(3 - 0);
  });

  it('stays on the last frame when it plays once', () => {
    const object = animation(',LoopOnce');
    expect(stateAt(object, 1250).frame).toBe(2);
    expect(stateAt(object, 1400).frame).toBe(3);
    expect(stateAt(object, 4000).frame).toBe(3);
  });
});

describe('a frame depends on its time only', () => {
  const text = [
    '[Events]',
    'Sprite,Background,Centre,"a.png",320,240',
    ' L,0,6',
    '  F,3,0,300,0,1',
    '  MX,29,100,700,0,640',
    '  R,25,0,1000,0,6.28',
    '  C,5,0,500,255,0,0,0,255,0',
    ' F,0,4000,5000,1,0',
    ' V,24,1000,2000,1,1,2,0.5',
    ' P,0,2500,3500,H',
    'Animation,Foreground,Centre,"b.png",100,100,5,40,LoopForever',
    ' S,28,0,6000,0.2,2',
    ' F,0,0,6000,1,1',
  ].join('\n');

  it('is the same when it is jumped to as when it is played to', () => {
    const storyboard = decodeStoryboard(text);
    const times = Array.from({ length: 400 }, (_, i) => i * 17.5);
    const playing = times.map((time) =>
      storyboard.objects.map((object) => ({ ...stateAt(object, time) })),
    );
    // jumped to in a scrambled order, from a fresh decode
    const fresh = decodeStoryboard(text);
    const order = times.map((_, i) => (i * 211) % times.length);
    const jumped = new Map<number, SpriteState[]>();
    for (const index of order) {
      jumped.set(
        index,
        fresh.objects.map((object) => ({ ...stateAt(object, times[index]!) })),
      );
    }
    for (let i = 0; i < times.length; i++)
      expect(jumped.get(i), `t = ${times[i]}`).toEqual(playing[i]);
  });
});

// Where this differs from osu!lazer, on purpose: in its transform tracking a blend or flip command
// as long as its loop (or sharing its end with another P command) is lost after the first pass.
// The wiki describes the switch as being on for the command's time in every pass, which is what is
// drawn here.
describe('a blend or flip in a loop as long as the command', () => {
  it('stays additive in every pass', () => {
    const object = sprite(' L,0,3', '  F,0,0,1000,1,1', '  P,0,0,1000,A');
    for (const time of [500, 1500, 2500]) expect(stateAt(object, time).additive).toBe(true);
  });

  it('stays flipped in every pass', () => {
    const object = sprite(' L,0,3', '  F,0,0,1000,1,1', '  P,0,0,1000,H');
    for (const time of [500, 1500, 2500]) expect(stateAt(object, time).scaleX).toBeLessThan(0);
  });

  it('keeps the switch of two P commands that end together', () => {
    const object = sprite(' F,0,0,2000,1,1', ' P,0,0,1000,A', ' P,0,500,1000,H');
    expect(stateAt(object, 750).additive).toBe(true);
    expect(stateAt(object, 750).scaleX).toBeLessThan(0);
  });
});

describe('what a loop leaves between its passes', () => {
  it('holds the last command of the pass before while no command of this pass has begun', () => {
    // The first move of a pass starts 300 ms into it; before that, in the second pass (1000 to
    // 2000), the x the last move of the pass before ended on (100) is held, not the first move's.
    const object = sprite(
      ' L,0,3',
      '  F,0,0,1000,1,1',
      '  MX,0,300,400,50,60',
      '  MX,0,500,1000,60,100',
    );
    expect(value(object, 'x', 1200)).toEqual([100]);
    expect(value(object, 'x', 1299)).toEqual([100]);
  });
});

describe('the numbers a value is made of', () => {
  it('rounds an interpolated number to 32 bits', () => {
    const object = alive(' R,0,0,1000,0,1');
    const [turned] = value(object, 'rotation', 333);
    expect(turned).toBe(Math.fround(turned!));
  });

  it('turns radians to degrees with two roundings: times 180, then over pi', () => {
    const object = alive(' R,0,0,1000,0,1');
    expect(stateAt(object, 1200).rotation).toBe(
      Math.fround(Math.fround(1 * 180) / Math.fround(Math.PI)),
    );
  });
});

describe('what is not drawn at all', () => {
  it('is an animation without frames', () => {
    const object = decodeStoryboard(
      [
        '[Events]',
        'Animation,Background,Centre,"a.png",320,240,0,100,LoopForever',
        ' F,0,0,1000,1,1',
      ].join('\n'),
    ).objects[0]!;
    expect(stateAt(object, 500).present).toBe(false);
  });

  it('is a sprite whose scale is 0 across or down', () => {
    expect(stateAt(sprite(' F,0,0,2000,1,1', ' S,0,0,2000,0,0'), 500).present).toBe(false);
    expect(stateAt(sprite(' F,0,0,2000,1,1', ' V,0,0,2000,1,0,1,0'), 500).present).toBe(false);
    expect(stateAt(sprite(' F,0,0,2000,1,1', ' S,0,0,2000,1,1'), 500).present).toBe(true);
  });
});

describe('the life of a sprite whose first opacity command does not start from 0', () => {
  it('starts at its earliest command, not at the fade', () => {
    const object = sprite(' MX,0,500,1500,0,10', ' F,0,1000,2000,0.5,1');
    expect(object.startTime).toBe(500);
  });
});

// Commands that start together: the one osu!lazer loads later wins, which is the one whose first
// pass starts later, then a loop over a plain command, then a later loop over an earlier one. This
// does not depend on the frame rate, so it is followed. Inside one loop a pass still begins over
// what the pass before left.
describe('commands of a plain group and of loops that start together', () => {
  it('lets a plain command win over a later pass of a loop that starts with it', () => {
    const object = sprite(' L,0,4', '  F,0,0,1000,0,1', ' F,0,2000,2500,1,0');
    expect(value(object, 'alpha', 2000)).toEqual([1]);
    expect(value(object, 'alpha', 2250)).toEqual([0.5]);
    expect(value(object, 'alpha', 2500)).toEqual([0]);
    // The next pass, at 3000, plays as written.
    expect(value(object, 'alpha', 3500)).toEqual([0.5]);
  });

  it('lets the loop win when its first pass starts with the plain command', () => {
    const object = sprite(' L,2000,2', '  F,0,0,1000,0,1', ' F,0,2000,2500,1,0');
    expect(value(object, 'alpha', 2250)).toEqual([0.25]);
  });

  it('lets the loop whose first pass starts later win over another at a tie', () => {
    const object = sprite(' L,0,4', '  F,0,0,1000,0,1', ' L,1000,2', '  F,0,0,1000,1,0');
    // At 2000 the first loop begins its third pass and the second its second: the second's first
    // pass started later (1000 against 0), so it wins.
    expect(value(object, 'alpha', 2250)).toEqual([0.75]);
  });
});
