// The tutorial's card, the frames around what it points at and the note on the other way: one
// layer over the page, which moves into the dialog on top, as nothing outside that can be pressed.
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import type { IconName } from '../ui/icons.ts';
import { overlayHost } from '../ui/popup-place.ts';
import { placeAtRight, placeCard, placeNote } from './placing.ts';
import type { Around, Box, Placed, Side } from './placing.ts';
import {
  boxOf,
  boxOfElement,
  controlBoxes,
  elementsOf,
  menuBoxOf,
  pictureBoxes,
  reveal,
  wordBoxes,
} from './targets.ts';
import type { TargetName } from './targets.ts';

interface CoachButton {
  readonly label: string;
  /** For tests (`data-action`). */
  readonly action: string;
  readonly look: 'ghost' | 'plain' | 'primary';
  run(): void;
}

export interface CoachView {
  readonly heading: string;
  /** Names of controls are in backquotes. */
  readonly paragraphs: readonly string[];
  readonly icon?: IconName | undefined;
  readonly target: TargetName | null;
  readonly also?: { readonly target: TargetName; readonly text: string } | undefined;
  readonly side?: Side | undefined;
  readonly place: 'target' | 'bottom-left' | 'top-right';
  /** At the left of the card's foot. */
  readonly back: CoachButton | null;
  readonly buttons: readonly CoachButton[];
}

const plain = (text: string): string => text.replaceAll('`', '');

/** The play buttons have theirs filled. */
function iconOf(name: IconName): SVGSVGElement {
  const image = icon(name, 'sm');
  if (name === 'play') image.classList.add('icon--solid');
  return image;
}

function textOf(text: string, image: IconName | undefined): HTMLElement {
  const parts = text.split('`');
  return el(
    'p',
    {},
    parts.map((part, i) =>
      i % 2 === 0
        ? part
        : el('b', { class: 'tour-card__name' }, [
            image !== undefined && i === 1 ? iconOf(image) : null,
            part,
          ]),
    ),
  );
}

function buttonOf({ label, action, look, run }: CoachButton): HTMLElement {
  const button = el('button', {
    class: look === 'plain' ? 'btn btn--sm' : `btn btn--sm btn--${look}`,
    text: label,
    attrs: { type: 'button', 'data-action': action },
  });
  button.addEventListener('click', run);
  return button;
}

/** The edge of the target the small arrow points at, along the side of `size` it is on. */
function arrowAt(placed: Placed, size: Pick<Box, 'w' | 'h'>, target: Box): HTMLElement | null {
  const { side } = placed;
  if (side === 'corner') return null;
  const across = side === 'left' || side === 'right';
  const at = across ? target.y + target.h / 2 - placed.y : target.x + target.w / 2 - placed.x;
  const length = across ? size.h : size.w;
  if (at < 0 || at > length) return null;
  const arrow = el('i', { class: `tour-arrow tour-arrow--${side}` });
  arrow.style[across ? 'top' : 'left'] = `${Math.max(14, Math.min(length - 14, at))}px`;
  return arrow;
}

function put(element: HTMLElement, box: Box, room: number): void {
  const left = Math.max(1, box.x - room);
  const top = Math.max(1, box.y - room);
  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
  element.style.width = `${Math.min(window.innerWidth - 1, box.x + box.w + room) - left}px`;
  element.style.height = `${Math.min(window.innerHeight - 1, box.y + box.h + room) - top}px`;
}

/** As long as the two flashes of the stylesheet. */
const FLASH_MS = 640;

/** What the user scrolls or begins to do something with: the target is not scrolled back to after it. */
const USERS_OWN = ['wheel', 'pointerdown', 'keydown'] as const;

