import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { TEST_HOOKS_MARKER, testHooksRequested } from '../../scripts/test-hooks-marker.mjs';

/** The CSS target of the build (see `build.cssTarget` below): a Chromium that has `light-dark()`. */
const LIGHT_DARK_CSS_TARGET = 'chrome123';

// Port of the Vite dev server; the desktop dev script reads the same variable.
const webPort = Number(process.env.ORD_WEB_PORT) || 5173;

type Csp = Record<string, string[]>;

/**
 * Content Security Policy of the renderer: only the app itself, `ord:` (library
 * and skin files served by the main process), `blob:` and `data:`. Nothing is
 * ever loaded from the network.
 */
function productionCsp(inlineStyles: readonly string[] = []): Csp {
  const local = ["'self'", 'ord:', 'blob:', 'data:'];
  return {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    // The page's own inline style (the loading page in index.html), by its hash, nothing else inline.
    'style-src': ["'self'", ...inlineStyles.map(styleHash)],
    'img-src': local,
    'media-src': local,
    'connect-src': local,
    'font-src': ["'self'", 'ord:', 'data:'],
    'worker-src': ["'self'", 'blob:'],
    'object-src': ["'none'"],
    'frame-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
  };
}

/**
 * The dev server additionally needs inline styles (CSS hot reload) and its WebSocket; the page's
 * `ord://app/boot-theme.css` (the colour of the last run, which the desktop app serves to a page
 * from the dev server too) is allowed as a style.
 */
function developmentCsp(): Csp {
  const csp = productionCsp();
  csp['style-src'] = [...(csp['style-src'] ?? []), 'ord:', "'unsafe-inline'"];
  csp['connect-src'] = [...(csp['connect-src'] ?? []), `ws://127.0.0.1:${webPort}`];
  return csp;
}

/** The CSP source of an inline style with this content (`'sha256-…'`). */
function styleHash(content: string): string {
  return `'sha256-${createHash('sha256').update(content, 'utf8').digest('base64')}'`;
}

/** The contents of the `<style>` elements of `html`, byte for byte as the browser hashes them. */
function inlineStyles(html: string): string[] {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1] ?? '');
}

function serializeCsp(csp: Csp): string {
  return Object.entries(csp)
    .map(([directive, sources]) => `${directive} ${sources.join(' ')}`)
    .join('; ');
}

/** Injects the CSP as a `<meta>` tag, with the policy matching the current mode. */
function cspPlugin(): Plugin {
  let isDev = false;
  return {
    name: 'ord-csp',
    configResolved(config) {
      isDev = config.command === 'serve';
    },
    // After the other plugins: the hash is of the style as the build finally writes it. The
    // development server allows inline styles anyway (a hash would turn that off).
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return [
          {
            tag: 'meta',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              content: serializeCsp(isDev ? developmentCsp() : productionCsp(inlineStyles(html))),
            },
            injectTo: 'head-prepend',
          },
        ];
      },
    },
  };
}

/**
 * The pages: the main window's, the hidden render window's (it renders the exports) and the hidden
 * window of the command that draws a folder of styles.
 */
const pages = {
  main: fileURLToPath(new URL('index.html', import.meta.url)),
  export: fileURLToPath(new URL('export.html', import.meta.url)),
  stylePreview: fileURLToPath(new URL('style-preview.html', import.meta.url)),
};

/** The tiers of `src`'s folders (`folder-tiers.json`), lowest first; the lint checks the rest of the repo against it. */
const folderTiers = JSON.parse(
  readFileSync(fileURLToPath(new URL('folder-tiers.json', import.meta.url)), 'utf8'),
) as { tiers: { folders: string[]; interface?: boolean }[] };

/** The folders of the interface, which the render window's page must not contain. */
const INTERFACE_FOLDERS = folderTiers.tiers
  .filter((tier) => tier.interface === true)
  .flatMap((tier) => tier.folders);

/**
 * Fails the build when the render window's page contains a module of the interface. The lint
 * checks only direct imports between the folders; this sees everything the page bundles,
 * through the shared modules at the top of `src` too.
 */
function exportPageLayeringPlugin(): Plugin {
  const src = fileURLToPath(new URL('src/', import.meta.url)).replaceAll('\\', '/');
  const forbidden = INTERFACE_FOLDERS.map((folder) => `${src}${folder}/`);
  return {
    name: 'ord-export-page-layering',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks = new Map<
        string,
        { imports: string[]; dynamicImports: string[]; moduleIds: string[] }
      >();
      let entry: string | null = null;
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type !== 'chunk') continue;
        chunks.set(fileName, output);
        if (
          output.isEntry &&
          output.facadeModuleId?.replaceAll('\\', '/').endsWith('/export.html')
        ) {
          entry = fileName;
        }
      }
      if (entry === null) this.error("The render window's page (export.html) was not built.");
      const seen = new Set<string>();
      const offending = new Set<string>();
      const visit = (fileName: string): void => {
        const chunk = chunks.get(fileName);
        if (chunk === undefined || seen.has(fileName)) return;
        seen.add(fileName);
        for (const id of chunk.moduleIds) {
          const file = id.replaceAll('\\', '/');
          if (forbidden.some((folder) => file.startsWith(folder)))
            offending.add(file.slice(src.length));
        }
        for (const next of [...chunk.imports, ...chunk.dynamicImports]) visit(next);
      };
      visit(entry);
      if (offending.size > 0) {
        this.error(
          `The render window's page must not contain the interface, but it bundles: ${[...offending].join(', ')}`,
        );
      }
    },
  };
}

/** Marks the output as a build with the test hooks (the build empties its folder first). */
function testHooksMarkerPlugin(): Plugin {
  return {
    name: 'ord-test-hooks-marker',
    generateBundle() {
      if (testHooksRequested()) {
        this.emitFile({ type: 'asset', fileName: TEST_HOOKS_MARKER, source: '' });
      }
    },
  };
}

export default defineConfig({
  plugins: [cspPlugin(), exportPageLayeringPlugin(), testHooksMarkerPlugin()],
  define: {
    // The read-only test hook of the playback (`src/play/test-hook.ts`) is
    // only built in when asked for; the end-to-end tests build with it.
    __ORD_TEST_HOOKS__: JSON.stringify(testHooksRequested()),
  },
  server: {
    // Bind IPv4 explicitly: "localhost" may resolve to IPv6 and be unreachable.
    host: '127.0.0.1',
    port: webPort,
    strictPort: true,
  },
  // Auto is generated in a module worker (`src/playback/auto-worker.ts`).
  worker: {
    format: 'es',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // The app runs in the Chromium of Electron only. The default target would have the CSS
    // minifier rewrite `light-dark()`, which the stylesheets use for the two modes, into a form
    // that resolves where a token is declared instead of where it is used: the dark regions
    // would show the light colours. 123 is the first Chromium that has it.
    cssTarget: LIGHT_DARK_CSS_TARGET,
    // PixiJS alone is larger than the default warning threshold.
    chunkSizeWarningLimit: 2000,
    rolldownOptions: { input: pages },
  },
});
