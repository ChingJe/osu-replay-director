export function closing(text: string, open: number): number;
export function blanked(
  text: string,
  onComment?: (start: number, end: number) => void,
  options?: { csharp?: boolean },
): string;
