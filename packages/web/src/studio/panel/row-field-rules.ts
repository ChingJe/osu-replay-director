/** What a person can type into the fields of a row of a leaderboard, as plain rules. */

/** Mods as typed: nothing is `none`, `nm`, `-` or a dash. */
const NO_MODS = /^(none|nm|-|—)$/i;
/** Acronyms of two letters or digits each, written together (`HDDT`). */
const MODS_TEXT = /^(?:[A-Za-z0-9]{2}){1,8}$/;

/** The mods a text writes (upper case; '' for none); undefined when it is not mods. */
export function parseMods(raw: string): string | undefined {
  if (NO_MODS.test(raw)) return '';
  return MODS_TEXT.test(raw) ? raw.toUpperCase() : undefined;
}

/**
 * Whether emptying a field gives its value back, changing nothing: every row it is for is one of
 * the user's own (`source` null), which has no score to go back to.
 */
export function keepsWhenEmptied(rows: readonly { readonly source: unknown }[]): boolean {
  return rows.every((row) => row.source === null);
}
