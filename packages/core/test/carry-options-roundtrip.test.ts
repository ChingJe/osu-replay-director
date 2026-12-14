// Going to other versions of a style and back gives the options there were, whatever the
// versions are: random styles, random values, random ways there.
import { describe, expect, it } from 'vitest';
import { carryOptions } from '../src/scenes/carry-options.ts';
import { withoutKept } from '../src/styles/kept-options.ts';
import { acceptsValue, resolveOptions } from '../src/styles/option-schema.ts';
import type { OptionSchema, OptionSpec, OptionValue } from '../src/styles/option-schema.ts';

/** A small seeded generator (mulberry32). */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// (The options a clip ranks a play by are the person's whatever their value, so they are not here.)
const KEYS = ['size', 'glow', 'mode', 'gap', 'tilt'];

function specOf(key: string, next: () => number): OptionSpec {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
  if (key === 'glow') return { key, label: key, kind: 'boolean', default: next() < 0.5 };
  if (key === 'mode') {
    const choices = pick([
      ['a', 'b'],
      ['a', 'b', 'c'],
      ['b', 'c'],
    ]);
    return {
      key,
      label: key,
      kind: 'enum',
      default: pick(choices),
      choices: choices.map((value) => ({ value, label: value })),
    };
  }
  const min = pick([0, 0, 10, 20]);
  const max = pick([30, 50, 100]);
  return {
    key,
    label: key,
    kind: 'number',
    min,
    max,
    step: 1,
    default: min + Math.floor(next() * (max - min)),
  };
}

function schemaOf(next: () => number): OptionSchema {
  return KEYS.filter(() => next() < 0.7).map((key) => specOf(key, next));
}

/** A value the option accepts. */
function valueFor(spec: OptionSpec, next: () => number): OptionValue {
  switch (spec.kind) {
    case 'number':
      return spec.min + Math.floor(next() * (spec.max - spec.min + 1));
    case 'boolean':
      return next() < 0.5;
    case 'enum':
      return spec.choices[Math.floor(next() * spec.choices.length)]!.value;
    default:
      return spec.default;
  }
}

describe('going to other versions of a style and back', () => {
  it('gives the options there were, for random styles and values', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const next = random(seed);
      const home = schemaOf(next);
      const values: Record<string, OptionValue> = {};
      for (const spec of home) {
        const roll = next();
        if (roll < 0.25) continue;
        values[spec.key] = roll < 0.4 ? spec.default : valueFor(spec, next);
      }
      let schema = home;
      let held: Record<string, OptionValue> = values;
      const stops = 1 + Math.floor(next() * 3);
      for (let stop = 0; stop < stops; stop++) {
        const next_ = schemaOf(next);
        held = carryOptions(held, schema, next_);
        schema = next_;
        // What is held is always something the stored form takes.
        expect(Object.keys(held).length).toBeLessThanOrEqual(32);
      }
      const back = carryOptions(held, schema, home);
      const wanted = resolveOptions(home, values).values;
      expect(resolveOptions(home, back).values, `seed ${seed}`).toEqual(wanted);
      // Nothing is drawn from the reserved keys and every option holds a value it accepts.
      for (const spec of home) expect(acceptsValue(spec, back[spec.key])).toBe(true);
      expect(Object.keys(withoutKept(back)).sort()).toEqual(home.map((spec) => spec.key).sort());
    }
  });

  it('keeps what the person changes on the way over what was kept', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const next = random(seed * 7919);
      const home = schemaOf(next);
      if (home.length === 0) continue;
      const values = Object.fromEntries(home.map((spec) => [spec.key, valueFor(spec, next)]));
      const other = schemaOf(next);
      const out = carryOptions(values, home, other);
      // The person sets every option the other version has, on the way.
      const edited: Record<string, OptionValue> = { ...out };
      const set: Record<string, OptionValue> = {};
      for (const spec of other) {
        // A value other than the default, so that it is a change.
        const wanted = valueFor(spec, next);
        if (wanted === spec.default) continue;
        edited[spec.key] = wanted;
        set[spec.key] = wanted;
      }
      const back = carryOptions(edited, other, home);
      for (const [key, value] of Object.entries(set)) {
        const spec = home.find((entry) => entry.key === key);
        if (spec !== undefined && acceptsValue(spec, value))
          expect(back[key], `seed ${seed}`).toBe(value);
      }
    }
  });
});
