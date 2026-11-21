/**
 * Searching the manual: which topics a query finds, and where in a text the
 * query's words are, for highlighting. Case does not matter; the query is
 * split into words at spaces and a topic must contain every word (anywhere in
 * its title, paragraphs, keywords or extra text).
 */

import { foldName } from '@ord/core';
import type { HelpTopic } from './topics.ts';

/** The words of `query`, folded; none for a blank query. */
export function queryWords(query: string): string[] {
  return foldName(query).split(/\s+/).filter(Boolean);
}

/**
 * The topics `query` finds, in their given order; every topic for a blank
 * query. `extraText` adds text a topic shows beyond its body (the shortcut
 * tables under the shortcuts topic).
 */
export function searchTopics(
  topics: readonly HelpTopic[],
  query: string,
  extraText: (topic: HelpTopic) => string = () => '',
): HelpTopic[] {
  const words = queryWords(query);
  if (words.length === 0) return [...topics];
  return topics.filter((topic) => {
    const text = foldName(
      [topic.title, ...(topic.list ?? []), ...topic.body, ...topic.keywords, extraText(topic)].join(
        '\n',
      ),
    );
    return words.every((word) => text.includes(word));
  });
}

/** A piece of a text, and whether it is one of the words searched for. */
export interface TextPiece {
  readonly text: string;
  readonly hit: boolean;
}

/**
 * `text` cut into pieces at every occurrence of any of `words` (folded, as
 * from `queryWords`), for marking the hits. Overlapping occurrences make one
 * hit. A text whose length folding changes is not marked (one piece), since
 * the positions would not line up.
 */
export function highlightPieces(text: string, words: readonly string[]): TextPiece[] {
  const folded = foldName(text);
  if (words.length === 0 || folded.length !== text.length) {
    return text === '' ? [] : [{ text, hit: false }];
  }
  const marked = new Array<boolean>(text.length).fill(false);
  for (const word of words) {
    for (let at = folded.indexOf(word); at !== -1; at = folded.indexOf(word, at + 1)) {
      marked.fill(true, at, at + word.length);
    }
  }
  const pieces: TextPiece[] = [];
  let start = 0;
  for (let i = 1; i <= text.length; i++) {
    if (i === text.length || marked[i] !== marked[start]) {
      pieces.push({ text: text.slice(start, i), hit: marked[start]! });
      start = i;
    }
  }
  return pieces;
}
