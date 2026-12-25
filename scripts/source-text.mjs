// Reading the source files of the repo for the checks in scripts/: the code with comments and
// strings blanked, and the bracket that closes a call.

/** Position of the `)` that closes the `(` at `open`, or the end of `text`. Strings are not parsed. */
export function closing(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i;
  }
  return text.length;
}

/**
 * Where the C# verbatim or raw string whose first quote is at `open` ends, or null for a plain
 * string. A verbatim string has no escapes and doubles a quote; a raw one ends at as many quotes
 * as it starts with.
 * @returns {{ end: number, closed: boolean } | null}
 */
function csharpString(text, open) {
  const unclosed = { end: text.length, closed: false };
  if (text[open - 1] === '@' || (text[open - 1] === '$' && text[open - 2] === '@')) {
    for (let i = open + 1; i < text.length; i++) {
      if (text[i] !== '"') continue;
      if (text[i + 1] !== '"') return { end: i + 1, closed: true };
      i++;
    }
    return unclosed;
  }
  let quotes = 0;
  while (text[open + quotes] === '"') quotes++;
  if (quotes < 3) return null;
  const close = text.indexOf('"'.repeat(quotes), open + quotes);
  return close === -1 ? unclosed : { end: close + quotes, closed: true };
}

/**
 * `text` with the contents of comments and string literals blanked (line breaks kept), so that
 * every position still means the same place of `text`. `onComment` is told where each comment
 * starts and ends. With `csharp`, C# verbatim (`@"..."`) and raw (`"""..."""`) strings are read too.
 * @param {string} text
 * @param {(start: number, end: number) => void} [onComment]
 * @param {{ csharp?: boolean }} [options]
 */
export function blanked(text, onComment, { csharp = false } = {}) {
  let out = '';
  for (let i = 0; i < text.length;) {
    const here = text[i];
    const pair = text.slice(i, i + 2);
    let end = -1;
    const special = csharp && here === '"' ? csharpString(text, i) : null;
    if (special) {
      const inside = text.slice(i + 1, special.closed ? special.end - 1 : special.end);
      out += here + inside.replace(/[^\n]/g, ' ') + (special.closed ? here : '');
      i = special.end;
      continue;
    }
    if (pair === '//') {
      end = text.indexOf('\n', i);
      end = end === -1 ? text.length : end;
    } else if (pair === '/*') {
      end = text.indexOf('*/', i + 2);
      end = end === -1 ? text.length : end + 2;
    } else if (here === "'" || here === '"' || here === '`') {
      // Plain strings end at the line's end, so a stray quote costs one line at most.
      let j = i + 1;
      while (j < text.length && text[j] !== here && (here === '`' || text[j] !== '\n')) {
        j += text[j] === '\\' ? 2 : 1;
      }
      const closed = text[j] === here;
      end = closed ? j + 1 : Math.min(j, text.length);
      // An unclosed string keeps the line break that ended it, so positions stay the same.
      out +=
        here +
        text.slice(i + 1, closed ? end - 1 : end).replace(/[^\n]/g, ' ') +
        (closed ? here : '');
      i = end;
      continue;
    }
    if (end === -1) {
      out += here;
      i++;
    } else {
      onComment?.(i, end);
      out += text.slice(i, end).replace(/[^\n]/g, ' ');
      i = end;
    }
  }
  return out;
}
