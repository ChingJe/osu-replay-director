// The commands write only the folder or file they make, never in an osu! folder, and read nothing
// of the application but where osu! is, so they run beside a running application.

import path from 'node:path';
import { newFolder, styleWarnings } from '@ord/core/style-commands';
import {
  OrdError,
  builtinCopies,
  checkStyleTarget,
  folderProblemText,
  isFreeFolder,
  packStyleFolder,
  writeStyleFolder,
} from '@ord/server';
import type { FolderProblem, OsuFolders, StyleCheck } from '@ord/server';
import { CLI_EXIT_CODES } from './cli.ts';
import type { StyleCommand } from './cli.ts';
import { previewInputs } from './style-preview-job.ts';

export interface StyleIo {
  stdout(line: string): void;
  stderr(line: string): void;
}

export type OsuRule = Pick<OsuFolders, 'refuse'>;

type Of<K extends StyleCommand['kind']> = Extract<StyleCommand, { kind: K }>;

function problemJson(problem: FolderProblem): FolderProblem & { text: string } {
  return {
    file: problem.file,
    path: problem.path,
    message: problem.message,
    text: folderProblemText(problem),
  };
}

function printWarnings(warnings: readonly FolderProblem[], io: StyleIo): void {
  for (const warning of warnings) io.stdout(`Warning: ${folderProblemText(warning)}`);
}

function checkJson(target: string, check: StyleCheck): unknown {
  return {
    type: 'check',
    target,
    kind: check.kind,
    ok: check.problems.length === 0,
    styles: check.styles,
    problems: check.problems.map(problemJson),
    warnings: (check.warnings ?? []).map(problemJson),
  };
}

/** Prints what a check found, as lines or as one JSON line; returns whether it is sound. */
function reportCheck(target: string, check: StyleCheck, json: boolean, io: StyleIo): boolean {
  const sound = check.problems.length === 0;
  if (json) {
    io.stdout(JSON.stringify(checkJson(target, check)));
    return sound;
  }
  for (const problem of check.problems) io.stdout(folderProblemText(problem));
  printWarnings(check.warnings ?? [], io);
  if (sound) {
    const listed = check.styles.map((style) => `${style.id} (${style.where})`).join(', ');
    io.stdout(
      `${path.basename(target)} is sound: ${check.kind}${listed === '' ? '' : `, ${listed}`}`,
    );
  } else {
    io.stderr(
      `${check.problems.length} problem${check.problems.length === 1 ? '' : 's'} in ${path.basename(target)}.`,
    );
  }
  return sound;
}

const PATH_PROBLEMS: readonly string[] = ['NOT_FOUND', 'BAD_REQUEST', 'WRITE_FAILED'];

export function targetProblem(error: unknown): string | null {
  return error instanceof OrdError && PATH_PROBLEMS.includes(error.code) ? error.message : null;
}

function warnedFile(target: string, check: StyleCheck, key: string): string {
  switch (check.kind) {
    case 'style folder':
      return 'style.json';
    case 'look folder':
      return `${key}/style.json`;
    case 'style file':
      return path.basename(target);
    case 'layout file':
      return `${path.basename(target)}: ${key}`;
  }
}

/**
 * What the styles that passed are warned of (see core's `styleWarnings`): only the styles the
 * target holds, not the built-in ones a look names.
 */
function stylesWarnings(target: string, check: StyleCheck): FolderProblem[] {
  if (check.folder === undefined) return [];
  return previewInputs(check.folder)
    .filter((input) => input.held)
    .flatMap((input) =>
      styleWarnings(input).map((warning) => ({
        file: warnedFile(target, check, input.key),
        path: warning.path,
        message: warning.message,
      })),
    );
}

