/**
 * `--style-preview`: draws the styles of a folder (or of a `.ordstyle` file) with the renderer the
 * studio uses, from made-up data, and writes the pictures. A hidden window loads the preview page
 * (`style-preview.html`), which draws every state of every style that passed the check and says
 * which texts do not fit or overlap; the main process serves the styles' own pictures and fonts
 * from memory (`ord://style/<hash>/…`), so nothing but the page's files is read while it draws.
 * The window has no preload and no access to the application's services; the process holds
 * neither the library, the settings nor the single-instance lock.
 */

import path from 'node:path';
import { BrowserWindow, protocol } from 'electron';
import { toPreviewJson } from '@ord/core/style-commands';
import { checkStyleTarget, folderProblemText } from '@ord/server';
import type { StyleCheck } from '@ord/server';
import { appPages } from '../app/app-url.ts';
import { pageOnlyOptions } from '../app/early-protocol.ts';
import { handleOrdRequest } from '../app/protocol.ts';
import { CLI_EXIT_CODES } from './cli.ts';
import type { StyleCommand } from './cli.ts';
import { OutputRefused, writePictures } from './preview-output.ts';
import type { Picture } from './preview-output.ts';
import { previewPlan } from './style-preview-job.ts';
import type { PreviewPlan } from './style-preview-job.ts';
import type { StyleHost } from './style-run.ts';
import {
  backgroundWindowsRequested,
  invisibleWindowOptions,
} from '../windows/background-windows.ts';
import { targetProblem } from './style-cli.ts';
import type { OsuRule, StyleIo } from './style-cli.ts';

type Preview = Extract<StyleCommand, { kind: 'style-preview' }>;

/** How long the page may take to load and start, and to draw everything, ms. */
const PAGE_START_MS = 30_000;
const DRAW_MS = 300_000;

/** What the page answers (see `preview-page.ts`). */
interface PageAnswer {
  pictures: {
    style: string;
    state: string;
    moment: string;
    png: string;
    findings: { rule: string; text: string }[];
  }[];
  whole: string | null;
  problems: string[];
}

/** The folder a style's pictures go to: its key with the slashes made flat. */
function folderOf(key: string): string {
  return key.replaceAll('/', '-');
}

/** The bytes of a PNG data URL. */
function pngBytes(url: string): Buffer {
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

/** The answer of `ord://style/<hash>/<file>`: a file of a style, from memory. */
function styleResponse(plan: PreviewPlan, url: URL): Response {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
  const [, hash, ...rest] = url.pathname.split('/');
  const file = plan.served.get(hash ?? '')?.files.get(decodeURIComponent(rest.join('/')));
  if (file === undefined) return new Response(null, { status: 404, headers });
  return new Response(new Uint8Array(file), { status: 200, headers });
}

function installProtocol(plan: PreviewPlan, webDist: string | null): void {
  const pages = pageOnlyOptions(webDist);
  protocol.handle('ord', (request) => {
    const url = new URL(request.url);
    if (url.hostname === 'style') return styleResponse(plan, url);
    if (url.hostname === 'app') return handleOrdRequest(request, pages);
    return new Response(null, { status: 404 });
  });
}

/** Waits until `window.ordStylePreview` exists in the page, or `PAGE_START_MS` have passed. */
async function pageReady(window: BrowserWindow): Promise<void> {
  const deadline = Date.now() + PAGE_START_MS;
  while (Date.now() < deadline) {
    if (window.isDestroyed()) throw new Error('The preview window closed.');
    const there = await window.webContents
      .executeJavaScript("typeof window.ordStylePreview === 'object'")
      .catch(() => false);
    if (there === true) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('The preview page did not start.');
}

async function draw(plan: PreviewPlan, host: StyleHost): Promise<PageAnswer> {
  const window = new BrowserWindow({
    width: 320,
    height: 180,
    show: false,
    ...invisibleWindowOptions(backgroundWindowsRequested(host.packaged, process.env), 320, 180),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    await window.loadURL(appPages(host.devServer).stylePreview);
    await pageReady(window);
    const text = JSON.stringify(toPreviewJson(plan.job));
    const run = window.webContents.executeJavaScript(`window.ordStylePreview.drawJson(${text})`);
    // A page whose process is gone never answers: it ends the wait at once.
    const gone = new Promise<never>((_resolve, reject) => {
      window.webContents.once('render-process-gone', (_event, details) =>
        reject(new Error(`The preview window stopped (${details.reason}).`)),
      );
    });
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('The preview took too long to draw.')), DRAW_MS);
    });
    try {
      return (await Promise.race([run, late, gone])) as PageAnswer;
    } finally {
      clearTimeout(timer);
    }
  } finally {
    if (!window.isDestroyed()) window.destroy();
  }
}

