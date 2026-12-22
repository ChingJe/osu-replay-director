// What the trigger groups of a storyboard object do, worked out from osu!lazer (MIT license; see
// THIRD_PARTY_NOTICES.md). The rules, as the sources read:
//  - `StoryboardTriggerController.playTrigger`: a fired group counts only when
//    `TriggerStartTime <= time <= TriggerEndTime` (both ends included); it then adds each of its
//    commands, in the order of their start times, with `BeginDelayedSequence(command.StartTime)`:
//    a command starts its own start time after the firing and is a jump to its start value, then
//    a move to its end value over its length (as `StoryboardCommand.ApplyTransforms`).
//  - `TargetGroupingTransformTracker.AddTransform` (osu!framework): a transform that is added
//    removes every transform of the same property that comes after it (starts later). A pass of a
//    looping command is not in the list until the pass before has ended, so a firing removes the
//    pass in the list (when it starts later than the firing's command) and with it all to come.
//  - `StoryboardSprite.IsDrawable` and its times count only the object's own commands and loops:
//    the life of an object does not depend on its triggers.
//  - The value of a property is that of the transform that started last (the framework applies
//    the transforms of a property in the order of their start times).
import { describe, expect, it } from 'vitest';
import { decodeStoryboard } from '../src/storyboard/decode.ts';
import { NEVER } from '../src/storyboard/fire-types.ts';
import type { ObjectFires } from '../src/storyboard/fire-types.ts';
import { TriggerSchedule, triggerScheduleOf } from '../src/storyboard/fires.ts';
import type { PlayTriggerEvents } from '../src/storyboard/fires.ts';
import { storyboardContents } from '../src/storyboard/parts.ts';
import { storyboardFailingSpans } from '../src/storyboard/passing.ts';
import { createSampler } from '../src/storyboard/sample.ts';
import { createSpriteState, spriteStateAt } from '../src/storyboard/state.ts';
import { propertyValue, propertyValueFired } from '../src/storyboard/timeline.ts';
import { PROPERTY_INDEX } from '../src/storyboard/types.ts';
import type { StoryboardObject } from '../src/storyboard/types.ts';

/** A sprite kept alive from 0 to 6000 by a rotation that stays 0, with these lines under it. */
function held(...lines: string[]) {
  return decodeStoryboard(
    ['[Events]', 'Sprite,Background,Centre,"a.png",320,240', ' R,0,0,6000,0,0', ...lines].join(
      '\n',
    ),
  );
}

const NO_EVENTS: PlayTriggerEvents = { hits: [], sounds: [] };

/** `MX` that moves one unit per ms for 1024 ms from the firing (exact in floating point). */
const SLIDE = '  MX,0,0,1024,0,1024';

/** The x the sprite has at `time` (320, its declared place, when nothing moves it). */
function xAt(object: StoryboardObject, time: number, triggers?: TriggerSchedule): number {
  return spriteStateAt(object, time, createSpriteState(), triggers).x;
}

function alphaAt(object: StoryboardObject, time: number, triggers?: TriggerSchedule): number {
  return spriteStateAt(object, time, createSpriteState(), triggers).alpha;
}

describe('a group that fires', () => {
  const object = held(' T,HitObjectHit', SLIDE).objects[0]!;
  const schedule = new TriggerSchedule({ hits: [2000], sounds: [] });

  it('moves the object from the firing, each command by its own start time', () => {
    // fired at 2000: MX goes 0 -> 1024 over 2000..3024, linearly: one unit per ms
    expect(xAt(object, 2000, schedule)).toBe(0);
    expect(xAt(object, 2250, schedule)).toBe(250);
    expect(xAt(object, 2500, schedule)).toBe(500);
    expect(xAt(object, 3024, schedule)).toBe(1024);
    expect(xAt(object, 5000, schedule)).toBe(1024);
  });

  it('leaves the object where it was declared before the firing, and without any firing', () => {
    expect(xAt(object, 1999, schedule)).toBe(320);
    expect(xAt(object, 4000)).toBe(320);
    expect(xAt(object, 4000, new TriggerSchedule(NO_EVENTS))).toBe(320);
  });

  it('starts a command at the firing plus its start time', () => {
    const delayed = held(' T,HitObjectHit', '  MX,0,500,1524,0,1024').objects[0]!;
    // fired at 2000, started at 2500: 250 ms through at 2750
    const own = new TriggerSchedule({ hits: [2000], sounds: [] });
    expect(xAt(delayed, 2400, own)).toBe(320);
    expect(xAt(delayed, 2500, own)).toBe(0);
    expect(xAt(delayed, 2750, own)).toBe(250);
  });

  it('gives the same values whatever order the times are asked in', () => {
    const times = [5200, 100, 2750, 3000, 2000, 1999, 2500, 4000, 0, 2250, 5999];
    const played = new Map<number, number>();
    for (const time of [...times].sort((a, b) => a - b))
      played.set(time, xAt(object, time, schedule));
    const jumped = new TriggerSchedule({ hits: [2000], sounds: [] });
    for (const time of times) expect(xAt(object, time, jumped)).toBe(played.get(time));
    expect(played.get(2750)).toBe(750);
  });
});

