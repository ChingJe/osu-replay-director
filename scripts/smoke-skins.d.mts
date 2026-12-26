export function compareBuiltinSkins(
  resources: string,
  repository?: string,
): Promise<{ count: number; missing: string[]; ids: string[] }>;
