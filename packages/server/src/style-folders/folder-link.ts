/**
 * What a link does to its folder: the effects the watching machine asks for (list, read, keep,
 * read afresh, write back), done against the real folder and the store of drafts. Nothing outside
 * the folder is read or written; the files of the versions come from the drafts, which hold them
 * as they were written.
 *
 * A link is of one style (the folder holds `style.json`) or of a whole look (`layout.json` and a
 * folder for each style it uses). A version of a look is the drafts of its places and the bytes
 * of its `layout.json`; a place whose content did not change keeps its draft, so only what
 * changed is stored.
 */

import { STYLE_PACK_JSON_NAME } from '@ord/core';
import type { StylePackManifest } from '@ord/core';
import type { FolderStyle } from '@ord/core/style-folders';
import { OrdError } from '../errors.ts';
import type { DraftStore, KeptDraft } from '../style-packs/drafts.ts';
import { layoutText } from '../style-packs/folder.ts';
import type { FolderPack } from '../style-packs/folder.ts';
import { readPackFiles } from '../style-packs/pack-walk.ts';
import {
  draftIdsOf,
  isLookPayload,
  listFolder,
  lookVersionId,
  placeFolder,
  readFolder,
  readLook,
  sha256Hex,
} from './link-folder.ts';
import type { FolderPayload } from './link-folder.ts';
import type { FolderRead, LinkEnvironment, WriteResult } from './link-watch.ts';
import type { KeepResult, ReadOutcome, VersionContent } from './link-state.ts';
import {
  WriteProblem,
  snapshotLookFiles,
  snapshotPackFiles,
  writeLayoutInto,
  writeLookInto,
  writeVersionInto,
} from './write-version.ts';
import type { LookFiles, Seen } from './write-version.ts';

/** What a link keeps of the style of one place of a version, to write it back and to make files of it. */
export interface KeptPlace {
  /** The draft's id. */
  id: string;
  /** The SHA-256 of the draft's `.ordstyle`. */
  sha256: string;
  /** The `style.json` as the person wrote it (the draft's has its id changed). */
  styleJson: Uint8Array;
  /** The style as the person wrote it: what a file of it for an install is made from. */
  manifest: StylePackManifest;
  needs: FolderStyle['needs'];
}

/** What a link keeps of a version. */
interface KeptVersion {
  /** The place of each style (`''` for a folder of one style). */
  places: ReadonlyMap<string, KeptPlace>;
  /** The bytes of `layout.json`; null for a folder of one style. */
  layout: Buffer | null;
}

/** Whether two snapshots of a folder hold the same files with the same bytes. */
function sameFiles(a: Seen, b: Seen): boolean {
  if (a.size !== b.size) return false;
  for (const [name, hash] of a) if (b.get(name) !== hash) return false;
  return true;
}

/** What a link does to its folder. */
export class FolderLink implements LinkEnvironment<FolderPayload, Seen> {
  readonly #root: string;
  readonly #drafts: DraftStore;
  readonly #look: boolean;
  readonly #refuseWrite: ((folder: string) => Promise<void>) | undefined;
  /** What is kept of each version listed, by its id. */
  readonly #kept = new Map<string, KeptVersion>();
  /** What is kept of each place of the versions kept, by its draft id: a place that did not change is not kept again. */
  readonly #places = new Map<string, KeptPlace>();
  /** The versions made to be written and not listed yet: they are not let go of until the write ends. */
  readonly #unlisted = new Set<string>();

  /** `refuseWrite` rejects when nothing may be written into the folder; it is asked before each write. */
  constructor(
    root: string,
    drafts: DraftStore,
    kind: 'style' | 'look' = 'style',
    refuseWrite?: (folder: string) => Promise<void>,
  ) {
    this.#root = root;
    this.#refuseWrite = refuseWrite;
    this.#drafts = drafts;
    this.#look = kind === 'look';
  }

  /** A version of one style that was kept before the link was made (its first). */
  adopt(id: string, sha256: string, pack: FolderPack): void {
    const place = this.#placeOf(id, sha256, pack);
    this.#kept.set(id, { places: new Map([['', place]]), layout: null });
  }

