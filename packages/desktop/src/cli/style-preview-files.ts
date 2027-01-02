// What the page of `--style-preview` reads: itself, the styles drawn, from memory, and the files
// of the built-in styles that a previewed style uses.

import { pageOnlyOptions } from '../app/early-protocol.ts';
import { handleOrdRequest } from '../app/protocol.ts';
import type { PreviewPlan } from './style-preview-job.ts';
import type { StyleHost } from './style-run.ts';

function styleResponse(served: PreviewPlan['served'], url: URL): Response {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
  const [, hash, ...rest] = url.pathname.split('/');
  const file = served.get(hash ?? '')?.files.get(decodeURIComponent(rest.join('/')));
  if (file === undefined) return new Response(null, { status: 404, headers });
  return new Response(new Uint8Array(file), { status: 200, headers });
}

export function previewFiles(
  served: PreviewPlan['served'],
  { webDist, builtinStyles }: Pick<StyleHost, 'webDist' | 'builtinStyles'>,
): (request: Request) => Promise<Response> {
  const files = { roots: { ...pageOnlyOptions(webDist).roots, builtinStyles } };
  return async (request) => {
    const url = new URL(request.url);
    if (url.hostname === 'style') return styleResponse(served, url);
    if (url.hostname === 'app' || url.hostname === 'builtin') {
      return handleOrdRequest(request, files);
    }
    return new Response(null, { status: 404 });
  };
}
