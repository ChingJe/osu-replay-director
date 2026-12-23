/**
 * The command line. The same executable exports videos without showing a window:
 *
 * ```
 * osu-replay-director --export [options] <input>...
 * ```
 *
 * Each input is a `.osr` replay (imported into the library first, as dropping it would) or a
 * `.json` job file (an `ExportJob`, see `checkExportJob`). A replay's job has the settings the
 * user saved in the application (the skin, the look, the volumes and the export settings, as
 * the export dialog would start from; the render window's page reads them); its beatmap must be
 * in the library. Options override the job's settings for every input (job files keep their own
 * settings except `--out`):
 *
 * | option | value |
 * | --- | --- |
 * | `--out <folder>` | output folder |
 * | `--name <template>` | file name template |
 * | `--encoder <webcodecs\|ffmpeg>` | |
 * | `--codec <h264\|av1>` | built-in encoder's codec |
 * | `--ffmpeg-encoder <name>` | one of `FFMPEG_VIDEO_ENCODERS` |
 * | `--resolution <W>x<H>` | one of `outputSizes` of either shape; the other shape than the project's is turned |
 * | `--fps <n>` | one of `FRAME_RATES` |
 * | `--quality <preset>` | one of `QUALITY_PRESETS` |
 * | `--motion-blur <frames\|off>` | 2–16 subframes |
 * | `--layout-preset <file\|name>` | a layout preset (an `.ordlayout` file, or the name of one of the library's or a built-in one) |
 * | `--json` | progress, warnings and results as JSON lines on standard output |
 * | `--help` | the usage, then exit 0 |
 *
 * With `--layout-preset`, every replay is exported in the layout preset's look (each part it has takes the
 * place of the default; job files keep their own look); the other options still override it.
 *
 * Without `--json`, progress is one line per second on standard error and the written files on
 * standard output. The inputs are exported in order. Ctrl+C cancels this run's exports and exits
 * with `cancelled` once the running one stopped; a second Ctrl+C, or 10 seconds without it
 * stopping, exits at once.
 */

import path from 'node:path';
import {
  FFMPEG_VIDEO_ENCODERS,
  FRAME_RATES,
  MAX_TEMPLATE_LENGTH,
  MOTION_BLUR_LIMITS,
  QUALITY_PRESETS,
  WEBCODECS_CODECS,
  builtinLookNamesForText,
  outputSizes,
} from '@ord/core';
import type { FrameShape } from '@ord/core';

/** Exit codes. */
export const CLI_EXIT_CODES = Object.freeze({
  ok: 0,
  /** An export failed (the others still ran). */
  failed: 1,
  /**
   * Bad arguments or an invalid job file, or one naming a replay or skin that is not in the
   * library, or a layout preset that cannot be read or names a skin the library lacks, or a library
   * with links that nobody confirmed in the application yet (nothing was exported).
   */
  usage: 2,
  /** Cancelled with Ctrl+C. */
  cancelled: 3,
  /** A replay's beatmap is not in the library. */
  beatmapMissing: 4,
});

export interface CliOverrides {
  out?: string;
  name?: string;
  encoder?: 'webcodecs' | 'ffmpeg';
  codec?: string;
  ffmpegEncoder?: string;
  resolution?: { width: number; height: number };
  fps?: number;
  quality?: string;
  /** Subframes, or 0 for off. */
  motionBlur?: number;
  /** An `.ordlayout` file (made absolute), or the name of a layout preset of the library. */
  layoutPreset?: string;
}

/** What the command line asked for. */
export type CliCommand =
  /** Not a command-line run: start the application as usual. */
  | { kind: 'app' }
  | { kind: 'help' }
  | { kind: 'export'; inputs: string[]; overrides: CliOverrides; json: boolean }
  | StyleCommand
  | { kind: 'error'; message: string };

/**
 * The commands on a folder of styles. They read the folder and nothing of the application's but
 * where osu! is (which they never write into), and they take no part in the one-instance rule, so
 * they run while the application is open.
 */
export type StyleCommand =
  | { kind: 'style-check'; target: string; json: boolean }
  | {
      kind: 'style-preview';
      target: string;
      /** Where the pictures go; null: a folder beside the target, named after it with `-preview`. */
      out: string | null;
      /** Draw only the styles of this element, card or thumbnail type. */
      only: string | null;
      json: boolean;
    }
  | { kind: 'style-new'; folder: string; from: string; json: boolean }
  | {
      kind: 'style-pack';
      target: string;
      /** The file to write; null: beside the folder, named after it. */
      out: string | null;
      json: boolean;
    };

