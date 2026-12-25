import path from 'node:path';

export interface PathSource {
  getPath(name: 'videos' | 'home'): string;
}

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
