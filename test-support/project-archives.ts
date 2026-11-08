/** `.ordproject` files of test projects, made in memory (see core's `project-archive.ts`). */
import { createHash } from 'node:crypto';
import {
  PROJECT_ARCHIVE_FORMAT,
  PROJECT_ARCHIVE_VERSION,
  assetEntryName,
} from '../packages/core/src/index.ts';
import type { ProjectArchive } from '../packages/core/src/index.ts';
import { makeZip } from './archives.ts';
import type { ZipEntry } from './archives.ts';

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** A valid project archive description for the play `key` (`replay:<hash>` or `auto:<md5>`); `over` changes fields. */
export function sampleProjectArchive(
  key: string,
  over: Partial<ProjectArchive> = {},
): ProjectArchive {
  return {
    format: PROJECT_ARCHIVE_FORMAT,
    version: PROJECT_ARCHIVE_VERSION,
    createdAt: '2026-11-04T12:00:00Z',
    appVersion: '0.0.0-test',
    meta: {
      name: 'Artist - Song [Hard]',
      plays: [
        key.startsWith('auto:')
          ? { kind: 'auto', md5: key.slice('auto:'.length) }
          : { kind: 'replay', hash: key.slice('replay:'.length) },
      ],
      title: 'Artist - Song [Hard]',
      subtitle: 'Auto',
      beatmapMd5: null,
      durationMs: 60_000,
      mediaCount: 0,
      createdAt: 1_700_000_000_000,
    },
    project: { layout: { note: 'a project' } },
    assets: [],
    replay: null,
    beatmapSet: null,
    ...over,
  };
}

/**
 * The `.ordproject` bytes of `archive` (any value: tests make bad ones), its asset files (by
 * hash), the replay and the beatmap set, plus any `extra` entries.
 */
export function projectArchiveBytes(
  archive: unknown,
  files: {
    assets?: ReadonlyMap<string, Uint8Array>;
    replay?: Uint8Array;
    beatmapSet?: Uint8Array;
  } = {},
  extra: readonly ZipEntry[] = [],
): Buffer {
  const entries: ZipEntry[] = [
    { name: 'project.json', data: JSON.stringify(archive), deflate: true },
  ];
  for (const asset of (archive as ProjectArchive).assets ?? []) {
    const data = files.assets?.get(asset.sha256);
    if (data !== undefined) entries.push({ name: assetEntryName(asset), data });
  }
  if (files.replay !== undefined) entries.push({ name: 'replay.osr', data: files.replay });
  if (files.beatmapSet !== undefined) {
    entries.push({ name: 'beatmapset.osz', data: files.beatmapSet });
  }
  return makeZip([...entries, ...extra]);
}