export class Coach {
  readonly #bar: HTMLElement;
  readonly #ring = el('div', { class: 'tour-ring', attrs: { hidden: '' } });
  readonly #otherRing = el('div', { class: 'tour-ring', attrs: { hidden: '' } });
  readonly #rings = [this.#ring, this.#otherRing];
  readonly #card = el('section', {
    class: 'tour-card',
    attrs: { 'aria-labelledby': 'tour-heading', hidden: '' },
  });
  readonly #note = el('div', { class: 'tour-note', attrs: { hidden: '' } });
  readonly #live = el('div', { class: 'sr-only', attrs: { 'aria-live': 'polite' } });
  readonly #layer = el('div', { class: 'tour-layer' }, [
    ...this.#rings,
    this.#card,
    this.#note,
    this.#live,
  ]);
  #view: CoachView | null = null;
  #shown = '';
  readonly #lifetime = new AbortController();
  #revealed = '';
  /** The user has done something since this target was first shown. */
  #usersTurn = false;
  #placed = '';
  #flashing = 0;

  /** `bar`: the practice's bar, which the card follows in the order of the keyboard. */
  constructor(bar: HTMLElement) {
    this.#bar = bar;
    for (const name of USERS_OWN) {
      window.addEventListener(
        name,
        () => {
          this.#usersTurn = true;
        },
        { capture: true, passive: true, signal: this.#lifetime.signal },
      );
    }
  }

  /** Whether the target of `view` can be seen, now that it is shown. */
  show(view: CoachView): boolean {
    this.#follow();
    const words = JSON.stringify([
      view.heading,
      view.paragraphs,
      view.also?.text,
      view.back,
      view.buttons,
    ]);
    this.#view = view;
    if (words !== this.#shown) {
      this.#shown = words;
      this.#write(view);
    }
    if (view.target !== null) this.#keepInView(view.target, `${view.heading} ${view.target}`);
    const box = view.target === null ? null : boxOf(view.target);
    const other = view.also === undefined ? null : boxOf(view.also.target);
    this.#place(view, box, other);
    return box !== null;
  }

  /** While a screen loads: the card stays only where what it is about is still on the screen. */
  wait(): void {
    const target = this.#view?.target ?? null;
    if (target !== null && boxOf(target) === null) this.#card.hidden = true;
    for (const ring of this.#rings) ring.hidden = true;
    this.#note.hidden = true;
    this.#placed = '';
  }

  contains(target: Node): boolean {
    return this.#layer.contains(target) || this.#bar.contains(target);
  }

  pointsAt(target: Node): boolean {
    const names = [this.#view?.target, this.#view?.also?.target];
    return names.some((name) => name && elementsOf(name).some((one) => one.contains(target)));
  }

  focusButton(): void {
    this.#card.querySelector('button')?.focus({ focusVisible: true } as FocusOptions);
  }

  flash(): void {
    window.clearTimeout(this.#flashing);
    for (const ring of this.#rings) {
      ring.classList.remove('is-flashing');
      void ring.offsetWidth;
      ring.classList.add('is-flashing');
    }
    this.#flashing = window.setTimeout(() => {
      for (const ring of this.#rings) ring.classList.remove('is-flashing');
    }, FLASH_MS);
  }

  dispose(): void {
    this.#lifetime.abort();
    this.#layer.remove();
  }

  #keepInView(target: TargetName, step: string): void {
    if (step !== this.#revealed) {
      this.#revealed = step;
      this.#usersTurn = false;
    }
    if (!this.#usersTurn) reveal(target);
  }

  #follow(): void {
    const host = overlayHost();
    if (this.#layer.parentElement === host) return;
    if (host === document.body) this.#bar.after(this.#layer);
    else host.append(this.#layer);
    this.#placed = '';
  }

  #write(view: CoachView): void {
    const foot = [view.back, ...view.buttons].some((button) => button !== null)
      ? el('div', { class: 'tour-card__foot' }, [
          view.back === null ? null : buttonOf(view.back),
          el('span', { class: 'tour-card__space' }),
          ...view.buttons.map(buttonOf),
        ])
      : null;
    this.#card.replaceChildren(
      el('div', { class: 'tour-card__head', text: view.heading, attrs: { id: 'tour-heading' } }),
      ...view.paragraphs.map((text) => textOf(text, view.icon)),
      ...(foot === null ? [] : [foot]),
    );
    this.#note.textContent = view.also?.text ?? '';
    this.#live.textContent = plain(
      [`${view.heading}.`, ...view.paragraphs, view.also?.text ?? ''].join(' ').trim(),
    );
    this.#placed = '';
  }

  #place(view: CoachView, box: Box | null, other: Box | null): void {
    const dialog = this.#layer.parentElement === document.body ? null : this.#layer.parentElement;
    const menu = view.target === null ? null : menuBoxOf(view.target);
    const keep = [...(dialog === null ? pictureBoxes() : []), ...(menu === null ? [] : [menu])];
    const where = JSON.stringify([
      view.place,
      view.side,
      box,
      other,
      keep,
      innerWidth,
      innerHeight,
    ]);
    if (where === this.#placed) return;
    this.#placed = where;
    this.#ring.classList.toggle('is-in-menu', menu !== null);
    this.#ring.hidden = box === null;
    this.#otherRing.hidden = other === null;
    if (box !== null) put(this.#ring, box, 3);
    if (other !== null) put(this.#otherRing, other, 3);
    this.#card.hidden = false;
    const window = { w: innerWidth, h: innerHeight };
    const size = { w: this.#card.offsetWidth, h: this.#card.offsetHeight };
    const bar = boxOfElement(this.#bar);
    const root = dialog ?? document.querySelector('#app')!;
    const around: Around = {
      window,
      targets: [box, other].filter((one) => one !== null),
      keep: [...keep, ...(bar === null ? [] : [bar])],
      words: wordBoxes(root),
      controls: controlBoxes(root),
    };
    this.#card.querySelector('.tour-arrow')?.remove();
    this.#note.querySelector('.tour-arrow')?.remove();
    this.#note.hidden = other === null;
    let noteBox: Box | null = null;
    if (other !== null) {
      const noteSize = { w: this.#note.offsetWidth, h: this.#note.offsetHeight };
      const placed = placeNote(noteSize, other, around);
      noteBox = { ...placed, ...noteSize };
      this.#move(this.#note, placed, noteSize, other);
    }
    const placed = this.#placeCard(view, size, {
      ...around,
      targets: [...around.targets, ...(noteBox === null ? [] : [noteBox])],
    });
    this.#move(this.#card, placed, size, view.place === 'target' ? box : null);
  }

  #placeCard(view: CoachView, size: Pick<Box, 'w' | 'h'>, around: Around): Placed {
    const { h } = around.window;
    const bottom = h - size.h - 12;
    if (view.place === 'bottom-left') return { x: 12, y: bottom, side: 'corner' };
    if (view.place === 'top-right') return placeAtRight(size, around);
    return around.targets.length === 0
      ? { x: 12, y: bottom, side: 'corner' }
      : placeCard(size, around, view.side);
  }

  #move(
    element: HTMLElement,
    placed: Placed,
    size: Pick<Box, 'w' | 'h'>,
    target: Box | null,
  ): void {
    element.style.left = `${placed.x}px`;
    element.style.top = `${placed.y}px`;
    const arrow = target === null ? null : arrowAt(placed, size, target);
    if (arrow !== null) element.append(arrow);
  }
}
