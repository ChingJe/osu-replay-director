/**
 * What the new-look dialog does when the person chooses what the folder starts from, apart from
 * the page: the project is shown as an edit in progress in the look chosen (a start that is not
 * the project), the main process is asked what the folder cannot hold of it, and only the answer
 * to the latest choice is used. Closing takes the edit in progress back and ends every answer
 * still to come.
 */

import type { LayoutPresetParts } from '@ord/core';

/** What the choice acts on. */
export interface StartChoiceHost {
  /** The parts of the start `value`; null for the project as it is. */
  parts(value: string): LayoutPresetParts | null;
  /** Shows the project in `parts` as an edit in progress; throws when it cannot be drawn. */
  preview(parts: LayoutPresetParts): void;
  /** Takes the edit in progress back. */
  cancelPreview(): void;
  /** What the folder cannot hold of the start `value` (one sentence each). */
  ask(value: string): Promise<string[]>;
  /** Tells what the folder cannot hold, or (`failed`) why it could not be found out. */
  tell(lines: readonly string[], failed: boolean): void;
  /** Whether the folder can be made now: only once what it cannot hold is known. */
  ready(ready: boolean): void;
}

export class StartChoice {
  private readonly host: StartChoiceHost;
  private asked = 0;
  private previewing = false;
  private closed = false;
  /** The start chosen last. */
  current: string;

  constructor(host: StartChoiceHost, start: string) {
    this.host = host;
    this.current = start;
  }

  /** Chooses `value`: shows it and asks about it; an answer for an older choice is not used. */
  choose(value: string): void {
    this.current = value;
    const mine = ++this.asked;
    this.host.ready(false);
    this.host.tell([], false);
    try {
      const parts = this.host.parts(value);
      if (parts === null) this.takeBack();
      else {
        this.host.preview(parts);
        this.previewing = true;
      }
    } catch (error) {
      this.host.tell([error instanceof Error ? error.message : String(error)], true);
      return;
    }
    void this.host.ask(value).then(
      (unheld) => {
        if (this.closed || mine !== this.asked) return;
        this.host.ready(true);
        this.host.tell(unheld, false);
      },
      (error: unknown) => {
        if (this.closed || mine !== this.asked) return;
        this.host.tell([error instanceof Error ? error.message : String(error)], true);
      },
    );
  }

  /** Takes the edit in progress back (before the step that puts the look in). */
  takeBack(): void {
    if (!this.previewing) return;
    this.previewing = false;
    this.host.cancelPreview();
  }

  /** The dialog was closed: nothing stays shown, and no answer is used. */
  close(): void {
    this.closed = true;
    this.asked++;
    this.takeBack();
  }
}
