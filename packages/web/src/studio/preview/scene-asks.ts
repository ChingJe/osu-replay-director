/**
 * When the studio's preview asks for the play's scene data: once a card first needs it, and again
 * whenever the boards the cards rank the play among change (a board answered, a replay of the
 * library was added). What the preview does with an answer is its own (`took`).
 */

import type { PlayScenes } from './play-scenes.ts';

/** Where the first scene data is: null before it is asked for, and once it is taken. */
export type ScenesLoad = 'loading' | 'failed' | null;

export interface SceneAsksConfig {
  /** Asks for the scene data: the same answer until the boards change, then made again. */
  ask(): Promise<PlayScenes | null>;
  /** Whether the preview is shown: one that is not asks nothing (the player or an export may run meanwhile). */
  visible(): boolean;
  /** Whether the preview is gone: its answers are dropped. */
  disposed(): boolean;
  /** Takes an answer other than the one taken last. */
  took(made: PlayScenes): void;
}

export class SceneAsks {
  private readonly config: SceneAsksConfig;
  private taken: PlayScenes | null = null;
  private running = false;
  /** The boards changed while an ask ran: it is asked again after (the answer may predate them). */
  private again = false;
  /** The boards changed while the preview was not shown: it is asked again when it is. */
  private missed = false;
  private failed = false;

  constructor(config: SceneAsksConfig) {
    this.config = config;
  }

  get asking(): boolean {
    return this.running;
  }

  get load(): ScenesLoad {
    if (this.taken !== null) return null;
    if (this.running) return 'loading';
    return this.failed ? 'failed' : null;
  }

  /** Asks for the scene data the first time a card needs it (nothing once it was asked or taken). */
  first(): void {
    if (this.running || this.taken !== null) return;
    this.start();
  }

  /** The boards changed: scene data asked for already is asked for again. */
  boardsChanged(): void {
    if (this.config.disposed() || (this.taken === null && !this.running)) return;
    if (!this.config.visible()) this.missed = true;
    else if (this.running) this.again = true;
    else this.start();
  }

  /** The preview is shown again: a change of the boards it missed is asked about now. */
  shown(): void {
    if (!this.missed) return;
    this.missed = false;
    this.boardsChanged();
  }

  private start(): void {
    this.running = true;
    this.again = false;
    this.failed = false;
    const answered = (made: PlayScenes | null): void => {
      this.running = false;
      if (this.config.disposed()) return;
      this.failed = made === null && this.taken === null;
      if (made !== null && made !== this.taken) {
        this.taken = made;
        this.config.took(made);
      }
      if (this.again) {
        this.again = false;
        this.boardsChanged();
      }
    };
    void this.config.ask().then(answered, () => answered(null));
  }
}
