/**
 * A small fake osu!lazer data folder for tests: `files/` holding each file
 * under its SHA-256 as lazer does, a `client.realm` that only has a Realm
 * file header (enough to be copied, not to be opened), and the index the
 * helper would write for it (`lazer-index.ndjson`), which tests hand to the
 * fake helper (`fake-helper.mjs`, behaviour `indexFile`). Everything is made
 * at test time.
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface FakeLazerBeatmap {
  /** The `.osu` file's name in the set; its content must be in the set's files. */
  osuFile: string;
  difficultyName?: string;
  /** Default: 'osu'. */
  ruleset?: string;
  title?: string;
  artist?: string;
  creator?: string;
  audioFile?: string;
}

export interface FakeLazerSet {
  /** A lower-case GUID. */
  id: string;
  files: Record<string, string | Uint8Array>;
  beatmaps: FakeLazerBeatmap[];
  deletePending?: boolean;
}

export interface FakeLazerSkin {
  id: string;
  name: string;
  creator?: string;
  files: Record<string, string | Uint8Array>;
}

export interface FakeLazerScore {
  id: string;
  /** The replay file's content. */
  replay: Uint8Array;
  beatmapMd5?: string | null;
  ruleset?: string;
  fileName?: string;
}

export interface FakeLazerContent {
  sets?: FakeLazerSet[];
  skins?: FakeLazerSkin[];
  scores?: FakeLazerScore[];
}

function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

function md5(data: string | Uint8Array): string {
  return createHash('md5').update(data).digest('hex');
}

/** A Realm file header of file format 24 followed by zeros: copied like lazer's database. */
export function fakeRealmBytes(size = 4096): Buffer {
  const bytes = Buffer.alloc(size);
  bytes.writeBigUInt64LE(4096n, 0);
  bytes.write('T-DB', 16, 'latin1');
  bytes[20] = 24;
  bytes[21] = 24;
  return bytes;
}

/** The text of the index the helper would write for `content`. */
export function fakeLazerIndex(content: FakeLazerContent): string {
  const lines: unknown[] = [
    {
      type: 'header',
      format: 1,
      helperVersion: 'fake',
      schema: { classes: {}, unknownProperties: [] },
    },
  ];
  for (const set of content.sets ?? []) {
    const files = Object.entries(set.files).map(([name, data]) => [name, sha256(data)]);
    lines.push({
      type: 'set',
      id: set.id,
      onlineId: -1,
      dateAdded: Date.UTC(2026, 0, 1),
      deletePending: set.deletePending ?? false,
      protected: false,
      files,
      beatmaps: set.beatmaps.map((beatmap, index) => {
        const data = set.files[beatmap.osuFile];
        if (data === undefined) throw new Error(`No file ${beatmap.osuFile} in the set`);
        return {
          id: `${set.id.slice(0, -2)}${String(index).padStart(2, '0')}`,
          ruleset: beatmap.ruleset ?? 'osu',
          difficultyName: beatmap.difficultyName ?? 'Normal',
          md5: md5(data),
          sha256: sha256(data),
          osuFile: beatmap.osuFile,
          title: beatmap.title ?? 'Lazer Song',
          titleUnicode: '',
          artist: beatmap.artist ?? 'Lazer Artist',
          artistUnicode: '',
          creator: beatmap.creator ?? 'Lazer Mapper',
          audioFile: beatmap.audioFile ?? '',
          backgroundFile: '',
          previewTime: -1,
          cs: 4,
          ar: 8,
          od: 6,
          hp: 4,
          lengthMs: 6500,
          bpm: 120,
          objectCount: 5,
          starRating: -1,
          hidden: false,
        };
      }),
    });
  }
  for (const skin of content.skins ?? []) {
    lines.push({
      type: 'skin',
      id: skin.id,
      name: skin.name,
      creator: skin.creator ?? '',
      protected: false,
      instantiation: 'osu.Game.Skinning.LegacySkin, osu.Game',
      deletePending: false,
      files: Object.entries(skin.files).map(([name, data]) => [name, sha256(data)]),
    });
  }
  for (const score of content.scores ?? []) {
    lines.push({
      type: 'score',
      id: score.id,
      beatmapMd5: score.beatmapMd5 ?? null,
      beatmapHash: null,
      ruleset: score.ruleset ?? 'osu',
      isLegacy: false,
      deletePending: false,
      date: Date.UTC(2026, 0, 1),
      files: [[score.fileName ?? 'replay.osr', sha256(score.replay)]],
    });
  }
  return `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`;
}

/** The SHA-256 of a file, as lazer names it. */
export function lazerHash(data: string | Uint8Array): string {
  return sha256(data);
}

/**
 * Writes the fake data folder into `root` (`client.realm` and `files/`) and
 * returns the index the helper would write for it.
 */
export async function makeFakeLazerInstall(
  root: string,
  content: FakeLazerContent,
): Promise<{ indexText: string }> {
  await mkdir(path.join(root, 'files'), { recursive: true });
  await writeFile(path.join(root, 'client.realm'), fakeRealmBytes());
  const all: (string | Uint8Array)[] = [
    ...(content.sets ?? []).flatMap((set) => Object.values(set.files)),
    ...(content.skins ?? []).flatMap((skin) => Object.values(skin.files)),
    ...(content.scores ?? []).map((score) => score.replay),
  ];
  for (const data of all) {
    const hash = sha256(data);
    const dir = path.join(root, 'files', hash.slice(0, 1), hash.slice(0, 2));
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, hash), data);
  }
  return { indexText: fakeLazerIndex(content) };
}
