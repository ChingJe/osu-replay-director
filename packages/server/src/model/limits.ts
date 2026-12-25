/** Limits that protect the importer against hostile or broken files (zip bombs, huge replays). */
export interface ImportLimits {
  /** Maximum total size of the files extracted from one archive, in bytes. */
  maxExtractedBytes: number;
  /** Maximum number of files extracted from one archive. */
  maxExtractedFiles: number;
  maxReplayBytes: number;
}

export const DEFAULT_IMPORT_LIMITS: Readonly<ImportLimits> = {
  maxExtractedBytes: 1024 * 1024 * 1024,
  // Real skins with thousands of animation frames exist (one has over 5800
  // files), so this is well above what any legitimate archive contains.
  maxExtractedFiles: 20_000,
  // A replay of a long beatmap is a few megabytes; anything far larger is not a real replay.
  maxReplayBytes: 32 * 1024 * 1024,
};

/**
 * The largest `.osu` file that is read (real ones are far below a megabyte; one line of a
 * hostile file could otherwise be gigabytes of text for the parser).
 */
export const MAX_BEATMAP_FILE_BYTES = 8 * 1024 * 1024;

/** The largest `skin.ini` that is read (real ones are a few kilobytes). */
export const MAX_SKIN_INI_BYTES = 1024 * 1024;

/**
 * How many `pp.difficulty` results the performance service keeps (the least recently used go
 * first). One holds the star rating after every hit object, about 75 bytes per object. Computing
 * one again takes 60-370 ms in the helper, so 64 cover a walk through 50 beatmaps and back.
 */
export const DEFAULT_DIFFICULTY_CACHE_ENTRIES = 64;
