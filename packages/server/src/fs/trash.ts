/**
 * Moving to the system's trash. Only the desktop shell can reach the trash, so the services that
 * delete files take the step that does it as a parameter.
 */

/** Moves a file or folder to the system's trash; rejects when it cannot. */
export type TrashItem = (path: string) => Promise<void>;
