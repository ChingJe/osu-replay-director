/**
 * Full-precision safety net for the storyboard decoder: for a few made-up storyboards (every
 * command kind, loops, triggers, variables, old format versions, other line breaks and lines that
 * must be skipped), a hash of everything the decoder returns, every number written exactly, must
 * match the stored one. The decoding tests check what each line means; this one catches any change
 * at all, so that making the decoder faster cannot alter what it decodes.
 *
 * When the output is changed on purpose, regenerate the digests:
 *
 *   ORD_UPDATE_STORYBOARD_DIGEST=1 npx vitest run packages/core/test/storyboard-digest.test.ts
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeStoryboard } from '../src/storyboard/decode.ts';
import { PROPERTIES } from '../src/storyboard/types.ts';
import type { Storyboard } from '../src/storyboard/types.ts';
import { syntheticStoryboard } from './storyboard-synthetic.ts';

const FIXTURE = fileURLToPath(new URL('./fixtures/storyboard-digest.json', import.meta.url));
const UPDATE = process.env.ORD_UPDATE_STORYBOARD_DIGEST === '1';

const CASES: Record<string, () => Storyboard> = {
  'a large .osb alone': () =>
    decodeStoryboard(null, syntheticStoryboard({ lines: 20_000, seed: 1 })),
  'an old .osu and an .osb with many odd lines': () =>
    decodeStoryboard(
      syntheticStoryboard({ lines: 3_000, seed: 2, formatVersion: 5, oddShare: 0.05 }),
      syntheticStoryboard({ lines: 8_000, seed: 3, oddShare: 0.05 }),
    ),
  'an .osu with a BOM and lone carriage returns': () =>
    decodeStoryboard(
      `\uFEFF${syntheticStoryboard({ lines: 5_000, seed: 4 }).replace(/\r?\n/g, '\r')}`,
    ),
  'mostly odd lines': () =>
    decodeStoryboard(null, syntheticStoryboard({ lines: 5_000, seed: 5, oddShare: 0.3 })),
};

/**
 * The value written out exactly: each number as the shortest text that reads back as the same
 * double (with -0, infinities and NaN told apart), the kind of each array, and the keys of each
 * object in a fixed order, the ones whose value is undefined too.
 */
function exact(value: unknown): string {
  if (typeof value === 'number') return Object.is(value, -0) ? '-0' : String(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'boolean' || value === null || value === undefined) return String(value);
  if (value instanceof Float64Array) return `F64[${Array.from(value, exact).join(',')}]`;
  if (Array.isArray(value)) return `[${value.map(exact).join(',')}]`;
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort();
    const record = value as Record<string, unknown>;
    return `{${keys.map((key) => `${JSON.stringify(key)}:${exact(record[key])}`).join(',')}}`;
  }
  throw new Error(`cannot write a ${typeof value}`);
}

interface Entry {
  /** A readable summary, to see roughly what changed when the digest does. */
  readonly objects: number;
  readonly drawable: number;
  readonly commands: Record<string, number>;
  readonly digest: string;
}

function entryOf(storyboard: Storyboard): Entry {
  const commands: Record<string, number> = Object.fromEntries(PROPERTIES.map((name) => [name, 0]));
  let objects = 0;
  for (const layer of storyboard.layers) {
    for (const element of layer.elements) {
      if (element.kind === 'sample') continue;
      objects++;
      for (const group of [element.main, ...element.loops, ...element.triggers]) {
        group.lists.forEach((list, index) => {
          commands[PROPERTIES[index]!]! += list?.count ?? 0;
        });
      }
    }
  }
  return {
    objects,
    drawable: storyboard.objects.length,
    commands,
    digest: createHash('sha256').update(exact(storyboard)).digest('hex'),
  };
}

describe('the decoded storyboard, written out exactly', () => {
  const current = Object.fromEntries(
    Object.entries(CASES).map(([name, decode]) => [name, entryOf(decode())]),
  );

  if (UPDATE) {
    it('updates the stored digests', () => {
      writeFileSync(FIXTURE, `${JSON.stringify(current, null, 2)}\n`);
    });
    return;
  }

  const stored = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<string, Entry>;
  for (const name of Object.keys(CASES)) {
    it(`is unchanged for ${name}`, () => {
      expect(current[name]).toEqual(stored[name]);
    });
  }

  it('has a stored digest for each case and no other', () => {
    expect(Object.keys(stored).sort()).toEqual(Object.keys(CASES).sort());
  });
});
