/**
 * The file an export writes. The video is written to `<name>.mp4.part` beside its final place and
 * renamed to `<name>.mp4` only when complete, so that a half-written file never looks finished
 * and an interrupted export leaves only a `.part` file (deleted with the job, or by "Clear
 * temporary files"). Names are unique: when `<name>.mp4` (or its `.part`) exists, ` (2)`,
 * ` (3)`, … is added before the extension; the `.part` file is created exclusively, so two
 * exports never pick the same name.
 */

export class OutputFile {
  /**
   * Reserves a unique name in `folder` (absolute; created when missing) for `name` (already a
   * valid file name, see `formatFileName`) and creates its `.part` file.
   */
  static create(folder: string, name: string): Promise<OutputFile> {
    void folder;
    void name;
    return Promise.reject(new Error('not implemented'));
  }

  /** The final file name (no folder), e.g. `title (2).mp4`. */
  get fileName(): string {
    throw new Error('not implemented');
  }

  /** The `.part` file's path, for ffmpeg to write to. */
  get partPath(): string {
    throw new Error('not implemented');
  }

  /** Writes `data` at byte `position` (the muxer may go back to patch sizes). */
  writeAt(position: number, data: Uint8Array): Promise<void> {
    void position;
    void data;
    return Promise.reject(new Error('not implemented'));
  }

  /** Closes the file and renames it to its final name; resolves to its size in bytes. */
  finish(): Promise<number> {
    return Promise.reject(new Error('not implemented'));
  }

  /** Closes and deletes the `.part` file; safe to call more than once. */
  abort(): Promise<void> {
    return Promise.reject(new Error('not implemented'));
  }
}
