/**
 * Opens a folder in the file manager; rejects with what went wrong. `openPath` is Electron's
 * `shell.openPath`, which resolves to an empty string on success and to the problem otherwise.
 */
export async function openFolder(
  folder: string,
  openPath: (folder: string) => Promise<string>,
): Promise<void> {
  const problem = await openPath(folder);
  if (problem !== '') throw new Error(`The folder could not be opened: ${problem}`);
}
