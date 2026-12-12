export type ImportKind = 'static' | 'reexport' | 'side-effect' | 'dynamic';
export function findImports(text: string): { specifier: string; line: number; kind: ImportKind }[];
