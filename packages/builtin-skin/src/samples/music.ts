// The practice songs, written as notes and synthesised; the same notes place the beatmaps'
// objects, so every circle falls on a note.

export const SONG_RATE = 22050;

export interface TuneNote {
  readonly beat: number;
  readonly beats: number;
  readonly pitch: number;
}

export interface Song {
  readonly title: string;
  readonly bpm: number;
  readonly meter: 3 | 4;
  /** Where the first bar starts, ms: the room before the tune. */
  readonly offsetMs: number;
  readonly bars: number;
  readonly tune: readonly TuneNote[];
  readonly chords: readonly { readonly root: number; readonly minor: boolean }[];
}

const MAJOR = [0, 4, 7];
const MINOR = [0, 3, 7];

export class Seeded {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  next(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return this.state / 4294967296;
  }
  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)]!;
  }
}

function chordTones(chord: Song['chords'][number]): number[] {
  return (chord.minor ? MINOR : MAJOR).map((step) => chord.root + step);
}

function writeTune(
  chords: Song['chords'],
  meter: number,
  rhythms: readonly (readonly (readonly [number, number])[])[],
  seed: number,
): TuneNote[] {
  const random = new Seeded(seed);
  const tune: TuneNote[] = [];
  let last = chords[0]!.root + 12 + 4;
  for (const [bar, chord] of chords.entries()) {
    const tones = chordTones(chord).flatMap((tone) => [tone + 12, tone + 24]);
    const rhythm = rhythms[bar % rhythms.length]!;
    for (const [at, beats] of rhythm) {
      const near = tones
        .filter((tone) => tone !== last && Math.abs(tone - last) <= 7)
        .sort((a, b) => Math.abs(a - last) - Math.abs(b - last));
      const pitch = near.length > 0 ? random.pick(near.slice(0, 3)) : tones[2]!;
      tune.push({ beat: bar * meter + at, beats, pitch });
      last = pitch;
    }
  }
  return tune;
}

const chord = (root: number, minor = false) => ({ root, minor });

function waltz(): Song {
  const phrase = [chord(50), chord(47, true), chord(43), chord(45)];
  const answer = [chord(43), chord(45), chord(50), chord(50)];
  const chords = [...phrase, ...answer, ...phrase, ...answer, ...phrase, ...answer];
  const rhythms: (readonly [number, number])[][] = [
    [
      [0, 1],
      [1, 1],
      [2, 1],
    ],
    [
      [0, 2],
      [2, 1],
    ],
    [
      [0, 1],
      [1, 0.5],
      [1.5, 0.5],
      [2, 1],
    ],
    [[0, 3]],
  ];
  return {
    title: 'Sample Waltz',
    bpm: 144,
    meter: 3,
    offsetMs: 1250,
    bars: chords.length,
    tune: writeTune(chords, 3, rhythms, 20261),
    chords,
  };
}

function march(): Song {
  const phrase = [chord(46), chord(51), chord(53), chord(46)];
  const answer = [chord(43, true), chord(51), chord(53), chord(46)];
  const chords = [...phrase, ...answer, ...phrase, ...answer];
  const rhythms: (readonly [number, number])[][] = [
    [
      [0, 1],
      [1, 0.5],
      [1.5, 0.5],
      [2, 1],
      [3, 1],
    ],
    [
      [0, 0.5],
      [0.5, 0.5],
      [1, 1],
      [2, 2],
    ],
    [
      [0, 1],
      [1, 1],
      [2, 0.5],
      [2.5, 0.5],
      [3, 1],
    ],
    [
      [0, 2],
      [2, 1],
      [3, 1],
    ],
  ];
  return {
    title: 'Sample March',
    bpm: 112,
    meter: 4,
    offsetMs: 1071,
    bars: chords.length,
    tune: writeTune(chords, 4, rhythms, 20262),
    chords,
  };
}

export const SONGS = { waltz: waltz(), march: march() } as const;

export const beatMs = (song: Song): number => 60_000 / song.bpm;

function songLengthMs(song: Song): number {
  return song.offsetMs + song.bars * song.meter * beatMs(song) + 2000;
}

const frequency = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);

type Voice = (t: number) => number;

