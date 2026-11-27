/** Reading the osu! installation folders named in `osu-paths.json` of the local data folder. */

/** `value[key]` when `value` is an object (JSON may hold anything); otherwise undefined. */
function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

/**
 * The folder `parsed` (the content of `osu-paths.json`) names for the installation `key`: the
 * `<key>` entry on Linux, the `windows.<key>` entry on Windows. `platform` is injected so that
 * a test can pick either. Undefined when the entry is missing or not a text.
 */
export function osuPathEntry(
  parsed: unknown,
  key: 'stable' | 'lazer',
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const entries = platform === 'win32' ? field(parsed, 'windows') : parsed;
  const entry = field(entries, key);
  return typeof entry === 'string' ? entry : undefined;
}
