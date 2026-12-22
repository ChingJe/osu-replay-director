/**
 * Waiting for a step of an export that reports nothing itself. The answer to a progress report is
 * what tells of a cancel, so a step without reports could not be cancelled.
 */

const REPORT_EVERY_MS = 250;

/**
 * Settles as `work` does, calling `report` while it lasts; rejects as `report` does when that
 * comes first. `work` then goes on, and what it gives is the caller's to let go of.
 */
export async function reportWhile<T>(work: Promise<T>, report: () => Promise<void>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  const refused = new Promise<never>((_, reject) => {
    const later = (): void => {
      if (over) return;
      timer = setTimeout(() => {
        report().then(later, reject);
      }, REPORT_EVERY_MS);
    };
    later();
  });
  try {
    return await Promise.race([work, refused]);
  } finally {
    over = true;
    clearTimeout(timer);
  }
}