describe('the window of a trigger group', () => {
  // the window is closed at both ends: 500 <= time <= 1500
  const object = held(' T,HitObjectHit,500,1500', SLIDE).objects[0]!;
  const fires = (hits: number[]) => new TriggerSchedule({ hits, sounds: [] });

  it('fires at the first moment of the window and at its last', () => {
    // MX moves one unit per ms from the firing: x = time - firing
    expect(xAt(object, 600, fires([500]))).toBe(100);
    expect(xAt(object, 1600, fires([1500]))).toBe(100);
  });

  it('does not fire outside it', () => {
    expect(xAt(object, 1600, fires([499]))).toBe(320);
    expect(xAt(object, 1600, fires([1501]))).toBe(320);
  });

  it('counts the moments inside it only', () => {
    // 499 and 1501 are outside, 1000 is in: at 1200 it is 200 after the firing at 1000
    expect(xAt(object, 1200, fires([499, 1000, 1501]))).toBe(200);
  });

  it('is open from the start of time and to its end when the line gives no times', () => {
    const open = held(' T,HitObjectHit', SLIDE).objects[0]!;
    expect(xAt(open, 100, new TriggerSchedule({ hits: [-500], sounds: [] }))).toBe(600);
  });
});

describe('a group that fires again', () => {
  const object = held(' T,HitObjectHit', SLIDE).objects[0]!;

  it('starts over at the later firing, as the transform that started last decides', () => {
    // fired at 2000 and 2400: at 2300 the first (300 in), at 2600 the second (200 in); the
    // second ends at 3424
    const schedule = new TriggerSchedule({ hits: [2000, 2400], sounds: [] });
    expect(xAt(object, 2300, schedule)).toBe(300);
    expect(xAt(object, 2400, schedule)).toBe(0);
    expect(xAt(object, 2600, schedule)).toBe(200);
    expect(xAt(object, 3500, schedule)).toBe(1024);
  });
});

describe('what a firing takes from the commands the object has', () => {
  it("removes the object's own commands that start after the one it adds", () => {
    // own MX 0 -> 200 over 3000..4000. A firing at 1000 adds MX 50 -> 60 (500 ms long) at 1000:
    // the own command starts later (3000 > 1000) and is removed. At 3500: the added command's
    // end value, 60, where the object alone would be 100.
    const object = held(' MX,0,3000,4000,0,200', ' T,HitObjectHit', '  MX,0,0,500,50,60')
      .objects[0]!;
    const schedule = new TriggerSchedule({ hits: [1000], sounds: [] });
    expect(xAt(object, 3500, schedule)).toBe(60);
    expect(xAt(object, 5000, schedule)).toBe(60);
    // without the firing the own command runs
    expect(xAt(object, 3500)).toBe(100);
    expect(xAt(object, 3500, new TriggerSchedule(NO_EVENTS))).toBe(100);
  });

  it('keeps the commands that start together with or before the one it adds', () => {
    // own MX 0 -> 100 over 1200..1400; a firing at 1000 adds a command starting at 1300 (300 after).
    // 1200 <= 1300: it stays, and it is the command that started last until 1300.
    const object = held(' MX,0,1200,1400,0,100', ' T,HitObjectHit', '  MX,0,300,700,500,600')
      .objects[0]!;
    const schedule = new TriggerSchedule({ hits: [1000], sounds: [] });
    expect(xAt(object, 1300, schedule)).toBe(500);
    // before 1300 the own command decides: a quarter of its 200 ms, of 100, at 1250
    expect(xAt(object, 1250, schedule)).toBe(25);
    // a command that starts together with the added one is replaced by it (later ones win)
    const together = held(' MX,0,1300,1400,0,100', ' T,HitObjectHit', '  MX,0,300,700,500,600')
      .objects[0]!;
    // 50 ms into the added command's 400: an eighth of 100 more than 500
    expect(xAt(together, 1350, new TriggerSchedule({ hits: [1000], sounds: [] }))).toBe(512.5);
  });

  it('leaves the other properties of the object alone', () => {
    // the group moves x only: y keeps its own command (MY 0 -> 100 over 3000..4000)
    const object = held(' MY,0,3000,4000,0,100', ' T,HitObjectHit', '  MX,0,0,500,50,60')
      .objects[0]!;
    const schedule = new TriggerSchedule({ hits: [1000], sounds: [] });
    expect(spriteStateAt(object, 3500, createSpriteState(), schedule).y).toBe(50);
  });
});

