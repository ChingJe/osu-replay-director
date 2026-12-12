import path from 'node:path';

/** The parts of Electron's `app` used to find the Videos folder (a fake in tests). */
export interface PathSource {
  getPath(name: 'videos' | 'home'): string;
}

/**
 * `<Videos>/osu-replay-director`, the folder videos go to unless the user chose another. A
 * development run can name another folder (`overrideDir`); a Linux system without a known Videos
 * folder uses `~/Videos`.
 */
export function defaultVideoFolder(source: PathSource, overrideDir?: string): string {
  if (overrideDir) return path.resolve(overrideDir);
  let videos: string;
  try {
    videos = source.getPath('videos');
  } catch {
    // Linux without a known Videos folder.
    videos = path.join(source.getPath('home'), 'Videos');
  }
  return path.join(videos, 'osu-replay-director');
}
