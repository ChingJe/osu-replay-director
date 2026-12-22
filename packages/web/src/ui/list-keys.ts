/** The keys of a row that has the focus in a list: Up and Down go to another row, Space and Enter choose it. */

export interface RowKeys {
  /** The rows of the list, in its order. */
  rows(): readonly HTMLElement[];
  choose(event: KeyboardEvent): void;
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
  rows[rows.indexOf(row) + step]?.focus();
}
