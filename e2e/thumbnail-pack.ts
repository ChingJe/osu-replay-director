/**
 * A made-up style pack of a thumbnail (made in code; nothing of anyone else's), for the tests of
 * installing, choosing, drawing and removing a thumbnail style. It fills the picture with a
 * colour (an option), writes the title and the player large in white from the thumbnail's data,
 * and has a second option, the text's size.
 */
import { stylePackZip } from '../test-support/style-packs.ts';
import type { Manifest } from '../test-support/style-packs.ts';

/** What of the pack a test varies. */
export interface ThumbnailPackOptions {
  /** The pack's name part: the id is `example:thumbnail.<name>`; `probe` by default. */
  name?: string;
  version?: string;
  /** The colour the picture is filled with by default: `#2040c0`. */
  colour?: string;
}

/** The `style.json` of the pack. */
function thumbnailPackManifest(options: ThumbnailPackOptions = {}): Manifest {
  const { name = 'probe', version = '1.0.0', colour = '#2040c0' } = options;
  return {
    format: 'osu-replay-director/style',
    formatVersion: 1,
    id: `example:thumbnail.${name}`,
    type: 'thumbnail',
    name: `Probe ${name}`,
    version,
    author: 'example',
    license: 'CC0-1.0',
    box: { width: 1280, height: 720, resize: 'scale' },
    place: { x: 0, y: 0 },
    params: [
      { key: 'colour', kind: 'colour', label: 'Fill colour', default: colour },
      {
        key: 'size',
        kind: 'number',
        label: 'Text size',
        default: 120,
        min: 40,
        max: 200,
        step: 4,
        unit: 'px',
      },
    ],
    root: [
      { type: 'rect', id: 'fill', width: 1280, height: 720, fill: 'var(--colour)' },
      {
        type: 'text',
        id: 'title',
        text: '{token.title}',
        x: 40,
        y: 200,
        width: 1200,
        align: 'left',
        valign: 'top',
        font: 'inter',
        size: 'var(--size)',
        weight: 900,
        colour: '#ffffff',
      },
    ],
  };
}

/** The `.ordstyle` file of {@link thumbnailPackManifest}. */
export function thumbnailPackFile(options: ThumbnailPackOptions = {}): Buffer {
  return stylePackZip(thumbnailPackManifest(options));
}
