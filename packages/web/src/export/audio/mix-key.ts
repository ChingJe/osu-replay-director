/**
 * The key of what a mix sounds like: a hash of its plan, which names the sound and not the
 * loudness it is to be brought to (the plan has no target in it). The loudness measured for a
 * plan is the same for any later plan with the same key, so the preview keeps what it measured by
 * the key, and the export uses what the preview measured when the key is the same.
 */

import type { MixPlan } from './mix-types.ts';

/** The hex SHA-256 of the plan, as the plan's JSON text says it. */
export async function mixKey(plan: MixPlan): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(plan));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
