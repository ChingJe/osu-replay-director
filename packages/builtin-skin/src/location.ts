/**
 * Where the generated skins are stored: `skins/<style>/` in this package.
 *
 * The path is derived from this module's own location, so it is only right
 * for code run from the repository: this package's generator and the tests.
 * The application does not use this module; it is told where the skins are
 * (the desktop shell's app paths, which differ once packaged).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The package's root folder. */
export const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Folder with one sub-folder per built-in skin style. */
export const SKINS_DIR = path.join(PACKAGE_DIR, 'skins');

/** Folder with one sub-folder per built-in style that has pictures; made by the build, not kept. */
export const STYLES_DIR = path.join(PACKAGE_DIR, 'dist', 'styles');

export const SAMPLES_DIR = path.join(PACKAGE_DIR, 'samples');
