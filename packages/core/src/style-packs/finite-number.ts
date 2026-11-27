/** `value`, or null when it is not a finite number (the result of a division by zero, an overflow). */
export function finite(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}
