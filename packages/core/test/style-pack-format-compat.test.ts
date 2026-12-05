/**
 * A pack written for an earlier format version is read and drawn as it always was: the example
 * packs of versions 1 and 2 are sound as they are written, and the frames they give are the ones
 * recorded before version 3 existed (the snapshot beside this file). Drawing does not read the
 * version at all, so the same pack gives the same frame whatever version it declares.
 */
import { describe, expect, it } from 'vitest';
import { PlaceTimeline } from '../src/style-packs/run/follow-places.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import type { PackEvent } from '../src/style-packs/run/play-data.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { STYLE_PACK_FORMAT_VERSION } from '../src/style-packs/types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { examplePack, followPack, minimalPack } from './style-pack-fixtures.ts';
import { frameOf } from './style-pack-run-fixtures.ts';
import type { FrameInput } from './style-pack-run-fixtures.ts';

const colour = (hex: string): Value => colourOfHex(hex);
const THEME: Record<string, Value> = {
  'theme.accent': colour('#7cc4ff'),
  'theme.text': colour('#f3f5f9'),
  'theme.body': 'body',
  'theme.numbers': 'numbers',
};

function events(found: Record<string, PackEvent[]>): PackPlayData {
  return new PackPlayData(1, new Map(Object.entries(found)), new Map(), null);
}

/** A play whose row is after `place` scores of the leaderboard from the start. */
function placed(place: number): PackPlayData {
  const line = new PlaceTimeline([{ time: Number.NEGATIVE_INFINITY, place, known: true }]);
  return new PackPlayData(1, new Map(), new Map(), null, new Map(), new Map(), () => line);
}

/** The rows of `count` website scores with the play's row after `place` of them. */
function board(count: number, place: number): Item[] {
  const rows: Item[] = [];
  for (let i = 0; i < count; i++) {
    rows.push({ name: `W${i + 1}`, live: false, rank: i >= place ? i + 2 : i + 1, pp: 500 - i });
  }
  rows.splice(place, 0, { name: 'You', live: true, rank: place + 1, pp: 400.4 });
  return rows;
}

interface Example {
  readonly name: string;
  /** The pack as its author wrote it. */
  readonly json: Record<string, unknown>;
  /** The format version it was written for. */
  readonly version: number;
  /** The frames looked at. */
  readonly frames: readonly FrameInput[];
}

const FOLLOW_PARAMS = { rows: 8, anchor: 'bottom', scrollTime: 300 };

const EXAMPLES: readonly Example[] = [
  {
    name: 'the smallest pack',
    json: minimalPack(),
    version: 1,
    frames: [{ values: { score: 1234567 } }],
  },
  {
    name: 'combo-pop',
    json: examplePack('combo-pop') as unknown as Record<string, unknown>,
    version: 1,
    frames: [0, 1075].map((time) => ({
      values: { combo: 125 },
      params: {
        size: 64,
        colour: colour('#f3f5f9'),
        font: 'numbers',
        pop: 1.2,
        popMs: 150,
        breakColour: colour('#ff6b78'),
        label: true,
      },
      theme: THEME,
      time,
      play: events({ 'combo.increase': [{ time: 1000, data: { value: 125 } }] }),
    })),
  },
  {
    name: 'hit-error-game',
    json: examplePack('hit-error-game') as unknown as Record<string, unknown>,
    version: 1,
    frames: [
      {
        values: {
          client: 'stable',
          'hitWindow.great': 40,
          'hitWindow.ok': 80,
          'hitWindow.meh': 120,
          'hitError.marks': [
            { offset: -60, result: 100, fade: 0.5 },
            { offset: 0, result: 300, fade: 0 },
          ],
          'hitError.average': -12,
          'hitError.unstableRate': 91.234,
        },
        params: { ur: true },
        theme: THEME,
      },
    ],
  },
  {
    name: 'follow-board',
    json: examplePack('follow-board') as unknown as Record<string, unknown>,
    version: 2,
    frames: [
      { values: { 'leaderboard.rows': board(20, 10) }, params: FOLLOW_PARAMS, play: placed(10) },
    ],
  },
  {
    name: 'the follow pack of the tests',
    json: followPack(),
    version: 2,
    frames: [
      { values: { 'leaderboard.rows': board(20, 10) }, params: FOLLOW_PARAMS, play: placed(10) },
    ],
  },
];

/** The sound pack `json` (one of the examples keeps an id of the application's namespace). */
function checked(json: Record<string, unknown>): StylePackManifest {
  const result = validateStylePack(json, ['style.json'], { allowBuiltin: true });
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
  return result.pack.manifest;
}

function framesOf(manifest: StylePackManifest, inputs: readonly FrameInput[]): FrameNode[][] {
  return inputs.map((input) => frameOf(manifest, input));
}

describe.each(EXAMPLES)('a pack of an earlier format version: $name', (example) => {
  it('says the version it was written for', () => {
    expect(example.json.formatVersion).toBe(example.version);
    expect(example.version).toBeLessThan(STYLE_PACK_FORMAT_VERSION);
  });

  it('is sound as it is written, and draws what it drew before the newest version', () => {
    const frames = framesOf(checked(example.json), example.frames);
    // Nothing is looked at in vain: every frame draws something.
    for (const frame of frames) expect(frame.length).toBeGreaterThan(0);
    expect(frames).toMatchSnapshot();
  });

  it('draws the same whichever version it declares, up to the newest', () => {
    const written = framesOf(checked(example.json), example.frames);
    for (let version = example.version + 1; version <= STYLE_PACK_FORMAT_VERSION; version++) {
      const later = checked({ ...example.json, formatVersion: version });
      expect(framesOf(later, example.frames), `as version ${version}`).toEqual(written);
    }
  });
});

describe('the health bar with the avatar, an example pack that is also one of the application’s', () => {
  const inputs: FrameInput[] = [
    {
      values: {
        hp: 0.5,
        'player.avatar': { kind: 'image', source: 'avatar', id: 'abc' },
        'player.name': 'Player',
      },
      params: {
        fill: colour('#7cc4ff'),
        danger: colour('#ff6b78'),
        dangerAt: 25,
        thickness: 10,
        radius: 3,
        track: 25,
        avatar: true,
        shape: 'circle',
        avatarSize: 72,
        name: true,
      },
      theme: THEME,
    },
  ];

  it('draws what it drew before the newest version', () => {
    const result = validateStylePack(examplePack('health-avatar'), ['style.json'], {
      allowBuiltin: true,
    });
    if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
    const frames = framesOf(result.pack.manifest, inputs);
    expect(frames[0]!.length).toBeGreaterThan(0);
    expect(frames).toMatchSnapshot();
  });
});
