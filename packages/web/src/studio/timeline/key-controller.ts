/**
 * The timeline's keyframes as a whole: which tracks and groups show their keyframe rows, which
 * keyframe is selected (the curve editor shows its curve), and what the controls of the rows do
 * (the header's toggle and its previous and next buttons, a double-click on a row, the diamonds'
 * menu, Delete). The timeline draws the rows from `open` and `selection` and hands this its
 * clicks; everything that changes the project is an edit through the studio state.
 */

import type { DropdownItem } from '../../ui/dropdown.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { onFrame } from './axis.ts';
import { CurveEditor } from './curve-editor.ts';
import { CURVE_CHOICES } from './curve.ts';
import { addKey, deleteKeys, setCurve, targetOf, toggleKey } from './key-actions.ts';
import { isLastSelection, keyOf, neighbourOf, ownerOf, toggleState } from './key-model.ts';
import type { KeyProperty, KeySelection } from './key-model.ts';
import type { Drag } from './pointer.ts';

/** What the controller needs of the timeline. */
export interface KeyControllerHost {
  readonly state: StudioState;
  readonly grid: HTMLElement;
  frameMs(): number;
  /** Video time of the playhead. */
  playhead(): number;
  /** Moves the playhead to video time `ms`. */
  seek(ms: number): void;
  /** The video time at a pointer's x. */
  timeAt(clientX: number): number;
  /** Keeps `drag` going until the pointer is released. */
  beginDrag(drag: Drag): void;
  /** Draws the timeline again. */
  render(): void;
  /** The keyframe selected is another (or none): the panel shows its curve. */
  selected(): void;
}

export class KeyController {
  /** The tracks and groups whose keyframe rows are shown. */
  readonly open = new Set<string>();
  /** The keyframes selected; null for none. */
  selection: KeySelection | null = null;
  readonly curve: CurveEditor;
  /** The selection the host was last told of. */
  private told: KeySelection | null = null;
  private readonly host: KeyControllerHost;

  constructor(host: KeyControllerHost) {
    this.host = host;
    this.curve = new CurveEditor({
      state: host.state,
      selection: () => this.selection,
      beginDrag: (drag) => host.beginDrag(drag),
      close: () => this.select(null),
    });
  }

  /** Selects `selection` (and the clip or group it belongs to); null selects no keyframe. */
  select(selection: KeySelection | null): void {
    this.selection = selection;
    const owner = selection?.refs[0]?.owner;
    const { state } = this.host;
    if (owner !== undefined) {
      state.select(owner.kind === 'clip' ? { clips: [owner.id] } : { groups: [owner.id] });
    }
    this.host.render();
  }

  /** Forgets the selected keyframe (a press somewhere else). */
  clear(): void {
    if (this.selection === null) return;
    this.selection = null;
    this.host.render();
  }

  /**
   * Draws what depends on the keyframes: drops a selection the project no longer has, shows the
   * curve editor, and brings the header toggles up to date with the playhead.
   */
  refresh(): void {
    const { state } = this.host;
    if (this.selection !== null) {
      const live = this.selection.refs.filter((ref) => keyOf(state.timeline, ref) !== null);
      const owner = live[0]?.owner;
      const selected = state.selected;
      const ownerSelected =
        owner !== undefined &&
        (owner.kind === 'clip'
          ? selected.clips.includes(owner.id)
          : selected.groups.length === 1 && selected.groups[0] === owner.id);
      this.selection = ownerSelected ? { refs: live } : null;
    }
    this.curve.update();
    this.refreshToggles();
    if (this.told !== this.selection) {
      this.told = this.selection;
      this.host.selected();
    }
  }

  /** The diamonds of the headers: whether a keyframe is under the playhead, and whether a clip is. */
  refreshToggles(): void {
    const { state, grid } = this.host;
    const frameMs = this.host.frameMs();
    for (const node of grid.querySelectorAll<HTMLButtonElement>('[data-act="key-toggle"]')) {
      const of = targetOf(state.timeline, node.dataset.keyKind, node.dataset.keyOf);
      const property = node.dataset.keyProp as KeyProperty | undefined;
      if (of === null || property === undefined) continue;
      const here = toggleState(state.timeline, of, property, this.host.playhead(), frameMs);
      node.disabled = here.owner === null;
      node.setAttribute('aria-pressed', String(here.has));
    }
  }

