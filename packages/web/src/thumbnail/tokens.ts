/**
 * The tokens of thumbnail text, as the editor tells of them: those a template names that are no
 * token are left as written, and said so (as the file name preview of the settings does).
 */

import { formatTemplate } from '@ord/core';

/** The warning about the unknown tokens of `template`; null when it has none. */
export function tokenWarning(template: string): string | null {
  const { unknownTokens } = formatTemplate(template, {}, { purpose: 'thumbnail' });
  if (unknownTokens.length === 0) return null;
  const which = unknownTokens.length === 1 ? 'Unknown token' : 'Unknown tokens';
  return `${which} ${unknownTokens.join(', ')}: left as written.`;
}
