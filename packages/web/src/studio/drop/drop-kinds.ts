/**
 * What can be told of files dragged over the window before they are dropped. Chromium shows a
 * drag's items only as their count and the media type the system guesses from the extension (empty
 * for `.mkv` or `.osr` on some systems); names, sizes and lengths are not known until the drop.
 */

/** What a dragged file is taken for: by its media type, `unknown` when the type is empty or none of these. */
export type DraggedKind = 'picture' | 'video' | 'sound' | 'unknown';

/** The media type of the library's own drags (items of the Elements and Media tabs), which carry no files. */
const FILE_DRAG = 'Files';

/** Whether `data` is a drag of files from outside the page. */
export function carriesFiles(data: DataTransfer | null): boolean {
  return data?.types.includes(FILE_DRAG) ?? false;
}

/** The kind a media type stands for. */
export function kindOfType(type: string): DraggedKind {
  if (type.startsWith('image/')) return 'picture';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'sound';
  return 'unknown';
}

/** The kinds of the files in a drag, in the order dragged. */
export function draggedKinds(data: DataTransfer | null): DraggedKind[] {
  const kinds: DraggedKind[] = [];
  for (const item of data?.items ?? []) {
    if (item.kind === 'file') kinds.push(kindOfType(item.type));
  }
  return kinds;
}

/** Whether every file of the drag is a sound (it cannot be shown on the monitor). */
export function onlySounds(kinds: readonly DraggedKind[]): boolean {
  return kinds.length > 0 && kinds.every((kind) => kind === 'sound');
}
