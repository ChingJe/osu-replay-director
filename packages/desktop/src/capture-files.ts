/**
 * Writes the files of an audio capture (test builds only; `app.saveCapture`) into a new folder
 * under the application's own logs folder. The names were checked by the request's validation
 * (plain file names), and the folder is made here, so nothing is written elsewhere.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Writes `files` to `<logsFolder>/audio-captures/<time>` and returns that folder. */
export async function saveCapture(
  logsFolder: string,
  files: readonly { name: string; data: ArrayBuffer | Uint8Array }[],
  now: Date = new Date(),
): Promise<string> {
  const folder = path.join(logsFolder, 'audio-captures', now.toISOString().replace(/[:.]/g, '-'));
  await mkdir(folder, { recursive: true });
  for (const file of files) {
    const name = path.basename(file.name);
    await writeFile(path.join(folder, name), new Uint8Array(file.data));
  }
  return folder;
}
