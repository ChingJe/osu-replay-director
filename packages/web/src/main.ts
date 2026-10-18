// Temporary development page: shows what the desktop shell provides and
// proves the renderer can draw with WebGL under the app's security policy.
import './style.css';
// The CSP forbids eval(); this module swaps PixiJS's generated-code paths for
// eval-free ones. It must be imported before anything renders.
import 'pixi.js/unsafe-eval';
import type { IpcChannel, IpcRequest, IpcResponse, OrdBridge } from '@ord/core';
import { Application, Graphics, WebGLRenderer } from 'pixi.js';

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element #${id}`);
  return found as T;
}

function showError(message: string): void {
  const box = element<HTMLParagraphElement>('error');
  box.hidden = false;
  box.textContent = message;
}

function bridge(): OrdBridge {
  if (!window.ord) throw new Error('window.ord is missing: open this page inside the desktop app.');
  return window.ord;
}

/** Calls a channel and returns its value, or throws with the error message. */
async function call<C extends IpcChannel>(
  channel: C,
  request: IpcRequest<C>,
): Promise<IpcResponse<C>> {
  const result = await bridge().invoke(channel, request);
  if (!result.ok) throw new Error(`${channel}: ${result.error.code}: ${result.error.message}`);
  return result.value;
}

function fillList(list: HTMLElement, items: string[], empty: string): void {
  list.replaceChildren(
    ...(items.length > 0 ? items : [empty]).map((text) => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }),
  );
  list.dataset.state = 'ready';
  list.dataset.count = String(items.length);
}

async function showAppInfo(): Promise<void> {
  const info = await call('app.info', {});
  const list = element('app-info');
  for (const [field, value] of Object.entries(info)) {
    const target = list.querySelector<HTMLElement>(`[data-field="${field}"]`);
    if (target) target.textContent = String(value);
  }
  list.dataset.state = 'ready';
}

async function refreshLibrary(): Promise<void> {
  const [sets, skins] = await Promise.all([
    call('library.listBeatmapSets', {}),
    call('library.listSkins', {}),
  ]);
  fillList(
    element('beatmap-sets'),
    sets.map(
      (set) =>
        `${set.artist} - ${set.title} (${set.creator}) · ${set.difficulties.length} difficulties`,
    ),
    'No beatmap sets imported.',
  );
  fillList(
    element('skins'),
    skins.map(
      (skin) =>
        `${skin.name}${skin.author ? ` by ${skin.author}` : ''}${skin.builtin ? ' (built-in)' : ''}`,
    ),
    'No skins.',
  );
}

async function importPaths(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const results = await call('library.import', { paths });
  fillList(
    element('import-results'),
    results.map((result) =>
      result.ok
        ? `${result.path}: imported ${result.type} ${result.id}`
        : `${result.path}: ${result.error.message}`,
    ),
    'Nothing imported.',
  );
  await refreshLibrary();
}

function setUpImport(): void {
  element<HTMLButtonElement>('import-button').addEventListener('click', () => {
    void (async () => importPaths(await call('dialog.openImportFiles', {})))().catch(reportError);
  });

  // Dropping files anywhere in the window imports them.
  window.addEventListener('dragover', (event) => {
    event.preventDefault();
    document.body.classList.add('dragging');
  });
  window.addEventListener('dragleave', () => document.body.classList.remove('dragging'));
  window.addEventListener('drop', (event) => {
    event.preventDefault();
    document.body.classList.remove('dragging');
    const files = [...(event.dataTransfer?.files ?? [])];
    const paths = files.map((file) => bridge().pathForFile(file)).filter((path) => path !== '');
    importPaths(paths).catch(reportError);
  });
}

/** Draws a circle with PixiJS and records the colour of its centre pixel for automated checks. */
async function drawRendererCheck(): Promise<void> {
  const host = element('pixi');
  const width = 240;
  const height = 120;
  const app = new Application();
  await app.init({
    width,
    height,
    background: '#202030',
    preference: 'webgl',
    autoStart: false,
    resolution: 1,
  });
  host.append(app.canvas);
  app.stage.addChild(new Graphics().circle(width / 2, height / 2, 48).fill(0xff66aa));
  app.render();

  host.dataset.renderer = app.renderer.name;
  if (!(app.renderer instanceof WebGLRenderer))
    throw new Error(`Expected a WebGL renderer, got "${app.renderer.name}".`);

  // Read the pixel right after rendering, while the drawing buffer is still intact.
  const gl = app.renderer.gl;
  const pixel = new Uint8Array(4);
  gl.readPixels(width / 2, height / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  host.dataset.centerPixel = [...pixel].join(',');
  host.dataset.state = 'ready';
}

function reportError(error: unknown): void {
  showError(error instanceof Error ? error.message : String(error));
}

setUpImport();
showAppInfo().catch(reportError);
refreshLibrary().catch(reportError);
drawRendererCheck().catch((error: unknown) => {
  element('pixi').dataset.state = 'error';
  reportError(error);
});
