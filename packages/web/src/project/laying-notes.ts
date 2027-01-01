/** What laying a layout preset's tracks could not do as the layout preset has it, in words. */
export function layingNotes(laid: { unplaced: number; dropped: number }): string[] {
  const notes: string[] = [];
  if (laid.unplaced > 0) {
    notes.push(
      laid.unplaced === 1
        ? '1 clip could not be placed and is disabled'
        : `${laid.unplaced} clips could not be placed and are disabled`,
    );
  }
  if (laid.dropped > 0) {
    notes.push(
      `${laid.dropped} clip${laid.dropped === 1 ? ' was' : 's were'} left out: the time line has no room for ${laid.dropped === 1 ? 'it' : 'them'}`,
    );
  }
  return notes;
}
