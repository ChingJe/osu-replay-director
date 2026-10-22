// A larger fake library for the end-to-end tests of the library screen: beatmap sets with
// several difficulties of varied settings and lengths, a generated gradient background each,
// and replays of some of them by made-up players. Everything is made at test time; nothing
// here is a third-party asset or names a real player.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { makeZip } from '../test-support/archives.ts';
import { osrFile } from '../test-support/osr.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { wavFile } from '../test-support/wav.ts';

const WORDS = [
  'Amber',
  'Blue',
  'Cinder',
  'Dawn',
  'Echo',
  'Fable',
  'Glass',
  'Harbor',
  'Iris',
  'Jade',
  'Kite',
  'Lumen',
  'Marble',
  'Nova',
  'Orbit',
  'Prism',
  'Quartz',
  'River',
  'Signal',
  'Tide',
];
const ARTISTS = [
  'Test Ensemble',
  'Synthetic Duo',
  'Example Band',
  'Placeholder Trio',
  'Sample Choir',
];
const VERSIONS = ['Easy', 'Normal', 'Hard', 'Insane', 'Expert', 'Extra'];
/** Made-up player names. */
export const FAKE_PLAYERS = ['player one', 'player two', 'player three'];

export interface FakeSet {
  readonly archive: string;
  readonly title: string;
  readonly versions: readonly string[];
}

export interface FakeLibrary {
  readonly sets: readonly FakeSet[];
  readonly replays: readonly string[];
}

/** A 24-bit BMP of `width` × `height` with a diagonal gradient between two colours. */
export function gradientBmp(width: number, height: number, from: number[], to: number[]): Buffer {
  const row = Math.ceil((width * 3) / 4) * 4;
  const size = 54 + row * height;
  const out = Buffer.alloc(size);
  out.write('BM', 0, 'ascii');
  out.writeUInt32LE(size, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(row * height, 34);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = (x / width + y / height) / 2;
      const offset = 54 + y * row + x * 3;
      // BMP stores blue, green, red.
      for (let channel = 0; channel < 3; channel++) {
        out[offset + 2 - channel] = Math.round(
          from[channel]! + (to[channel]! - from[channel]!) * t,
        );
      }
    }
  }
  return out;
}

function hsl(h: number, s: number, l: number): number[] {
  const k = (n: number): number => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) =>
    Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))),
  );
}

/** A difficulty: `objects` circles over `seconds`, at `bpm`. */
function difficultyFile(options: {
  title: string;
  artist: string;
  version: string;
  ar: number;
  cs: number;
  od: number;
  hp: number;
  seconds: number;
  bpm: number;
}): { text: string; objects: number } {
  const beat = 60_000 / options.bpm;
  const objects: string[] = [];
  for (let time = 1000; time < options.seconds * 1000; time += beat * 2) {
    const x = 64 + ((objects.length * 97) % 384);
    const y = 64 + ((objects.length * 53) % 256);
    objects.push(`${x},${y},${Math.round(time)},1,0,0:0:0:0:`);
  }
  const text = osuFile({
    general: { AudioFilename: 'audio.wav', AudioLeadIn: 0, Mode: 0, PreviewTime: 1000 },
    metadata: {
      Title: options.title,
      Artist: options.artist,
      Creator: 'Test Mapper',
      Version: options.version,
    },
    difficulty: {
      HPDrainRate: options.hp,
      CircleSize: options.cs,
      OverallDifficulty: options.od,
      ApproachRate: options.ar,
    },
    events: ['0,0,"bg.bmp",0,0'],
    timingPoints: [`0,${beat},4,1,0,70,1,0`],
    hitObjects: objects,
  });
  return { text, objects: objects.length };
}

/**
 * Writes `count` beatmap set archives (and replays of every third set's last difficulty)
 * into `folder`, and returns their paths.
 */
export async function makeFakeLibrary(folder: string, count: number): Promise<FakeLibrary> {
  await mkdir(folder, { recursive: true });
  const audio = wavFile(3000, { sampleRate: 8000 });
  const sets: FakeSet[] = [];
  const replays: string[] = [];
  for (let i = 0; i < count; i++) {
    const title = `${WORDS[i % WORDS.length]} ${WORDS[(i * 7 + 3) % WORDS.length]} ${i}`;
    const artist = ARTISTS[i % ARTISTS.length]!;
    const versions = VERSIONS.slice(0, 1 + (i % VERSIONS.length));
    const files = versions.map((version, k) => ({
      version,
      ...difficultyFile({
        title,
        artist,
        version,
        ar: Math.min(10, 4 + k * 1.2 + (i % 3) * 0.3),
        cs: 3 + (k % 3) * 0.5,
        od: Math.min(10, 4 + k),
        hp: Math.min(10, 3 + k),
        seconds: 20 + ((i * 13 + k * 31) % 200),
        bpm: 120 + ((i * 17) % 120),
      }),
    }));
    const background = gradientBmp(
      320,
      180,
      hsl((i * 37) % 360, 0.55, 0.35),
      hsl((i * 37 + 80) % 360, 0.6, 0.15),
    );
    const archive = path.join(folder, `${artist} - ${title}.osz`);
    await writeFile(
      archive,
      makeZip([
        ...files.map((file) => ({ name: `${title} [${file.version}].osu`, data: file.text })),
        { name: 'audio.wav', data: audio, deflate: true },
        { name: 'bg.bmp', data: background, deflate: true },
      ]),
    );
    sets.push({ archive, title, versions });
    if (i % 3 === 0) {
      const last = files.at(-1)!;
      const md5 = createHash('md5').update(last.text).digest('hex');
      for (let r = 0; r < 2; r++) {
        const replay = path.join(folder, `replay ${i}-${r}.osr`);
        await writeFile(
          replay,
          osrFile({
            beatmapMd5: md5,
            playerName: FAKE_PLAYERS[(i + r) % FAKE_PLAYERS.length]!,
            // The whole map is played: a replay judges every object.
            counts: { n300: last.objects - 2 - r, n100: 2, n50: 0, miss: r },
            maxCombo: last.objects - 3 * r,
            score: 100_000 + i * 1000 + r,
            modsBits: r === 1 ? 8 : 0,
            timestamp: Date.UTC(2026, 0, 1 + i, r),
          }),
        );
        replays.push(replay);
      }
    }
  }
  return { sets, replays };
}
