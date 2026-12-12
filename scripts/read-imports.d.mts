export type ImportKind = 'static' | 'reexport' | 'side-effect' | 'dynamic' | 'require';
export function findImports(
  text: string,
  file?: string,
): { specifier: string | null; line: number; kind: ImportKind }[];
