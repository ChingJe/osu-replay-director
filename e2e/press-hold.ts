// Helpers of the tests that press a button right after a field was typed in: the press is held
// down while the panel gets the frames it draws in, as a person's press lasts, and the dialog the
// button opens is a stand-in that counts how often it was asked for.
import type { ElectronApplication, Page } from 'playwright';

/** Replaces the open dialog of the app with one that answers "cancelled" and counts the asks. */
export async function countOpenDialogs(app: ElectronApplication): Promise<() => Promise<number>> {
  await app.evaluate(({ dialog }) => {
    const asked = globalThis as { __openDialogAsked?: number };
    asked.__openDialogAsked = 0;
    dialog.showOpenDialog = (async () => {
      asked.__openDialogAsked = (asked.__openDialogAsked ?? 0) + 1;
      return { canceled: true, filePaths: [] };
    }) as typeof dialog.showOpenDialog;
  });
  return () =>
    app.evaluate(() => (globalThis as { __openDialogAsked?: number }).__openDialogAsked ?? 0);
}

/**
 * Presses the main button over `selector`, runs `whileDown` (what the press causes: the field
 * left is committed), lets the page draw `frames` frames and lets go. A click is made only when
 * the element under the pointer at the release is the one the press began on.
 */
export async function pressHeld(
  page: Page,
  selector: string,
  whileDown: () => Promise<void>,
  frames = 6,
): Promise<void> {
  // A control scrolled out of its panel's view would leave the press on what covers it.
  await page.locator(selector).scrollIntoViewIfNeeded();
  const box = (await page.locator(selector).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await whileDown();
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let left = count;
        const tick = (): void => (--left === 0 ? resolve() : void requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    frames,
  );
  await page.mouse.up();
}
