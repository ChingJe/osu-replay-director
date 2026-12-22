/**
 * What main.ts needs of a style command before the application is ready: whether the command is
 * one (and which), and the folder of its run. The commands themselves are in `style-commands.ts`,
 * a bundle of its own that is loaded only when one runs.
 */

import type { CliCommand, StyleCommand } from './cli.ts';

/** The command when it is one on a folder of styles, else null. */
export function styleCommandOf(command: CliCommand): StyleCommand | null {
  return command.kind === 'style-check' ||
    command.kind === 'style-preview' ||
    command.kind === 'style-new' ||
    command.kind === 'style-pack'
    ? command
    : null;
}

/** What the command needs of the application around it. */
export interface StyleHost {
  /** Whether this is a packaged build. */
  packaged: boolean;
  /** The built pages' folder; null when a development server serves them. */
  webDist: string | null;
  devServer: URL | null;
  /** The application's version, written in the files `--style-pack` makes. */
  appVersion: string;
  /** The application's settings folder, read only for where osu! is. */
  settingsDir: string;
  /** The scratch folder (removed before the process exits). */
  scratch: string;
  /** Removes the scratch folder; the commands use their own when this is absent (tests give one). */
  removeScratch?: ((folder: string) => Promise<unknown>) | undefined;
  exit(code: number): void;
}
