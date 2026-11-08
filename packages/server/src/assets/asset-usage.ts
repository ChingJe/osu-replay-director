/**
 * Who uses a file of the asset folder: the projects and layout presets whose files name its hash
 * and the unfinished jobs of the export queue that list it. The page asks before it moves a file
 * to the trash (to tell the user what would lose it) and when it offers the files of the library
 * to a project.
 */

import type { AssetUsage } from '@ord/core';

/** Where the uses are read from. */
export interface AssetUsageSources {
  /** The projects (the most recently changed first) with the hashes their files hold. */
  projects(): Promise<{ id: string; name: string; title: string; hashes: ReadonlySet<string> }[]>;
  /** The layout presets (by name) with the hashes their files hold. */
  layoutPresets(): Promise<{ id: string; name: string; hashes: ReadonlySet<string> }[]>;
  /** The hashes in files that cannot be named: damaged projects and layout presets, the settings. */
  unreadable(): Promise<readonly ReadonlySet<string>[]>;
  /** The hashes each unfinished job of the export queue lists. */
  queuedJobs(): readonly (readonly string[])[];
}

/**
 * The uses of the files `requested` (one entry for each, in that order), or, with null, of every
 * file something names (in the order they are first named).
 */
export async function assetUsage(
  sources: AssetUsageSources,
  requested: readonly string[] | null,
): Promise<AssetUsage[]> {
  const [projects, layoutPresets, unreadable] = await Promise.all([
    sources.projects(),
    sources.layoutPresets(),
    sources.unreadable(),
  ]);
  const jobs = sources.queuedJobs();
  const files = requested ?? [
    ...new Set([
      ...projects.flatMap((project) => [...project.hashes]),
      ...layoutPresets.flatMap((preset) => [...preset.hashes]),
      ...jobs.flat(),
    ]),
  ];
  return files.map((sha256) => ({
    sha256,
    projects: projects
      .filter((project) => project.hashes.has(sha256))
      .map(({ id, name, title }) => ({ id, name, title })),
    layoutPresets: layoutPresets
      .filter((preset) => preset.hashes.has(sha256))
      .map(({ id, name }) => ({ id, name })),
    queuedJobs: jobs.filter((hashes) => hashes.includes(sha256)).length,
    unreadable: unreadable.filter((hashes) => hashes.has(sha256)).length,
  }));
}
