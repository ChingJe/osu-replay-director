/**
 * What the new-look dialog does when the person chooses what the folder starts from, apart from
 * the page: the project is shown as an edit in progress in the look chosen (a start that is not
 * the project), the main process is asked what the folder cannot hold of it, whether the step
 * that puts it in would be refused is found out (before any folder is written), and only the
 * answer to the latest choice is used. Closing takes the edit in progress back and ends every
 * answer still to come.
 *
 * The dialog may start from the layout preset the project is in, when the folder holds all of it;
 * when it does not, the start falls back to another one (once, and only while the person has not
 * chosen).
 */

import type { LayoutPresetParts } from '@ord/core';

/** What the dialog says of the start chosen. */
export type Told =
  /** What the folder cannot hold of it (none: it holds it all). */
  | { readonly kind: 'unheld'; readonly lines: readonly string[] }
  /** The step that puts it in would be refused, or the project cannot be drawn in it. */
  | { readonly kind: 'refused'; readonly text: string }
  /** What the folder cannot hold could not be found out. */
  | { readonly kind: 'failed'; readonly text: string }
  /** Nothing yet: the answer is awaited. */
  | { readonly kind: 'none' };

/** What the choice acts on. */
export interface StartChoiceHost {
  /** What has to be read before the project can be shown in the start `value`; null: nothing. */
  prepare?(value: string): Promise<unknown> | null;
  /** The parts of the start `value`, as the project would take them; null for the project as it is. */
  parts(value: string): LayoutPresetParts | null;
  /** Shows the project in `parts` as an edit in progress; throws when it cannot be drawn. */
  preview(parts: LayoutPresetParts): void;
  /** Takes the edit in progress back. */
  cancelPreview(): void;
  /**
   * What the folder cannot hold of the start `value` (short phrases), and why the step that puts
   * the look in would be refused (null when it would not).
   */
  check(value: string): Promise<{ unheld: string[]; refusal: string | null }>;
  /** Tells what is known of the start chosen. */
  tell(told: Told): void;
  /** Whether the folder can be made now: only once the answer is in and nothing refuses. */
  ready(ready: boolean): void;
  /** The dialog chose `value` itself: the list is to show it. */
  chosen(value: string): void;
}

export class StartChoice {
  private readonly host: StartChoiceHost;
  private asked = 0;
  private previewing = false;
  private closed = false;
  private readonly fallback: string | undefined;
  /** Whether nobody chose yet: only then may the start fall back. */
  private untouched = true;
  /** The start chosen last. */
  current: string;

  /** `fallback` is the start to go to when the folder does not hold all of `start`. */
  constructor(host: StartChoiceHost, start: string, fallback?: string) {
    this.host = host;
    this.current = start;
    this.fallback = fallback;
  }

  /** The person chooses `value`: shows it and asks about it; an answer for an older choice is not used. */
  choose(value: string): void {
    this.untouched = false;
    this.show(value);
  }

  /** Shows the start the dialog opens with (and falls back to another when it cannot hold it all). */
  begin(): void {
    this.show(this.current);
  }

  private show(value: string): void {
    this.current = value;
    const mine = ++this.asked;
    this.host.ready(false);
    this.host.tell({ kind: 'none' });
    const reading = this.host.prepare?.(value) ?? null;
    if (reading === null) {
      this.draw(value, mine);
      return;
    }
    // What an earlier start drew is not the start chosen now.
    this.takeBack();
    const draw = (): void => {
      if (!this.closed && mine === this.asked) this.draw(value, mine);
    };
    void reading.then(draw, draw);
  }

  private draw(value: string, mine: number): void {
    try {
      const parts = this.host.parts(value);
      if (parts === null) this.takeBack();
      else {
        this.host.preview(parts);
        this.previewing = true;
      }
    } catch (error) {
      // What an earlier start drew is not the start shown now.
      this.takeBack();
      this.host.tell({
        kind: 'refused',
        text: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    void this.host.check(value).then(
      (found) => {
        if (this.closed || mine !== this.asked) return;
        if (
          this.untouched &&
          this.fallback !== undefined &&
          value !== this.fallback &&
          found.unheld.length > 0
        ) {
          this.host.chosen(this.fallback);
          this.show(this.fallback);
          return;
        }
        if (found.refusal !== null) {
          this.host.tell({ kind: 'refused', text: found.refusal });
          return;
        }
        this.host.ready(true);
        this.host.tell({ kind: 'unheld', lines: found.unheld });
      },
      (error: unknown) => {
        if (this.closed || mine !== this.asked) return;
        this.host.tell({
          kind: 'failed',
          text: error instanceof Error ? error.message : String(error),
        });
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
