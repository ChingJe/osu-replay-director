import { edgesPlan, edgesRefusal, elementClipsOf } from '@ord/core/edit';
import type { CoveredSides, EdgesPlan, EditTimeline } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { PLATFORM_AREAS } from '../../geometry/platform-areas.ts';
import type { PlatformAreas } from '../../geometry/platform-areas.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { icon } from '../../ui/icons.ts';
import { offerUndo } from '../control/undo-offer.ts';
import { clipName } from '../timeline/labels.ts';

const TIP =
  'Moves what is above the gameplay to the top edge of the safe area, and what is below it to the bottom edge. Sizes and distances stay. Happens once.';
const NO_PLATFORM = 'Choose a platform in Safe areas first';

/** What moving to the edges did, in the words of the notice; `notes` is what it left as it was. */
function edgesNotice(
  timeline: Readonly<EditTimeline>,
  plan: EdgesPlan,
  platforms: PlatformAreas,
): { readonly moved: string; readonly notes: readonly string[] } {
  const names = new Map(elementClipsOf(timeline).map((clip) => [clip.id, clipName(clip)]));
  const notes: string[] = [];
  const say = (ids: readonly string[], one: string, several: string): void => {
    const named = [...new Set(ids.map((id) => names.get(id)!))];
    const last = named.pop();
    if (last === undefined) return;
    notes.push(
      named.length === 0 ? `${last} ${one}` : `${named.join(', ')} and ${last} ${several}`,
    );
  };
  say(plan.stays, 'stays in the covered part.', 'stay in the covered part.');
  for (const [which, lacks] of [
    ['upper', plan.tooTall.above],
    ['lower', plan.tooTall.below],
  ] as const) {
    if (lacks === 0) continue;
    notes.push(
      `The ${which} elements are ${lacks} px too tall for this area: they stop at the gameplay.`,
    );
  }
  say(plan.beside, 'still reaches into the covered side.', 'still reach into the covered side.');
  say(plan.locked, 'is locked and stays.', 'are locked and stay.');
  const { size } = plan.moves;
  const area =
    platforms === 'custom'
      ? 'the custom area'
      : PLATFORM_AREAS.find(({ value }) => value === platforms)!.label;
  return { moved: `Moved ${size} ${size === 1 ? 'element' : 'elements'} for ${area}.`, notes };
}

interface MoveToEdgesHost {
  readonly state: StudioState;
  platforms(): PlatformAreas;
  covered(): CoveredSides | null;
}

export class MoveToEdgesButton {
  readonly element: HTMLButtonElement;
  private readonly host: MoveToEdgesHost;

  constructor(host: MoveToEdgesHost) {
    this.host = host;
    this.element = el(
      'button',
      {
        class: 'btn btn--ghost btn--sm studio-move-edges',
        attrs: { type: 'button', 'aria-label': 'Move to edges', 'data-studio': 'move-to-edges' },
      },
      [icon('move-to-edges', 'sm'), el('span', { text: 'Move to edges' })],
    );
    this.element.addEventListener('click', () => this.press());
    // The boxes of the elements are only known once they are drawn, which the page is not told of.
    this.element.addEventListener('pointerenter', () => this.update());
  }

  private plan(covered: CoveredSides): EdgesPlan {
    const { state } = this.host;
    return edgesPlan(state.committed.timeline, covered, state.editContext().resolvedRects);
  }

  update(): void {
    const covered = this.host.covered();
    const refusal = covered === null ? NO_PLATFORM : edgesRefusal(this.plan(covered));
    const says = refusal ?? TIP;
    if (this.element.dataset.tip === says) return;
    this.element.dataset.tip = says;
    if (refusal === null) this.element.removeAttribute('aria-disabled');
    else this.element.setAttribute('aria-disabled', 'true');
  }

  private press(): void {
    this.update();
    const { state } = this.host;
    const covered = this.host.covered();
    if (covered === null || this.element.getAttribute('aria-disabled') === 'true') return;
    const plan = this.plan(covered);
    const { moved, notes } = edgesNotice(state.committed.timeline, plan, this.host.platforms());
    if (!state.edit({ op: 'moveToEdges', covered }).ok) return;
    const isLong = notes.length > 0;
    offerUndo(state, [moved, ...notes].join(' '), isLong ? 'warning' : 'success', {
      ...(isLong ? { inPage: true, durationMs: 8000 } : {}),
    });
    this.update();
  }
}
