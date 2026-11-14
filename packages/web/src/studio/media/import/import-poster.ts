/**
 * The picture of a file in the import panel: a thumbnail when the file is already in the library
 * (it was linked from the same place before, so the page can read it), else the icon of its kind.
 * A file that is not in the library yet cannot be read by the page, so it has no thumbnail until
 * it is imported.
 */

import type { MediaInspection } from '@ord/core';
import { el } from '../../../dom.ts';
import { videoThumbnail } from '../../../assets/video-files.ts';
import { icon } from '../../../ui/icons.ts';
import type { IconName } from '../../../ui/icons.ts';

const KIND_ICONS: Readonly<Record<MediaInspection['kind'], IconName>> = {
  video: 'film',
  audio: 'music',
  image: 'image',
  library: 'folder',
  other: 'film',
};

/** What fills the picture box of `inspection`. */
export function poster(inspection: MediaInspection): Element {
  const { existing, kind } = inspection;
  if (existing !== null && kind === 'video') return videoThumbnail(existing);
  if (existing !== null && kind === 'image') {
    return el('img', { attrs: { src: `ord://asset/${existing}`, alt: '', draggable: 'false' } });
  }
  return icon(KIND_ICONS[kind], 'lg');
}
