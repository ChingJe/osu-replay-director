/** The file a pack is written to beside the place it is for, and what earlier runs left of one. */

import { createHash, randomBytes } from 'node:crypto';
import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fittingName } from '../fs/fitting-name.ts';

/** Another program may be writing a younger one, ms. */
const LEFT_AFTER_MS = 24 * 60 * 60 * 1000;

/** What `temporaryBeside` ends a name with. */
const ENDING = /\.ord-tmp-[0-9a-f]{12}$/;

/** The start of every name {@link temporaryFor} gives for a file called `name`: of one length for any name. */
const startFor = (name: string): string =>
  `.ord-tmp-${createHash('sha256').update(name).digest('hex').slice(0, 12)}-`;

/** A new name in the folder of `target`, for the file that is to take its place. */
export function temporaryFor(target: string): string {
  const name = startFor(path.basename(target)) + randomBytes(6).toString('hex');
  return path.join(path.dirname(target), name);
}

/** The names being written now. */
const writing = new Set<string>();

/** {@link temporaryFor}, which no clean-up of this process removes until {@link endTemporary}. */
export function beginTemporary(target: string): string {
  const temporary = temporaryFor(target);
  writing.add(path.basename(temporary));
  return temporary;
}

export function endTemporary(temporary: string): void {
  writing.delete(path.basename(temporary));
}

/** Whether `name` is one that this version, or one before it, gave a file on its way to `target`. */
function isLeftoverOf(name: string, target: string): boolean {
  // An archive of a look is written beside the temporary file, under its name and an ending more.
  const own = name.replace(ENDING, '');
  const start = startFor(target);
  if (own.startsWith(start) && /^[0-9a-f]{12}$/.test(own.slice(start.length))) return true;
  const ending = ENDING.exec(name)?.[0];
  if (ending === undefined) return false;
  if (own === target || own.replace(ENDING, '') === target) return true;
  // Versions before named it after the target, cut to fit: within the target, or within its first ending.
  const rest = own.startsWith(target) ? own.slice(target.length) : '';
  const whole = rest + '.ord-tmp-000000000000'.slice(rest.length);
  return ENDING.test(whole) && fittingName(target + whole, ending) === name;
}

/** Removes what an earlier run left beside `target` when it stopped half way. */
export async function removeLeftovers(target: string): Promise<void> {
  const folder = path.dirname(target);
  const before = Date.now() - LEFT_AFTER_MS;
  const names = await readdir(folder).catch(() => [] as string[]);
  for (const name of names) {
    if (!isLeftoverOf(name, path.basename(target))) continue;
    if (writing.has(name) || writing.has(name.replace(ENDING, ''))) continue;
    const file = path.join(folder, name);
    const info = await stat(file).catch(() => null);
    if (info !== null && info.mtimeMs < before) await rm(file, { force: true }).catch(() => {});
  }
}
