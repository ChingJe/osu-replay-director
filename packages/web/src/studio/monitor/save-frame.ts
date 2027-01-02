import { removeForbiddenCharacters } from '@ord/core';
import type { AssetRef } from '@ord/core';
import { assetName, rememberAsset } from '../../assets/asset-catalogue.ts';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import type { ToastKind } from '../../messages.ts';
import { LaterEdit, mayApply } from '../../project/later-edit.ts';
import { putInProject } from '../../project/media-list.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { FramePicture } from '../preview/frame-picture.ts';
import { LONG_NOTICE_MS } from '../../ui/long-notice.ts';
import { UNDO_OFFER_MS } from '../../ui/toast.ts';
import type { ToastOptions } from '../../ui/toast.ts';

/** Bytes of UTF-8 of the longest title in a name: with the time, a number and `.png`, a file name may have 255. */
const MAX_TITLE_BYTES = 220;
const NOTED_WARNINGS = 3;

function shortTitle(title: string): string {
  const clean = removeForbiddenCharacters(title).replace(/\s+/g, ' ').trim();
  const encoder = new TextEncoder();
  let kept = '';
  let bytes = 0;
  for (const character of clean) {
    bytes += encoder.encode(character).length;
    if (bytes > MAX_TITLE_BYTES) break;
    kept += character;
  }
  return kept.trim();
}

/** `1m02-345 Song.png` for video time `ms`, with a number when `taken` has it. */
export function frameName(ms: number, title: string, taken: readonly string[]): string {
  const total = Math.max(0, Math.round(ms));
  const seconds = ((total % 60_000) / 1000).toFixed(3).replace('.', '-').padStart(6, '0');
  const base = `${Math.floor(total / 60_000)}m${seconds} ${shortTitle(title)}`.trim();
  let name = `${base}.png`;
  for (let number = 2; taken.includes(name); number++) name = `${base} (${number}).png`;
  return name;
}

export interface FrameSaverHost {
  readonly state: StudioState;
  shown(): boolean;
  title(): string;
  /**
   * Pauses, and draws the frame at the playhead (`ms`, video time); null while the preview is not
   * ready, and its picture when the preview was made again meanwhile.
   */
  draw(): { readonly ms: number; readonly picture: Promise<FramePicture | null> } | null;
  busy(on: boolean): void;
  /** Called before the file is in the project's media. */
  arrived(sha256: string): void;
  use(picture: AssetRef): void;
  toast(message: string, kind?: ToastKind, options?: ToastOptions): void;
}

export class FrameSaver {
  private readonly host: FrameSaverHost;
  private saving = false;

  constructor(host: FrameSaverHost) {
    this.host = host;
  }

  async save(): Promise<void> {
    if (this.saving || !this.host.shown()) return;
    if (document.querySelector('dialog[open]') !== null) return;
    const drawn = this.host.draw();
    if (drawn === null) {
      this.host.toast('The preview is not ready yet. Save the frame in a moment.');
      return;
    }
    this.saving = true;
    this.host.busy(true);
    const work = new LaterEdit(this.host.state);
    try {
      await this.keep(work, drawn.ms, await drawn.picture);
    } catch (error) {
      if (work.status === 'closed') return;
      console.error('The frame could not be saved:', error);
      this.host.toast(`The frame could not be saved: ${describeError(error)}`, 'error');
    } finally {
      this.saving = false;
      this.host.busy(false);
    }
  }

  private async keep(work: LaterEdit, ms: number, drawn: FramePicture | null): Promise<void> {
    if (work.status === 'closed') return;
    if (drawn === null) throw new Error('The preview changed. Save the frame again.');
    const { host } = this;
    const { state } = host;
    const taken = state.committed.media.map((asset) => assetName(asset.sha256));
    const added = await call('assets.addPicture', {
      png: drawn.png,
      name: frameName(ms, host.title(), taken),
    });
    rememberAsset(added);
    if (!(await mayApply(work, added.name, (text, kind) => host.toast(text, kind), 'imported')))
      return;
    host.arrived(added.sha256);
    putInProject(state, added, (text, kind) => host.toast(text, kind));
    const picture = state.committed.media.find((asset) => asset.sha256 === added.sha256);
    // The list was full, which was told.
    if (picture === undefined) return;
    const { warnings } = drawn;
    const action = {
      label: 'Use in thumbnail',
      run: () => {
        if (work.status === 'here' && !state.dragging) host.use(picture);
      },
    };
    if (warnings.length === 0) {
      host.toast('Frame saved to Media', 'success', { durationMs: UNDO_OFFER_MS, action });
      return;
    }
    host.toast(savedWithout(warnings), 'warning', {
      durationMs: LONG_NOTICE_MS,
      inPage: true,
      action,
    });
  }
}

/** One notice, not one for each warning: the monitor's slot shows the last toast alone. */
function savedWithout(warnings: readonly string[]): string {
  const listed = warnings.slice(0, NOTED_WARNINGS).join(' ');
  const more = warnings.length - NOTED_WARNINGS;
  return `Frame saved to Media. ${listed}${more > 0 ? ` And ${more} more.` : ''}`;
}
