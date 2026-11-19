import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EVENTS,
  FUNCTIONS,
  LIST_FIELDS,
  THEME_NAMES,
  VALUES,
} from '../src/style-pack/catalogue.ts';
import { STYLE_PACK_LIMITS } from '../src/style-pack/limits.ts';

const REFERENCE = fileURLToPath(
  new URL('../../../docs/reference/style-pack-catalogue.md', import.meta.url),
);
const GENERATOR = fileURLToPath(
  new URL('../../../scripts/generate-catalogue-reference.mjs', import.meta.url),
);

describe('the generated catalogue reference', () => {
  // A checkout with Windows line endings reads like any other.
  const text = readFileSync(REFERENCE, 'utf8').replace(/\r\n/g, '\n');

  it('is what the tables give (run `npm run generate:catalogue` after a change)', () => {
    const run = spawnSync(process.execPath, [GENERATOR, '--check'], { encoding: 'utf8' });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
  });

  it('names every value, list field, event, theme entry, function and limit', () => {
    const names = [
      ...Object.keys(VALUES),
      ...Object.values(LIST_FIELDS).flatMap((fields) => Object.keys(fields)),
      ...Object.keys(EVENTS),
      ...Object.keys(THEME_NAMES),
      ...Object.keys(FUNCTIONS).filter((name) => name !== 'stop'),
      ...Object.keys(STYLE_PACK_LIMITS),
    ];
    for (const name of names) expect(text, name).toContain(`\`${name}`);
  });

  it('describes transition() and since() like any other function', () => {
    expect(text).toContain('`transition(number, number, easing)`');
    expect(text).toContain('`since(text)`');
  });
});