describe('a loop of the object that a firing meets', () => {
  // the loop L,0,3 has MX 0 -> 10 over 0..100 and MY over 200..300 (so a pass is 300 long, three
  // passes at 0, 300 and 600): MX is at work in the first third of each pass and sits still after
  const lines = [' L,0,3', '  MX,0,0,100,0,10', '  MY,0,200,300,0,0'];

  it('keeps looping when it fires while a pass is running', () => {
    // fired at 50, inside the first pass of MX (0..100): the pass in the list starts at 0, not
    // after 50, so it stays and the next pass (300..400) is added as the loop goes on. The added
    // command (MX 500 from 50) is the one that started last at 150 and at 250, then the second
    // pass of the loop starts and takes over: at 350 it is 5.
    const object = held(...lines, ' T,HitObjectHit', '  MX,0,0,50,500,500').objects[0]!;
    const schedule = new TriggerSchedule({ hits: [50], sounds: [] });
    expect(xAt(object, 150, schedule)).toBe(500);
    expect(xAt(object, 250, schedule)).toBe(500);
    expect(xAt(object, 350, schedule)).toBe(5);
  });

  it('ends for good when it fires between passes', () => {
    // fired at 150, after the pass 0..100 has ended: the pass in the list is the next one, which
    // starts at 300 > 150 and is removed with the passes after it. The added command stays the
    // last that started, for good: 500 at 350, where the loop would have given 5.
    const object = held(...lines, ' T,HitObjectHit', '  MX,0,0,50,500,500').objects[0]!;
    const schedule = new TriggerSchedule({ hits: [150], sounds: [] });
    expect(xAt(object, 150, schedule)).toBe(500);
    expect(xAt(object, 350, schedule)).toBe(500);
    expect(xAt(object, 650, schedule)).toBe(500);
    // MY is another property: its passes go on (the pass 500..600 is half through at 550)
    const mine = held(
      ' L,0,3',
      '  MX,0,0,100,0,10',
      '  MY,0,200,300,0,100',
      ' T,HitObjectHit',
      '  MX,0,0,50,500,500',
    ).objects[0]!;
    const ofMine = new TriggerSchedule({ hits: [150], sounds: [] });
    expect(spriteStateAt(mine, 550, createSpriteState(), ofMine).y).toBe(50);
  });

  it('ends for good when it fires before the first pass, the loop being all there is', () => {
    // fired at 1000: the pass in the list is the first, which starts at 2000 > 1000 and is removed
    // with the passes after it. The added command stays: 500 at 2050 and 5000, where the loop would
    // have given 5 and 10.
    const object = held(' L,2000,2', '  MX,0,0,100,0,10', ' T,HitObjectHit', '  MX,0,0,50,500,500')
      .objects[0]!;
    const schedule = new TriggerSchedule({ hits: [1000], sounds: [] });
    expect(xAt(object, 999, schedule)).toBe(0);
    expect(xAt(object, 1500, schedule)).toBe(500);
    expect(xAt(object, 2050, schedule)).toBe(500);
    expect(xAt(object, 5000, schedule)).toBe(500);
  });

  it('is not changed by a firing when the loop is not asked about', () => {
    const object = held(...lines).objects[0]!;
    const schedule = new TriggerSchedule({ hits: [150], sounds: [] });
    expect(xAt(object, 350, schedule)).toBe(5);
  });
});

