/**
 * The command line. The same executable exports videos without showing a window:
 *
 * ```
 * osu-replay-director --export [options] <input>...
 * ```
 *
 * Each input is a `.osr` replay (imported into the library first, as dropping it would) or a
 * `.json` job file (an `ExportJob`, see `checkExportJob`). A replay's job is made from the
 * export defaults saved in the settings (`Prefs.export`) and the player's settings (skin,
 * volumes); its beatmap must be in the library. Options override those defaults for every
 * input (job files keep their own settings except `--out`):
 *
 * | option | value |
 * | --- | --- |
 * | `--out <folder>` | output folder |
 * | `--name <template>` | file name template |
 * | `--encoder <webcodecs\|ffmpeg>` | |
 * | `--codec <h264\|av1>` | built-in encoder's codec |
 * | `--ffmpeg-encoder <name>` | one of `FFMPEG_VIDEO_ENCODERS` |
 * | `--resolution <W>x<H>` | one of `OUTPUT_RESOLUTIONS` |
 * | `--fps <n>` | one of `FRAME_RATES` |
 * | `--quality <preset>` | one of `QUALITY_PRESETS` |
 * | `--motion-blur <frames\|off>` | 2–16 subframes |
 * | `--json` | progress and results as JSON lines on standard output |
 * | `--help` | the usage, then exit 0 |
 *
 * Without `--json`, progress is one line per second on standard error and the written files on
 * standard output. The inputs are exported in order; Ctrl+C cancels the running export and
 * exits.
 */

/** Exit codes. */
export const CLI_EXIT_CODES = Object.freeze({
  ok: 0,
  /** An export failed (the others still ran). */
  failed: 1,
  /** Bad arguments or an invalid job file (nothing was exported). */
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
}

/** What the command line asked for. */
export type CliCommand =
  /** Not a command-line run: start the application as usual. */
  | { kind: 'app' }
  | { kind: 'help' }
  | { kind: 'export'; inputs: string[]; overrides: CliOverrides; json: boolean }
  | { kind: 'error'; message: string };

/**
 * Reads the arguments after the executable (and after the app path in development: Electron's
 * `process.argv.slice(app.isPackaged ? 1 : 2)`). Without `--export` (and without `--help`), it
 * is `app`; unknown options and bad values are an `error` whose message names them. Inputs must
 * end in `.osr` or `.json` (any case). Paths are made absolute against `cwd`.
 */
export function parseCliArgs(argv: readonly string[], cwd: string): CliCommand {
  void argv;
  void cwd;
  throw new Error('not implemented');
}
