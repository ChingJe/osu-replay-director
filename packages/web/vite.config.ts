import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

// Port of the Vite dev server; the desktop dev script reads the same variable.
const webPort = Number(process.env.ORD_WEB_PORT) || 5173;

type Csp = Record<string, string[]>;

/**
 * Content Security Policy of the renderer: only the app itself, `ord:` (library
 * and skin files served by the main process), `blob:` and `data:`. Nothing is
 * ever loaded from the network.
 */
function productionCsp(): Csp {
  const local = ["'self'", 'ord:', 'blob:', 'data:'];
  return {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src': ["'self'"],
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

/** The dev server additionally needs inline styles (CSS hot reload) and its WebSocket. */
function developmentCsp(): Csp {
  const csp = productionCsp();
  csp['style-src'] = [...(csp['style-src'] ?? []), "'unsafe-inline'"];
  csp['connect-src'] = [...(csp['connect-src'] ?? []), `ws://127.0.0.1:${webPort}`];
  return csp;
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
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: serializeCsp(isDev ? developmentCsp() : productionCsp()),
          },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

export default defineConfig({
  plugins: [cspPlugin()],
  define: {
    // The read-only test hook of the playback (`src/play/test-hook.ts`) is
    // only built in when asked for; the end-to-end tests build with it.
    __ORD_TEST_HOOKS__: JSON.stringify(process.env.ORD_TEST_HOOKS === '1'),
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
    // PixiJS alone is larger than the default warning threshold.
    chunkSizeWarningLimit: 2000,
  },
});
