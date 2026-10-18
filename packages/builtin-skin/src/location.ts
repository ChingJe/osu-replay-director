/**
 * Where the generated skins are stored: `skins/<style>/` in this package.
 *
 * The path is derived from this module's own location, so the module must be
 * loaded from this package's folder. A bundler must keep it external (the
 * desktop build does), or the path would point next to the bundle instead.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The package's root folder. */
export const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Folder with one sub-folder per built-in skin style. */
export const SKINS_DIR = path.join(PACKAGE_DIR, 'skins');
