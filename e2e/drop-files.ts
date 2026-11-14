// Helpers of the end-to-end tests that drag files from the desktop into the window. The files are
// real `File`s of the file system (put in a hidden file input, so that the preload can read their
// paths) and the drag is a sequence of `DragEvent`s with a `DataTransfer` that holds them, which is
// what the page receives from the system while a drag goes on.
import type { Page } from 'playwright';

/** The hidden input that holds the files of a drag, and where the page keeps them. */
const INPUT = 'e2e-drag-files';

/** Where a drag event is dispatched: viewport pixels. */
export interface DragPoint {
  x: number;
  y: number;
}

/** Starts a drag of the files at `paths` (the files are staged; nothing is dispatched yet). */
export async function pickUpFiles(page: Page, paths: string[]): Promise<void> {
  await page.evaluate((id) => {
    document.getElementById(id)?.remove();
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.id = id;
    input.hidden = true;
    document.body.append(input);
  }, INPUT);
  await page.setInputFiles(`#${INPUT}`, paths);
}

/** Dispatches a drag event of the files picked up to the element under `point`. */
async function dragEvent(
  page: Page,
  type: 'dragenter' | 'dragover' | 'dragleave' | 'drop',
  point: DragPoint,
): Promise<boolean> {
  return page.evaluate(
    ({ id, kind, x, y }) => {
      const input = document.getElementById(id) as HTMLInputElement;
      const data = new DataTransfer();
      for (const file of input.files ?? []) data.items.add(file);
      const target = document.elementFromPoint(x, y) ?? document.body;
      const event = new DragEvent(kind, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        dataTransfer: data,
      });
      target.dispatchEvent(event);
      // Whether the drop was allowed: the page cancelled the event.
      return event.defaultPrevented;
    },
    { id: INPUT, kind: type, x: point.x, y: point.y },
  );
}

/** Moves the picked up files over `point`; answers whether the page would accept a drop there. */
export async function dragOver(page: Page, point: DragPoint): Promise<boolean> {
  await dragEvent(page, 'dragenter', point);
  return dragEvent(page, 'dragover', point);
}

/** Lets the picked up files go at `point`. */
export async function letGo(page: Page, point: DragPoint): Promise<void> {
  await dragEvent(page, 'dragover', point);
  await dragEvent(page, 'drop', point);
  await page.evaluate((id) => document.getElementById(id)?.remove(), INPUT);
}

/** Takes the drag away without dropping (the pointer left the window). */
export async function dragAway(page: Page): Promise<void> {
  await page.evaluate((id) => {
    const input = document.getElementById(id) as HTMLInputElement | null;
    const data = new DataTransfer();
    for (const file of input?.files ?? []) data.items.add(file);
    window.dispatchEvent(
      new DragEvent('dragleave', { bubbles: true, cancelable: true, dataTransfer: data }),
    );
    input?.remove();
  }, INPUT);
}

/** The label next to the pointer while files are dragged; null when none is shown. */
export async function dropTip(page: Page): Promise<string | null> {
  return page.evaluate(
    () => document.querySelector('[data-studio="drop-tip"]')?.textContent ?? null,
  );
}

/** The center of the first element matching `selector`, in viewport pixels. */
export async function centreOf(page: Page, selector: string): Promise<DragPoint> {
  const box = await page.locator(selector).first().boundingBox();
  if (box === null) throw new Error(`${selector} has no box`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
