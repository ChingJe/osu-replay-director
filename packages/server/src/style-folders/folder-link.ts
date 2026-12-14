/**
 * What a link does to its folder: the effects the watching machine asks for (list, read, keep,
 * read afresh, write back), done against the real folder and the store of drafts. Nothing outside
 * the folder is read or written; the files of the versions come from the drafts, which hold them
 * as they were written.
 */

import type { FolderPack } from '../style-packs/folder.ts';
import { STYLE_PACK_JSON_NAME } from '@ord/core';
import { OrdError } from '../errors.ts';
import type { DraftStore } from '../style-packs/drafts.ts';
import { readPackFiles } from '../style-packs/pack-walk.ts';
import { listFolder, readFolder } from './link-folder.ts';
import type { FolderRead, LinkEnvironment, WriteResult } from './link-watch.ts';
import type { KeepResult, ReadOutcome } from './link-state.ts';
import { WriteProblem, snapshotPackFiles, writeVersionInto } from './write-version.ts';
import type { Seen } from './write-version.ts';

/** What a link keeps of a version, to write it back and to make a file of it. */
interface KeptVersion {
  sha256: string;
  /** The `style.json` as the person wrote it (the draft's has its id changed). */
  styleJson: Uint8Array;
}

/** Whether two snapshots of a folder hold the same files with the same bytes. */
function sameFiles(a: Seen, b: Seen): boolean {
  if (a.size !== b.size) return false;
  for (const [name, hash] of a) if (b.get(name) !== hash) return false;
  return true;
}

/** What a link does to its folder. */
export class FolderLink implements LinkEnvironment<FolderPack, Seen> {
  readonly #root: string;
  readonly #drafts: DraftStore;
  /** What is kept of each version listed, by draft id. */
  readonly #kept = new Map<string, KeptVersion>();

  constructor(root: string, drafts: DraftStore) {
    this.#root = root;
    this.#drafts = drafts;
  }

  /** A version that was kept before the link was made (its first). */
  adopt(id: string, sha256: string, pack: FolderPack): void {
    this.#kept.set(id, { sha256, styleJson: pack.files.get(STYLE_PACK_JSON_NAME)! });
  }

  list() {
    return listFolder(this.#root);
  }

  read(): Promise<FolderRead<FolderPack>> {
    return readFolder(this.#root);
  }

  async keep(pack: FolderPack): Promise<KeepResult> {
    try {
      const kept = await this.#drafts.keep(pack, this.#root);
      this.#kept.set(kept.id, {
        sha256: kept.sha256,
        styleJson: pack.files.get(STYLE_PACK_JSON_NAME)!,
      });
      return { ok: true };
    } catch (error) {
      // A pack the checks refuse (too large, say) is refused again for the same content; a failure
      // of the disk may pass.
      const permanent = error instanceof OrdError && error.code === 'BAD_REQUEST';
      return {
        ok: false,
        message: error instanceof OrdError ? error.message : 'The version could not be kept.',
        permanent,
      };
    }
  }

  /**
   * Reads the folder afresh for a put-back, and what its pack files hold byte for byte. A folder
   * that changes while that is done has not been read: it is tried again.
   */
  async reread(): Promise<{ outcome: ReadOutcome; proof: Seen | null }> {
    try {
      const before = await snapshotPackFiles(this.#root);
      const read = await readFolder(this.#root);
      const after = await snapshotPackFiles(this.#root);
      if (!sameFiles(before, after)) {
        return {
          outcome: { kind: 'unreadable', message: 'The folder changed while it was read.' },
          proof: null,
        };
      }
      return { outcome: read.outcome, proof: before };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      return {
        outcome: {
          kind: 'unreadable',
          message: `The folder could not be read (${typeof code === 'string' ? code : 'an unknown error'}).`,
        },
        proof: null,
      };
    }
  }

  /** The files of the version `id` as the person wrote them. */
  async filesOf(id: string): Promise<Map<string, Uint8Array>> {
    const kept = this.#kept.get(id);
    if (kept === undefined) throw new OrdError('NOT_FOUND', 'That version is no longer kept.');
    const files = await readPackFiles(this.#drafts.directory(kept.sha256));
    files.set(STYLE_PACK_JSON_NAME, kept.styleJson);
    return files;
  }

  async writeBack(id: string, proof: Seen, shouldStop: () => boolean): Promise<WriteResult> {
    try {
      const outcome = await writeVersionInto(this.#root, await this.filesOf(id), proof, {
        shouldStop,
      });
      return outcome.status === 'written' ? { ok: true } : { ok: false, reason: outcome.status };
    } catch (error) {
      const message =
        error instanceof WriteProblem
          ? error.message
          : error instanceof OrdError
            ? error.message
            : 'The folder could not be written.';
      return { ok: false, reason: 'failed', message };
    }
  }

  retain(ids: readonly string[]): void {
    const keep = new Set(ids);
    for (const id of this.#kept.keys()) if (!keep.has(id)) this.#kept.delete(id);
  }
}
