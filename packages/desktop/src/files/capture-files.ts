// Writes an audio capture (test builds only) into a new folder under the logs folder. The names
// were checked as plain file names by the request's validation, so nothing is written elsewhere.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

async function newFolder(parent: string, time: string): Promise<string> {
  await mkdir(parent, { recursive: true });
  for (let attempt = 1; ; attempt++) {
    const folder = path.join(parent, attempt === 1 ? time : `${time}-${attempt}`);
    try {
      await mkdir(folder);
      return folder;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || attempt >= 1000) throw error;
    }
  }
}

export async function saveCapture(
  logsFolder: string,
  files: readonly { name: string; data: ArrayBuffer | Uint8Array }[],
  now: Date = new Date(),
): Promise<string> {
  const folder = await newFolder(
    path.join(logsFolder, 'audio-captures'),
    now.toISOString().replace(/[:.]/g, '-'),
  );
  for (const file of files) {
    await writeFile(path.join(folder, path.basename(file.name)), new Uint8Array(file.data));
  }
  return folder;
}
