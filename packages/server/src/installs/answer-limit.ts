/**
 * Questions about places that may not answer: a share whose computer is off can take half a minute
 * for each. What does not answer in time counts as not there.
 */

import type { DetectHost } from './detect.ts';

/** What `question` answers within `ms`, else null; a late answer is dropped. */
export async function answerWithin<T>(question: Promise<T>, ms: number): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([question, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** `host`, each of whose questions about a file or folder is given `ms`. */
export function impatient(host: DetectHost, ms: number): DetectHost {
  return {
    ...host,
    kind: (target) => answerWithin(host.kind(target), ms),
    readText: (target) => answerWithin(host.readText(target), ms),
  };
}
