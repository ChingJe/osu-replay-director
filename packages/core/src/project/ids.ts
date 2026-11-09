/** What identifies a project and its files: the id, the name of its file, and the key of its play. */

import type { ProjectPlay } from '../api-projects.ts';

const ID_CHARACTERS = '[0-9a-z]{12}';

/** What a project id looks like: 12 characters of `0-9a-z`. */
const PROJECT_ID = new RegExp(`^${ID_CHARACTERS}$`);

const PROJECT_FILE = new RegExp(`^(${ID_CHARACTERS})\\.json$`);

/** The id a project file's name holds (`<id>.json`); null for any other name. */
export function projectIdOfFile(name: string): string | null {
  return PROJECT_FILE.exec(name)?.[1] ?? null;
}

/** Whether `value` has the form of a project id. */
export function isProjectId(value: unknown): value is string {
  return typeof value === 'string' && PROJECT_ID.test(value);
}

/** `getRandomValues` exists wherever the core runs, but its type environment declares no platform globals. */
const { crypto: webCrypto } = globalThis as unknown as {
  crypto: { getRandomValues(bytes: Uint8Array): Uint8Array };
};

const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
/** The largest multiple of the alphabet's size in a byte: bytes from it up are skipped, so that no character is likelier. */
const ID_BYTE_LIMIT = 252;

/** A new random project id (about 62 bits). The main process refuses an id that is already in use. */
export function newProjectId(): string {
  let id = '';
  while (id.length < 12) {
    for (const byte of webCrypto.getRandomValues(new Uint8Array(16))) {
      if (byte < ID_BYTE_LIMIT && id.length < 12) id += ID_ALPHABET[byte % ID_ALPHABET.length];
    }
  }
  return id;
}

/** A string that is the same for the same play, to group and compare by: `replay:<hash>` or `auto:<md5>`. */
export function playKeyOf(play: ProjectPlay): string {
  return play.kind === 'replay' ? `replay:${play.hash}` : `auto:${play.md5}`;
}
