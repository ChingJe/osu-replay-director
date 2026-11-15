// The entry point of the hidden render window: it renders exports, and shows nothing. It
// imports none of the interface folders (the interface tiers of `folder-tiers.json`); the build fails
// if anything it imports, however indirectly, does (see `vite.config.ts`).
import './fonts.css';
// The CSP forbids eval(); this module swaps PixiJS's generated-code paths for
// eval-free ones. It must be imported before anything renders.
import 'pixi.js/unsafe-eval';
import { startExportPage } from './export/export-page.ts';
import { logToApp, logUncaughtErrors } from './page-log.ts';

logUncaughtErrors();
void startExportPage().catch((error: unknown) => {
  console.error('The export page could not start:', error);
  logToApp('error', 'The export page could not start.', error);
});
