import { fail, isMd5Hex, object, pattern } from '../field-checks.ts';

/**
 * The play a project was made for: a replay (by the hash of its file, the same whatever source
 * lists the replay) or the difficulty Auto plays (by its MD5).
 */
export type ProjectPlay =
  | { readonly kind: 'replay'; readonly hash: string }
  | { readonly kind: 'auto'; readonly md5: string };

export type ReplayPlay = Extract<ProjectPlay, { kind: 'replay' }>;

/** The hash of a replay file, as {@link ProjectPlay} names a replay. */
const REPLAY_FILE_HASH = /^[0-9a-f]{32}$/;

export function checkProjectPlay(value: unknown, path: string): ProjectPlay {
  const fields = object(value, path, ['kind'], ['hash', 'md5']);
  if (fields.kind === 'replay') {
    const replay = object(value, path, ['kind', 'hash']);
    return {
      kind: 'replay',
      hash: pattern(replay.hash, `${path}.hash`, REPLAY_FILE_HASH, 'the 32 hex digits of a replay'),
    };
  }
  if (fields.kind === 'auto') {
    const auto = object(value, path, ['kind', 'md5']);
    if (!isMd5Hex(auto.md5)) fail(`${path}.md5`, 'an MD5 in lower-case hex');
    return { kind: 'auto', md5: auto.md5 };
  }
  return fail(`${path}.kind`, 'replay or auto');
}
