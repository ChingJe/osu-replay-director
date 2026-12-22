/** Runs `action`; what it throws is logged as `problem`, once for each problem, and goes no further. */
export type Guarded = (problem: string, action: () => void) => void;

export function guardedCalls(warn: (message: string, error: unknown) => void): Guarded {
  const logged = new Set<string>();
  return (problem, action) => {
    try {
      action();
    } catch (error) {
      if (logged.has(problem)) return;
      logged.add(problem);
      warn(problem, error);
    }
  };
}
