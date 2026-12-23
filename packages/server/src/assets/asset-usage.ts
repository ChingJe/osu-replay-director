/**
 * Who uses a file of the asset folder: the projects and layout presets whose files name its hash
 * and the unfinished jobs of the export queue that list it. The page asks before it moves a file
 * to the trash (to tell the user what would lose it) and when it offers the files of the library
 * to a project.
 */

import { isLinkKey } from '@ord/core';
import type { AssetUsage, KeptCopies } from '@ord/core';
import type { NamedKeys } from '../fs/hash-scan.ts';

export interface KeptJob {
  /** The hashes it names. */
  readonly hashes: readonly string[];
  /** The name of the copy of the queue's file it is in; null for the file itself. */
  readonly copy: string | null;
}

/** Where the uses are read from. */
export interface AssetUsageSources {
  /** The projects (the most recently changed first) with the hashes their files hold. */
  projects(): Promise<{ id: string; name: string; title: string; hashes: ReadonlySet<string> }[]>;
  /** The layout presets (by name) with the hashes their files hold. */
  layoutPresets(): Promise<{ id: string; name: string; hashes: ReadonlySet<string> }[]>;
  /** The hashes in files that cannot be named: damaged projects and layout presets, the settings. */
  unreadable(): Promise<readonly ReadonlySet<string>[]>;
  /** Why any copy may be in use beyond what the others say (a sentence for the user); null when none can. */
  unsure?(): Promise<string | null>;
  /** The hashes each unfinished job of the export queue lists. */
  queuedJobs(): readonly (readonly string[])[];
  /** The exports that this version cannot read. */
  keptJobs?(): Promise<readonly KeptJob[]>;
  /** What the copies kept of project files and of the settings name. */
  copies?(): Promise<Record<'projects' | 'settings', readonly NamedKeys[]>>;
  /**
   * Where in the project or layout preset `id` each of the files `hashes` is used (reads its
   * file once for all of them).
   */
  places(
    kind: 'project' | 'layoutPreset',
    id: string,
    hashes: readonly string[],
  ): Promise<Map<string, string[]>>;
  /**
   * The other hashes whose use is a use of `key` too: the library's own copy of a linked file,
   * which goes with the link. Absent: none.
   */
  alsoNamed?(key: string): Promise<readonly string[]>;
}

/**
 * The uses of the files `requested` (one entry for each, in that order), or, with null, of every
 * file something names (in the order they are first named).
 */
export async function assetUsage(
  sources: AssetUsageSources,
  requested: readonly string[] | null,
  withPlaces = false,
): Promise<AssetUsage[]> {
  const [projects, layoutPresets, unreadable, kept, copies, unsure] = await Promise.all([
    sources.projects(),
    sources.layoutPresets(),
    sources.unreadable(),
    sources.keptJobs?.() ?? [],
    sources.copies?.() ?? { projects: [], settings: [] },
    sources.unsure?.() ?? null,
  ]);
  const jobs = sources.queuedJobs();
  const files = requested ?? [
    ...new Set([
      ...projects.flatMap((project) => [...project.hashes]),
      ...layoutPresets.flatMap((preset) => [...preset.hashes]),
      ...jobs.flat(),
      ...kept.flatMap((job) => job.hashes),
      ...[...copies.projects, ...copies.settings].flatMap((copy) => [...copy.keys]),
    ]),
  ];
  // The hashes a file is named by: its own, and the library's copy of a link.
  const aliases = new Map<string, readonly string[]>();
  for (const sha256 of files) {
    aliases.set(sha256, [sha256, ...((await sources.alsoNamed?.(sha256)) ?? [])]);
  }
  const everyHash = [...new Set([...aliases.values()].flat())];
  // Each project or layout preset is read once per call, whatever the number of files asked for.
  const read = new Map<string, Promise<Map<string, string[]>>>();
  const placesOf = async <T extends { id: string }>(
    kind: 'project' | 'layoutPreset',
    users: T[],
    sha256: string,
  ): Promise<(T & { places?: string[] })[]> => {
    if (!withPlaces) return users;
    return Promise.all(
      users.map(async (user) => {
        const id = `${kind}:${user.id}`;
        if (!read.has(id)) read.set(id, sources.places(kind, user.id, everyHash));
        const found = await read.get(id)!;
        const places = aliases.get(sha256)!.flatMap((hash) => found.get(hash) ?? []);
        return { ...user, places: [...new Set(places)] };
      }),
    );
  };
  const names = (sha256: string, hashes: ReadonlySet<string>): boolean =>
    aliases.get(sha256)!.some((hash) => hashes.has(hash));
  const keptUses = (sha256: string): Pick<AssetUsage, 'keptJobs' | 'keptIn'> => {
    const jobsNaming = kept.filter((job) => names(sha256, new Set(job.hashes)));
    const ofJobs = jobsNaming.flatMap((job) => job.copy ?? []);
    const naming = (among: readonly NamedKeys[]): string[] =>
      among.filter((copy) => names(sha256, copy.keys)).map((copy) => copy.name);
    const [ofProjects, ofSettings] = [naming(copies.projects), naming(copies.settings)];
    const keptIn: KeptCopies = {
      ...(ofJobs.length === 0 || ofJobs.length < jobsNaming.length
        ? {}
        : { exports: [...new Set(ofJobs)] }),
      ...(ofProjects.length === 0 ? {} : { projects: ofProjects }),
      ...(ofSettings.length === 0 ? {} : { settings: ofSettings }),
    };
    return {
      ...(jobsNaming.length === 0 ? {} : { keptJobs: jobsNaming.length }),
      ...(Object.keys(keptIn).length === 0 ? {} : { keptIn }),
    };
  };
  return Promise.all(
    files.map(async (sha256) => ({
      sha256,
      projects: await placesOf(
        'project',
        projects
          .filter((project) => names(sha256, project.hashes))
          .map(({ id, name, title }) => ({ id, name, title })),
        sha256,
      ),
      layoutPresets: await placesOf(
        'layoutPreset',
        layoutPresets
          .filter((preset) => names(sha256, preset.hashes))
          .map(({ id, name }) => ({ id, name })),
        sha256,
      ),
      queuedJobs: jobs.filter((hashes) => names(sha256, new Set(hashes))).length,
      ...keptUses(sha256),
      unreadable: unreadable.filter((hashes) => names(sha256, hashes)).length,
      ...(unsure === null || isLinkKey(sha256) ? {} : { note: unsure }),
    })),
  );
}
