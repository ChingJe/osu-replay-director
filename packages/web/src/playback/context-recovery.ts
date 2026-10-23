/**
 * Recovery from a lost WebGL context. A lost context takes every GPU resource
 * with it, and not all of them come back with it. So the playback pauses when
 * it goes, and when the browser has it back a new renderer takes the place of
 * the old one.
 */

import type { GameRenderer } from '../render/renderer.ts';

export interface ContextRecoveryOptions {
  /** Ends the watching; a renderer that is being created then is destroyed again. */
  readonly signal: AbortSignal;
  /** The renderer in use right now. */
  current(): GameRenderer | null;
  /** The context of the renderer in use was lost. */
  onLost(): void;
  /** Creates a new renderer. */
  create(): Promise<GameRenderer>;
  /** Puts a new renderer in use in place of `old`, which is destroyed afterwards. */
  install(renderer: GameRenderer, old: GameRenderer): void;
  onError(error: unknown): void;
}

/** Returns the function that starts watching a renderer as it is put in use. */
export function contextRecovery(options: ContextRecoveryOptions): (renderer: GameRenderer) => void {
  const { signal } = options;
  let rebuilding = false;

  async function rebuild(old: GameRenderer): Promise<void> {
    if (rebuilding) return;
    rebuilding = true;
    try {
      const renderer = await options.create();
      if (signal.aborted || options.current() !== old) {
        renderer.destroy();
        return;
      }
      options.install(renderer, old);
      old.destroy();
      watch(renderer);
    } catch (error) {
      if (!signal.aborted) options.onError(error);
    } finally {
      rebuilding = false;
    }
  }

  function watch(renderer: GameRenderer): void {
    const listen = { signal };
    const inUse = (): boolean => options.current() === renderer;
    renderer.canvas.addEventListener(
      'webglcontextlost',
      () => {
        if (inUse()) options.onLost();
      },
      listen,
    );
    renderer.canvas.addEventListener(
      'webglcontextrestored',
      () => {
        if (inUse()) void rebuild(renderer);
      },
      listen,
    );
  }

  return watch;
}
