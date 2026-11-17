/** The functions that write a number as text (`fixed`, `thousands`, `pad`). */

/** `value` with `digits` decimals (0–20). */
export function fixed(value: number, digits: number): string {
  const n = Math.min(20, Math.max(0, Math.round(digits)));
  const text = value.toFixed(n);
  // `-0.00` is how the engine writes a small negative; a score shows no such sign.
  return /^-0(?:\.0*)?$/.test(text) ? text.slice(1) : text;
}

/** `value` rounded to a whole number, with a comma between thousands. */
export function thousands(value: number): string {
  const rounded = Math.round(value);
  const digits = String(Math.abs(rounded));
  let grouped = '';
  for (let at = 0; at < digits.length; at++) {
    if (at > 0 && (digits.length - at) % 3 === 0) grouped += ',';
    grouped += digits[at];
  }
  return rounded < 0 ? `-${grouped}` : grouped;
}

/** `value` rounded to a whole number, with zeros in front up to `width` digits (at most 20). */
export function pad(value: number, width: number): string {
  const rounded = Math.round(value);
  const digits = String(Math.abs(rounded)).padStart(
    Math.min(20, Math.max(0, Math.round(width))),
    '0',
  );
  return rounded < 0 ? `-${digits}` : digits;
}
