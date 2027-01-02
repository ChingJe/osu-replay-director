// What main.ts needs of a style command before the application is ready. The commands themselves
// are in `style-commands.ts`, a bundle of its own that is loaded only when one runs.

import type { CliCommand, StyleCommand } from './cli.ts';

export function styleCommandOf(command: CliCommand): StyleCommand | null {
  return command.kind === 'style-check' ||
    command.kind === 'style-preview' ||
    command.kind === 'style-new' ||
    command.kind === 'style-pack'
    ? command
    : null;
}

export interface StyleHost {
  packaged: boolean;
  /** The built pages' folder; null when a development server serves them. */
  webDist: string | null;
  /** The pictures of the built-in styles, which a look can use. */
  builtinStyles: string;
  devServer: URL | null;
  appVersion: string;
  settingsDir: string;
  scratch: string;
  /** Removes the scratch folder; the commands use their own when this is absent (tests give one). */
  removeScratch?: ((folder: string) => Promise<unknown>) | undefined;
  exit(code: number): void;
}
