// Measures how well the engine reproduces real replays: plays every `.osr`
// file of a folder on its beatmap (found by MD5 in an osu! stable Songs
// folder) and compares the judgement counts, max combo and score with the
// replay's header. Prints a summary and writes the mismatches as JSON.
// Player names are never printed or written.
//
// Each replay is played by the rules of the client that recorded it. A lazer
// replay is compared on every statistic of its score information. Run with
// --help for the options.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { MIN_DISPLAY_INTERVAL } from '../packages/core/src/rules/lazer/rules.ts';
import { buildBeatmapIndex, defaultCachePath } from '../test-support/beatmap-index.ts';
import {
  BEATMAP_CHANGING_MODS,
  UNCHANGED_BEATMAP_MODS,
  verifyReplays,
} from '../test-support/replay-verification.ts';

const USAGE = `Usage: node scripts/verify-replays.mjs <replay folder> --songs <Songs folder>
  [--client stable|lazer|all] [--mods NM,HD,DT,...|all] [--require HR,EZ]
  [--limit N] [--display-interval MS] [--out mismatches.json] [--cache index.json]

--client  which replays to play, default stable
--mods    replays whose mods (Classic aside, for stable replays) are all in
          this list; NM stands for no mod, \`all\` for any mods the rules
          support. Default: the mods stable's rules support (those that
          leave the beatmap unchanged, and HR and EZ); with --client
          lazer, all.
--require replays with at least one of these mods (NM: no mod). Default: any.
--limit   play at most this many replays (in sorted file order)
--display-interval
          lazer replays: real milliseconds between two of lazer's display
          updates, at which it judges between frames (default: the rules'
          default; e.g. 4.1667 for 240 Hz)
--out     where to write the JSON report
--cache   where to cache the beatmap index (default: the system's temp folder)`;

/** The parsed command line, or null when it is not a valid one. */
function parseCommandLine() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        help: { type: 'boolean', short: 'h' },
        songs: { type: 'string' },
        client: { type: 'string', default: 'stable' },
        mods: { type: 'string' },
        require: { type: 'string' },
        limit: { type: 'string' },
        'display-interval': { type: 'string' },
        out: { type: 'string' },
        cache: { type: 'string' },
      },
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return null;
  }
}

const commandLine = parseCommandLine();
if (commandLine?.values.help) {
  console.log(USAGE);
  process.exit(0);
}
if (commandLine?.positionals.length !== 1 || !commandLine.values.songs) {
  console.error(USAGE);
  process.exit(2);
}
const { values, positionals } = commandLine;
const displayInterval =
  values['display-interval'] === undefined ? undefined : Number(values['display-interval']);
if (
  displayInterval !== undefined &&
  !(displayInterval >= MIN_DISPLAY_INTERVAL && Number.isFinite(displayInterval))
) {
  console.error(
    `--display-interval must be a number of milliseconds, at least ${MIN_DISPLAY_INTERVAL}`,
  );
  process.exit(2);
}

function percent(part, whole) {
  return whole === 0 ? '-' : `${((100 * part) / whole).toFixed(1)}%`;
}

function formatTally(name, tally) {
  const { replays } = tally;
  return [
    name.padEnd(30),
    String(replays).padStart(5),
    percent(tally.counts, replays).padStart(8),
    percent(tally.combo, replays).padStart(8),
    percent(tally.both, replays).padStart(8),
    percent(tally.score, replays).padStart(8),
  ].join(' ');
}

const cachePath = values.cache ? path.resolve(values.cache) : defaultCachePath(values.songs);
console.log(`Indexing ${values.songs} (cache: ${cachePath}) ...`);
const beatmaps = buildBeatmapIndex(values.songs, cachePath, (done, total) =>
  console.log(`  hashed ${done} / ${total}`),
);
console.log(`  ${beatmaps.size} beatmaps`);

const stableMods = [...UNCHANGED_BEATMAP_MODS, ...BEATMAP_CHANGING_MODS].join(',');
const modsOption = values.mods ?? (values.client === 'lazer' ? 'all' : stableMods);
const replayDir = path.resolve(positionals[0]);
const report = verifyReplays({
  replayDir,
  beatmaps,
  client: values.client,
  mods: modsOption === 'all' ? null : modsOption.split(','),
  ...(values.require ? { requireAny: values.require.split(',') } : {}),
  ...(values.limit ? { limit: Number(values.limit) } : {}),
  ...(displayInterval !== undefined ? { displayInterval } : {}),
  onProgress: (played) => {
    if (played % 100 === 0) console.log(`  played ${played}`);
  },
});

const { skipped } = report;
console.log('');
console.log(
  `Played ${report.played}; skipped: other client ${skipped.client}, other mods ${skipped.mods}, ` +
    `beatmap not found ${skipped.noBeatmap}, unreadable ${skipped.error}; errors ${report.errors.length}`,
);
console.log('');
console.log(
  `${'category'.padEnd(30)} ${'n'.padStart(5)} ${'counts'.padStart(8)} ${'combo'.padStart(8)} ${'both'.padStart(8)} ${'score'.padStart(8)}`,
);
console.log(formatTally('overall', report.overall));
for (const category of Object.keys(report.byCategory).sort()) {
  console.log(formatTally(category, report.byCategory[category]));
}
const kinds = Object.entries(report.mismatchKinds).sort((a, b) => b[1] - a[1]);
console.log('Most common mismatches (+: the engine has more, -: fewer):');
for (const [kind, n] of kinds.slice(0, 12)) console.log(`  ${String(n).padStart(4)}  ${kind}`);

if (values.out) {
  const output = {
    replayDir,
    options: {
      client: values.client,
      mods: modsOption,
      require: values.require ?? null,
      limit: values.limit ?? null,
      displayInterval: values['display-interval'] ?? null,
    },
    ...report,
  };
  writeFileSync(path.resolve(values.out), `${JSON.stringify(output, null, 1)}\n`);
  console.log(`\nReport written to ${path.resolve(values.out)}`);
}
