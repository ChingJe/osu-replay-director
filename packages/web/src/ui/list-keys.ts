export interface RowKeys {
  rows(): readonly HTMLElement[];
  choose(event: KeyboardEvent): void;
  /** An arrow goes to `row`, which gets the focus next. */
  arrive?(row: HTMLElement, event: KeyboardEvent): void;
}

export function rowKey(event: KeyboardEvent, row: HTMLElement, list: RowKeys): void {
  // Alt with an arrow is the volume's, everywhere in the program.
  if (event.target !== row || event.altKey) return;
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (step === 0 && event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  event.stopPropagation();
  if (step === 0) {
    list.choose(event);
    return;
  }
  const rows = list.rows();
  const next = rows[rows.indexOf(row) + step];
  if (next === undefined) return;
  list.arrive?.(next, event);
  next.focus();
}
