/**
 * The header's `16:9 | 9:16`: which of the play's versions is open, by its shape. The other side
 * opens the version of that shape and of the same plays edited last; without one it is made.
 */

import { shapeOfVersion } from '@ord/core';
import type { FrameShape } from '@ord/core';
import { el } from '../../dom.ts';
import { describeError } from '../../messages.ts';
import type { ToastKind } from '../../messages.ts';
import type { AskedVerticalStart, Asked, SaveStatusHost, VersionFile } from './file-host.ts';

export interface ShapeSwitchOptions {
  readonly file: VersionFile & Pick<SaveStatusHost, 'onChange'>;
  start(): Promise<AskedVerticalStart>;
  toast(message: string, kind?: ToastKind): void;
}

const SIDES = [
  ['horizontal', '16:9'],
  ['vertical', '9:16'],
] as const;

export class ShapeSwitch {
  readonly element: HTMLElement;
  private readonly o: ShapeSwitchOptions;
  private readonly buttons: Record<FrameShape, HTMLButtonElement>;
  private readonly stop: () => void;
  /** The last thing asked here that is not over. */
  private running: Asked | null = null;
  /** What a vertical version is being made for. */
  private making: Asked | null = null;
  /** The version the element was brought up to date for. */
  private shownFor = '';

  constructor(options: ShapeSwitchOptions) {
    this.o = options;
    const [horizontal, vertical] = SIDES.map(([shape, label]) => {
      const button = el('button', {
        attrs: { type: 'button', 'data-shape': shape },
        text: label,
      });
      button.addEventListener('click', () => this.choose(shape));
      return button;
    });
    this.buttons = { horizontal: horizontal!, vertical: vertical! };
    this.element = el(
      'div',
      {
        class: 'segmented studio-shape',
        attrs: { role: 'group', 'aria-label': 'Shape of the video', 'data-studio': 'shape' },
      },
      [horizontal!, vertical!],
    );
    this.stop = options.file.onChange(() => this.refresh());
    this.refresh();
  }

  /** Goes to the version of `shape`, which is made when the play has none. */
  choose(shape: FrameShape): void {
    const { file } = this.o;
    if (shape === 'vertical' && this.making?.() === true) return;
    const goesOn = file.ask();
    if (shape === file.shape()) {
      this.settle();
      return;
    }
    this.run(goesOn, async () => {
      const versions = await file.versions().catch((error: unknown) => {
        if (goesOn()) throw error;
        return [];
      });
      if (!goesOn()) return;
      const there = versions.find(
        (version) =>
          version.id !== file.id() && shapeOfVersion(version) === shape && file.hasPlaysOf(version),
      );
      if (there !== undefined) {
        if (await file.switchTo(there.id, goesOn)) this.o.toast(`Opened ‘${file.name()}’`);
      } else if (shape === 'vertical') await this.makeVertical(goesOn);
      else if (await file.startHorizontal(goesOn)) {
        this.o.toast('Started a new 16:9 version. The 9:16 version is unchanged.', 'success');
      }
    });
  }

  private async makeVertical(goesOn: Asked): Promise<void> {
    // Set before the first wait, so that a second press of 9:16 changes nothing.
    this.making = goesOn;
    const { start, notice } = await this.o.start();
    if (!goesOn() || !this.element.isConnected) return;
    const made = await this.o.file.createVertical(start, goesOn);
    if (made === null) return;
    if (!made.created) {
      if (made.opened) this.o.toast(`Opened ‘${made.name}’`);
      return;
    }
    const notes = [...(notice === null ? [] : [notice]), ...made.notes];
    const text = [
      `Created “${made.name}” from “${start.name}”. The 16:9 version is unchanged.`,
      ...notes.map((note) => `${note.charAt(0).toUpperCase()}${note.slice(1).replace(/\.$/, '')}.`),
    ].join(' ');
    this.o.toast(text, notes.length === 0 ? 'success' : 'warning');
  }

  private run(goesOn: Asked, work: () => Promise<void>): void {
    this.running = goesOn;
    this.element.setAttribute('aria-busy', 'true');
    work()
      .catch((error: unknown) => {
        console.error(error);
        this.o.toast(describeError(error), 'error');
      })
      .finally(() => {
        if (this.making === goesOn) this.making = null;
        if (this.running === goesOn) this.settle();
      });
  }

  private settle(): void {
    this.running = null;
    this.element.removeAttribute('aria-busy');
  }

  private refresh(): void {
    const { file } = this.o;
    const shape = file.shape();
    const version = `${shape} ${file.id()}`;
    if (version === this.shownFor) return;
    this.shownFor = version;
    for (const [side] of SIDES) {
      this.buttons[side].setAttribute('aria-pressed', String(side === shape));
    }
  }

  dispose(): void {
    if (this.running?.() === true) this.o.file.stay();
    this.stop();
  }
}
