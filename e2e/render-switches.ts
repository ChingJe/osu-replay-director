// The switches of the render window's test hook (`packages/web/src/export/test-hook.ts`). They live
// in the render window's own storage: it has a session of its own, apart from the main window's.
import type { Page } from 'playwright';

/** A switch's value, or null to remove it. */
export type RenderSwitches = Readonly<Record<string, string | null>>;

function applySwitches(switches: RenderSwitches): void {
  if (!location.pathname.endsWith('/export.html')) return;
  for (const [key, value] of Object.entries(switches)) {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
}

/**
 * Sets `switches` in the render window there is and in every one made later (before its page's
 * own scripts run), so that the next jobs see them wherever they are drawn.
 */
export async function setRenderSwitches(page: Page, switches: RenderSwitches): Promise<void> {
  const context = page.context();
  await context.addInitScript(applySwitches, switches);
  for (const each of context.pages()) {
    if (!each.url().includes('/export.html')) continue;
    await each.evaluate(applySwitches, switches).catch((error: unknown) => {
      // The window may close while idle; the next one runs the script above.
      if (!each.isClosed()) throw error;
    });
  }
}
