// The entry point of the hidden render window: it renders exports, and shows nothing. It
// imports none of the interface (the screens, `ui/`, `export-ui/`, `help/`); the build fails
// if anything it imports, however indirectly, does (see `vite.config.ts`).
import './fonts.css';
// The CSP forbids eval(); this module swaps PixiJS's generated-code paths for
// eval-free ones. It must be imported before anything renders.
import 'pixi.js/unsafe-eval';
import { startExportMode } from './export/export-mode.ts';

void startExportMode().catch((error: unknown) => {
  console.error('The export mode could not start:', error);
});
