export { dataPaths, resolveDataDir } from './data-dir.ts';
/** @internal The error type, for the desktop tests that make one. */
export { OrdError } from './errors.ts';
export { toIpcError } from './errors.ts';
export { openLibrary } from './library.ts';
export type { LibraryService } from './library.ts';
export { DirectoryListings } from './directory-listings.ts';
export { resolveOrdUrl } from './ord-url.ts';
export type { OrdRoots } from './ord-url.ts';
export { contentTypeFor, parseRange } from './content.ts';
export { helperExecutableName, helperRid } from './helper/location.ts';
