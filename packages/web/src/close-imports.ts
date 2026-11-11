/**
 * Imports under way and closing the application: closing cancels them, so the user is asked first.
 * What is asked is what the main process runs (a page that reloaded no longer knows of the jobs
 * it started), and the question is skipped when none is left by the time it would be asked.
 */

/** What closing needs of the imports. */
export interface ImportsAtClose {
  /** How many import jobs the main process runs now. */
  count(): Promise<number>;
  /** Asks whether to quit with `count` imports under way; true to quit anyway. */
  confirm(count: number): Promise<boolean>;
}

/** Whether no import is under way. */
export async function noImportsRunning(imports: Pick<ImportsAtClose, 'count'>): Promise<boolean> {
  return (await imports.count()) === 0;
}

/** Asks about the imports under way; true when none is (nothing to ask) or the user chose to quit anyway. */
export async function askAboutImports(imports: ImportsAtClose): Promise<boolean> {
  const count = await imports.count();
  return count === 0 ? true : imports.confirm(count);
}
