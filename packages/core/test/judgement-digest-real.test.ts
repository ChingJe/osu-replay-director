/**
 * Safety net for refactoring the rules: every stable and lazer replay of the local replay sets
 * (lazer's judged between their frames too, as lazer does) must make the engine produce exactly
 * the events it did when the digests were stored (see `test-support/judgement-digest.ts`). Unlike
 * the verification test next to it, which checks the rules against what the replays record, this
 * one checks that a change meant to keep the behaviour really does, replay by replay. The replays,
 * beatmaps and digests are local data.
 *
 * When the behaviour is changed on purpose, store the digests again:
 *
 *   ORD_UPDATE_JUDGEMENT_DIGESTS=1 npx vitest run packages/core/test/judgement-digest-real.test.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
/** Playing a few hundred replays takes a while. */
const TIMEOUT = 900_000;

const SETS = [
  ['r1', LOCAL_FILES.replaySetR1],
  ['validation', LOCAL_FILES.replaySetValidation],
] as const;

/** Every set with every client: each client's replays are played by its own rules. */
const CASES = SETS.flatMap(([name, folder]) =>
  (['stable', 'lazer'] as const).map((client) => [client, name, folder] as const),
);

function readStored(): JudgementDigestFile {
  if (!existsSync(DIGEST_FILE)) return { format: JUDGEMENT_DIGEST_FORMAT, sets: {} };
  return JSON.parse(readFileSync(DIGEST_FILE, 'utf8')) as JudgementDigestFile;
}

describeWithLocalData(
  "the engine's events on real replays, against stored digests (local data)",
  [
    LOCAL_FILES.osuPaths,
    LOCAL_FILES.replaySetR1,
    LOCAL_FILES.replaySetValidation,
    // Updating writes the file, so it need not exist yet.
    ...(UPDATE ? [] : [LOCAL_FILES.judgementDigests]),
  ],
  () => {
    const beatmaps = () => stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));

    it.each(CASES)(
      'reproduces the events of every %s replay of the %s set',
      (client, name, folder) => {
        const current = digestReplaySet(localPath(folder), beatmaps(), client);
        expect(Object.keys(current).length).toBeGreaterThan(50);
        const stored = readStored();
        if (UPDATE) {
          const sets = { ...stored.sets, [name]: { ...stored.sets[name], [client]: current } };
          mkdirSync(path.dirname(DIGEST_FILE), { recursive: true });
          writeFileSync(
            DIGEST_FILE,
            `${JSON.stringify({ format: JUDGEMENT_DIGEST_FORMAT, sets }, null, 1)}\n`,
          );
          return;
        }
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
