// The two practice beatmaps: a circle or a short slider on every note of the song's tune, laid
// out on a path that turns gently, with a new combo at each phrase.
import { Seeded, beatMs } from './music.ts';
import type { Song } from './music.ts';

export interface Difficulty {
  readonly version: string;
  readonly hp: number;
  readonly cs: number;
  readonly od: number;
  readonly ar: number;
  readonly sliderMultiplier: number;
  /** Osu pixels between two objects a beat apart. */
  readonly spacing: number;
  readonly seed: number;
}

export interface PlacedObject {
  readonly time: number;
  readonly x: number;
  readonly y: number;
  readonly newCombo: boolean;
  /** A straight slider to `end`, lasting `durationMs`; null for a circle. */
  readonly slider: { readonly end: readonly [number, number]; readonly durationMs: number } | null;
}

export interface SampleBeatmap {
  readonly song: Song;
  readonly difficulty: Difficulty;
  readonly ids: { readonly beatmap: number; readonly set: number };
  readonly objects: readonly PlacedObject[];
}

const LEFT = 48;
const RIGHT = 464;
const TOP = 48;
const BOTTOM = 336;

const inside = (x: number, y: number): boolean =>
  x >= LEFT && x <= RIGHT && y >= TOP && y <= BOTTOM;

function place(song: Song, difficulty: Difficulty): PlacedObject[] {
  const random = new Seeded(difficulty.seed);
  const beat = beatMs(song);
  const pxPerBeat = difficulty.sliderMultiplier * 100;
  const objects: PlacedObject[] = [];
  let x = 256;
  let y = 192;
  let angle = -Math.PI / 2;
  let lastEnd = -Infinity;
  const phraseBeats = song.meter * 4;
  let lastPhrase = -1;
  let beatNotes = 0;
  for (const note of song.tune) {
    const time = Math.round(song.offsetMs + note.beat * beat);
    const gapBeats = Math.max(0.5, (time - lastEnd) / beat);
    const distance = objects.length === 0 ? 0 : Math.min(1.6, gapBeats) * difficulty.spacing;
    angle += (random.next() - 0.5) * 1.4;
    for (let turn = 0; turn < 16; turn++) {
      const nx = x + Math.cos(angle) * distance;
      const ny = y + Math.sin(angle) * distance;
      if (inside(nx, ny)) break;
      angle += Math.PI / 5;
    }
    x = Math.round(x + Math.cos(angle) * distance);
    y = Math.round(y + Math.sin(angle) * distance);
    const phrase = Math.floor(note.beat / phraseBeats);
    const newCombo = phrase !== lastPhrase;
    lastPhrase = phrase;
    let slider: PlacedObject['slider'] = null;
    const longNote = note.beats >= 2 || (note.beats >= 1 && ++beatNotes % 4 === 0);
    if (longNote) {
      // A slider of one beat at most, so that it has no ticks (tick rate 1).
      const beats = note.beats >= 2 ? 1 : 0.5;
      const length = pxPerBeat * beats;
      let direction = angle + Math.PI / 2;
      for (let turn = 0; turn < 16; turn++) {
        if (inside(x + Math.cos(direction) * length, y + Math.sin(direction) * length)) break;
        direction += Math.PI / 4;
      }
      const end: [number, number] = [
        Math.round(x + Math.cos(direction) * length),
        Math.round(y + Math.sin(direction) * length),
      ];
      slider = { end, durationMs: beats * beat };
    }
    objects.push({ time, x, y, newCombo, slider });
    if (slider !== null) {
      x = slider.end[0];
      y = slider.end[1];
    }
    lastEnd = time + (slider?.durationMs ?? 0);
  }
  return objects;
}

export function sampleBeatmap(
  song: Song,
  difficulty: Difficulty,
  ids: SampleBeatmap['ids'],
): SampleBeatmap {
  return { song, difficulty, ids, objects: place(song, difficulty) };
}

export function sliderLength(object: PlacedObject): number {
  if (object.slider === null) return 0;
  return Math.hypot(object.slider.end[0] - object.x, object.slider.end[1] - object.y);
}

export const AUDIO_FILE = 'audio.wav';
export const BACKGROUND_FILE = 'background.png';

export function osuText(map: SampleBeatmap): string {
  const { song, difficulty } = map;
  const beat = beatMs(song);
  const hitObjects = map.objects.map((object) => {
    const type = (object.slider === null ? 1 : 2) | (object.newCombo ? 4 : 0);
    const head = `${object.x},${object.y},${object.time},${type},0`;
    if (object.slider === null) return `${head},0:0:0:0:`;
    const [ex, ey] = object.slider.end;
    const length = (difficulty.sliderMultiplier * 100 * object.slider.durationMs) / beat;
    return `${head},L|${ex}:${ey},1,${length.toFixed(4).replace(/\.?0+$/, '')}`;
  });
  return [
    'osu file format v14',
    '',
    '[General]',
    `AudioFilename: ${AUDIO_FILE}`,
    'AudioLeadIn: 0',
    `PreviewTime: ${Math.round(song.offsetMs + song.meter * 8 * beat)}`,
    'Countdown: 0',
    'SampleSet: Soft',
    'StackLeniency: 0.7',
    'Mode: 0',
    'LetterboxInBreaks: 0',
    'WidescreenStoryboard: 1',
    '',
    '[Metadata]',
    `Title:${song.title}`,
    `TitleUnicode:${song.title}`,
    'Artist:Practice Artist',
    'ArtistUnicode:Practice Artist',
    'Creator:Sample Mapper',
    `Version:${difficulty.version}`,
    'Source:',
    'Tags:practice sample',
    `BeatmapID:${map.ids.beatmap}`,
    `BeatmapSetID:${map.ids.set}`,
    '',
    '[Difficulty]',
    `HPDrainRate:${difficulty.hp}`,
    `CircleSize:${difficulty.cs}`,
    `OverallDifficulty:${difficulty.od}`,
    `ApproachRate:${difficulty.ar}`,
    `SliderMultiplier:${difficulty.sliderMultiplier}`,
    'SliderTickRate:1',
    '',
    '[Events]',
    `0,0,"${BACKGROUND_FILE}",0,0`,
    '',
    '[TimingPoints]',
    `${song.offsetMs},${beat},${song.meter},2,0,60,1,0`,
    '',
    '[HitObjects]',
    ...hitObjects,
    '',
  ].join('\r\n');
}
