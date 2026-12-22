import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const PACKAGES = fileURLToPath(new URL('../../', import.meta.url));

function sources(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

describe('the source of the application', () => {
  it('has no fixed frame beside the reference frames of the shapes', () => {
    const files = ['core', 'web', 'desktop', 'server'].flatMap((name) =>
      sources(path.join(PACKAGES, name, 'src')),
    );
    expect(files.length).toBeGreaterThan(1000);
    const fixed = files.filter((file) =>
      /\b(REFERENCE_FRAME|OUTPUT_FRAME)\b/.test(readFileSync(file, 'utf-8')),
    );
    expect(fixed).toEqual([]);
  });
});
