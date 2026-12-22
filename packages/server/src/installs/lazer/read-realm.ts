/**
 * Reads osu!lazer's database into the lazer index (`lazer-index.ndjson`, see
 * `helper/protocol.ts`): copies `client.realm` into the cache (`snapshot.ts`) and has the helper
 * read the copy. A copy the helper cannot open was probably taken while lazer wrote the file,
 * so it is copied and read once more before the read is reported as busy.
 */
import path from 'node:path';
import { HelperError } from '../../helper/client.ts';
import type { HelperClient } from '../../helper/client.ts';
import type { HelperMethods, HelperProgressParams } from '../../helper/protocol.ts';
import { removeSnapshots, snapshotLazerRealm } from './snapshot.ts';
import type { SnapshotOptions } from './snapshot.ts';

/** The index's file name in the cache folder. */
export const LAZER_INDEX_FILE = 'lazer-index.ndjson';

export type LazerRealmRead =
  | {
      status: 'ok';
      /** `<cacheDir>/<indexFile>`. */
      indexPath: string;
      result: HelperMethods['lazer.readIndex']['result'];
    }
  /** lazer's folder has no `client.realm`. */
  | { status: 'notFound' }
  /**
   * The file kept changing while it was copied, or no copy could be read (lazer was probably
   * writing it).
   */
  | { status: 'busy' }
  /**
   * The database cannot be read by this version: a newer Realm file format, a class or
   * property the index needs is missing or retyped, or the file is not a Realm database.
   * `detail` names what (for the log).
   */
  | { status: 'unsupported'; reason: 'formatNewer' | 'schema' | 'notRealm'; detail: string[] }
  /**
   * The helper is missing, would not start, crashed too often, or was closed during the read
   * (`HelperClient.unavailableReason`).
   */
  | { status: 'helperUnavailable' }
  /**
   * The helper failed in another way: it timed out, answered an unexpected error, or died on
   * two copies of the same unchanged file (it cannot read this file; not "busy"). `message` is
   * for the log.
   */
  | { status: 'failed'; message: string };

export interface ReadLazerRealmOptions {
  client: HelperClient;
  /** lazer's data folder. Only read. */
  lazerDir: string;
  /**
   * The folder for the copy and the index; must be the helper client's `cacheDir` or inside it,
   * since the helper writes nowhere else.
   */
  cacheDir: string;
  /** The index's file name in it (default: {@link LAZER_INDEX_FILE}). */
  indexFile?: string;
  signal?: AbortSignal;
  onProgress?: (progress: HelperProgressParams) => void;
  /** Receives notes for the log (retries, files that could not be removed). */
  log?: (message: string) => void;
  /** Passed to `snapshotLazerRealm` (tests shorten the retry delay). */
  snapshot?: Pick<SnapshotOptions, 'attempts' | 'retryDelayMs' | 'copy'>;
}

function missingOf(data: unknown): string[] {
  if (typeof data !== 'object' || data === null || !('missing' in data)) return [];
  const { missing } = data;
  return Array.isArray(missing) ? missing.filter((item) => typeof item === 'string') : [];
}

/**
 * Copies and reads lazer's database. Cancelling (`signal`) rejects with the signal's reason or
 * a CANCELLED `HelperError`.
 *
 * One reader per cache folder: reads on the same `cacheDir` must not run at the same time (each
 * removes the copies it finds there and writes the same index). The caller serialises them.
 */
export async function readLazerRealm(options: ReadLazerRealmOptions): Promise<LazerRealmRead> {
  const indexPath = path.join(options.cacheDir, options.indexFile ?? LAZER_INDEX_FILE);
  const log = (message: string): void => {
    try {
      options.log?.(message);
    } catch {}
  };
  const signal = options.signal ? { signal: options.signal } : {};
  const snapshotOptions: SnapshotOptions = {
    log,
    lazerDir: options.lazerDir,
    cacheDir: options.cacheDir,
    ...options.snapshot,
    ...signal,
  };
  const requestOptions = {
    ...signal,
    inputMayCrash: true,
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
  };

  // The fingerprints of the copies the helper died on (EXITED or INTERNAL).
  const crashedOn: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const snapshot = await snapshotLazerRealm(snapshotOptions);
    switch (snapshot.status) {
      case 'ok':
        break;
      case 'formatNewer':
        return {
          status: 'unsupported',
          reason: 'formatNewer',
          detail: [`Realm file format ${snapshot.fileFormat}`],
        };
      case 'notRealm':
        return { status: 'unsupported', reason: 'notRealm', detail: [] };
      default:
        return { status: snapshot.status };
    }
    try {
      const result = await options.client.readLazerIndex(
        { realmPath: snapshot.path, outPath: indexPath },
        requestOptions,
      );
      return { status: 'ok', indexPath, result };
    } catch (error) {
      if (!(error instanceof HelperError)) throw error;
      switch (error.code) {
        // The copy could not be read: most likely torn by a write of lazer's during the copy.
        // A corrupt file can also make Realm's native code abort the helper (EXITED) or fail in
        // an unexpected way (INTERNAL). Copy once more.
        case 'REALM_OPEN_FAILED':
        case 'EXITED':
        case 'INTERNAL':
          // close() ends the helper too: that is not the copy's fault, and no retry is wanted.
          if (options.client.unavailableReason === 'closed') return { status: 'helperUnavailable' };
          if (error.code !== 'REALM_OPEN_FAILED') crashedOn.push(snapshot.fingerprint);
          log(`Reading the copy of lazer's database failed (${error.code}): ${error.message}`);
          continue;
        case 'REALM_FORMAT_NEWER':
          return { status: 'unsupported', reason: 'formatNewer', detail: [error.message] };
        case 'REALM_SCHEMA_UNSUPPORTED':
          return { status: 'unsupported', reason: 'schema', detail: missingOf(error.data) };
        case 'UNAVAILABLE':
          return { status: 'helperUnavailable' };
        case 'CANCELLED':
          throw error;
        default:
          return { status: 'failed', message: error.message };
      }
    } finally {
      // Never throws: a copy the helper still holds open is removed next time.
      await removeSnapshots(options.cacheDir, log);
    }
  }
  // Two copies of the same unchanged file both killed the helper: lazer is not writing, the
  // helper cannot read this file. Reported as a failure, so it is not taken for "busy".
  if (crashedOn.length === 2 && crashedOn[0] === crashedOn[1]) {
    return {
      status: 'failed',
      message: 'The helper failed on two copies of the same, unchanged database',
    };
  }
  return { status: 'busy' };
}
