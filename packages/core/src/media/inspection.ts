/**
 * What the import panel, the drop targets and Add file show about a media file before it is
 * imported: one line per property with its verdict (read as it is, converted when imported, or
 * cannot be read), the sound tracks, and what importing would do. Plain data: it goes between
 * the processes as it is. `judgeMedia` makes everything here that the file itself decides; the
 * rest (the file's token, name and size, the free space, an existing link) is added by the
 * program that holds the file.
 */

/** One property's verdict: read as it is, converted when imported, or cannot be read. */
export type Verdict = 'direct' | 'convert' | 'blocked';

export interface MediaFact {
  readonly property:
    | 'container'
    | 'video'
    | 'picture'
    | 'frameRate'
    | 'color'
    | 'length'
    | 'size'
    | 'image'
    | 'sound';
  /** The sound track a `sound` fact is about, from 0. */
  readonly sound?: number;
  readonly value: string;
  readonly note: string | null;
  readonly verdict: Verdict;
  /** Why it is converted or cannot be read; null when it is read as it is. */
  readonly reason: { readonly title: string; readonly detail: string } | null;
}

/**
 * Which sound tracks of a file come with it: the numbers of the picked tracks, ascending (none: no
 * sound), each as a sound clip of its own, or, with `mix` and at least two of them, mixed into one.
 */
export interface SoundChoice {
  readonly tracks: readonly number[];
  readonly mix: boolean;
}

export type ConvertQuality = 'efficient' | 'balanced' | 'high';

export interface MediaInspection {
  /** The token of the file (the program that holds the file gives it). */
  readonly token: string;
  readonly name: string;
  /** Where the file is, for showing; it is never sent back (the token names the file). */
  readonly displayPath: string;
  readonly bytes: number;
  readonly kind: 'video' | 'audio' | 'image' | 'library' | 'other';
  /** Which kind of library file it is when `kind` is `library`. */
  readonly libraryKind: 'replay' | 'beatmap' | 'skin' | 'layoutPreset' | 'project' | null;
  readonly durationMs: number | null;
  /** The size after the turn the file asks for is applied. */
  readonly shown: { readonly width: number; readonly height: number } | null;
  readonly sounds: readonly {
    readonly index: number;
    readonly name: string;
    readonly codec: string;
    readonly channels: number;
    readonly sampleRate: number;
    readonly verdict: Verdict;
  }[];
  readonly facts: readonly MediaFact[];
  readonly outcome: 'ready' | 'convert' | 'blocked' | 'refused';
  /**
   * Why a file that has to be converted cannot be: there is no ffmpeg, the ffmpeg is too old for
   * HEIC, or it has no encoder for H.264 or AAC.
   */
  readonly blockedBy: 'noFfmpeg' | 'oldFfmpeg' | 'noEncoder' | null;
  /** Why a file is refused (longer than 6 hours, damaged, encrypted, not media), a sentence for the user. */
  readonly refusal: string | null;
  readonly conversion: {
    readonly label: string;
    /** What conversion also does: applies the rotation, makes the frame rate constant. */
    readonly also: readonly string[];
    /** About how large the converted file is; null when nothing is known of the file's picture. */
    readonly estimates: Readonly<
      Record<ConvertQuality, Readonly<Record<'full' | 'half', { bytes: number }>>>
    > | null;
  } | null;
  /** Whether the file can be linked instead of copied (it is read as it is, is a local file and is not being written). */
  readonly linkable: boolean;
  /** Whether another program changed the file in the last seconds (a recording that is still going): it cannot be linked. */
  readonly stillWriting: boolean;
  readonly defaults: {
    readonly store: 'copy' | 'link';
    readonly sounds: SoundChoice;
    readonly quality: ConvertQuality;
  };
  /** The free space of the disk of the library, bytes. */
  readonly freeBytes: number;
  /** The library file that is the same file (linked from the same path), if any. */
  readonly existing: string | null;
}

/** The parts of a {@link MediaInspection} that the file and the settings decide: what `judgeMedia` makes. */
export type MediaJudgement = Omit<
  MediaInspection,
  'token' | 'name' | 'displayPath' | 'bytes' | 'freeBytes' | 'existing' | 'stillWriting'
>;

/**
 * Which files are linked by default instead of copied into the library: every one that can be, none,
 * or the ones larger than a number of bytes.
 */
export type LinkMode = 'all' | 'never' | { readonly above: number };
