/**
 * The style packs an export job carries (`ExportLook.stylePacks`): the pack of every element
 * clip or card clip whose style is not one of the application's own, as the studio had it installed when
 * the job was made. The job holds each pack's checked `style.json` and the hash of its archive (where its
 * pictures and fonts are kept), so a queued job draws what the preview did whatever is installed
 * or removed later. The check opens each pack again with the validator, as strictly as an install,
 * and requires exactly the packs the time line's element and card clips use.
 */

import type { InstalledStylePack } from '../api-style-packs.ts';
import { fail, isPlainObject, list } from '../field-checks.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../style-packs/pack-style.ts';
import { validateStylePack, formatStylePackError } from '../style-packs/validate.ts';
import { registryWithPacks } from '../styles/registry.ts';

/** Most packs one job can carry. */
const MAX_JOB_PACKS = 64;
const SHA256 = /^[0-9a-f]{64}$/;

/** The registry of the application's styles and the packs of a job. */
export function jobStyles(packs: readonly InstalledStylePack[]): StyleRegistry {
  return registryWithPacks(
    BUILTIN_STYLES,
    packs.map((pack) => packStyleDefinition(pack.manifest, pack.needs, pack.sha256)),
  );
}

/** The names of the files a pack's manifest lists, as an archive would hold them. */
function fileNamesOf(manifest: Record<string, unknown>): string[] {
  const names = ['style.json'];
  for (const table of [manifest.assets, manifest.fonts]) {
    if (!isPlainObject(table)) continue;
    for (const entry of Object.values(table)) {
      if (isPlainObject(entry) && typeof entry.file === 'string') names.push(entry.file);
    }
  }
  return names;
}

/** What the packs of a job are checked against: the styles the element and card clips name. */
export interface StyleUsers {
  readonly clips: readonly { readonly styleId: string }[];
}

/**
 * Checks `value` (a list of packs) and returns it; throws like the other checks of a job.
 * `users` is only read for the styles its clips name.
 */
export function checkJobStylePacks(
  value: unknown,
  path: string,
  users: StyleUsers,
): InstalledStylePack[] {
  const entries = list(value, path, MAX_JOB_PACKS);
  const packs: InstalledStylePack[] = [];
  const ids = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    const at = `${path}[${index}]`;
    if (!isPlainObject(entry)) fail(at, 'an object with sha256, manifest and needs');
    for (const key of Object.keys(entry)) {
      if (key !== 'sha256' && key !== 'manifest' && key !== 'needs')
        fail(`${at}.${key}`, 'no such field');
    }
    if (typeof entry.sha256 !== 'string' || !SHA256.test(entry.sha256)) {
      fail(`${at}.sha256`, 'the SHA-256 of the pack as lower-case hex');
    }
    if (!isPlainObject(entry.manifest)) fail(`${at}.manifest`, 'the style.json of the pack');
    const result = validateStylePack(entry.manifest, fileNamesOf(entry.manifest));
    if (!result.ok)
      fail(`${at}.manifest`, `a sound style pack (${formatStylePackError(result.errors[0]!)})`);
    const { manifest, needs } = result.pack;
    if (JSON.stringify(entry.needs) !== JSON.stringify(needs)) {
      fail(
        `${at}.needs`,
        `what the pack's values and events need (${needs.join(', ') || 'nothing'})`,
      );
    }
    if (ids.has(manifest.id)) fail(`${at}.manifest.id`, 'a style the job has once');
    ids.add(manifest.id);
    packs.push({ sha256: entry.sha256, manifest, needs });
  }
  const used = new Set(users.clips.map((clip) => clip.styleId));
  for (const id of ids)
    if (!used.has(id)) fail(path, `only packs the clips use (${id} is not used)`);
  return packs;
}
