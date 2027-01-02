// Its own bundle (`style-commands.mjs`), loaded only when a command on a folder of styles runs.
// The process holds neither the services nor the single-instance lock; its user data is scratch.

import { osuFoldersOf } from '@ord/server';
import { CLI_EXIT_CODES } from './cli.ts';
import type { StyleCommand } from './cli.ts';
import { runStyleCheck, runStyleNew, runStylePack } from './style-cli.ts';
import type { StyleIo } from './style-cli.ts';
import { runStylePreview } from './style-preview.ts';
import { removeScratch, removeScratchNow, sweepStaleScratch } from './style-scratch.ts';
import type { StyleHost } from './style-run.ts';

/**
 * What the studio asks of this bundle: the files of a new folder of styles, texts that explain it
 * included (see `main.ts`). Core's `newFolder`, which brings the texts, is in no other bundle.
 */
export {
  newFolder as starterFolder,
  newFolderFromPreset as lookStarterFolder,
} from '@ord/core/style-commands';

const processIo: StyleIo = {
  stdout: (line) => process.stdout.write(`${line}\n`),
  stderr: (line) => process.stderr.write(`${line}\n`),
};

const FILE_REASONS: Readonly<Record<string, string>> = {
  ENOENT: 'there is no such file or folder',
  ENOTDIR: 'a part of the path is a file, not a folder',
  EISDIR: 'it is a folder, not a file',
  EACCES: 'it is not allowed to read or write it',
  EPERM: 'it is not allowed to read or write it',
  EROFS: 'the place is read-only',
  ENOSPC: 'the disk is full',
};

/**
 * What a failure of the file system says in words, or null for any other error: a path the
 * person gave that cannot be used is wrong arguments (exit 2), not a style with problems.
 */
function fileProblem(error: unknown): string | null {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (typeof code !== 'string' || FILE_REASONS[code] === undefined) return null;
  const place = (error as NodeJS.ErrnoException).path;
  return `${place === undefined ? 'A file or folder' : place}: ${FILE_REASONS[code]}.`;
}

/**
 * Runs `command`, then removes the scratch folder and exits with the command's code. Removing the
 * folder cannot change the code: a folder that cannot be removed is left for a later run to sweep.
 * Ctrl+C removes the folder too.
 */
export async function runStyleCommand(command: StyleCommand, host: StyleHost): Promise<void> {
  sweepStaleScratch();
  const onSignal = (signal: NodeJS.Signals): void => {
    removeScratchNow(host.scratch);
    host.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  const osuFolders = osuFoldersOf(host.settingsDir, !host.packaged);
  let code: number;
  try {
    switch (command.kind) {
      case 'style-check':
        code = await runStyleCheck(command, processIo);
        break;
      case 'style-new':
        code = await runStyleNew(command, { ...host, osuFolders }, processIo);
        break;
      case 'style-pack':
        code = await runStylePack(command, { ...host, osuFolders }, processIo);
        break;
      case 'style-preview':
        code = await runStylePreview(command, { ...host, osuFolders }, processIo);
        break;
    }
  } catch (error) {
    const refused = fileProblem(error);
    process.stderr.write(
      `${refused ?? (error instanceof Error ? error.message : String(error))}\n`,
    );
    code = refused === null ? CLI_EXIT_CODES.failed : CLI_EXIT_CODES.usage;
  }
  try {
    await (host.removeScratch ?? removeScratch)(host.scratch);
  } catch {
    // Never decides the result.
  }
  host.exit(code);
}
