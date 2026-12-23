/**
 * The header's `16:9 | 9:16`: which of the play's versions is open, by its shape. The other side
 * opens the version of that shape edited last; without one a horizontal one is started, and what a
 * vertical one starts from is asked.
 */

import { shapeOfVersion } from '@ord/core';
import type { FrameShape } from '@ord/core';
import { el } from '../../dom.ts';
import { describeError } from '../../messages.ts';
import type { ToastKind } from '../../messages.ts';
import { openContextMenu } from '../../ui/dropdown.ts';
import type {
  Asked,
  SaveStatusHost,
  VerticalStart,
  VerticalStarts,
  VersionFile,
} from './file-host.ts';

export interface ShapeSwitchOptions {
  readonly file: VersionFile & Pick<SaveStatusHost, 'onChange'>;
  /** What a vertical version of the open project can start from. */
  starts(): Promise<VerticalStarts>;
  toast(message: string, kind?: ToastKind): void;
}

const SIDES = [
  ['horizontal', '16:9'],
  ['vertical', '9:16'],
] as const;

/** The last notice of the starts: the same one is not told again until the starts had none. */
let told: string | null = null;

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
      } else if (shape === 'vertical') await this.askStart(goesOn);
      else if (await file.startHorizontal(goesOn)) {
        this.o.toast('Started a new 16:9 version. The 9:16 version is unchanged.', 'success');
      }
    });
  }

  private async askStart(goesOn: Asked): Promise<void> {
    const { starts, notice } = await this.o.starts();
    const button = this.buttons.vertical;
    if (!goesOn() || !button.isConnected) return;
    if (notice !== null && notice !== told) this.o.toast(notice, 'warning');
    told = notice;
    const { left, bottom } = button.getBoundingClientRect();
    openContextMenu(
      starts.map((start, at) => ({
        label: start.name,
        icon: null,
        name: 'vertical-start',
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
  }

  dispose(): void {
    if (this.running?.() === true) this.o.file.stay();
    this.stop();
  }
}
