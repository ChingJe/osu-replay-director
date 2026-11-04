/**
 * Where in a project a file of the asset folder is used, in words the export dialog can show: a
 * layout element by its name ("My logo"), a clip of the time line by its track and start ("A2
 * Music · 0:10"), the thumbnail and the like by the part they are in. The main process does not
 * know the shape of a project, so this reads it as plain data: every place the hash is written is
 * named after the nearest enclosing object that has a name (or else an id), the file's own name
 * (an object naming the file, which has a `sha256`) not counting, so that the file's name is
 * never repeated as where it is used.
 */

/** The parts of a project outside the layout and the time line, by the key they sit under. */
const PARTS: Readonly<Record<string, string>> = {
  thumbnail: 'Thumbnail',
  youtube: 'YouTube text',
  scenes: 'Scene',
  theme: 'Theme',
};

/** Most uses told of one file. */
const MAX_USES = 5;

/** `ms` as minutes and seconds (`0:10`). */
function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, 60) : null;
}

/** The name of `record` (or else its id), unless it names a file. */
function labelOf(record: Record<string, unknown>): string | null {
  if (typeof record.sha256 === 'string') return null;
  return textOf(record.name) ?? textOf(record.id);
}

interface Context {
  /** What the place is called so far. */
  readonly label: string | null;
  /** The part of the project: a key of {@link PARTS}, the layout or the time line. */
  readonly part: string | null;
  /** The name of the track a clip is on. */
  readonly track: string | null;
}

/** The places `hash` is used in `project`, each once, in the order they come. */
export function usesOf(project: unknown, hash: string): string[] {
  const uses = new Set<string>();
  const walk = (value: unknown, context: Context, depth: number): void => {
    if (uses.size >= MAX_USES || depth > 64) return;
    if (typeof value === 'string') {
      if (!value.includes(hash)) return;
      const part = context.part === null ? null : PARTS[context.part];
      uses.add(context.label ?? part ?? 'The project');
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item, context, depth + 1);
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    const record = value as Record<string, unknown>;
    let here = context;
    // A track: its clips are named after it.
    if (Array.isArray(record.clips)) here = { ...here, track: labelOf(record) ?? here.track };
    // A clip of a track: by the track and where it starts.
    else if (typeof record.start === 'number' && context.track !== null) {
      here = { ...here, label: `${context.track} · ${clock(record.start)}` };
    } else {
      const own = labelOf(record);
      if (own !== null && depth > 0) here = { ...here, label: own };
    }
    for (const [key, child] of Object.entries(record)) {
      const part =
        context.part === null && (key in PARTS || key === 'layout' || key === 'timeline');
      walk(child, part ? { ...here, part: key } : here, depth + 1);
    }
  };
  walk(project, { label: null, part: null, track: null }, 0);
  return [...uses];
}
