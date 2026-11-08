/**
 * What a dialog that asks for a name does with it, apart from the page: the name is checked, is
 * sent once however often it is asked, a refusal is kept until the name is edited, and the dialog
 * is not closed while the name is being sent (a dialog closed then would hide the outcome).
 */

import { describeError } from '../messages.ts';

export interface NameSubmitOptions {
  /** What is wrong with a name as typed; null when it is fine. */
  problem(name: string): string | null;
  /** Does what the name is for; rejects with the reason the user is told. */
  submit(name: string): Promise<void>;
  /** The state to show changed. */
  changed(): void;
  /** The name was accepted. */
  done(name: string): void;
  /** The name was refused after the dialog had been closed anyway: the user is told here. */
  lateFailure(message: string): void;
}

export class NameSubmit {
  private readonly o: NameSubmitOptions;
  private sending = false;
  private refusal: string | null = null;
  private closed = false;

  constructor(options: NameSubmitOptions) {
    this.o = options;
  }

  /** Whether the name is being sent. */
  get busy(): boolean {
    return this.sending;
  }

  /** What to show under the field for `name`: the refusal if there is one, else what is wrong with it. */
  message(name: string): string | null {
    return this.refusal ?? this.o.problem(name);
  }

  /** Whether `name` can be sent now. */
  canSend(name: string): boolean {
    return !this.sending && this.o.problem(name) === null;
  }

  /** The name was edited: a refusal of the one before no longer holds. */
  edited(): void {
    this.refusal = null;
    this.o.changed();
  }

  /** Sends `name`, unless it is being sent already or is not fine. */
  send(name: string): void {
    if (!this.canSend(name)) return;
    const trimmed = name.trim();
    this.sending = true;
    this.o.changed();
    this.o.submit(trimmed).then(
      () => {
        this.sending = false;
        this.o.done(trimmed);
      },
      (error: unknown) => {
        this.sending = false;
        if (this.closed) {
          this.o.lateFailure(describeError(error));
          return;
        }
        this.refusal = describeError(error);
        this.o.changed();
      },
    );
  }

  /** Whether the dialog may be closed now (not while the name is being sent). */
  canClose(): boolean {
    return !this.sending;
  }

  /** The dialog has been closed. */
  hasClosed(): void {
    this.closed = true;
  }
}
