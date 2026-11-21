/** Fetching the files the page reads (`ord://` URLs), with failed responses as errors. */

/** Fetches a URL; rejects on network errors and on responses that are not 2xx. */
export async function fetchOk(url: string, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(url, signal === undefined ? {} : { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response;
}

/** Fetches a URL as bytes; rejects like {@link fetchOk}. */
export async function fetchBytes(url: string): Promise<ArrayBuffer> {
  return (await fetchOk(url)).arrayBuffer();
}

/** Fetches a URL as text; rejects like {@link fetchOk}. */
export async function fetchText(url: string): Promise<string> {
  return (await fetchOk(url)).text();
}
