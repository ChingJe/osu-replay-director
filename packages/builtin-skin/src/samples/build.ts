// The files of the practice data in memory, by their path under `samples/`.
import { createHash } from 'node:crypto';
import { encodeWav } from '../audio.ts';
import type { SkinFile } from '../build.ts';
import { AUDIO_FILE, BACKGROUND_FILE, osuText, sampleBeatmap } from './beatmaps.ts';
import type { SampleBeatmap } from './beatmaps.ts';
import { SONG_RATE, SONGS, renderSong } from './music.ts';
import { samplePictures } from './pictures.ts';
import type { Picture } from './pictures.ts';
import { osrBytes } from './replays.ts';
import type { ReplayPlan } from './replays.ts';

const SAMPLE_PLAYER_ID = 4_200_000_001;
const PLAYED_AT = Date.UTC(2026, 0, 1, 20, 30);

const SAMPLE_MAPS = {
  waltz: sampleBeatmap(
    SONGS.waltz,
    {
      version: 'Normal',
      hp: 4,
      cs: 3.5,
      od: 5,
      ar: 6,
      sliderMultiplier: 1.2,
      spacing: 110,
      seed: 7,
    },
    { beatmap: 4_200_000_001, set: 4_200_000_001 },
  ),
  march: sampleBeatmap(
    SONGS.march,
    { version: 'Hard', hp: 5, cs: 4, od: 7, ar: 8, sliderMultiplier: 1.5, spacing: 150, seed: 11 },
    { beatmap: 4_200_000_002, set: 4_200_000_002 },
  ),
} as const;

function circles(map: SampleBeatmap, nth: readonly number[]): number[] {
  const indexes = map.objects.flatMap((object, index) => (object.slider === null ? [index] : []));
  return nth.map((n) => indexes[n]!);
}

const SAMPLE_REPLAYS: readonly ReplayPlan[] = [
  {
    map: SAMPLE_MAPS.waltz,
    player: 'Player',
    mods: 0,
    late: circles(SAMPLE_MAPS.waltz, [6, 24]),
    missed: circles(SAMPLE_MAPS.waltz, [20, 29]),
    playedAt: PLAYED_AT,
    onlineScoreId: 9_000_000_000_001,
  },
  {
    map: SAMPLE_MAPS.march,
    player: 'Player',
    mods: 0,
    late: circles(SAMPLE_MAPS.march, [11, 38]),
    missed: [],
    playedAt: PLAYED_AT + 86_400_000,
    onlineScoreId: 9_000_000_000_002,
  },
];

const text = (value: string): SkinFile => ({
  kind: 'text',
  bytes: new TextEncoder().encode(value),
});
const image = (p: Picture): SkinFile => ({ kind: 'image', ...p });

const setFolder = (map: SampleBeatmap): string =>
  `${map.ids.set} Practice Artist - ${map.song.title}`;
const osuName = (map: SampleBeatmap): string =>
  `Practice Artist - ${map.song.title} (Sample Mapper) [${map.difficulty.version}].osu`;

function samplePlayer(): unknown {
  return {
    userId: SAMPLE_PLAYER_ID,
    username: 'Sample Player',
    countryCode: 'FI',
    avatarUrl: 'https://a.ppy.sh/sample-player',
    globalRank: 12_345,
    countryRank: 321,
    pp: 4321.5,
    accuracy: 0.9732,
    playCount: 8642,
    playTimeSeconds: 1_234_567,
    level: 98.42,
    badges: 0,
    badgeList: [],
    coverUrl: null,
    countryName: 'Finland',
    monthlyPlayCounts: [
      { month: '2025-10', count: 310 },
      { month: '2025-11', count: 280 },
      { month: '2025-12', count: 355 },
    ],
    fetchedAt: PLAYED_AT,
  };
}

export function buildSamples(): Map<string, SkinFile> {
  const files = new Map<string, SkinFile>();
  const pictures = samplePictures();
  const backgrounds = { waltz: pictures.waltz, march: pictures.march };
  const md5 = new Map<SampleBeatmap, string>();
  for (const [key, map] of Object.entries(SAMPLE_MAPS) as [
    keyof typeof SAMPLE_MAPS,
    SampleBeatmap,
  ][]) {
    const folder = `songs/${setFolder(map)}`;
    const osu = osuText(map);
    md5.set(map, createHash('md5').update(osu).digest('hex'));
    files.set(`${folder}/${osuName(map)}`, text(osu));
    files.set(`${folder}/${AUDIO_FILE}`, {
      kind: 'sound',
      bytes: encodeWav(renderSong(map.song), SONG_RATE),
    });
    files.set(`${folder}/${BACKGROUND_FILE}`, image(backgrounds[key]));
  }
  for (const plan of SAMPLE_REPLAYS) {
    const name = `replays/${plan.player} - ${plan.map.song.title} [${plan.map.difficulty.version}].osr`;
    files.set(name, { kind: 'text', bytes: osrBytes(plan, md5.get(plan.map)!) });
  }
  files.set('player/player.json', text(`${JSON.stringify(samplePlayer(), null, 2)}\n`));
  files.set('player/profile.png', image(pictures.profile));
  files.set('pictures/Mountains.png', image(pictures.mountains));
  files.set('pictures/Waves.png', image(pictures.waves));
  return files;
}
