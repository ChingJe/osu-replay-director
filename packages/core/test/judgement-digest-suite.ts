/**
 * Safety net for refactoring the rules: every replay of one client in the local replay sets
 * (lazer's judged between their frames too, as lazer does) must make the engine produce exactly
 * the events it did when the digests were stored (see `test-support/judgement-digest.ts`). Unlike
 * the verification tests, which check the rules against what the replays record, this one checks
 * that a change meant to keep the behaviour really does, replay by replay. The replays, beatmaps
 * and digests are local data. Each client has its own test file so that Vitest plays them in
 * parallel.
 *
 * When the behaviour is changed on purpose, store the digests again:
 *
 *   ORD_UPDATE_JUDGEMENT_DIGESTS=1 npx vitest run packages/core/test/judgement-digest-
 */
import { existsSync, mkdirSync, readFileSync, rmdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import {
  JUDGEMENT_DIGEST_FORMAT,
  compareDigests,
  digestReplaySet,
} from '../../../test-support/judgement-digest.ts';
import type { JudgementDigestFile } from '../../../test-support/judgement-digest.ts';
import {
  LOCAL_DIR,
  LOCAL_FILES,
  describeWithLocalData,
  localPath,
} from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';

const UPDATE = process.env.ORD_UPDATE_JUDGEMENT_DIGESTS === '1';
/** Where the digests are stored (and written when updating). */
const DIGEST_FILE = path.join(LOCAL_DIR, 'digests', 'judgement-events.json');
/** Taken while the file is read and written back, as both clients' files update it. */
const LOCK_DIR = `${DIGEST_FILE}.lock`;
/** Playing a few hundred replays takes a while. */
const TIMEOUT = 900_000;

const SETS = [
  ['r1', LOCAL_FILES.replaySetR1],
  ['validation', LOCAL_FILES.replaySetValidation],
] as const;

function readStored(): JudgementDigestFile {
  if (!existsSync(DIGEST_FILE)) return { format: JUDGEMENT_DIGEST_FORMAT, sets: {} };
  return JSON.parse(readFileSync(DIGEST_FILE, 'utf8')) as JudgementDigestFile;
}

/** Runs `update` while holding the digest file's lock (a directory: creating one is atomic). */
function withLock(update: () => void): void {
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      mkdirSync(LOCK_DIR);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (Date.now() > deadline) {
        throw new Error(
          `The digest file is still locked after 60 s: ${LOCK_DIR} exists. If no digest update ` +
            'is running (an earlier one may have been killed), delete that folder and run again.',
        );
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try {
    update();
  } finally {
    rmdirSync(LOCK_DIR);
  }
}

/** The digest test of every replay set for the replays of `client`. */
export function describeJudgementDigests(client: 'stable' | 'lazer'): void {
  describeWithLocalData(
    `the engine's events on real ${client} replays, against stored digests (local data)`,
    [
      LOCAL_FILES.osuPaths,
      LOCAL_FILES.replaySetR1,
      LOCAL_FILES.replaySetValidation,
      // Updating writes the file, so it need not exist yet.
      ...(UPDATE ? [] : [LOCAL_FILES.judgementDigests]),
    ],
    () => {
      const beatmaps = () => stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));

      it.each(SETS)(
        `reproduces the events of every ${client} replay of the %s set`,
        (name, folder) => {
          const current = digestReplaySet(localPath(folder), beatmaps(), client);
          expect(Object.keys(current).length).toBeGreaterThan(50);
          if (UPDATE) {
            mkdirSync(path.dirname(DIGEST_FILE), { recursive: true });
            withLock(() => {
              const stored = readStored();
              const sets = { ...stored.sets, [name]: { ...stored.sets[name], [client]: current } };
              writeFileSync(
                DIGEST_FILE,
                `${JSON.stringify({ format: JUDGEMENT_DIGEST_FORMAT, sets }, null, 1)}\n`,
              );
            });
            return;
          }
          const stored = readStored();
          expect(stored.format, 'stored with another digest format').toBe(JUDGEMENT_DIGEST_FORMAT);
          const differences = compareDigests(stored.sets[name]?.[client] ?? {}, current);
          expect(differences).toEqual({
            added: [],
            removed: [],
            judgementsChanged: [],
            otherEventsChanged: [],
          });
        },
        TIMEOUT,
      );
    },
  );
}
