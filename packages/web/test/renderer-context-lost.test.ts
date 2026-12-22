/** Whether the gameplay renderer says that its WebGL context is lost, also before the browser tells of it. */
import { describe, expect, it } from 'vitest';
import { GameRenderer } from '../src/render/renderer.ts';

/** What `contextLost` says in a renderer whose event came or not (`told`) and whose context is `lost`. */
function contextLost(told: boolean, lost: boolean): boolean {
  const { get } = Object.getOwnPropertyDescriptor(GameRenderer.prototype, 'contextLost')!;
  return get!.call({ lost: told, renderer: { gl: { isContextLost: () => lost } } }) as boolean;
}

describe('a lost WebGL context', () => {
  it('is known as soon as the context says so, and stays lost when the browser restores it', () => {
    expect(contextLost(false, false)).toBe(false);
    expect(contextLost(false, true)).toBe(true);
    expect(contextLost(true, false)).toBe(true);
  });
});
