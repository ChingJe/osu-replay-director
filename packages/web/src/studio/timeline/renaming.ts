/**
 * Typing the name of a track or group in its header: a double press on the name starts it, Enter
 * or leaving the field keeps the name, Esc keeps the old one. The header's volume field, which
 * lives in the same rows, is read here too.
 */

import type { StudioState } from '../../project/studio-state.ts';
import { parseDb } from '../mixer/mixer-model.ts';
import { renameTrackOrGroup, setTrackVolume } from './head-actions.ts';

export interface RenamingHost {
  readonly state: StudioState;
  /** Draws the rows again (the name field is drawn in place of the name). */
  render(): void;
  /** Whether the rows are being drawn (a field taken out of the page tells of its lost focus then). */
  rendering(): boolean;
}

export class Renaming {
  private readonly host: RenamingHost;
  /** The track or group whose name is being typed; null for none. */
  private current: string | null = null;

  constructor(host: RenamingHost) {
    this.host = host;
  }

  get id(): string | null {
    return this.current;
  }

  /** Starts typing the name of the track or group `id`. */
  start(id: string): void {
    this.current = id;
    this.host.render();
  }

  /** A double press on a name in a header starts typing it. */
  doubleClick(event: MouseEvent): void {
    const name = (event.target as HTMLElement).closest<HTMLElement>('[data-act^="rename"]');
    if (name === null) return;
    const head = name.closest<HTMLElement>('[data-track], [data-group-head]')!;
    this.start(head.dataset.track ?? head.dataset.groupHead!);
  }

  private finish(input: HTMLInputElement, keep: boolean): void {
    const id = this.current;
    this.current = null;
    if (id !== null && keep) renameTrackOrGroup(this.host.state, id, input.value);
    this.host.render();
  }

  key(event: KeyboardEvent): void {
    const input = event.target as HTMLInputElement;
    if (!input.classList?.contains('tl-rename')) return;
    event.stopPropagation();
    if (event.key === 'Enter') this.finish(input, true);
    else if (event.key === 'Escape') this.finish(input, false);
  }

  blur(event: FocusEvent): void {
    const input = event.target as HTMLInputElement;
    if (!this.host.rendering() && this.current !== null && input.classList?.contains('tl-rename')) {
      this.finish(input, true);
    }
  }

  /** The header's volume field changed. */
  fieldChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.dataset.field !== 'track-volume') return;
    const db = parseDb(input.value);
    if (db === null || !setTrackVolume(this.host.state, input.dataset.track!, db)) {
      this.host.render();
    }
  }
}