/** The widest a line of the look names in the help text is. */
const HELP_NAMES_WIDTH = 96;

/** The start of the help text of `--style-new`, with the names of the looks broken into lines. */
function lookLines(): string {
  const lines: string[] = [];
  let line = '      writes a folder to start from: a built-in look (';
  const names = builtinLookNamesForText();
  for (const [index, name] of names.entries()) {
    const word = index < names.length - 1 ? `${name},` : name;
    const joined = line.endsWith('(') || line.endsWith(' ') ? line + word : `${line} ${word}`;
    if (joined.length > HELP_NAMES_WIDTH && !line.endsWith('(')) {
      lines.push(line);
      line = `      ${word}`;
    } else line = joined;
  }
  return [...lines, line].join('\n');
}

const LOOK_LINES = lookLines();

/** The part of `--help` about folders of styles. */
const STYLE_USAGE = `Styles in a folder (they work while the application is open):
  osu-replay-director --style-new <folder> --from <look|style> [--json]
${LOOK_LINES})
      or one built-in style (builtin:combo.arc), with GUIDE.md, VALUES.md and schema/
  osu-replay-director --style-check <folder|.ordstyle|.ordlayout> [--json]
      checks it as installing would and lists every problem with its file; exit 0 when it is
      sound, 1 when it has problems
  osu-replay-director --style-preview <folder|.ordstyle|.ordlayout> [--out <folder>] [--only <type>] [--json]
      draws it from made-up data with the real renderer into PNG files (the whole picture, and each
      style by itself in a few states) and lists the texts that do not fit or overlap; --only
      draws one type (combo, playerCard, thumbnail...); the pictures go to --out (default: a
      folder named like the target with "-preview" added, beside it); --out must be new, empty or
      made by an earlier run of this command
  osu-replay-director --style-pack <folder> [--out <file>] [--json]
      checks the folder and, when it is sound, writes the file the application installs: a
      .ordstyle for a style folder, a .ordlayout for a look (default: beside the folder, named
      like it); a file that this command did not make is never written over
Exit codes of these: 0 done, 1 the style has problems, 2 wrong arguments, no such folder, or no
display for --style-preview.
On Linux, --style-new, --style-check and --style-pack need no display when the program is started
with --ozone-platform=headless as its first argument (osu-replay-director --ozone-platform=headless
--style-check <folder>); without a display and without it they say so and end with 2.
--style-preview draws, so it needs a display: run it under xvfb-run on a machine without one.
On Windows the program is a window program: started from a console it returns at once and prints
nothing. Read the output with a pipe or a file (osu-replay-director.exe --style-check <folder> | more),
and get the exit code with: start /wait "" osu-replay-director.exe --style-check <folder>
followed by echo %ERRORLEVEL% (in PowerShell: Start-Process -Wait -PassThru).
`;

const sizeNames = (shape: FrameShape): string[] =>
  outputSizes(shape).map(({ width, height }) => `${width}x${height}`);

/** What `--help` prints. */
export const CLI_USAGE = `Usage: osu-replay-director --export [options] <input>...

Exports videos without showing a window. Each input is a .osr replay (imported into the
library first; its beatmap must be in the library) or a .json export job file. Replays are
exported with the settings saved in the application (its skin, volumes and export settings).

Options (they apply to every input; job files keep their own settings but --out):
  --out <folder>              output folder
  --name <template>           file name template, e.g. "{player} - {title} [{diff}]"
  --encoder <webcodecs|ffmpeg>
  --codec <${WEBCODECS_CODECS.join('|')}>          built-in encoder's codec
  --ffmpeg-encoder <name>     ${FFMPEG_VIDEO_ENCODERS.join(', ')}
  --resolution <W>x<H>        16:9 projects: ${sizeNames('horizontal').join(', ')}
                              9:16 projects: ${sizeNames('vertical').join(', ')}
                              (a size of the other shape is turned to the project's)
  --fps <n>                   ${FRAME_RATES.join(', ')}
  --quality <preset>          ${QUALITY_PRESETS.join(', ')}
  --motion-blur <frames|off>  ${MOTION_BLUR_LIMITS.frames.min}-${MOTION_BLUR_LIMITS.frames.max} subframes per frame
  --layout-preset <file|name>
                              a layout preset: an .ordlayout file, or the name of one of the
                              library's or a built-in one (such as Arc); your own come first;
                              replays are exported in its look (the options above still apply)
  --json                      progress, results and warnings (a line with "type": "warning",
                              such as a beatmap video left out) as JSON lines on standard output
  --help                      this help

Exit codes: 0 done, 1 an export failed, 2 bad arguments or job file (or its replay or skin
is not in the library, or the layout preset cannot be read), 3 cancelled (Ctrl+C), 4 the beatmap is
not in the library.
On Linux without a display, run it under xvfb-run.

${STYLE_USAGE}`;

