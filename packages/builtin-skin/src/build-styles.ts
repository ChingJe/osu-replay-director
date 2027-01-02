/** Makes the pictures of the built-in styles in `dist/styles/`: `node src/build-styles.ts`. */

import { buildStylePictures } from './characters/build.ts';
import { STYLES_DIR } from './location.ts';

const started = performance.now();
const written = buildStylePictures({ folder: STYLES_DIR });
const seconds = ((performance.now() - started) / 1000).toFixed(1);
console.log(
  written === 0
    ? 'The pictures of the built-in styles are up to date.'
    : `Drew ${written} pictures of the built-in styles (${seconds} s).`,
);