/** Where the pictures go when `--out` is not given: beside the target, named after it. */
function defaultOut(target: string): string {
  const trimmed = target.replace(/[\\/]+$/, '');
  return `${trimmed.replace(/\.(ordstyle|ordlayout)$/i, '')}-preview`;
}

/**
 * `--style-preview`: 0 when the styles are sound and drawn, 1 when the check found problems (the
 * styles that passed are still drawn), 2 when the target cannot be read or has nothing to draw.
 */
export async function runStylePreview(
  command: Preview,
  host: StyleHost & { osuFolders: OsuRule },
  io: StyleIo,
): Promise<number> {
  const out = path.resolve(command.out ?? defaultOut(command.target));
  let check: StyleCheck;
  let place = command.target;
  try {
    check = await checkStyleTarget(command.target, true);
    place = out;
    await host.osuFolders.refuse(out);
  } catch (error) {
    const message = targetProblem(error);
    if (message === null) throw error;
    io.stderr(`${place}: ${message}`);
    return CLI_EXIT_CODES.usage;
  }
  const { folder } = check;
  const plan = folder === undefined ? null : previewPlan(folder, command.only);
  if (plan === null || plan.job.cases.length === 0) {
    if (check.problems.length > 0) {
      for (const problem of check.problems) io.stdout(folderProblemText(problem));
      return CLI_EXIT_CODES.failed;
    }
    io.stderr(
      command.only === null
        ? `${command.target}: there is no style to draw.`
        : `${command.target}: there is no style of type ${command.only} to draw.`,
    );
    return CLI_EXIT_CODES.usage;
  }
  installProtocol(plan, host.webDist);
  const answer = await draw(plan, host);
  const pictures: Picture[] = answer.pictures.map((picture) => {
    const name =
      picture.moment === 'still' || picture.moment === picture.state
        ? picture.state
        : `${picture.state}-${picture.moment}`;
    return { file: `${folderOf(picture.style)}/${name}.png`, bytes: pngBytes(picture.png) };
  });
  if (answer.whole !== null) pictures.push({ file: 'whole.png', bytes: pngBytes(answer.whole) });
  let files: string[];
  try {
    files = await writePictures(out, path.resolve(command.target), pictures);
  } catch (error) {
    if (!(error instanceof OutputRefused)) throw error;
    io.stderr(error.message);
    return CLI_EXIT_CODES.usage;
  }
  const findings = answer.pictures.flatMap((picture) =>
    picture.findings.map((finding) => ({
      style: picture.style,
      state: picture.state,
      rule: finding.rule,
      text: finding.text,
    })),
  );
  const sound = check.problems.length === 0 && answer.problems.length === 0;
  if (command.json) {
    io.stdout(
      JSON.stringify({
        type: 'preview',
        target: command.target,
        out,
        ok: sound,
        files,
        problems: check.problems.map((problem) => ({
          file: problem.file,
          path: problem.path,
          message: problem.message,
          text: folderProblemText(problem),
        })),
        drawProblems: answer.problems,
        findings,
      }),
    );
  } else {
    for (const problem of check.problems) io.stdout(folderProblemText(problem));
    for (const line of answer.problems) io.stdout(`Not drawn: ${line}`);
    io.stdout(`Drew ${files.length} pictures into ${out}`);
    for (const finding of findings) {
      io.stdout(`${finding.style}, ${finding.state}: ${finding.rule}: ${finding.text}`);
    }
    if (findings.length === 0) io.stdout('No text is too large for its place or overlaps another.');
  }
  return sound ? CLI_EXIT_CODES.ok : CLI_EXIT_CODES.failed;
}