/** The options that take a value, by their name on the command line. */
const VALUE_OPTIONS = [
  'out',
  'name',
  'encoder',
  'codec',
  'ffmpeg-encoder',
  'resolution',
  'fps',
  'quality',
  'motion-blur',
  'layout-preset',
] as const;
type ValueOption = (typeof VALUE_OPTIONS)[number];

/**
 * Switches of Electron, Chromium and Node.js that a launcher or a debugger may add; they are
 * the runtime's, so the command line passes over them. Their values are always given with `=`.
 */
const RUNTIME_SWITCHES: readonly string[] = ['--no-sandbox', '--disable-gpu', '--enable-logging'];
/** Families of runtime switches: `--inspect`, `--inspect-brk=…`, `--remote-debugging-port=…`, … */
const RUNTIME_SWITCH_PREFIXES: readonly string[] = [
  '--inspect',
  '--remote-debugging-',
  '--ozone-platform',
];

function isRuntimeSwitch(argument: string): boolean {
  const name = argument.split('=', 1)[0] as string;
  return (
    RUNTIME_SWITCHES.includes(name) ||
    RUNTIME_SWITCH_PREFIXES.some((prefix) => name.startsWith(prefix))
  );
}

/** Chromium and application switches, besides the runtime's, that a start again keeps. */
const RELAUNCH_SWITCHES: readonly string[] = [
  '--user-data-dir',
  '--mute-audio',
  '--disable-audio-output',
  '--use-gl',
  '--use-angle',
  '--ignore-gpu-blocklist',
  '--devtools',
];

/**
 * The arguments to start the application again with, from `argv` (`process.argv`): the runtime's
 * switches ({@link isRuntimeSwitch}), the few other switches the application and its launchers
 * set (`RELAUNCH_SWITCHES`) and, when Electron runs the application from its folder, that
 * folder's path. Everything else is dropped: the application's own arguments (a command, its
 * options and values, files) would make the new start do the same job again, and an unknown
 * switch is not ours to pass on.
 */
export function relaunchArguments(argv: readonly string[], defaultApp: boolean): string[] {
  const kept: string[] = [];
  let appPathSeen = !defaultApp;
  for (const argument of argv.slice(1)) {
    if (!argument.startsWith('-')) {
      if (!appPathSeen) {
        kept.push(argument);
        appPathSeen = true;
      }
      continue;
    }
    if (isRuntimeSwitch(argument) || RELAUNCH_SWITCHES.includes(flagName(argument))) {
      kept.push(argument);
    }
  }
  return kept;
}

/**
 * The application's own arguments in `argv` (`process.argv`): those after the executable, or,
 * when Electron runs the application from its folder (`process.defaultApp`), those after the
 * application's path, which runtime switches may precede (`electron --inspect=0 . --export …`).
 */
export function applicationArguments(argv: readonly string[], defaultApp: boolean): string[] {
  if (!defaultApp) return argv.slice(1);
  const appPath = argv.findIndex((argument, index) => index > 0 && !argument.startsWith('-'));
  return appPath === -1 ? [] : argv.slice(appPath + 1);
}

class UsageError extends Error {}

/** The flags that name a command on a folder of styles. */
const STYLE_FLAGS: readonly string[] = [
  '--style-check',
  '--style-preview',
  '--style-new',
  '--style-pack',
];
/** The part of an argument before `=`. */
const flagName = (argument: string): string => argument.split('=', 1)[0] as string;

/** The options each command on a folder of styles takes besides its own flag. */
const STYLE_OPTIONS: Readonly<Record<string, readonly string[]>> = {
  '--style-check': ['json'],
  '--style-preview': ['json', 'out', 'only'],
  '--style-new': ['json', 'from'],
  '--style-pack': ['json', 'out'],
};

/**
 * Reads the arguments of `--style-check`, `--style-preview`, `--style-new` and `--style-pack`: the flag takes the
 * path it works on (`--style-check <path>` or `--style-check=<path>`), and the options of its own
 * command follow. Paths are made absolute against `cwd`.
 */
