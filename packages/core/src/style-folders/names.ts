/**
 * The folder form of styles: what a folder may hold, and where each style of a whole look lives.
 *
 * Two kinds of folder exist, and both hold the same files as a `.ordstyle` archive (plus a few
 * files for the person editing):
 * - a **style folder**: `style.json` and the pictures and fonts it names (`images/`, `fonts/`).
 * - a **look folder**: `layout.json` and, for every style it uses, a folder of the first kind:
 *   `styles/<element type>/`, `cards/<card kind>/` and `thumbnail/`.
 *
 * `GUIDE.md`, `VALUES.md` and `schema/` are written for whoever edits the folder; no check reads
 * them and no archive carries them.
 */

import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { THUMBNAIL_TYPE } from '../styles/element-types.ts';
import type { ElementType } from '../styles/element-types.ts';
import { ELEMENT_TYPES } from '../styles/element-types.ts';

/** The file a look folder is named by. */
export const LAYOUT_FILE_NAME = 'layout.json';
/** The files that explain the folder to its editor; never part of a style. */
export const GUIDE_FILE_NAME = 'GUIDE.md';
export const VALUES_FILE_NAME = 'VALUES.md';
/** The folder of the JSON Schemas of `style.json` and `layout.json`. */
export const SCHEMA_FOLDER_NAME = 'schema';

/**
 * The element types a look folder has a place for: what the game and the application show
 * during a play. Text, pictures and videos are the user's own content, the playfield is the
 * game's, and a comparison is of two plays; none of them is part of a look.
 */
const NOT_IN_A_LOOK = ['playfield', 'text', 'image', 'video', 'comparison'] as const;
type NotInALook = (typeof NOT_IN_A_LOOK)[number];
export const LOOK_ELEMENT_TYPES: readonly Exclude<ElementType, NotInALook>[] = ELEMENT_TYPES.filter(
  (type): type is Exclude<ElementType, NotInALook> =>
    !(NOT_IN_A_LOOK as readonly string[]).includes(type),
);
export type LookElementType = (typeof LOOK_ELEMENT_TYPES)[number];

/** What a style of a look folder is for. */
export type FolderRole =
  | { kind: 'element'; type: LookElementType }
  | { kind: 'card'; scene: SceneKind }
  | { kind: 'thumbnail' };

/** The folder (relative to the look folder) the style of `role` lives in. */
export function roleFolder(role: FolderRole): string {
  switch (role.kind) {
    case 'element':
      return `styles/${role.type}`;
    case 'card':
      return `cards/${role.scene}`;
    case 'thumbnail':
      return THUMBNAIL_TYPE;
  }
}

/** The role of a folder inside a look folder (`styles/combo`), or null when it has none. */
export function folderRole(folder: string): FolderRole | null {
  const parts = folder.split('/');
  if (parts.length === 1) return parts[0] === THUMBNAIL_TYPE ? { kind: 'thumbnail' } : null;
  if (parts.length !== 2) return null;
  const [place, name] = parts as [string, string];
  if (place === 'styles') {
    const type = LOOK_ELEMENT_TYPES.find((candidate) => candidate === name);
    return type === undefined ? null : { kind: 'element', type };
  }
  if (place === 'cards') {
    const scene = SCENE_KINDS.find((candidate) => candidate === name);
    return scene === undefined ? null : { kind: 'card', scene };
  }
  return null;
}

/** Every role a look folder has a place for, in the order a listing shows them. */
export function allRoles(): FolderRole[] {
  return [
    ...LOOK_ELEMENT_TYPES.map((type): FolderRole => ({ kind: 'element', type })),
    ...SCENE_KINDS.map((scene): FolderRole => ({ kind: 'card', scene })),
    { kind: 'thumbnail' },
  ];
}

/** The style type a role holds (`combo`, `playerCard`, `thumbnail`). */
export function roleType(role: FolderRole): string {
  switch (role.kind) {
    case 'element':
      return role.type;
    case 'card':
      return role.scene;
    case 'thumbnail':
      return THUMBNAIL_TYPE;
  }
}