function add(out: Float64Array, start: number, length: number, voice: Voice): void {
  const from = Math.max(0, Math.round(start * SONG_RATE));
  const to = Math.min(out.length, Math.round((start + length) * SONG_RATE));
  for (let i = from; i < to; i++) out[i]! += voice(i / SONG_RATE - start);
}

function pluck(f: number, level: number, decay: number): Voice {
  return (t) => {
    const attack = Math.min(1, t / 0.004);
    const env = attack * Math.exp(-t / decay);
    const w = 2 * Math.PI * f * t;
    return level * env * (Math.sin(w) + 0.35 * Math.sin(2 * w) * Math.exp(-t / 0.15));
  };
}

function bell(f: number, level: number, length: number): Voice {
  return (t) => {
    const attack = Math.min(1, t / 0.006);
    const release = Math.min(1, Math.max(0, (length - t) / 0.06));
    const env = attack * release * Math.exp(-t / 0.9);
    const index = 1.6 * Math.exp(-t / 0.25);
    const w = 2 * Math.PI * f * t;
    return level * env * (Math.sin(w + index * Math.sin(2 * w)) + 0.2 * Math.sin(3 * w));
  };
}

function bass(f: number, level: number, length: number): Voice {
  return (t) => {
    const attack = Math.min(1, t / 0.008);
    const release = Math.min(1, Math.max(0, (length - t) / 0.05));
    const w = 2 * Math.PI * f * t;
    return level * attack * release * Math.exp(-t / 0.6) * (Math.sin(w) + 0.25 * Math.sin(2 * w));
  };
}

function kick(level: number): Voice {
  return (t) => {
    const phase = 2 * Math.PI * (45 * t + (70 * 0.04 * (1 - Math.exp(-t / 0.04))) / 1);
    return level * Math.exp(-t / 0.12) * Math.sin(phase);
  };
}

function snare(level: number, random: Seeded): Voice {
  let low = 0;
  return (t) => {
    const white = random.next() * 2 - 1;
    low += 0.35 * (white - low);
    const noise = white - low;
    return (
      level *
      (0.7 * noise * Math.exp(-t / 0.06) +
        0.4 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t / 0.05))
    );
  };
}

/** The mono samples of `song`, in -1..1. */
export function renderSong(song: Song): Float64Array {
  const out = new Float64Array(Math.ceil((songLengthMs(song) / 1000) * SONG_RATE));
  const beat = beatMs(song) / 1000;
  const at = (beats: number): number => song.offsetMs / 1000 + beats * beat;
  const random = new Seeded(song.bpm * 7919);
  for (const [bar, barChord] of song.chords.entries()) {
    const tones = chordTones(barChord);
    const start = bar * song.meter;
    add(
      out,
      at(start),
      song.meter * beat,
      bass(frequency(barChord.root - 12), 0.32, song.meter * beat),
    );
    if (song.meter === 3) {
      for (const b of [1, 2]) {
        for (const tone of tones)
          add(out, at(start + b), 0.9, pluck(frequency(tone + 12), 0.07, 0.22));
      }
    } else {
      for (const b of [0, 1, 2, 3]) {
        if (b % 2 === 1)
          for (const tone of tones)
            add(out, at(start + b), 0.8, pluck(frequency(tone + 12), 0.06, 0.18));
        add(out, at(start + b), 0.5, b % 2 === 0 ? kick(0.45) : snare(0.22, random));
      }
      add(out, at(start + 2), 2 * beat, bass(frequency(barChord.root - 5), 0.18, 2 * beat));
    }
  }
  for (const note of song.tune) {
    const length = note.beats * beat;
    add(out, at(note.beat), length + 0.3, bell(frequency(note.pitch), 0.2, length + 0.3));
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const gain = 0.85 / peak;
  const fadeIn = Math.round(0.02 * SONG_RATE);
  const fadeOut = Math.round(1.5 * SONG_RATE);
  for (let i = 0; i < out.length; i++) {
    let g = gain;
    if (i < fadeIn) g *= i / fadeIn;
    const left = out.length - 1 - i;
    if (left < fadeOut) g *= left / fadeOut;
    out[i]! *= g;
  }
  return out;
}