export async function runStyleCheck(command: Of<'style-check'>, io: StyleIo): Promise<number> {
  let check: StyleCheck;
  try {
    check = await checkStyleTarget(command.target, true);
  } catch (error) {
    const message = targetProblem(error);
    if (message === null) throw error;
    io.stderr(`${command.target}: ${message}`);
    return CLI_EXIT_CODES.usage;
  }
  check.warnings = [...(check.warnings ?? []), ...stylesWarnings(command.target, check)];
  return reportCheck(command.target, check, command.json, io)
    ? CLI_EXIT_CODES.ok
    : CLI_EXIT_CODES.failed;
}

export async function runStylePack(
  command: Of<'style-pack'>,
  made: { appVersion: string; osuFolders: OsuRule },
  io: StyleIo,
): Promise<number> {
  let result: Awaited<ReturnType<typeof packStyleFolder>>;
  try {
    result = await packStyleFolder(command.target, command.out, {
      appVersion: made.appVersion,
      now: new Date(),
      refuseWrite: (file) => made.osuFolders.refuse(file),
    });
  } catch (error) {
    const message = targetProblem(error);
    if (message === null) throw error;
    io.stderr(`${command.target}: ${message}`);
    return CLI_EXIT_CODES.usage;
  }
  const problems = result.problems.map(problemJson);
  if (command.json) {
    io.stdout(
      JSON.stringify({
        type: 'pack',
        target: command.target,
        ok: result.file !== null,
        kind: result.kind,
        file: result.file,
        styles: result.styles,
        problems,
        warnings: result.warnings.map(problemJson),
      }),
    );
  } else if (result.file === null) {
    for (const problem of problems) io.stdout(problem.text);
    io.stderr(
      `${problems.length} problem${problems.length === 1 ? '' : 's'} in ${path.basename(command.target)}; nothing was written.`,
    );
  } else {
    io.stdout(`Wrote ${result.file} (${result.styles} style${result.styles === 1 ? '' : 's'})`);
    printWarnings(result.warnings, io);
    io.stdout(
      result.kind === 'style'
        ? 'Install it in the studio: select an element of its type, choose + next to Style and pick the file.'
        : 'Install it in the Layouts tab: choose Import layout preset and pick the file.',
    );
  }
  return result.file === null ? CLI_EXIT_CODES.failed : CLI_EXIT_CODES.ok;
}

export async function runStyleNew(
  command: Of<'style-new'>,
  { osuFolders, builtinStyles }: { osuFolders: OsuRule; builtinStyles: string },
  io: StyleIo,
): Promise<number> {
  const made = newFolder(command.from);
  if ('error' in made) {
    io.stderr(made.error);
    return CLI_EXIT_CODES.usage;
  }
  try {
    await osuFolders.refuse(command.folder);
  } catch (error) {
    const message = targetProblem(error);
    if (message === null) throw error;
    io.stderr(`${command.folder}: ${message}`);
    return CLI_EXIT_CODES.usage;
  }
  if (!(await isFreeFolder(command.folder))) {
    io.stderr(`${command.folder} exists and is not empty; give a folder that is new or empty.`);
    return CLI_EXIT_CODES.usage;
  }
  // What was written must be what the check accepts: a folder that starts out unsound is a bug.
  const written = await writeStyleFolder(command.folder, {
    files: made.files,
    copies: builtinCopies(made.pictures, builtinStyles),
  });
  if (written.problems.length > 0) {
    for (const problem of written.problems) io.stderr(folderProblemText(problem));
    io.stderr('The folder made does not pass its own check.');
    return CLI_EXIT_CODES.failed;
  }
  const { files } = written;
  if (command.json) {
    io.stdout(
      JSON.stringify({
        type: 'new',
        folder: command.folder,
        kind: made.kind,
        files,
        unheld: made.unheld,
      }),
    );
  } else {
    io.stdout(`Wrote ${files.length} files to ${command.folder}`);
    io.stdout(`Next: osu-replay-director --style-check ${command.folder}`);
    for (const line of made.unheld) io.stdout(`Not in the folder: ${line}`);
  }
  return CLI_EXIT_CODES.ok;
}
