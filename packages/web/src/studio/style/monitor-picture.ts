/**
 * The picture of the studio's monitor, for the dialog that makes a new style folder to show what
 * the clips look like in the style chosen. The studio says where the picture is while it is
 * open; the dialog only reads it.
 */

let source: (() => HTMLCanvasElement | null) | null = null;

/** Sets where the monitor's picture is (null: there is none); returns what takes it back. */
export function setMonitorPicture(next: () => HTMLCanvasElement | null): () => void {
  source = next;
  return () => {
    if (source === next) source = null;
  };
}

/** The canvas the monitor draws on; null when there is none. */
export function monitorPicture(): HTMLCanvasElement | null {
  return source?.() ?? null;
}