describe('the reading of loops with kills equals the reading without', () => {
  // `propertyValueFired` reads loops one command at a time when a kill is recorded. Handed kills
  // that never happen it must give what `propertyValue` gives.
  const shapes = [
    [' L,0,4', '  MX,0,0,100,0,10', '  MX,0,150,200,10,0', '  MX,0,300,300,3,4'],
    [' L,500,3', '  MX,2,0,100,0,10', '  MX,0,50,400,10,0'],
    [' L,0,1', '  MX,0,0,100,0,10'],
    [' L,0,5', '  MX,0,10,10,3,3', '  MX,0,10,90,0,1'],
  ];
  for (const shape of shapes) {
    it(`for ${shape.join(' ')}`, () => {
      const object = held(...shape).objects[0]!;
      const list = object.loops[0]!.lists[PROPERTY_INDEX.x]!;
      const fires: ObjectFires = {
        properties: [
          {
            times: Float64Array.of(-1),
            top: Int32Array.of(-1),
            cut: Float64Array.of(Number.POSITIVE_INFINITY),
            nodeStart: new Float64Array(0),
            nodeParent: new Int32Array(0),
            nodeData: [],
            nodeAt: new Int32Array(0),
            nodeShift: new Float64Array(0),
            kills: [
              {
                epoch: new Int32Array(list.count).fill(NEVER),
                pass: new Int32Array(list.count),
              },
            ],
          },
          ...Array.from({ length: 9 }, () => null),
        ],
      };
      const a = new Float64Array(3);
      const b = new Float64Array(3);
      for (let time = -50; time < 2500; time += 7) {
        const own = propertyValue(object, PROPERTY_INDEX.x, time, a);
        const fired = propertyValueFired(object, fires, PROPERTY_INDEX.x, time, b);
        expect(fired).toBe(own);
        if (own) expect(b[0]).toBe(a[0]);
      }
    });
  }
});

describe('the life of an object with triggers', () => {
  it('does not depend on what its groups do', () => {
    // alive 0..1000 by its own alpha command; a firing at 500 adds a move that runs to 5500
    const object = decodeStoryboard(
      [
        '[Events]',
        'Sprite,Background,Centre,"a.png",320,240',
        ' F,0,0,1000,1,1',
        ' T,HitObjectHit',
        '  MX,0,0,5000,0,100',
      ].join('\n'),
    ).objects[0]!;
    const schedule = new TriggerSchedule({ hits: [500], sounds: [] });
    expect(spriteStateAt(object, 900, createSpriteState(), schedule).present).toBe(true);
    expect(spriteStateAt(object, 1000, createSpriteState(), schedule).present).toBe(false);
    expect(spriteStateAt(object, 3000, createSpriteState(), schedule).present).toBe(false);
  });

  it('can show an object that the trigger fades in', () => {
    // alive 0..6000 and invisible by an alpha command 0 -> 0; a firing fades it in over 200 ms
    const object = decodeStoryboard(
      [
        '[Events]',
        'Sprite,Background,Centre,"a.png",320,240',
        ' F,0,0,6000,0,0',
        ' T,HitObjectHit',
        '  F,0,0,200,0,1',
      ].join('\n'),
    ).objects[0]!;
    const schedule = new TriggerSchedule({ hits: [1000], sounds: [] });
    expect(spriteStateAt(object, 900, createSpriteState(), schedule).present).toBe(false);
    expect(alphaAt(object, 1100, schedule)).toBe(0.5);
    expect(spriteStateAt(object, 1100, createSpriteState(), schedule).present).toBe(true);
    // the own alpha command started earlier: the added one, which started last, decides
    expect(alphaAt(object, 3000, schedule)).toBe(1);
  });
});

