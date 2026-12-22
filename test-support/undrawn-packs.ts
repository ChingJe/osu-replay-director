/** Fails a test in which a style pack could not be drawn: the renderer only warns and clears it. */
import { afterEach, expect } from 'vitest';

const undrawn = new Set<string>();
const { warn } = console;

console.warn = (...args: unknown[]) => {
  if (/^The style pack \S+ could not be drawn\.$/.test(String(args[0]))) {
    undrawn.add(args.map(String).join(' '));
  } else {
    warn(...args);
  }
};

/** The failures since the last call, for a test that breaks a pack on purpose: they do not fail it. */
export function takeUndrawnPacks(): string[] {
  const taken = [...undrawn];
  undrawn.clear();
  return taken;
}

afterEach(() => {
  expect(
    takeUndrawnPacks(),
    'style packs not drawn (broken on purpose? call takeUndrawnPacks)',
  ).toEqual([]);
});
