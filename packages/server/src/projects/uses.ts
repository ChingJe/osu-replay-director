/**
 * Where in a project a file of the asset folder is used, in words the export dialog can show
 * ("Element Logo", "Clip Long sound", "Thumbnail"). The main process does not know the shape of a
 * project, so this reads it as plain data: every place the hash is written is named after the
 * nearest enclosing object that has a name (or else an id), and the part of the project it lies
 * in (the layout's elements, the time line's clips, the thumbnail's elements).
 */

const KINDS: Readonly<Record<string, string>> = {
  layout: 'Element',
  timeline: 'Clip',
  thumbnail: 'Thumbnail',
  youtube: 'YouTube text',
  scenes: 'Scene',
  theme: 'Theme',
};

/** Most uses told of one file. */
const MAX_USES = 5;

function labelOf(value: Record<string, unknown>): string | null {
  for (const field of ['name', 'id']) {
    const text = value[field];
    if (typeof text === 'string' && text.trim() !== '') return text.trim().slice(0, 60);
  }
  return null;
}

/** The places `hash` is used in `project`, each once, in the order they come. */
export function usesOf(project: unknown, hash: string): string[] {
  const uses = new Set<string>();
  const walk = (value: unknown, part: string | null, label: string | null, depth: number): void => {
    if (uses.size >= MAX_USES || depth > 64) return;
    if (typeof value === 'string') {
      if (value.includes(hash)) {
        const kind = part === null ? 'Project' : (KINDS[part] ?? 'Project');
        uses.add(label === null ? kind : `${kind} ${label}`);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item, part, label, depth + 1);
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    const record = value as Record<string, unknown>;
    const own = labelOf(record) ?? label;
    for (const [key, child] of Object.entries(record)) {
      walk(child, part === null && key in KINDS ? key : part, own, depth + 1);
    }
  };
  walk(project, null, null, 0);
  return [...uses];
}
