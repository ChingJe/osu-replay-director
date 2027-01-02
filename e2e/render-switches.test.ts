import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';

const IN_PAGE_STORAGE = /\blocalStorage\s*\.\s*(?:set|remove)Item\s*\(\s*['"`]ordTest/;

// In the main window's storage a switch does nothing: the render window has a session of its own.
test('only setRenderSwitches sets a switch of the render window', () => {
  const found = ['.', '../test-support'].flatMap((folder) => {
    const at = new URL(`${folder}/`, import.meta.url);
    return readdirSync(at, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts'))
      .filter((file) =>
        IN_PAGE_STORAGE.test(readFileSync(new URL(file.replaceAll('\\', '/'), at), 'utf8')),
      );
  });
  expect(found).toEqual([]);
});
