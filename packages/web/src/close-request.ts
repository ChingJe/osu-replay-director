/**
 * The window is being closed: the page writes what it still holds and tells the main process
 * whether the window may close. Saved: it may. Not saved: the user decides (quit anyway, or
 * cancel), and the main process waits for the answer.
 */

export interface CloseRequestDeps {
  /** Writes what is waiting; whether everything is saved. */
  settle(): Promise<boolean>;
  /** Asks the user, calling `shown` with the question on the screen; true to quit anyway. */
  ask(shown: () => void): Promise<boolean>;
  /** Answers the main process. */
  answer(answer: 'close' | 'asking' | 'shown' | 'stay'): Promise<unknown>;
}

export async function answerCloseRequest(deps: CloseRequestDeps): Promise<void> {
  if (await deps.settle()) {
    await deps.answer('close');
    return;
  }
  await deps.answer('asking');
  const goOn = await deps.ask(() => void deps.answer('shown').catch(() => {}));
  await deps.answer(goOn ? 'close' : 'stay');
}