function parseStyleArgs(argv: readonly string[], cwd: string): CliCommand {
  try {
    const modes = argv.filter((argument) => STYLE_FLAGS.includes(flagName(argument)));
    if (modes.length > 1 || argv.some((argument) => flagName(argument) === '--export')) {
      throw new UsageError(
        'Give one command: --export, --style-check, --style-preview, --style-new or --style-pack.',
      );
    }
    const mode = flagName(modes[0] as string);
    const allowed = STYLE_OPTIONS[mode] as readonly string[];
    const values = new Map<string, string>();
    let json = false;
    let target: string | undefined;
    for (let index = 0; index < argv.length; index++) {
      const argument = argv[index] as string;
      if (isRuntimeSwitch(argument)) continue;
      if (!argument.startsWith('--')) {
        throw new UsageError(
          `"${argument}" is not an option of ${mode}. Give the path after the flag.`,
        );
      }
      const equals = argument.indexOf('=');
      const name = argument.slice(2, equals === -1 ? undefined : equals);
      const isMode = `--${name}` === mode;
      if (!isMode && !allowed.includes(name)) {
        throw new UsageError(
          STYLE_FLAGS.includes(`--${name}`) || name === 'export'
            ? 'Give one command: --export, --style-check, --style-preview, --style-new or --style-pack.'
            : `--${name} is not an option of ${mode}.`,
        );
      }
      if (name === 'json') {
        if (equals !== -1) throw new UsageError('--json takes no value.');
        json = true;
        continue;
      }
      let value: string | undefined;
      if (equals !== -1) {
        value = argument.slice(equals + 1);
      } else {
        value = argv[index + 1];
        index++;
        if (value?.startsWith('--')) {
          throw new UsageError(
            `--${name} needs a value (write --${name}=${value} for one starting with --).`,
          );
        }
      }
      if (value === undefined || value === '') throw new UsageError(`--${name} needs a value.`);
      if (isMode) target = path.resolve(cwd, value);
      else if (values.has(name)) throw new UsageError(`--${name} is given twice.`);
      else values.set(name, name === 'out' ? path.resolve(cwd, value) : value);
    }
    if (target === undefined) throw new UsageError(`${mode} needs a path.`);
    if (mode === '--style-check') return { kind: 'style-check', target, json };
    if (mode === '--style-preview') {
      return {
        kind: 'style-preview',
        target,
        out: values.get('out') ?? null,
        only: values.get('only') ?? null,
        json,
      };
    }
    if (mode === '--style-pack') {
      return { kind: 'style-pack', target, out: values.get('out') ?? null, json };
    }
    const from = values.get('from');
    if (from === undefined) throw new UsageError('--style-new needs --from <look or style>.');
    return { kind: 'style-new', folder: target, from, json };
  } catch (error) {
    if (error instanceof UsageError) return { kind: 'error', message: error.message };
    throw error;
  }
}

function optionOf<T extends string | number>(
  option: ValueOption,
  value: string,
  allowed: readonly T[],
  parse: (text: string) => T = (text) => text as T,
): T {
  const parsed = parse(value);
  if (!allowed.includes(parsed)) {
    throw new UsageError(`--${option} must be one of ${allowed.join(', ')} (got "${value}").`);
  }
  return parsed;
}

function applyOption(
  overrides: CliOverrides,
  option: ValueOption,
  value: string,
  cwd: string,
): void {
  switch (option) {
    case 'out':
      if (value === '') throw new UsageError('--out needs a folder.');
      overrides.out = path.resolve(cwd, value);
      return;
    case 'name':
      if (value.trim() === '' || value.length > MAX_TEMPLATE_LENGTH) {
        throw new UsageError(`--name needs a template of 1 to ${MAX_TEMPLATE_LENGTH} characters.`);
      }
      overrides.name = value;
      return;
    case 'encoder':
      overrides.encoder = optionOf(option, value, ['webcodecs', 'ffmpeg'] as const);
      return;
    case 'codec':
      overrides.codec = optionOf(option, value, WEBCODECS_CODECS);
      return;
    case 'ffmpeg-encoder':
      overrides.ffmpegEncoder = optionOf(option, value, FFMPEG_VIDEO_ENCODERS);
      return;
    case 'resolution': {
      const sizes = [...sizeNames('horizontal'), ...sizeNames('vertical')];
      const [width, height] = optionOf(option, value.toLowerCase(), sizes).split('x').map(Number);
      overrides.resolution = { width: width as number, height: height as number };
      return;
    }
    case 'fps':
      overrides.fps = optionOf(option, value, FRAME_RATES, (text) =>
        /^\d+$/.test(text) ? Number(text) : Number.NaN,
      );
      return;
    case 'quality':
      overrides.quality = optionOf(option, value, QUALITY_PRESETS);
      return;
    case 'motion-blur': {
      const { min, max } = MOTION_BLUR_LIMITS.frames;
      if (value === 'off') {
        overrides.motionBlur = 0;
        return;
      }
      const frames = /^\d+$/.test(value) ? Number(value) : Number.NaN;
      if (!(frames >= min && frames <= max)) {
        throw new UsageError(`--motion-blur must be off or ${min} to ${max} (got "${value}").`);
      }
      overrides.motionBlur = frames;
      return;
    }
    case 'layout-preset':
      if (value.trim() === '')
        throw new UsageError('--layout-preset needs a file or a layout preset name.');
      overrides.layoutPreset = /\.ordlayout$/i.test(value) ? path.resolve(cwd, value) : value;
      return;
  }
}

