/**
 * What `layout.json` must agree with once the styles of the folder are read: every style it names
 * exists, is of the right type and is given only options it has; every style folder is used; and a
 * theme override leaves a sound theme. The problems are reported at the place in `layout.json`
 * (or at the folder) that is wrong.
 */

import { TRACK_ID } from '../edit/edit-timeline.ts';
import { CATEGORY_GROUPS } from '../edit/element-tracks.ts';
import { STRUCTURE_IDS } from '../edit/structure-tracks.ts';
import { Invalid } from '../field-checks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../layout-presets/builtin-layout-presets.ts';
import { elementClipId } from '../layout-presets/builtin-tracks.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../style-packs/pack-style.ts';
import { resolveOptions } from '../styles/option-schema.ts';
import type { OptionSchema } from '../styles/option-schema.ts';
import { checkComponentTheme } from '../theme/theme.ts';
import { FOLDER_STYLE } from './layout-file.ts';
import type { FileProblem, FolderStyleChoice, LayoutFile } from './layout-file.ts';
import type { FolderStyle } from './layout-convert.ts';
import { trackIdOf } from './layout-convert.ts';
import { allRoles, roleFolder, roleType } from './names.ts';
import type { FolderRole } from './names.ts';
import { mergeTheme } from './theme-merge.ts';

// The folders are refused even when the look has too few tracks of their kind to make them, so
// that adding an element never turns a sound look into one that cannot be packed.
const APP_IDS: ReadonlyMap<string, string> = new Map([
  ...Object.values(STRUCTURE_IDS).map((id) => [id, 'a track'] as const),
  ...Object.values(CATEGORY_GROUPS).map(({ id }) => [id, 'a folder of tracks'] as const),
]);

function checkTracks(layout: LayoutFile): FileProblem[] {
  const problems: FileProblem[] = [];
  const ids = Object.entries(layout.elements).map(
    ([type, element]) => [type, element.track ?? trackIdOf(type)] as const,
  );
  const clips = new Map(ids.map(([type, id]) => [elementClipId(id), type]));
  const tracks = new Map<string, string>();
  for (const [type, id] of ids) {
    const fail = (message: string) => problems.push({ path: `elements.${type}.track`, message });
    const made = APP_IDS.get(id);
    const clipOf = clips.get(id);
    const other = tracks.get(id);
    if (made !== undefined) {
      fail(
        `is the id of ${made} the application makes itself ("${id}"); give the element another track`,
      );
    } else if (!TRACK_ID.test(elementClipId(id))) {
      fail(
        `is too long: the id of its clip, "${elementClipId(id)}", must be 32 characters at most`,
      );
    } else if (clipOf !== undefined) {
      fail(`is the id of the clip of elements.${clipOf} ("${id}"); give the element another track`);
    } else if (other === undefined) tracks.set(id, type);
    else {
      fail(`is the track id of elements.${other} too; every element needs a track of its own`);
    }
  }
  return problems;
}

/** The place in `layout.json` of the entry of `role`. */
function entryPath(role: FolderRole): string {
  switch (role.kind) {
    case 'element':
      return `elements.${role.type}`;
    case 'card':
      return `cards.${role.scene}`;
    case 'thumbnail':
      return 'thumbnail';
  }
}

function entryOf(layout: LayoutFile, role: FolderRole): FolderStyleChoice | undefined {
  switch (role.kind) {
    case 'element':
      return layout.elements[role.type];
    case 'card':
      return layout.cards[role.scene];
    case 'thumbnail':
      return layout.thumbnail;
  }
}

/**
 * The problems of `layout` against the styles the folder holds (`styles`, by folder such as
 * `styles/combo`, each already found sound). A pack folder that is not sound is not in `styles`
 * and is reported by its own check; the entry that uses it is then not reported again.
 */
export function checkFolderLayout(
  layout: LayoutFile,
  styles: ReadonlyMap<string, FolderStyle>,
  unsound: ReadonlySet<string>,
): FileProblem[] {
  const problems = checkTracks(layout);
  for (const role of allRoles()) {
    const choice = entryOf(layout, role);
    const at = entryPath(role);
    const folder = roleFolder(role);
    if (choice === undefined) {
      if (styles.has(folder) || unsound.has(folder)) {
        problems.push({
          path: at,
          message: `is missing: ${folder}/ is not used by anything (add an entry, or take the folder away)`,
        });
      }
      continue;
    }
    const named = choice.style ?? FOLDER_STYLE;
    let schema: OptionSchema | undefined;
    if (named === FOLDER_STYLE) {
      if (unsound.has(folder)) continue;
      const own = styles.get(folder);
      if (own === undefined) {
        problems.push({
          path: `${at}.style`,
          message: `says "${FOLDER_STYLE}" but there is no ${folder}/style.json`,
        });
        continue;
      }
      if (own.manifest.type !== roleType(role)) {
        problems.push({
          path: `${at}.style`,
          message: `is the style ${own.manifest.id}, of type ${own.manifest.type}, but ${at} needs one of type ${roleType(role)}`,
        });
        continue;
      }
      schema = packStyleDefinition(own.manifest, own.needs, own.sha256).options;
    } else {
      const builtin = BUILTIN_STYLES.get(named);
      if (builtin === undefined) {
        problems.push({ path: `${at}.style`, message: `${named} is not a built-in style` });
        continue;
      }
      if (builtin.type !== roleType(role)) {
        problems.push({
          path: `${at}.style`,
          message: `${named} is of type ${builtin.type}, but ${at} needs one of type ${roleType(role)}`,
        });
        continue;
      }
      schema = builtin.options;
      if (styles.has(folder) || unsound.has(folder)) {
        problems.push({
          path: at,
          message: `uses ${named}, so ${folder}/ is not used by anything`,
        });
      }
    }
    for (const issue of resolveOptions(schema, choice.options ?? {}).issues) {
      const key = `${at}.options.${issue.key}`;
      problems.push({
        path: key,
        message:
          issue.problem === 'unknown'
            ? 'is not an option of this style'
            : 'is not a value this option accepts',
      });
    }
    try {
      checkComponentTheme(mergeTheme(layout.theme, choice.theme), `${at}.theme`);
    } catch (error) {
      if (!(error instanceof Invalid)) throw error;
      const text = error.message;
      const split = text.indexOf(' must be ');
      problems.push({
        path: split === -1 ? `${at}.theme` : text.slice(0, split),
        message: split === -1 ? text : text.slice(split + 1),
      });
    }
  }
  return problems;
}

/**
 * What `layout.json` is warned of without being refused: a name that is a built-in look's (letter
 * case and spaces at the ends aside), under which the installed preset would be listed beside the
 * built-in one.
 */
export function layoutWarnings(layout: LayoutFile): FileProblem[] {
  const own = layout.name.trim().toLowerCase();
  const builtin = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.name.toLowerCase() === own);
  if (builtin === undefined) return [];
  return [
    {
      path: 'name',
      message: `is the name of the built-in look "${builtin.name}": the preset would be listed under the same name. Give the look a name of its own.`,
    },
  ];
}
