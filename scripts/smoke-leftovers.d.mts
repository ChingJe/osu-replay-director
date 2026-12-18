export function processesUnder(folder: string): Array<{ pid: number; exe: string }>;
export function endProcess(pid: number): void;
export function checkNothingLeft(
  packageDir: string,
  when: string,
  check: (ok: boolean, what: string) => void,
  graceMs?: number,
): Promise<void>;
