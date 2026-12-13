/**
 * The names of the files a storyboard is made of, as osu!lazer (MIT license; see
 * THIRD_PARTY_NOTICES.md) and osu!stable name them.
 */

/** The characters osu!stable does not allow in a file name; they are taken out of a name. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the control characters are part of the rule.
const INVALID_FILE_NAME_CHARACTERS = /["<>|\0-\x1f:*?\\/]/g;

/** The part of a file name before its last dot (`Path.GetFileNameWithoutExtension`). */
function withoutExtension(path: string): string {
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  const dot = name.lastIndexOf('.');
  return dot < 0 ? name : name.slice(0, dot);
}

/**
 * The name of the `.osb` file of a beatmap set: `Artist - Title (Creator).osb`, from the English
 * artist and title of the `.osu` and its mapper; when it has no artist the name of the audio
 * file stands for both, and without a mapper there are no brackets. Characters a file name may not
 * have are left out (osu!lazer compares names without regard to case).
 */
export function storyboardFileName(metadata: {
  readonly artist: string;
  readonly title: string;
  readonly creator: string;
  readonly audioFilename: string;
}): string {
  const base =
    metadata.artist.length > 0
      ? `${metadata.artist} - ${metadata.title}`
      : withoutExtension(metadata.audioFilename);
  const creator = metadata.creator.length > 0 ? ` (${metadata.creator})` : '';
  return `${base}${creator}.osb`.replace(INVALID_FILE_NAME_CHARACTERS, '');
}

/**
 * The file of frame `index` of an animation: each dot of the path gets the number before it, so
 * that `sb/frame.png` has the frames `sb/frame0.png`, `sb/frame1.png`.
 */
export function animationFramePath(path: string, index: number): string {
  return path.replaceAll('.', `${index}.`);
}