  #placeOf(id: string, sha256: string, pack: FolderPack): KeptPlace {
    const known = this.#places.get(id);
    if (known !== undefined) return known;
    const place: KeptPlace = {
      id,
      sha256,
      styleJson: pack.files.get(STYLE_PACK_JSON_NAME)!,
      manifest: pack.pack.manifest,
      needs: pack.pack.needs,
    };
    this.#places.set(id, place);
    return place;
  }

  list() {
    return listFolder(this.#root);
  }

  read(): Promise<FolderRead<FolderPayload>> {
    return this.#look ? readLook(this.#root) : readFolder(this.#root);
  }

  /**
   * Keeps what was read as drafts, and what is needed to write it back: the id of the version
   * and what it holds. Throws what the store of drafts throws.
   */
  async keepNow(payload: FolderPayload): Promise<{ id: string; content: VersionContent }> {
    if (!isLookPayload(payload)) {
      const kept = await this.#drafts.keep(payload, this.#root);
      this.adopt(kept.id, kept.sha256, payload);
      return { id: kept.id, content: { styles: { '': kept.id }, layout: null } };
    }
    const places = new Map<string, KeptPlace>();
    const styles = draftIdsOf(this.#root, payload.packs);
    for (const [place, pack] of payload.packs) {
      const id = styles[place]!;
      let own = this.#places.get(id);
      if (own === undefined) {
        const kept: KeptDraft = await this.#drafts.keep(pack, placeFolder(this.#root, place));
        own = this.#placeOf(kept.id, kept.sha256, pack);
      }
      places.set(place, own);
    }
    const sha256 = sha256Hex(payload.layout);
    const id = lookVersionId(styles, sha256);
    this.#kept.set(id, { places, layout: payload.layout });
    return {
      id,
      content: { styles, layout: { sha256, text: layoutText(payload.layout) } },
    };
  }

  async keep(payload: FolderPayload): Promise<KeepResult> {
    try {
      await this.keepNow(payload);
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
    const snapshot = (): Promise<Map<string, string>> =>
      this.#look ? snapshotLookFiles(this.#root) : snapshotPackFiles(this.#root);
    try {
      const before = await snapshot();
      const read = await this.read();
      const after = await snapshot();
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

  #keptVersion(id: string): KeptVersion {
    const kept = this.#kept.get(id);
    if (kept === undefined) throw new OrdError('NOT_FOUND', 'That version is no longer kept.');
    return kept;
  }

  /** The files of the style `place` as the person wrote them. */
  async #filesOfPlace(place: KeptPlace): Promise<Map<string, Uint8Array>> {
    const files = await readPackFiles(this.#drafts.directory(place.sha256));
    files.set(STYLE_PACK_JSON_NAME, place.styleJson);
    return files;
  }

  /** The files of the version `id` of one style as the person wrote them. */
  async filesOf(id: string): Promise<Map<string, Uint8Array>> {
    const place = this.#keptVersion(id).places.get('');
    if (place === undefined) throw new OrdError('NOT_FOUND', 'That version is no longer kept.');
    return this.#filesOfPlace(place);
  }

  /** The files of the version `id` of a look as the person wrote them. */
  async lookFilesOf(id: string): Promise<LookFiles> {
    const kept = this.#keptVersion(id);
    if (kept.layout === null) throw new OrdError('NOT_FOUND', 'That version is no longer kept.');
    const places = new Map<string, Map<string, Uint8Array>>();
    for (const [place, own] of kept.places) places.set(place, await this.#filesOfPlace(own));
    return { places, layout: kept.layout };
  }

  /** What is kept of each place of the version `id`: the draft, and the style as the person wrote it. */
  placesOf(id: string): ReadonlyMap<string, KeptPlace> {
    return this.#keptVersion(id).places;
  }

  /**
   * Makes ready a version that has the places of the version `base` and `layout` for its
   * `layout.json`, which is written over the folder's (and nothing else is): its id, and what it
   * holds. It is not let go of until {@link forget} says its write is over. Whether a write
   * puts only `layout.json` in the folder is said by the call that writes, not by the version.
   */
  prepareLayout(base: string, layout: Buffer): { id: string; content: VersionContent } {
    const kept = this.#keptVersion(base);
    const styles: Record<string, string> = {};
    for (const [place, own] of kept.places) styles[place] = own.id;
    const sha256 = sha256Hex(layout);
    const id = lookVersionId(styles, sha256);
    if (!this.#kept.has(id)) {
      this.#kept.set(id, { places: kept.places, layout });
    }
    this.#unlisted.add(id);
    return { id, content: { styles, layout: { sha256, text: layoutText(layout) } } };
  }

  /**
   * The write of a version made by {@link prepareLayout} is over: from now on it is let go of
   * like any other version that is not listed.
   */
  forget(id: string): void {
    this.#unlisted.delete(id);
  }

  async writeBack(
    id: string,
    proof: Seen,
    shouldStop: () => boolean,
    layoutOnly: boolean,
  ): Promise<WriteResult> {
    try {
      await this.#refuseWrite?.(this.#root);
      const kept = this.#keptVersion(id);
      const outcome = !this.#look
        ? await writeVersionInto(this.#root, await this.filesOf(id), proof, { shouldStop })
        : layoutOnly
          ? await writeLayoutInto(this.#root, kept.layout!, proof, { shouldStop })
          : await writeLookInto(this.#root, await this.lookFilesOf(id), proof, { shouldStop });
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
    const keep = new Set([...ids, ...this.#unlisted]);
    for (const id of this.#kept.keys()) if (!keep.has(id)) this.#kept.delete(id);
    const places = new Set<string>();
    for (const kept of this.#kept.values()) {
      for (const place of kept.places.values()) places.add(place.id);
    }
    for (const id of this.#places.keys()) if (!places.has(id)) this.#places.delete(id);
  }
}