describe('the events that fire the groups', () => {
  const sounds = [
    {
      time: 1000,
      samples: [
        { name: 'hitnormal', bank: 'normal', suffix: null },
        { name: 'hitclap', bank: 'soft', suffix: null },
      ],
    },
    { time: 3000, samples: [{ name: 'hitnormal', bank: 'normal', suffix: null }] },
  ];
  const fireEvents = { hits: [1000, 3000], sounds };

  it('fires a hit sound group when the sound it names is played', () => {
    const object = held(' T,HitSoundClap', SLIDE).objects[0]!;
    const schedule = new TriggerSchedule(fireEvents);
    // only the sound at 1000 has a clap: x = time - 1000, and 1024 once it has ended
    expect(xAt(object, 1500, schedule)).toBe(500);
    expect(xAt(object, 3500, schedule)).toBe(1024);
  });

  it('fires a bare HitSound group for every sound', () => {
    const object = held(' T,HitSound', SLIDE).objects[0]!;
    const schedule = new TriggerSchedule(fireEvents);
    // the second firing at 3000 starts over
    expect(xAt(object, 1500, schedule)).toBe(500);
    expect(xAt(object, 3500, schedule)).toBe(500);
  });

  it('fires a group for the bank of the addition it names', () => {
    const soft = held(' T,HitSoundSoftClap', SLIDE).objects[0]!;
    const normal = held(' T,HitSoundNormalClap', SLIDE).objects[0]!;
    // the clap at 1000 is in the soft bank
    expect(xAt(soft, 1500, new TriggerSchedule(fireEvents))).toBe(500);
    expect(xAt(normal, 1500, new TriggerSchedule(fireEvents))).toBe(320);
  });

  it('fires Failing when a failing stretch starts and Passing when it ends', () => {
    const failing = [{ start: 2000, end: 4000 }];
    const down = held(' T,Failing', SLIDE).objects[0]!;
    const up = held(' T,Passing', SLIDE).objects[0]!;
    expect(xAt(down, 1999, new TriggerSchedule(NO_EVENTS, failing))).toBe(320);
    expect(xAt(down, 2500, new TriggerSchedule(NO_EVENTS, failing))).toBe(500);
    expect(xAt(up, 3999, new TriggerSchedule(NO_EVENTS, failing))).toBe(320);
    expect(xAt(up, 4500, new TriggerSchedule(NO_EVENTS, failing))).toBe(500);
  });

  it('does not fire Failing for a play that fails from the start, nor Passing for one that never ends', () => {
    const down = held(' T,Failing', SLIDE).objects[0]!;
    const up = held(' T,Passing', SLIDE).objects[0]!;
    const spans = [
      { start: null, end: 1000 },
      { start: 2000, end: null },
    ];
    // Passing fires at 1000 (the failing stretch before it has no start), Failing at 2000
    expect(xAt(down, 1500, new TriggerSchedule(NO_EVENTS, spans))).toBe(320);
    expect(xAt(down, 2500, new TriggerSchedule(NO_EVENTS, spans))).toBe(500);
    expect(xAt(up, 1500, new TriggerSchedule(NO_EVENTS, spans))).toBe(500);
    // the stretch that never ends gives no Passing: it fired once, 1024 ms ago and more
    expect(xAt(up, 5000, new TriggerSchedule(NO_EVENTS, spans))).toBe(1024);
  });

  it('does nothing for a group whose event is no event', () => {
    const object = held(' T,hitobjecthit', SLIDE).objects[0]!;
    expect(xAt(object, 2000, new TriggerSchedule(fireEvents))).toBe(320);
  });

  it('orders the firings of one moment as the game reports them: sound, state, hit', () => {
    // all three groups put x at their own value for 0 ms: the one fired last is what stays
    const object = held(
      ' T,HitObjectHit',
      '  MX,0,0,0,3,3',
      ' T,Failing',
      '  MX,0,0,0,2,2',
      ' T,HitSound',
      '  MX,0,0,0,1,1',
    ).objects[0]!;
    const schedule = new TriggerSchedule(
      {
        hits: [1000],
        sounds: [{ time: 1000, samples: [{ name: 'hitnormal', bank: 'normal', suffix: null }] }],
      },
      [{ start: 1000, end: null }],
    );
    expect(xAt(object, 1000, schedule)).toBe(3);
  });
});

