/**
 * The desktop window's full screen, which F11 and the player's fullscreen button both change:
 * the state is asked for once (`window.isFullScreen`) and followed through
 * `window.fullScreenChanged`, so that it stays right whichever of them changed it. Without the
 * bridge (a plain browser) the window is never full screen and asking for it does nothing.
 */

import type { OrdBridge } from '@ord/core';

type Bridge = Pick<OrdBridge, 'invoke' | 'on'>;

export class WindowFullScreen {
  private on = false;
  /** Whether an event has come: it is newer than the answer of the first question. */
  private announced = false;
  private readonly listeners = new Set<(on: boolean) => void>();
  private readonly ord: Bridge | undefined;

  constructor(ord: Bridge | undefined) {
    this.ord = ord;
    if (!ord) return;
    ord.on('window.fullScreenChanged', ({ on }) => {
      this.announced = true;
      this.apply(on);
    });
    ord.invoke('window.isFullScreen', {}).then(
      (result) => {
        if (result.ok && !this.announced) this.apply(result.value);
      },
      (error: unknown) => console.error(error),
    );
  }

  /** Whether the window is full screen, as last announced. */
  get isOn(): boolean {
    return this.on;
  }

  /** Asks for full screen on or off; `subscribe`'s listeners hear when it has changed. */
  set(on: boolean): void {
    this.ord?.invoke('window.setFullScreen', { on }).then(
      (result) => {
        if (!result.ok) console.warn('Full screen could not be changed:', result.error.message);
      },
      (error: unknown) => console.error(error),
    );
  }

  toggle(): void {
    this.set(!this.on);
  }

  /** Calls `listener` whenever the state changes, until the returned function is called. */
  subscribe(listener: (on: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private apply(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    for (const listener of this.listeners) listener(on);
  }
}

let shared: WindowFullScreen | null = null;

/** The page's one {@link WindowFullScreen}, made on first use. */
export function windowFullScreen(): WindowFullScreen {
  shared ??= new WindowFullScreen(window.ord);
  return shared;
}