  /** A click on a header button; false when the button is not a keyframe control. */
  click(button: HTMLElement): boolean {
    const { state } = this.host;
    const act = button.dataset.act;
    if (act === 'keys') {
      const id = button.dataset.track ?? button.dataset.group;
      if (id === undefined) return false;
      if (!this.open.delete(id)) this.open.add(id);
      this.host.render();
      return true;
    }
    if (act !== 'key-toggle' && act !== 'key-prev' && act !== 'key-next') return false;
    const of = targetOf(state.timeline, button.dataset.keyKind, button.dataset.keyOf);
    const property = button.dataset.keyProp as KeyProperty | undefined;
    if (of === null || property === undefined) return true;
    const frameMs = this.host.frameMs();
    if (act === 'key-toggle') {
      this.selection = toggleKey(state, of, property, this.host.playhead(), frameMs);
      this.host.render();
      return true;
    }
    const at = neighbourOf(
      state.timeline,
      of,
      property,
      this.host.playhead(),
      frameMs,
      act === 'key-prev' ? -1 : 1,
    );
    if (at === null) state.say(`No ${act === 'key-prev' ? 'earlier' : 'later'} keyframe`);
    else this.host.seek(at);
    return true;
  }

  /**
   * A double-click on a row's lane: adds a keyframe there; false when it is not on a region. What
   * is under the pointer is looked up by position: the first press of the click may have drawn
   * the rows again, so the event's own target can be the grid.
   */
  doubleClick(event: MouseEvent): boolean {
    const stack = document.elementsFromPoint(event.clientX, event.clientY);
    if (stack.some((node) => node.classList.contains('tl-key'))) return false;
    const region = stack.find((node): node is HTMLElement => node.hasAttribute('data-key-region'));
    const row = stack.find((node): node is HTMLElement => node.getAttribute('data-row') === 'keys');
    if (region === undefined || row === undefined) return false;
    const property = row.dataset.keyProp as KeyProperty | '' | undefined;
    if (property === undefined || property === '') {
      this.host.state.say('Show the group’s keyframe rows to add a keyframe to one adjustment');
      return true;
    }
    const owner = ownerOf(region.dataset.keyRegionKind, region.dataset.keyRegion!);
    const time = onFrame(this.host.timeAt(event.clientX), this.host.frameMs());
    this.selection = addKey(this.host.state, owner, property, time, this.host.frameMs());
    this.host.render();
    return true;
  }

  /** The selection a diamond node stands for: its key, with the keys at its instant for a group's thin row. */
  selectionOf(node: HTMLElement): KeySelection | null {
    const owner = ownerOf(node.dataset.keyOwnerKind, node.dataset.keyOwner!);
    const property = node.dataset.keyProp as KeyProperty;
    const together = (node.dataset.keyWith ?? '').split(',').filter((entry) => entry !== '');
    if (together.length > 1) {
      return {
        refs: together.map((entry) => {
          const [prop, key] = entry.split(':') as [KeyProperty, string];
          return { owner, property: prop, key };
        }),
      };
    }
    return { refs: [{ owner, property, key: node.dataset.key! }] };
  }

  /** Deletes the selected keyframes (Delete); false when none is selected. */
  deleteSelected(): boolean {
    if (this.selection === null) return false;
    deleteKeys(this.host.state, this.selection);
    this.selection = null;
    this.host.render();
    return true;
  }

  /** The menu of a diamond: the curve of the keyframe, and its deletion. */
  menu(node: HTMLElement): DropdownItem[] {
    const selection = this.selectionOf(node)!;
    this.select(selection);
    const { state } = this.host;
    const last = isLastSelection(state.timeline, selection);
    return [
      ...CURVE_CHOICES.map((choice): DropdownItem => ({
        name: `curve-${choice.id}`,
        label: choice.label,
        icon: 'sliders-horizontal',
        disabled: last,
        run: () =>
          setCurve(state, selection, choice.curve === 'hold' ? 'hold' : [...choice.curve], false),
      })),
      {
        name: 'delete-key',
        label: 'Delete keyframe',
        icon: 'trash-2',
        danger: true,
        run: () => this.deleteSelected(),
      },
    ];
  }
}
