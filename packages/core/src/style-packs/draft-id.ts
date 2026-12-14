/**
 * The id of a draft: one usable version of a folder of styles the person is editing, kept as an
 * ordinary style pack. A draft's id is the pack's own id with its namespace replaced by
 * `draft-` and the first 16 hex digits of a hash of what the folder held then:
 *
 *     mine:combo.glow  ->  draft-3fa9c0d27b41e8a5:combo.glow
 *
 * The hash covers the folder's real path as well as its files, so two folders that start out
 * alike are still two families of drafts; a version of the application that does not know the
 * namespace treats such an id as a style that is not installed. Whatever stores or lists the ids
 * of drafts (a project, a layout preset, a queued job) names them in this form, which is also
 * how the files that name a draft are found.
 */

import { STYLE_ID } from '../styles/registry.ts';

/** What every draft id starts with. */
const DRAFT_NAMESPACE = 'draft-';
/** How many hex digits of the hash an id holds. */
export const DRAFT_HASH_DIGITS = 16;

const DRAFT_HASH = new RegExp(`^[0-9a-f]{${DRAFT_HASH_DIGITS}}$`);
const DRAFT_ID = new RegExp(`^${DRAFT_NAMESPACE}([0-9a-f]{${DRAFT_HASH_DIGITS}}):(.+)$`);

/**
 * The id of the draft of the pack `packId` made from the folder whose content hash is `hash`
 * (lower-case hex, at least 16 digits: the first 16 are used). Throws for an id that is not a
 * style id, since a draft id is one.
 */
export function draftStyleId(hash: string, packId: string): string {
  const colon = packId.indexOf(':');
  const prefix = hash.slice(0, DRAFT_HASH_DIGITS);
  if (colon < 0 || !DRAFT_HASH.test(prefix)) throw new Error('Not an id a draft can have.');
  const id = `${DRAFT_NAMESPACE}${prefix}${packId.slice(colon)}`;
  if (!STYLE_ID.test(id)) throw new Error('Not an id a draft can have.');
  return id;
}

/** Whether `id` is the id of a draft. */
export function isDraftStyleId(id: string): boolean {
  return DRAFT_ID.test(id) && STYLE_ID.test(id);
}

/** The 16 hex digits of the hash in the draft id `id`; null for any other id. */
export function draftHashOf(id: string): string | null {
  return isDraftStyleId(id) ? (DRAFT_ID.exec(id)?.[1] ?? null) : null;
}

/**
 * The hashes of the drafts named anywhere in `text` (JSON of a project, a layout preset or a
 * queue), in any shape: what refers to a draft is traced without knowing the shape of what
 * refers to it.
 */
export function draftHashesIn(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/draft-([0-9a-f]{16})/g)) found.push(match[1]!);
  return found;
}
