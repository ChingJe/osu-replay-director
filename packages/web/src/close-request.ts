/**
 * The window is being closed: the page writes what it still holds and tells the main process
 * whether the window may close. Saved: it may. Not saved: the user decides (quit anyway, or
 * cancel), and the main process waits for the answer.
 */

export interface CloseRequestDeps {
  /** Writes what is waiting; whether everything is saved. */
  settle(): Promise<boolean>;
  /** Asks the user whether to quit with changes not saved; true to quit anyway. */
  ask(): Promise<boolean>;
  /** Answers the main process. */
  answer(answer: 'close' | 'asking' | 'stay'): Promise<unknown>;
}

export async function answerCloseRequest(deps: CloseRequestDeps): Promise<void> {
  if (await deps.settle()) {
    await deps.answer('close');
    return;
  }
  // The window waits for the user, not for the page's time limit.
  await deps.answer('asking');
  await deps.answer((await deps.ask()) ? 'close' : 'stay');
}
