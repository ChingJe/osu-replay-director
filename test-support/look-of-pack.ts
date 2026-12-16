import { LOOK_IDS } from '../packages/core/src/theme/looks.ts';
import type { LookId } from '../packages/core/src/theme/looks.ts';

const ENDS_WITH_LOOK = new RegExp(`\\.(${LOOK_IDS.join('|')})$`);

/** The built-in look a style id ends with (`builtin:playerCard.arc` is `arc`); null for any other id. */
export function lookOfPack(id: string): LookId | null {
  return (ENDS_WITH_LOOK.exec(id)?.[1] as LookId | undefined) ?? null;
}
