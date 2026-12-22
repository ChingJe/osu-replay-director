import { FakeElement, fireOnDocument } from './fake-dom.ts';

/**
 * A range input moved by hand as Chromium 156 moves it: an `input` at every move, and a `change` at
 * the release only when the value is another one than before the first move
 * (`TextControlElement::DispatchFormControlChangeEvent` and `CheckIfValueWasReverted`).
 */
export class FakeRange extends FakeElement {
  private typed: string | null = null;
  private beforeMoves: string | null = null;

  get value(): string {
    return this.typed ?? this.getAttribute('value') ?? '';
  }
  set value(value: string) {
    this.typed = value;
  }
  get valueAsNumber(): number {
    return Number(this.value);
  }

  press(): void {
    this.tell('pointerdown');
  }
  to(value: number): void {
    this.beforeMoves ??= this.value;
    this.value = String(value);
    if (this.value === this.beforeMoves) this.beforeMoves = null;
    this.tell('input');
  }
  /** What a release, a key let go and a window that loses the focus end with. */
  endMoves(): void {
    const changed = this.beforeMoves !== null && this.beforeMoves !== this.value;
    this.beforeMoves = null;
    if (changed) this.tell('change');
  }
  letGo(): void {
    fireOnDocument('pointerup', { pointerId: 1 });
    this.endMoves();
  }
  key(value: number): void {
    this.to(value);
    this.endMoves();
  }

  private tell(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ type, button: 0, pointerId: 1 } as never);
    }
  }
}

/** Has the document made by `installFakeDom` make its inputs ranges, and styles take properties. */
export function installFakeRanges(): void {
  document.createElement = ((tag: string) => {
    const made = tag === 'input' ? new FakeRange(tag) : new FakeElement(tag);
    Object.assign(made, { setPointerCapture: () => {} });
    Object.assign(made.style, { setProperty: () => {}, removeProperty: () => {} });
    return made;
  }) as never;
}
