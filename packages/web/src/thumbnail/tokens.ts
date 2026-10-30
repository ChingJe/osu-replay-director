/**
 * The tokens of thumbnail and YouTube text, as the editor tells of them: those a template names
 * that are no token are left as written, and said so (as the file name preview of the settings
 * does).
 */

import { formatTemplate } from '@ord/core';

/** The warning about `unknownTokens` (as `formatTemplate` reports them); null for none. */
export function unknownTokenWarning(unknownTokens: readonly string[]): string | null {
  if (unknownTokens.length === 0) return null;
  const which = unknownTokens.length === 1 ? 'Unknown token' : 'Unknown tokens';
  return `${which} ${unknownTokens.join(', ')}: left as written.`;
}

/** The warning about the unknown tokens of the thumbnail text `template`; null when it has none. */
export function tokenWarning(template: string): string | null {
  return unknownTokenWarning(formatTemplate(template, {}, { purpose: 'thumbnail' }).unknownTokens);
}
