/** URL of the app's own page when it is served by the main process. */
const PRODUCTION_APP_URL = 'ord://app/index.html';

/** The page of each window: the main window's, and the hidden render window's (the exports). */
export interface AppPages {
  main: string;
  render: string;
  /** The hidden window that draws a folder of styles for the command line. */
  stylePreview: string;
}

/** The pages, served by the main process or, in development, by the dev server. */
export function appPages(devServer: URL | null): AppPages {
  const main = devServer ? devServer.href : PRODUCTION_APP_URL;
  return {
    main,
    render: new URL('export.html', main).href,
    stylePreview: new URL('style-preview.html', main).href,
  };
}

/**
 * Validates the dev server URL given through the environment: only an
 * `http:` URL on the loopback interface is accepted.
 */
export function parseDevServerUrl(value: string | undefined): URL | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('ORD_DEV_SERVER_URL is not a valid URL.');
  }
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error('ORD_DEV_SERVER_URL must be an http:// URL on the local machine.');
  }
  return url;
}

/**
 * True when `url` belongs to the app's own pages: the dev server origin in
 * development, `ord://app/` otherwise. Used to decide which frames may call
 * IPC and where the window may navigate.
 */
export function isAppUrl(url: string, devServer: URL | null): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (devServer) return parsed.origin === devServer.origin;
  return (
    parsed.protocol === 'ord:' &&
    parsed.host === 'app' &&
    parsed.username === '' &&
    parsed.port === ''
  );
}

/** True for links that may be opened in the user's browser. */
export function isExternalLinkAllowed(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}
