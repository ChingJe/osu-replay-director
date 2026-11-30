import type { Surface } from '../../../../test-support/look-request.ts';

// The sheets of the look checks: the pictures a run draws, each cut to what is drawn in it and
// laid out in labelled pages for a look at them. A page is a grid of cells in rows; the cells of
// a sheet are cut to what any of them draws, so they all have the same size and the grid is even.

/** The width a sheet is laid out in, the most it grows to and the room between the cells, pixels. */
const SHEET_WIDTH = 1920;
const SHEET_MAX_HEIGHT = 2600;
const GAP = 8;
const LABEL_HEIGHT = 22;
/** How wide a card's or thumbnail's cell is at most: the picture is cut to what is drawn and shrunk to this. */
const CELL_WIDTH = 940;
/** The part of a picture that has something drawn on it, and the picture cut to it. */
interface Cell {
  readonly label: string;
  readonly ground: string;
  /** The cut piece, and where it was in the whole picture. */
  readonly piece: HTMLCanvasElement;
  readonly x: number;
  readonly y: number;
  /** The surface the picture is of: a HUD element is shown as drawn, the others shrink to a cell's width. */
  readonly surface: Surface;
}

const sheets = new Map<string, Cell[]>();

/** The box of the pixels of `canvas` that are not transparent (the whole of it when it is all clear). */
function drawnBox(canvas: HTMLCanvasElement): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const { width, height } = canvas;
  const { data } = canvas
    .getContext('2d', { willReadFrequently: true })!
    .getImageData(0, 0, width, height);
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3]! === 0) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  if (right < 0) return { x: 0, y: 0, width, height };
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** Cuts `canvas` to what is drawn on it and puts it in the cell list of `sheet`. */
export function addCell(
  sheet: string,
  canvas: HTMLCanvasElement,
  label: string,
  ground: string,
  surface: Surface,
): void {
  const found = drawnBox(canvas);
  const piece = document.createElement('canvas');
  piece.width = found.width;
  piece.height = found.height;
  piece
    .getContext('2d')!
    .drawImage(
      canvas,
      found.x,
      found.y,
      found.width,
      found.height,
      0,
      0,
      found.width,
      found.height,
    );
  const cells = sheets.get(sheet) ?? [];
  cells.push({
    label,
    ground,
    piece,
    x: found.x,
    y: found.y,
    surface,
  });
  sheets.set(sheet, cells);
}

/** The pages of the sheet `name` as PNG data URLs, and forgets its cells. */
export function sheetPages(name: string): string[] {
  const cells = sheets.get(name) ?? [];
  sheets.delete(name);
  return cells.length === 0 ? [] : layOut(cells).map((page) => page.toDataURL('image/png'));
}

/** The cells of `cells` cut to what any of them draws, laid out in pages of up to {@link SHEET_MAX_HEIGHT}. */
function layOut(cells: readonly Cell[]): HTMLCanvasElement[] {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const cell of cells) {
    left = Math.min(left, cell.x);
    top = Math.min(top, cell.y);
    right = Math.max(right, cell.x + cell.piece.width);
    bottom = Math.max(bottom, cell.y + cell.piece.height);
  }
  const whole = { width: right - left, height: bottom - top };
  // A HUD element is shown as it is drawn; a card and a thumbnail shrink to a cell's width.
  const scale = cells[0]!.surface === 'hud' ? 1 : Math.min(1, CELL_WIDTH / whole.width);
  const cellWidth = Math.ceil(whole.width * scale);
  const cellHeight = Math.ceil(whole.height * scale) + LABEL_HEIGHT;
  const columns = Math.max(1, Math.floor((SHEET_WIDTH + GAP) / (cellWidth + GAP)));
  const rows = Math.max(1, Math.floor((SHEET_MAX_HEIGHT + GAP) / (cellHeight + GAP)));
  const pages: HTMLCanvasElement[] = [];
  for (let first = 0; first < cells.length; first += columns * rows) {
    const here = cells.slice(first, first + columns * rows);
    const page = document.createElement('canvas');
    const usedColumns = Math.min(columns, here.length);
    page.width = usedColumns * (cellWidth + GAP) - GAP;
    page.height = Math.ceil(here.length / columns) * (cellHeight + GAP) - GAP;
    const context = page.getContext('2d')!;
    context.fillStyle = '#6b6f78';
    context.fillRect(0, 0, page.width, page.height);
    here.forEach((cell, at) => {
      const x = (at % columns) * (cellWidth + GAP);
      const y = Math.floor(at / columns) * (cellHeight + GAP);
      context.fillStyle = cell.ground;
      context.fillRect(x, y + LABEL_HEIGHT, cellWidth, cellHeight - LABEL_HEIGHT);
      context.drawImage(
        cell.piece,
        x + (cell.x - left) * scale,
        y + LABEL_HEIGHT + (cell.y - top) * scale,
        cell.piece.width * scale,
        cell.piece.height * scale,
      );
      context.fillStyle = '#e9ebf0';
      context.font = '13px sans-serif';
      context.textBaseline = 'middle';
      context.fillText(cell.label, x + 4, y + LABEL_HEIGHT / 2, cellWidth - 8);
    });
    pages.push(page);
  }
  return pages;
}
