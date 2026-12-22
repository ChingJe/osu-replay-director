/** What the user is told of the skins of a project that cannot be read. Pure. */

import { parseLibraryId } from '@ord/core';
import type { LibrarySource, SkinAwayReason } from '@ord/core';
import type { SkinReplacement } from './skin-replacement.ts';

export interface NamedSkin {
  readonly id: string;
  /** Null when it is not known. */
  readonly name: string | null;
}

export interface AwaySkin extends NamedSkin {
  readonly reason: SkinAwayReason;
}

const PLACES: Readonly<Partial<Record<LibrarySource, string>>> = {
  stable: 'osu! stable',
  lazer: 'osu! lazer',
};

export function sourceOfSkin(id: string): LibrarySource | null {
  return parseLibraryId(id)?.source ?? null;
}

function list(words: readonly string[]): string {
  return words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words.at(-1)!}`;
}

/** The skins as the subject of a sentence: by name when every name is known. */
function subject(skins: readonly NamedSkin[]): string {
  const names = [...new Set(skins.map(({ name }) => name))];
  if (names.every((name) => name !== null)) {
    return `The ${names.length === 1 ? 'skin' : 'skins'} ${list(names.map((name) => `“${name}”`))}`;
  }
  return skins.length === 1 ? 'A skin of this project' : `${skins.length} skins of this project`;
}

/** What is drawn in place of the skins of `replacement`, as a sentence part. */
function drawnInstead(replacement: SkinReplacement, defaultName: string): string {
  const { skinClips, icons } = replacement;
  const badges = icons.clips > 0 || icons.thumbnail || icons.newCards;
  return list([
    ...(skinClips > 0 ? [defaultName] : []),
    ...(badges ? ['text badges for the mod icons'] : []),
  ]);
}

/** What says that the skins `skins`, all of one source, are away; `replacement` is what is drawn. */
export function awayMessage(
  skins: readonly AwaySkin[],
  replacement: SkinReplacement,
  defaultName: string,
): string {
  const one = skins.length === 1;
  const source = sourceOfSkin(skins[0]!.id);
  const place = (source === null ? undefined : PLACES[source]) ?? 'the library';
  const { reason } = skins[0]!;
  const belong = one ? 'belongs to' : 'belong to';
  const why =
    reason === 'off'
      ? `${belong} ${place}, which is off in Settings › osu! folders`
      : reason === 'reading'
        ? `${belong} ${place}, which is still being read`
        : `${one ? 'is' : 'are'} in a folder of ${place} that cannot be read now`;
  const back =
    reason === 'off'
      ? `comes back when you turn ${place} on`
      : reason === 'reading'
        ? 'comes back when it has been read'
        : 'comes back with the folder';
  return (
    `${subject(skins)} ${why}. The video uses ` +
    `${drawnInstead(replacement, defaultName)} meanwhile; the project keeps your choice, which ${back}.`
  );
}

/** What says that the skins `skins` are gone and `replacement` was made of the project. */
export function goneMessage(
  skins: readonly NamedSkin[],
  replacement: SkinReplacement,
  defaultName: string,
): string {
  const { skinClips, icons } = replacement;
  const iconUses = [
    ...(icons.clips === 0 ? [] : [icons.clips === 1 ? 'a clip' : `${icons.clips} clips`]),
    ...(icons.thumbnail ? ['the thumbnail'] : []),
    ...(icons.newCards ? ['the cards added later'] : []),
  ];
  const now = [
    ...(skinClips > 0
      ? [
          `${skinClips === 1 ? 'the clip that used' : 'the clips that used'} ${skins.length === 1 ? 'it' : 'them'} now ${skinClips === 1 ? 'has' : 'have'} ${defaultName}`,
        ]
      : []),
    ...(iconUses.length > 0 ? [`the mod icons of ${list(iconUses)} are text badges again`] : []),
  ].join(', and ');
  return (
    `${subject(skins)} ${skins.length === 1 ? 'is' : 'are'} no longer in the library: ${now}. ` +
    'Undo brings your choice back.'
  );
}

/** What says that the skins `skins` are drawn again. */
export function backMessage(skins: readonly NamedSkin[]): string {
  return `${subject(skins)} can be read again and ${skins.length === 1 ? 'is' : 'are'} shown.`;
}

/** The step of the history that `replacement` is. */
export function replacementLabel(replacement: SkinReplacement, defaultName: string): string {
  const { skinClips, icons } = replacement;
  if (skinClips > 0) return `Skin not found: using ${defaultName}`;
  return icons.clips === 1 && !icons.thumbnail && !icons.newCards
    ? 'Mod icons of a clip back to text badges'
    : 'Mod icons back to text badges';
}

/** The question before an export while the skins `skins` are away. */
export function exportQuestion(
  skins: readonly AwaySkin[],
  replacement: SkinReplacement,
  defaultName: string,
): string {
  return (
    `${subject(skins)} cannot be read now. This video would use ` +
    `${drawnInstead(replacement, defaultName)} instead. The project keeps your choice.`
  );
}
