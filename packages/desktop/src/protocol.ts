/**
 * Serves `ord://` requests from disk. The URL-to-file mapping and all of its
 * safety checks live in `@ord/server` (`resolveOrdUrl`); this module turns the
 * result into a fetch `Response`, with byte-range support so that media
 * elements can seek.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { MAX_BEATMAP_FILE_BYTES, contentTypeFor, parseRange, resolveOrdUrl } from '@ord/server';
import type { DirectoryListings, OrdRoots } from '@ord/server';

const STATUS_TEXT: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  405: 'Method Not Allowed',
  416: 'Range Not Satisfiable',
};

function commonHeaders(): Headers {
  return new Headers({
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-cache',
  });
}

function errorResponse(status: number, extraHeaders: Record<string, string> = {}): Response {
  const headers = commonHeaders();
  headers.set('Content-Type', 'text/plain; charset=utf-8');
  for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);
  // The body never echoes the URL or any file system path.
  return new Response(STATUS_TEXT[status] ?? 'Error', { status, headers });
}

export interface OrdRequestOptions {
  roots: OrdRoots;
  /** Long-lived cache of directory listings; cleared by the owner when the library changes. */
  listings?: DirectoryListings;
  /** Called for rejected requests (403), for logging. */
  onRejected?: (url: string, reason: string) => void;
  /** Called with the host (`asset`, `media-index`…) and the bytes of each answer that carries a file (the tests count what is read). */
  onServed?: (host: string, bytes: number) => void;
}

export async function handleOrdRequest(
  request: Request,
  options: OrdRequestOptions,
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return errorResponse(405, { Allow: 'GET, HEAD' });
  }

  const resolution = await resolveOrdUrl(request.url, options.roots, options.listings);
  if (!resolution.ok) {
    if (resolution.status === 403) options.onRejected?.(request.url, resolution.reason);
    // Peaks not kept yet are normal: an empty answer, not an error the console reports.
    if (resolution.status === 404 && new URL(request.url).hostname === 'media-peaks') {
      return new Response(null, { status: 204, headers: commonHeaders() });
    }
    if (resolution.status === 422) {
      // The reason a media file cannot be played is a sentence for the user, with no path in it.
      const headers = commonHeaders();
      headers.set('Content-Type', 'text/plain; charset=utf-8');
      return new Response(resolution.reason, { status: 422, headers });
    }
    return errorResponse(resolution.status);
  }

  let size: number;
  try {
    size = (await stat(resolution.filePath)).size;
  } catch {
    return errorResponse(404);
  }

  // The page parses a difficulty it fetches: one of an osu! folder of the user is not scanned
  // (and capped) like an imported one, so the cap is applied to every file asked for as one.
  if (/\.osu$/i.test(new URL(request.url).pathname) && size > MAX_BEATMAP_FILE_BYTES) {
    const headers = commonHeaders();
    headers.set('Content-Type', 'text/plain; charset=utf-8');
    return new Response('A beatmap file is too large to be read.', { status: 422, headers });
  }

  const range = parseRange(request.headers.get('Range'), size);
  if (range === 'unsatisfiable') return errorResponse(416, { 'Content-Range': `bytes */${size}` });

  const headers = commonHeaders();
  headers.set('Content-Type', contentTypeFor(resolution.filePath));
  headers.set('Accept-Ranges', 'bytes');
  const start = range?.start ?? 0;
  const end = range?.end ?? size - 1;
  headers.set('Content-Length', String(Math.max(0, end - start + 1)));
  if (range) headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  const status = range ? 206 : 200;

  options.onServed?.(
    new URL(request.url).hostname,
    request.method === 'HEAD' ? 0 : end - start + 1,
  );
  if (request.method === 'HEAD' || size === 0) return new Response(null, { status, headers });
  const stream = Readable.toWeb(
    createReadStream(resolution.filePath, { start, end }),
  ) as ReadableStream<Uint8Array>;
  return new Response(stream, { status, headers });
}