/** Options that contradict each other. */
function checkCombination(overrides: CliOverrides): void {
  if (overrides.encoder === 'ffmpeg' && overrides.codec !== undefined) {
    throw new UsageError('--codec is for the built-in encoder, not with --encoder ffmpeg.');
  }
  if (overrides.encoder === 'webcodecs' && overrides.ffmpegEncoder !== undefined) {
    throw new UsageError('--ffmpeg-encoder needs --encoder ffmpeg.');
  }
  if (overrides.codec !== undefined && overrides.ffmpegEncoder !== undefined) {
    throw new UsageError('--codec and --ffmpeg-encoder are for different encoders.');
  }
}

/**
 * Reads the application's arguments ({@link applicationArguments}). Without `--export` (and
 * without `--help`), it is `app`; unknown options and bad values are an `error` whose message
 * names them, but the runtime's switches ({@link isRuntimeSwitch}) are passed over. A value
 * that starts with `--` must be given as `--option=value`. Inputs must end in `.osr` or `.json`
 * (any case). Paths are made absolute against `cwd`.
 */
export function parseCliArgs(argv: readonly string[], cwd: string): CliCommand {
  const styleFlags = argv.filter((argument) => STYLE_FLAGS.includes(flagName(argument)));
  if (styleFlags.length > 0) {
    return argv.includes('--help') ? { kind: 'help' } : parseStyleArgs(argv, cwd);
  }
  // Anything else on an ordinary start (Chromium's switches, a file the system passed) is left
  // to the application.
  if (!argv.includes('--export') && !argv.includes('--help')) return { kind: 'app' };
  try {
    const overrides: CliOverrides = {};
    const inputs: string[] = [];
    const given = new Set<string>();
    let json = false;
    let help = false;
    let optionsEnded = false;
    for (let index = 0; index < argv.length; index++) {
      const argument = argv[index] as string;
      if (optionsEnded || !argument.startsWith('--')) {
        if (!/\.(osr|json)$/i.test(argument)) {
          throw new UsageError(`"${argument}" is not a .osr replay or a .json job file.`);
        }
        inputs.push(path.resolve(cwd, argument));
        continue;
      }
      if (argument === '--') {
        optionsEnded = true;
        continue;
      }
      if (isRuntimeSwitch(argument)) continue;
      const equals = argument.indexOf('=');
      const name = argument.slice(2, equals === -1 ? undefined : equals);
      if (given.has(name)) throw new UsageError(`--${name} is given twice.`);
      given.add(name);
      if (name === 'export' || name === 'json' || name === 'help') {
        if (equals !== -1) throw new UsageError(`--${name} takes no value.`);
        if (name === 'json') json = true;
        if (name === 'help') help = true;
        continue;
      }
      if (!(VALUE_OPTIONS as readonly string[]).includes(name)) {
        throw new UsageError(`Unknown option --${name}.`);
      }
      let value: string | undefined;
      if (equals !== -1) {
        value = argument.slice(equals + 1);
      } else {
        value = argv[index + 1];
        index++;
        // Most likely the value was left out and this is the next option.
        if (value?.startsWith('--')) {
          throw new UsageError(
            `--${name} needs a value (write --${name}=${value} for one starting with --).`,
          );
        }
      }
      if (value === undefined) throw new UsageError(`--${name} needs a value.`);
      applyOption(overrides, name as ValueOption, value, cwd);
    }
    if (help) return { kind: 'help' };
    if (!given.has('export')) throw new UsageError('Options are only taken with --export.');
    if (inputs.length === 0)
      throw new UsageError('No input: give .osr replays or .json job files.');
    checkCombination(overrides);
    return { kind: 'export', inputs, overrides, json };
  } catch (error) {
    if (error instanceof UsageError) return { kind: 'error', message: error.message };
    throw error;
  }
}
