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
 * `text` with the contents of comments and string literals blanked (line breaks kept), so that
 * every position still means the same place of `text`. `onComment` is told where each comment
 * starts and ends.
 * @param {string} text
 * @param {(start: number, end: number) => void} [onComment]
 */
export function blanked(text, onComment) {
  let out = '';
  for (let i = 0; i < text.length;) {
    const here = text[i];
    const pair = text.slice(i, i + 2);
    let end = -1;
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