describe('how much the triggers of a storyboard may come to', () => {
  const sound = (time: number) => ({
    time,
    samples: [{ name: 'hitnormal', bank: 'normal', suffix: null }],
  });
  const within = (lines: string[], events: PlayTriggerEvents, limit: number) =>
    new TriggerSchedule(events).isWithin(held(...lines).objects, limit);

  it('counts the commands each firing in the window of its group adds', () => {
    // two commands (x and alpha) at 500, 1000 and 1500; 499 and 1501 are outside
    const lines = [' T,HitObjectHit,500,1500', SLIDE, '  F,0,0,100,0,1'];
    const events = { hits: [499, 500, 1000, 1500, 1501], sounds: [] };
    expect(within(lines, events, 6)).toBe(true);
    expect(within(lines, events, 5)).toBe(false);
  });

  it('keeps to the total with looping commands', () => {
    // at each of two firings: one command added, two looping ones held against it
    const lines = [' L,0,3', '  R,0,0,100,0,3', '  F,0,0,100,0,1', ' T,HitObjectHit', SLIDE];
    expect(within(lines, { hits: [500, 1000], sounds: [] }, 6)).toBe(true);
    expect(within(lines, { hits: [500, 1000], sounds: [] }, 5)).toBe(false);
  });

  it('keeps to the total with several names', () => {
    // two names over three sounds, none of which is a clap; the third group has a name again
    const lines = ['Clap', 'Finish', 'Clap'].flatMap((name) => [` T,HitSound${name}`, SLIDE]);
    const events = { hits: [], sounds: [sound(1), sound(2), sound(3)] };
    expect(within(lines, events, 6)).toBe(true);
    expect(within(lines, events, 5)).toBe(false);
  });

  it('applies those of an ordinary storyboard, and none of one that comes to more', () => {
    const { objects } = held(' T,HitObjectHit', SLIDE, '  F,0,0,100,0,1');
    const hits = (count: number) => Array.from({ length: count }, (_, i) => i);
    const ordinary = triggerScheduleOf(objects, { hits: hits(5000), sounds: [] });
    expect(xAt(objects[0]!, 5500, ordinary!)).toBe(5500 - 4999);
    expect(triggerScheduleOf(objects, { hits: hits(250_001), sounds: [] })).toBeNull();
  });
});

describe('a storyboard without triggers', () => {
  it('reads exactly as before when a schedule is given', () => {
    const storyboard = decodeStoryboard(
      [
        '[Events]',
        'Sprite,Background,Centre,"a.png",320,240',
        ' F,0,0,2000,0,1',
        ' MX,0,0,2000,0,640',
        ' L,0,3',
        '  R,0,0,100,0,3',
      ].join('\n'),
    );
    const schedule = new TriggerSchedule({ hits: [100, 200, 300], sounds: [] });
    const plain = createSampler(storyboard);
    const given = createSampler(storyboard, schedule);
    for (let time = -100; time < 2200; time += 13) {
      expect(given(time)).toEqual(plain(time));
    }
    expect(schedule.firesOf(storyboard.objects[0]!)).toBeNull();
  });
});

describe('what the facts need of a storyboard with triggers', () => {
  const text = (name: string) =>
    [
      '[Events]',
      'Sprite,Background,Centre,"a.png",320,240',
      ' F,0,0,1000,0,1',
      ` T,${name}`,
      '  MX,0,0,100,0,10',
    ].join('\n');

  it('marks a storyboard that has a group with commands', () => {
    expect(storyboardContents(decodeStoryboard(text('HitObjectHit'))).triggers).toBe(true);
    expect(
      storyboardContents(
        decodeStoryboard(
          ['[Events]', 'Sprite,Background,Centre,"a.png",0,0', ' F,0,0,1,0,1'].join('\n'),
        ),
      ),
    ).not.toHaveProperty('triggers');
  });

  it('reads the failing stretches for a Passing or Failing trigger without Pass or Fail layers', () => {
    const health = [{ time: 500, value: 0.2 }];
    expect(storyboardFailingSpans(decodeStoryboard(text('Failing')), health, 1, true)).toEqual([
      { start: 500, end: null },
    ]);
    expect(storyboardFailingSpans(decodeStoryboard(text('Passing')), health, 1, true)).toHaveLength(
      1,
    );
    expect(
      storyboardFailingSpans(decodeStoryboard(text('HitObjectHit')), health, 1, true),
    ).toBeUndefined();
    // the objects are not looked through for a storyboard that is not marked as having triggers
    expect(storyboardFailingSpans(decodeStoryboard(text('Failing')), health, 1)).toBeUndefined();
  });
});
