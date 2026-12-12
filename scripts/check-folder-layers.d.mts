export function checkLayers(
  repo: string,
  options?: { docs?: boolean },
): Promise<{ problems: string[]; summary: string[] }>;
