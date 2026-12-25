/** A label of the monitor's header with the words a header short of room leaves out marked. */

import { el } from '../../dom.ts';

/** `text` in spans, each of `cuts` (found in it in this order) in one that can be hidden. */
export function headerWords(text: string, cuts: readonly string[]): HTMLElement[] {
  const nodes: HTMLElement[] = [];
  let rest = text;
  const keep = (words: string): void => {
    if (words !== '') nodes.push(el('span', { text: words }));
  };
  for (const cut of cuts) {
    const at = rest.indexOf(cut);
    if (at < 0) continue;
    keep(rest.slice(0, at));
    nodes.push(el('span', { class: 'studio-monhead__more', text: cut }));
    rest = rest.slice(at + cut.length);
  }
  keep(rest);
  return nodes;
}
