/**
 * The header's `16:9 | 9:16`: which of the play's versions is open, by its shape. The other side
 * opens the version of that shape edited last, or asks what a vertical one starts from.
 */

import { shapeOfVersion } from '@ord/core';
import type { FrameShape } from '@ord/core';
import { el } from '../../dom.ts';
import { describeError } from '../../messages.ts';
import type { ToastKind } from '../../messages.ts';
import { openContextMenu } from '../../ui/dropdown.ts';
import type { Asked, SaveStatusHost, VerticalStart, VersionFile } from './file-host.ts';

export interface ShapeSwitchOptions {
  readonly file: VersionFile & Pick<SaveStatusHost, 'onChange'>;
  /** What a vertical version can start from, the default first. */
  readonly starts: readonly VerticalStart[];
  toast(message: string, kind?: ToastKind): void;
}

const SIDES = [
  ['horizontal', '16:9'],
  ['vertical', '9:16'],
] as const;
const NO_HORIZONTAL = 'No 16:9 version of this replay';

export class ShapeSwitch {
  readonly element: HTMLElement;
  private readonly o: ShapeSwitchOptions;
  private readonly buttons: Record<FrameShape, HTMLButtonElement>;
  private readonly stop: () => void;
  /** The last thing asked here that is not over. */
  private running: Asked | null = null;
  /** What a vertical version is being made for. */
  private making: Asked | null = null;
  /** The last look at the versions; a later one replaces what it finds. */
  private look: object | null = null;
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

  /** Goes to the version of `shape`; asks what to start from when a vertical one has to be made. */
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
        (version) => version.id !== file.id() && shapeOfVersion(version) === shape,
      );
      if (there !== undefined) {
        if (await file.switchTo(there.id, goesOn)) this.o.toast(`Opened ‘${file.name()}’`);
      } else if (shape === 'horizontal') this.o.toast(NO_HORIZONTAL);
      else this.askStart();
    });
  }

  private askStart(): void {
    const button = this.buttons.vertical;
    if (!button.isConnected) return;
    const { left, bottom } = button.getBoundingClientRect();
    openContextMenu(
      this.o.starts.map((start, at) => ({
        label: start.name,
        icon: null,
        name: 'vertical-start',
        note: start.hint,
        ...(at === 0 ? { heading: 'New vertical version — start from' } : {}),
        run: () => this.create(start),
      })),
      left,
      bottom + 4,
      button,
    );
  }

  private create(start: VerticalStart): void {
    // The menu can outlive the studio it was opened in.
    if (!this.element.isConnected) return;
    const { file } = this.o;
    const goesOn = file.ask();
    this.making = goesOn;
    this.run(goesOn, async () => {
      const made = await file.createVertical(start, goesOn);
      if (made === null) return;
      if (!made.created) {
        if (made.opened) this.o.toast(`Opened ‘${made.name}’`);
        return;
      }
      const text = [
        `Created “${made.name}”. The 16:9 version is unchanged.`,
        ...made.notes.map((note) => `${note.charAt(0).toUpperCase()}${note.slice(1)}.`),
      ].join(' ');
      this.o.toast(text, made.notes.length === 0 ? 'success' : 'warning');
    });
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
    if (shape === 'horizontal') {
      this.look = null;
      this.setHorizontalThere(true);
      return;
    }
    const mine = {};
    this.look = mine;
    file.versions().then(
      (versions) => {
        if (this.look !== mine) return;
        this.setHorizontalThere(
          versions.some((version) => shapeOfVersion(version) === 'horizontal'),
        );
      },
      // Not known: pressing it looks again, and says what is wrong.
      () => this.look === mine && this.setHorizontalThere(true),
    );
  }

  private setHorizontalThere(there: boolean): void {
    const button = this.buttons.horizontal;
    button.setAttribute('aria-disabled', String(!there));
    if (there) delete button.dataset.tip;
    else button.dataset.tip = NO_HORIZONTAL;
  }

  dispose(): void {
    if (this.running?.() === true) this.o.file.stay();
    this.look = null;
    this.stop();
  }
}
