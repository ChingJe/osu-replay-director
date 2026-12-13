/**
 * Walking the lines of a storyboard file without splitting it: where a line ends and the next one
 * starts (the breaks `splitLines` splits at), which characters `trim` removes, and where the next
 * comment or variable is.
 */

const LINE_FEED = 10;
const CARRIAGE_RETURN = 13;
const SPACE = 32;

/** Whether `String.prototype.trim` removes the character: white space or a line break. */
export function isWhite(code: number): boolean {
  if (code === SPACE || (code >= 9 && code <= 13)) return true;
  if (code < 0xa0) return false;
  return (
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}

/**
 * The places of a piece of text in a text read from its start to its end: each is found once, by
 * `indexOf`, and kept until the reading has passed it.
 */
export class Finder {
  private readonly text: string;
  private readonly needle: string;
  /** The next place found, -1 for none after, or -2 before the first search. */
  private at = -2;

  constructor(text: string, needle: string) {
    this.text = text;
    this.needle = needle;
  }

  /** The first place at or after `from` (which only grows from call to call), or -1. */
  next(from: number): number {
    if (this.at !== -1 && this.at < from) this.at = this.text.indexOf(this.needle, from);
    return this.at;
  }
}

/** Whether `finder` has a place from `start` to `end`. */
export const within = (finder: Finder, start: number, end: number): boolean => {
  const at = finder.next(start);
  return at >= 0 && at < end;
};

/** Where the line that starts at `start` ends: at the next line break or the end of the text. */
export function lineEndOf(text: string, start: number): number {
  let end = start;
  while (end < text.length) {
    const code = text.charCodeAt(end);
    if (code === LINE_FEED || code === CARRIAGE_RETURN) break;
    end++;
  }
  return end;
}

/** Where the line after the one that ends at `end` starts: past a CRLF, an LF or a CR. */
export function nextLineStart(text: string, end: number): number {
  return text.charCodeAt(end) === CARRIAGE_RETURN && text.charCodeAt(end + 1) === LINE_FEED
    ? end + 2
    : end + 1;
}

/** Where the first line starts: after a BOM, if there is one. */
export const firstLineStart = (text: string): number => (text.charCodeAt(0) === 0xfeff ? 1 : 0);
