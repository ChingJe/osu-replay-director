// The `ord://` handler before the services exist: `ord://app/` is served at once, every other host
// waits for the services and is refused when they are not there in time.
import { handleOrdRequest } from './protocol.ts';
import type { OrdRequestOptions } from './protocol.ts';
import { StartupTimeoutError } from './startup-gate.ts';
import type { StartupGate } from './startup-gate.ts';

/** The page's file that gives the loading page the window's background and text colours (served by the main process, not a file of the build). */
export const BOOT_THEME_PATH = '/boot-theme.css';

export interface EarlyProtocolOptions {
  /** The built page's folder; null when a development server serves the page. */
  webDist: string | null;
  /** The background colour of the window (`#rrggbb`). */
  background(): string;
  /** The colour of the loading page's text (`#rrggbb`). */
  text(): string;
  services: StartupGate<OrdRequestOptions>;
  /** What is served instead of the services' files while it gives any. */
  instead?: () => OrdRequestOptions | undefined;
}

function textResponse(status: number, statusText: string, body: string, type: string): Response {
  return new Response(body, {
    status,
    statusText,
    headers: {
      'Content-Type': type,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/**
 * The options of a handler that serves the page's own files (`ord://app/`) and nothing else: the
 * other folders belong to the services.
 */
export function pageOnlyOptions(webDist: string | null): OrdRequestOptions {
  return {
    roots: {
      songs: '',
      skins: '',
      replays: '',
      builtinSkins: '',
      assets: '',
      pictures: '',
      local: null,
      app: webDist,
    },
  };
}

export function createEarlyProtocolHandler(
  options: EarlyProtocolOptions,
): (request: Request) => Promise<Response> {
  const pageOnly = pageOnlyOptions(options.webDist);
  return async (request) => {
    const url = new URL(request.url);
    const isPage = url.hostname === 'app';
    if (isPage && url.pathname === BOOT_THEME_PATH) {
      const look = `--boot-bg:${options.background()};--boot-fg:${options.text()}`;
      return textResponse(200, 'OK', `:root{${look}}\n`, 'text/css');
    }
    const services = options.instead?.() ?? options.services.current();
    if (services !== undefined) return handleOrdRequest(request, services);
    if (isPage) return handleOrdRequest(request, pageOnly);
    try {
      return handleOrdRequest(request, await options.services.wait());
    } catch (error) {
      if (!(error instanceof StartupTimeoutError)) throw error;
      return textResponse(
        503,
        'Service Unavailable',
        'The application is still starting.',
        'text/plain; charset=utf-8',
      );
    }
  };
}
