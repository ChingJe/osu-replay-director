/**
 * What the elements show on a card in the preview (the play's result), made again only when the
 * widgets' sources or the playback's session change, and kept as the same object when it says
 * what the one before said.
 */

import { resultHud } from '../../playback/result-hud.ts';
import type { PlayRun } from '../control/other-play.ts';
import type { HudState } from '../../render/types.ts';
import { JsonTexts } from './json-texts.ts';

export class PreviewResult {
  private kept: { sources: unknown; session: unknown; value: HudState } | null = null;
  private readonly texts = new JsonTexts<HudState>();

  /** The result of `session` at `end` (the play's end, ms). */
  of(
    session: Pick<PlayRun, 'widgetSources' | 'result' | 'standardisedScores'>,
    end: number,
  ): HudState {
    const sources = session.widgetSources;
    if (this.kept === null || this.kept.sources !== sources || this.kept.session !== session) {
      const made = resultHud(session.result, sources, end, session.standardisedScores);
      // In the same session, a result that says what the one before said stays the same object:
      // the renderer is made again for another result (its element layers and frames), not for
      // one made again as a board answered. Another session has sources of its own (the text of a
      // result leaves out what its functions and maps hold), so its result is never the old one.
      const kept = this.kept;
      const same =
        kept !== null &&
        kept.session === session &&
        this.texts.of(kept.value) === JSON.stringify(made);
      this.kept = { sources, session, value: same ? kept.value : made };
    }
    return this.kept.value;
  }
}
