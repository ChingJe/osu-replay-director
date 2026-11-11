/**
 * Where a linked file that is not where it was linked may be now, as places to look (not
 * decisions: each is compared with the registered file before the user is offered it):
 *
 * - the same path on another drive letter (Windows: `D:` to `Z:`), as when an external drive gets
 *   another letter; or the same path below another mount point (`/Volumes/*`, `/media/*`,
 *   `/media/<user>/*`, `/mnt/*`), as when a disk is mounted under another name;
 * - a file of the same name in a folder the user already relinked a file to in this session (the
 *   files of a recording folder that moved together).
 */

import path from 'node:path';

/** What the search needs of the computer (fakes in tests). */
export interface CandidateHost {
  platform: NodeJS.Platform;
  /** Whether a file is there. */
  exists(file: string): Promise<boolean>;
  /** The folders directly inside `folder`; empty when there is none. */
  folders(folder: string): Promise<string[]>;
}

/** The mount points of other disks, and which of them the original is on: the path below the one it is on. */
const MOUNT_FAMILIES: readonly { parent: string; depth: number }[] = [
  { parent: '/Volumes', depth: 1 },
  { parent: '/media', depth: 1 },
  { parent: '/media', depth: 2 },
  { parent: '/run/media', depth: 2 },
  { parent: '/mnt', depth: 1 },
];

/** The path of `file` below its mount point in the family; null when it is not on one of that family. */
function belowMount(file: string, family: { parent: string; depth: number }): string | null {
  if (!file.startsWith(`${family.parent}/`)) return null;
  const parts = file.slice(family.parent.length + 1).split('/');
  return parts.length > family.depth ? parts.slice(family.depth).join('/') : null;
}

/** The mount points of a family that exist: the folders `depth` levels below `parent`. */
async function mountsOf(
  host: CandidateHost,
  family: { parent: string; depth: number },
): Promise<string[]> {
  let level = [family.parent];
  for (let step = 0; step < family.depth; step++) {
    const next: string[] = [];
    for (const folder of level) {
      for (const name of await host.folders(folder)) next.push(`${folder}/${name}`);
    }
    level = next;
  }
  return level;
}

/**
 * The places `original` (the registered path) may be at now, existing files only, the first that
 * is likeliest first, without the original itself.
 */
export async function candidatePaths(
  original: string,
  relinkedFolders: readonly string[],
  host: CandidateHost,
): Promise<string[]> {
  const found: string[] = [];
  const consider = async (file: string) => {
    if (file !== original && !found.includes(file) && (await host.exists(file))) found.push(file);
  };
  const drive = /^([A-Za-z]):([\\/].*)$/.exec(original);
  if (drive !== null) {
    for (let code = 65; code <= 90; code++) {
      const letter = String.fromCharCode(code);
      if (letter === drive[1]!.toUpperCase()) continue;
      await consider(`${letter}:${drive[2]}`);
    }
  } else if (host.platform !== 'win32') {
    for (const family of MOUNT_FAMILIES) {
      const rest = belowMount(original, family);
      if (rest === null) continue;
      for (const mount of await mountsOf(host, family)) await consider(`${mount}/${rest}`);
    }
  }
  const name = original.split(/[\\/]/).pop() ?? '';
  for (const folder of relinkedFolders) {
    // A folder of a Windows drive is joined the Windows way, whatever computer this runs on.
    const join = /^[A-Za-z]:[\\/]/.test(folder) ? path.win32.join : path.posix.join;
    if (name !== '') await consider(join(folder, name));
  }
  return found;
}
