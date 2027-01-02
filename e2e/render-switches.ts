// The switches of the render window's test hook (`packages/web/src/export/test-hook.ts`). They live
// in the render window's own storage: it has a session of its own, apart from the main window's.
import type { BrowserContext, ElectronApplication, Page } from 'playwright';

/** A switch's value, or null to remove it. */
export type RenderSwitches = Readonly<Record<string, string | null>>;

function applySwitches(switches: RenderSwitches): void {
  if (!location.pathname.endsWith('/export.html')) return;
  for (const [key, value] of Object.entries(switches)) {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
}

const apps = new WeakMap<BrowserContext, ElectronApplication>();

/** Lets `setRenderSwitches` reach every window of `app` from any of its pages. */
export function allowRenderSwitches(app: ElectronApplication): void {
  apps.set(app.context(), app);
}

/**
 * Sets `switches` in the render window there is and in every one made later (before its page's
 * own scripts run), so that the next jobs see them wherever they are drawn.
 */
export async function setRenderSwitches(page: Page, switches: RenderSwitches): Promise<void> {
  const context = page.context();
  const app = apps.get(context);
  if (app === undefined) throw new Error('The page is not of an app that launchApp started');
  await context.addInitScript(applySwitches, switches);
  // Playwright lists a window only some time after it was made, and the script above may have come
  // too late for it: the main process knows them all.
  const script = `(${applySwitches.toString()})(${JSON.stringify(switches)})`;
  await app.evaluate(async ({ session, webContents }, code) => {
    const render = session.fromPartition('render');
    const open = webContents.getAllWebContents().filter((each) => each.session === render);
    await Promise.all(
      open.map((each) => {
        const closed = new Promise<void>((resolve) => each.once('destroyed', () => resolve()));
        return Promise.race([each.executeJavaScript(code), closed]);
      }),
    );
  }, script);
}
