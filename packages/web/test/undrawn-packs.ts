/** Fails a test in which a style pack could not be drawn: the renderer only warns and clears it. */
import { afterEach, beforeEach, expect } from 'vitest';

export function failOnUndrawnPacks(): void {
  const undrawn = new Set<string>();
  const { warn } = console;
  beforeEach(() => {
    undrawn.clear();
    console.warn = (...args: unknown[]) => {
      const text = args.map(String).join(' ');
      if (text.includes('could not be drawn')) undrawn.add(text);
      else warn(...args);
    };
  });
  afterEach(() => {
    console.warn = warn;
    expect([...undrawn]).toEqual([]);
  });
}
