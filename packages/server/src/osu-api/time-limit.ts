import type { defaultSleep } from './rate-limit.ts';

/** Whether `asked` is still open after `ms`. A failure of it counts as its end, and is the caller's to see. */
export async function isOpenAfter(
  asked: Promise<unknown>,
  ms: number,
  sleep: typeof defaultSleep,
): Promise<boolean> {
  const ended = new AbortController();
  const over = asked.then(
    () => false,
    () => false,
  );
  const late = sleep(ms, ended.signal).then(
    () => true,
    () => false,
  );
  const isOpen = await Promise.race([over, late]);
  ended.abort();
  return isOpen;
}
