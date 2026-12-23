/** How the media library and its confirmations tell of the kept copies that use a file. */

import type { KeptCopies } from '@ord/core';

const MAX_NAMES = 3;

const COPIED = [
  {
    kind: 'projects',
    label: 'Kept project',
    labelOfMore: 'Kept projects',
    of: 'a project file',
    ofMore: 'project files',
    where: 'the projects folder of the library',
  },
  {
    kind: 'layoutPresets',
    label: 'Kept layout preset',
    labelOfMore: 'Kept layout presets',
    of: 'a layout preset',
    ofMore: 'layout presets',
    where: 'the layout-presets folder of the library',
  },
  {
    kind: 'settings',
    label: 'Kept settings',
    labelOfMore: 'Kept settings',
    of: 'the settings',
    ofMore: 'the settings',
    where: 'the library folder',
  },
] as const;

function namesText(names: readonly string[]): string {
  const more = names.length - MAX_NAMES;
  const parts = more > 0 ? [...names.slice(0, MAX_NAMES), `${more} more`] : names;
  return [parts.slice(0, -1).join(', '), ...parts.slice(-1)].filter(Boolean).join(' and ');
}

/** The copies of the queue and where they are; null for none. */
export function exportCopiesText({ exports = [] }: KeptCopies): string | null {
  return exports.length === 0 ? null : `${namesText(exports)} in the app’s settings folder`;
}

/** What is said of the copies of projects, layout presets and settings that use `it`, for each kind there is. */
export function otherCopies(
  keptIn: KeptCopies,
  it: 'it' | 'them' = 'it',
): { label: string; sentence: string }[] {
  return COPIED.flatMap(({ kind, label, labelOfMore, of, ofMore, where }) => {
    const names = keptIn[kind] ?? [];
    if (names.length === 0) return [];
    const [name, use] =
      names.length === 1
        ? [label, `A copy kept of ${of} uses`]
        : [labelOfMore, `Copies kept of ${ofMore} use`];
    return [{ label: name, sentence: `${use} ${it}: ${namesText(names)} in ${where}.` }];
  });
}
