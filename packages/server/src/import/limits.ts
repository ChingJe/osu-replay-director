/** Limits that protect the importer against hostile or broken archives (zip bombs). */
export interface ImportLimits {
  /** Maximum total size of the files extracted from one archive, in bytes. */
  maxExtractedBytes: number;
  /** Maximum number of files extracted from one archive. */
  maxExtractedFiles: number;
}

export const DEFAULT_IMPORT_LIMITS: Readonly<ImportLimits> = {
  maxExtractedBytes: 1024 * 1024 * 1024,
  // Real skins with thousands of animation frames exist (one has over 5800
  // files), so this is well above what any legitimate archive contains.
  maxExtractedFiles: 20_000,
};
