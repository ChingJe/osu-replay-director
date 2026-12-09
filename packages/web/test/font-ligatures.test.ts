/// <reference types="node" />
/**
 * Ligatures stay off wherever the monospace stack is used, so `->`, `!=` and `==` show as typed:
 * every rule that names the stack's variables also turns ligatures off.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));

/** Every `.css` file below `dir`. */
function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? cssFiles(`${dir}${entry.name}/`)
      : entry.name.endsWith('.css')
        ? [`${dir}${entry.name}`]
        : [],
  );
}

describe('the monospace stack', () => {
  it('turns ligatures off in every rule that uses it', () => {
    const missing: string[] = [];
    for (const file of cssFiles(SRC)) {
      // The token definitions themselves are not rules that draw text.
      if (file.endsWith('/tokens.css')) continue;
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const body = rule[2]!;
        if (/var\(--font-(mono|keys)\b/.test(body) && !/font-variant-ligatures/.test(body)) {
          missing.push(`${file.slice(SRC.length)}: ${rule[1]!.trim()}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
