const PRODUCTION_APP_URL = 'ord://app/index.html';

export interface AppPages {
  main: string;
  render: string;
  stylePreview: string;
}

export function appPages(devServer: URL | null): AppPages {
  const main = devServer ? devServer.href : PRODUCTION_APP_URL;
  return {
    main,
    render: new URL('export.html', main).href,
    stylePreview: new URL('style-preview.html', main).href,
  };
}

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

/** Decides which frames may call IPC and where a window may navigate. */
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

export function isExternalLinkAllowed(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}
