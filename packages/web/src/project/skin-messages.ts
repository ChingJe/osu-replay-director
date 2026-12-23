/** What the user is told of the skins of a project that cannot be read. Pure. */

import { parseLibraryId } from '@ord/core';
import type { LibrarySource, SkinPresence } from '@ord/core';
import type { ClipUses, SkinReplacement, SkinUses } from './skin-replacement.ts';

export interface NamedSkin {
  readonly id: string;
  /** Null when it is not known. */
  readonly name: string | null;
}

export interface AwaySkin extends NamedSkin {
  readonly reason: Extract<SkinPresence, { state: 'away' }>['reason'];
  /** For `elsewhere`: the folder it was last listed in; null when that is not known. */
  readonly folder?: string | null;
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

/** What is used in place of the skins of `uses`, as a sentence part. */
function usedInstead({ skin, icons }: ClipUses, defaultName: string): string {
  return list([
    ...(skin ? [defaultName] : []),
    ...(icons ? ['text badges for the mod icons'] : []),
  ]);
}

/** What uses the default skin or text badges while the skins of `uses` are away. */
function usersMeanwhile(uses: SkinUses, defaultName: string): string {
  const { video, offClips } = uses;
  const others = [
    ...(uses.thumbnail ? ['the thumbnail'] : []),
    ...(uses.newCards ? ['the cards added later'] : []),
  ];
  const badges = (users: readonly string[], more = ''): string =>
    `${list(users)} ${users.length === 1 && !uses.newCards ? 'uses' : 'use'} text badges ${more}`;
  if (video.icons && !video.skin) return badges(['the video', ...others], 'for the mod icons');
  if (video.skin) {
    const own = `the video uses ${usedInstead(video, defaultName)}`;
    if (others.length === 0) return own;
    return `${own}, and ${badges(others, video.icons ? 'too' : 'for the mod icons')}`;
  }
  if (others.length > 0) return badges(others, 'for the mod icons');
  return `the clips that are off use ${usedInstead(offClips, defaultName)}`;
}

/** What says that the skins `skins`, all of one source, are away, and what `uses` them. */
export function awayMessage(
  skins: readonly AwaySkin[],
  uses: SkinUses,
  defaultName: string,
): string {
  const one = skins.length === 1;
  const source = sourceOfSkin(skins[0]!.id);
  const installation = source === null ? undefined : PLACES[source];
  const place = installation ?? 'the library';
  const { reason, folder } = skins[0]!;
  const are = one ? 'is' : 'are';
  const belong = one ? 'belongs to' : 'belong to';
  const [why, back] = {
    off: [
      `${belong} ${place}, which is off in Settings › osu! folders`,
      `, which comes back when you turn ${place} on`,
    ],
    reading: [
      `${belong} ${place}, which is still being read`,
      ', which comes back when it has been read',
    ],
    unreadable: [
      `${are} in a folder of ${place} that cannot be read now`,
      ', which comes back with the folder',
    ],
    elsewhere: [
      `${are} ${folder == null ? '' : `in ${folder}, `}not in the ${installation ?? 'library'} folder that is read now`,
      '',
    ],
  }[reason] as [string, string];
  const users = usersMeanwhile(uses, defaultName);
  return (
    `${subject(skins)} ${why}. ${users[0]!.toUpperCase()}${users.slice(1)} meanwhile; ` +
    `the project keeps your choice${back}.`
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

export type MadeWithSkins = 'video' | 'thumbnail';

/** The question before `made` is exported while the skins `skins` are away; `uses` is what of it has them. */
export function exportQuestion(
  skins: readonly NamedSkin[],
  uses: ClipUses,
  defaultName: string,
  made: MadeWithSkins = 'video',
): string {
  return (
    `${subject(skins)} cannot be read now. This ${made} would use ` +
    `${usedInstead(uses, defaultName)} instead. The project keeps your choice.`
  );
}
