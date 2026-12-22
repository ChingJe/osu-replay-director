// Where the time of a run of the end-to-end tests went, for the summary `test-e2e.mjs` ends with.
// The times of the files come from `e2e-times-reporter.mjs`.

/** How many of the longest files the summary names. */
const LONGEST = 5;

/**
 * The end of a lane in which only one file ran at a time: how long it was and the files that ended in it.
 * @param {readonly import('./e2e-times.d.mts').FileTime[]} files
 * @returns {{ ms: number; files: string[] }}
 */
export function loneTail(files) {
  const byStart = [...files].sort((a, b) => a.startedAt - b.startedAt);
  let lastShared = byStart[0]?.startedAt ?? 0;
  let end = lastShared;
  for (const { startedAt, endedAt } of byStart) {
    if (startedAt < end) lastShared = Math.max(lastShared, Math.min(end, endedAt));
    end = Math.max(end, endedAt);
  }
  return {
    ms: end - lastShared,
    files: byStart.filter((file) => file.endedAt > lastShared).map((file) => file.file),
  };
}

const inSeconds = (ms) => `${Math.round(ms / 1000)} s`;

/**
 * The lines that say where the time of a run went: every part, the longest files, and what the end
 * of the parallel lane waited for.
 * @param {readonly import('./e2e-times.d.mts').Part[]} parts
 * @param {Readonly<Record<string, number>>} table the seconds of `e2e/file-times.json`
 * @returns {string[]}
 */
export function summaryLines(parts, table) {
  const width = Math.max(...parts.map((part) => part.name.length), 'total'.length);
  const total = parts.reduce((sum, part) => sum + part.ms, 0);
  const lines = [...parts, { name: 'total', ms: total }].map(
    (part) => `  ${part.name.padEnd(width)}  ${inSeconds(part.ms).padStart(7)}`,
  );
  const files = parts.flatMap((part) => part.files ?? []);
  const longest = [...files]
    .sort((a, b) => b.endedAt - b.startedAt - (a.endedAt - a.startedAt))
    .slice(0, LONGEST);
  if (longest.length > 0) lines.push('  longest files:');
  for (const file of longest) {
    lines.push(`  ${inSeconds(file.endedAt - file.startedAt).padStart(7)}  ${file.file}`);
  }
  for (const part of parts) {
    if ((part.workers ?? 1) < 2 || part.files === undefined || part.files.length === 0) continue;
    const tail = loneTail(part.files);
    lines.push(
      `  only one worker was busy for the last ${inSeconds(tail.ms)} of the ${part.name}: ${tail.files.join(', ')}`,
    );
    const late = longest.filter((file) => part.files.includes(file) && !(file.file in table));
    if (late.length > 0) {
      lines.push(
        `  not in e2e/file-times.json, so not started first: ${late.map((file) => file.file).join(', ')}`,
      );
    }
  }
  return lines;
}
