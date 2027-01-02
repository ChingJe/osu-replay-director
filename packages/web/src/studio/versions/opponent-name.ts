import { opponentChangedName, versionNameProblem } from '@ord/core';
import type { ProjectSummary } from '@ord/core';
import { logToApp } from '../../page-log.ts';

export interface OpponentNameSource {
  /** The id of the project's file; null while it is a draft. */
  id(): string | null;
  name(): string;
  /** Who the second play is in the time line now; undefined: the project has one play. */
  opponent(): string | undefined;
  versions(): Promise<readonly ProjectSummary[]>;
  rename(name: string): Promise<void>;
}

/**
 * Renames a comparison whose name still ends with who it compared with when that changes, an undo
 * or a redo too: back to the name it had with that opponent, while the user has not renamed it
 * since. The name is the file's, which no step of the history holds.
 */
export class OpponentName {
  private readonly source: OpponentNameSource;
  private named: string | undefined;
  private readonly hadWith = new Map<string, string>();
  private given: string | undefined;
  private renaming: Promise<void> = Promise.resolve();

  constructor(source: OpponentNameSource) {
    this.source = source;
    this.named = source.opponent();
  }

  follow(): void {
    const now = this.source.opponent();
    const was = this.named;
    if (now === was) return;
    this.named = now;
    if (was === undefined || now === undefined) return;
    const id = this.source.id();
    this.renaming = this.renaming
      .then(() => this.rename(id, was, now))
      .catch((error: unknown) =>
        logToApp('warn', 'A comparison could not be renamed after its opponent.', error),
      );
  }

  settled(): Promise<void> {
    return this.renaming;
  }

  private async rename(id: string | null, was: string, now: string): Promise<void> {
    const taken = (await this.source.versions())
      .filter((version) => version.id !== id)
      .flatMap(({ meta }) => (meta === null ? [] : [meta.name]));
    if (this.source.id() !== id) return;
    const current = this.source.name();
    if (current !== this.given) this.hadWith.clear();
    const had = this.hadWith.get(now);
    const name =
      had !== undefined && versionNameProblem(had, taken) === null
        ? had
        : opponentChangedName(current, was, now, taken);
    if (name === null) return;
    await this.source.rename(name);
    this.hadWith.set(was, current);
    this.given = name;
  }
}
