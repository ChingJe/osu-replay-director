/**
 * The dialog that saves the look as a layout preset: its name, which tracks and clips of the time
 * line go in it (a tree of groups, tracks and clips, each with a tick; a group's tick is all its
 * tracks), whether the keyframes stay, and which elements of the layout go in. Below the tree it
 * says what saving does: the groups that become plain tracks (one track saved), the links that
 * are dropped (a clip's partner not saved), and the files, those packed and those only referred
 * to because they are too large for a layout preset file.
 */

import type { SavableClip, SavableEntry, SavableTrack, TracksSelection } from '@ord/core/edit';
import { el } from '../dom.ts';
import { notPackedText } from '../assets/pack-model.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import { formatBytes } from './part-summaries.ts';

/** What the user ticked. */
export interface SaveSelection {
  selection: TracksSelection;
  keepKeyframes: boolean;
  /** Elements of the layout left out of the layout preset (their clips go with them). */
  leftOut: ReadonlySet<string>;
  /** Files (by hash) the user chose not to pack: the layout preset only names them. */
  unpacked: ReadonlySet<string>;
}

/** What saving a selection would do, for the notes below the tree. */
export interface SavePreview {
  /** Why it cannot be saved; null when it can. */
  problem: string | null;
  /** The names of the groups saved as plain tracks. */
  dissolved: string[];
  droppedLinks: number;
  files: {
    sha256: string;
    name: string;
    bytes: number;
    packed: boolean;
    /** Why it cannot be ticked to be packed; null when it can (a packed file always can be unticked). */
    block: string | null;
  }[];
}

export interface SaveDialogInput {
  title: string;
  /** The layout preset's name to suggest; null when it is saved into a layout preset that has its own. */
  name: string | null;
  action: string;
  entries: readonly SavableEntry[];
  /** The elements of the layout that can be left out (not the playfield). */
  elements: readonly { id: string; name: string }[];
  /** Works out what saving `choice` would do (asked at every change). */
  preview(choice: SaveSelection): SavePreview;
}

export interface SaveChoice extends SaveSelection {
  name: string;
}

function clock(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}

function tick(
  attribute: string,
  id: string,
  label: string,
): { box: HTMLInputElement; row: HTMLLabelElement } {
  const box = el('input', { attrs: { type: 'checkbox', [attribute]: id } });
  const row = el('label', { class: 'save-row__label' }, [box, el('span', { text: label })]);
  return { box, row };
}

/** Asks what to save; resolves to the choice, or null when the dialog was closed. */
export function askSaveLayoutPreset(input: SaveDialogInput): Promise<SaveChoice | null> {
  return new Promise((resolve) => {
    let result: SaveChoice | null = null;
    const dialog = openDialog({
      title: input.title,
      name: 'layout-preset-save',
      size: 'lg',
      onClose: () => resolve(result),
    });
    const tracks = new Set<string>();
    const clips = new Set<string>();
    /** Elements left out: those the user unticked, and those none of whose clips is ticked. */
    const leftOut = new Set<string>();
    /** The elements the user unticked, and those the user ticked while none of their clips is. */
    const userLeft = new Set<string>();
    const userKept = new Set<string>();
    /** Files the user unticked: only named in the layout preset. */
    const unpacked = new Set<string>();
    /** Clips the user turned off themselves (by their own tick, or their track's or group's). */
    const manual = new Set<string>();
    const allTracks = input.entries.flatMap((entry) => entry.tracks);
    const clipById = new Map<string, SavableClip>();
    /** The clips of each element of the layout that has any. */
    const clipsOfElement = new Map<string, SavableClip[]>();
    for (const track of allTracks) {
      tracks.add(track.id);
      for (const clip of track.clips) {
        clips.add(clip.id);
        clipById.set(clip.id, clip);
        if (clip.elementId !== null) {
          clipsOfElement.set(clip.elementId, [...(clipsOfElement.get(clip.elementId) ?? []), clip]);
        }
      }
    }

    /** Redraws the ticks and the notes from the sets. */
    const redraw: (() => void)[] = [];
    /**
     * An element none of whose clips is ticked is left out with them (else a new project would
     * lay its default clip: the video the user left out would come back); ticking one of its
     * clips takes it back in, unless the user left it out.
     */
    const syncElements = (): void => {
      for (const [id, own] of clipsOfElement) {
        const any = own.some((clip) => clips.has(clip.id));
        if (!any && !userKept.has(id)) leftOut.add(id);
        else if (any && !userLeft.has(id)) leftOut.delete(id);
      }
    };
    const changed = (): void => {
      syncElements();
      for (const run of redraw) run();
    };
    const trackOn = (track: SavableTrack): void => {
      // A track is in the layout preset while any of its clips is (an empty one, by its own tick).
      if (track.clips.length > 0) {
        if (track.clips.some((clip) => clips.has(clip.id))) tracks.add(track.id);
        else tracks.delete(track.id);
      }
    };
    const setTrack = (track: SavableTrack, on: boolean): void => {
      if (on) tracks.add(track.id);
      else tracks.delete(track.id);
      for (const clip of track.clips) {
        if (on) manual.delete(clip.id);
        else manual.add(clip.id);
        if (clip.elementId !== null) userKept.delete(clip.elementId);
        // A clip of an element the user left out cannot be ticked.
        if (on && clip.elementId !== null && userLeft.has(clip.elementId)) continue;
        if (on) clips.add(clip.id);
        else clips.delete(clip.id);
      }
      if (on) trackOn(track);
    };

    /** Whether another clip of a clip's link is saved too (else its link is dropped). */
    const partnerSaved = (clip: SavableClip): boolean =>
      clip.partners.some((partner) => clips.has(partner.id));

    const treeRows: HTMLElement[] = [];
    for (const entry of input.entries) {
      const rows: HTMLElement[] = [];
      if (entry.group !== null) {
        const { box, row } = tick('data-save-group', entry.group.id, entry.group.name);
        const count = `${entry.tracks.length} track${entry.tracks.length === 1 ? '' : 's'}`;
        rows.push(
          el('div', { class: 'save-row save-row--group' }, [
            icon(entry.group.kind === 'video' ? 'layers' : 'volume-2', 'sm'),
            row,
            el('small', { class: 'faint', text: `group · ${count}` }),
          ]),
        );
        box.addEventListener('change', () => {
          for (const track of entry.tracks) setTrack(track, box.checked);
          changed();
        });
        redraw.push(() => {
          const on = entry.tracks.filter((track) => tracks.has(track.id)).length;
          box.checked = on === entry.tracks.length;
          box.indeterminate = on > 0 && on < entry.tracks.length;
        });
      }
      for (const track of entry.tracks) {
        const nested = entry.group !== null;
        const { box, row } = tick('data-save-track', track.id, track.name);
        const kind = track.kind === 'video' ? 'video' : 'sound';
        rows.push(
          el('div', { class: `save-row save-row--track${nested ? ' is-nested' : ''}` }, [
            row,
            el('small', {
              class: 'faint',
              text: `${kind} · ${track.clips.length} clip${track.clips.length === 1 ? '' : 's'}`,
            }),
          ]),
        );
        box.addEventListener('change', () => {
          setTrack(track, box.checked);
          changed();
        });
        redraw.push(() => {
          const on = track.clips.filter((clip) => clips.has(clip.id)).length;
          if (track.clips.length === 0) box.checked = tracks.has(track.id);
          else {
            box.checked = on === track.clips.length;
            box.indeterminate = on > 0 && on < track.clips.length;
          }
        });
        for (const clip of track.clips) {
          const { box: clipBox, row: clipRow } = tick('data-save-clip', clip.id, clip.name);
          const partner = el('span', { class: 'save-row__partner' });
          const cell = el('div', { class: 'save-row save-row--clip' }, [
            clipRow,
            el('small', { class: 'faint', text: `${clock(clip.start)}–${clock(clip.end)}` }),
            partner,
          ]);
          rows.push(cell);
          clipBox.addEventListener('change', () => {
            if (clip.elementId !== null) userKept.delete(clip.elementId);
            if (clipBox.checked) {
              clips.add(clip.id);
              manual.delete(clip.id);
            } else {
              clips.delete(clip.id);
              manual.add(clip.id);
            }
            trackOn(track);
            changed();
          });
          redraw.push(() => {
            clipBox.checked = clips.has(clip.id);
            const blocked = clip.elementId !== null && userLeft.has(clip.elementId);
            clipBox.disabled = blocked;
            cell.classList.toggle('is-off', !clipBox.checked);
            partner.replaceChildren();
            if (clip.partners.length > 0) {
              const [first, ...more] = clip.partners;
              partner.append(`↔ ${first!.name}${more.length > 0 ? ` +${more.length}` : ''}`);
              if (clipBox.checked && !partnerSaved(clip)) {
                partner.append(
                  el('span', {
                    class: 'save-row__dropped',
                    text: 'link dropped',
                    attrs: { 'data-save-link': clip.id },
                  }),
                );
              }
            }
          });
        }
      }
      treeRows.push(el('div', { class: 'save-group' }, rows));
    }

    const elementRows = input.elements.map((element) => {
      const { box, row } = tick('data-save-element', element.id, element.name);
      box.checked = true;
      redraw.push(() => {
        box.checked = !leftOut.has(element.id);
      });
      box.addEventListener('change', () => {
        if (box.checked) {
          leftOut.delete(element.id);
          userLeft.delete(element.id);
          userKept.add(element.id);
        } else {
          leftOut.add(element.id);
          userLeft.add(element.id);
          userKept.delete(element.id);
        }
        for (const track of allTracks) {
          for (const clip of track.clips) {
            if (clip.elementId !== element.id) continue;
            // Back in, a clip comes back unless the user had turned it off.
            if (box.checked && !manual.has(clip.id)) clips.add(clip.id);
            else if (!box.checked) clips.delete(clip.id);
          }
          trackOn(track);
        }
        changed();
      });
      return el('div', { class: 'save-row save-row--element' }, [row]);
    });

    const keep = el('input', {
      attrs: { type: 'checkbox', checked: '', 'data-field': 'save-keep-keys' },
    });
    const name = el('input', {
      attrs: {
        type: 'text',
        value: input.name ?? '',
        maxlength: '80',
        placeholder: 'Name of the layout preset',
        'aria-label': 'Layout preset name',
        'data-field': 'layout-preset-name',
      },
    });
    const notes = el('div', { class: 'save-notes', attrs: { 'data-save-notes': '' } });
    const go = el('button', {
      class: 'btn btn--primary',
      text: input.action,
      attrs: { type: 'button', 'data-action': 'confirm' },
    });
    const cancel = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    cancel.addEventListener('click', () => dialog.close());

    const choice = (): SaveSelection => ({
      selection: { tracks: new Set(tracks), clips: new Set(clips) },
      keepKeyframes: keep.checked,
      leftOut: new Set(leftOut),
      unpacked: new Set(unpacked),
    });
    const note = (kind: string, text: string, warn = false): HTMLElement =>
      el(
        'div',
        {
          class: `layout-preset-note${warn ? ' layout-preset-note--warn' : ''}`,
          attrs: { 'data-save-note': kind },
        },
        [icon(warn ? 'triangle-alert' : 'info', 'sm'), el('span', { text })],
      );
    redraw.push(() => {
      const preview = input.preview(choice());
      const lines: HTMLElement[] = [];
      if (preview.problem !== null) lines.push(note('problem', preview.problem, true));
      for (const group of preview.dissolved) {
        lines.push(note('dissolved', `‘${group}’ group will be dissolved (only 1 track saved)`));
      }
      if (preview.droppedLinks > 0) {
        const n = preview.droppedLinks;
        lines.push(note('links', `${n} link${n === 1 ? '' : 's'} will be dropped`));
      }
      // A group that scales or turns its tracks does so about the centre of their clips: a clip
      // left out of a saved track moves that centre, and what is left shifts.
      for (const entry of input.entries) {
        if (entry.group === null || !entry.group.turns) continue;
        const leaves = entry.tracks.some(
          (track) => tracks.has(track.id) && track.clips.some((clip) => !clips.has(clip.id)),
        );
        if (leaves) {
          lines.push(
            note(
              'pivot',
              `‘${entry.group.name}’ scales or turns its tracks about the centre of their clips: with clips left out, what is saved may sit a little differently.`,
            ),
          );
        }
      }
      const named = preview.files.filter((file) => !file.packed);
      if (preview.files.length > 0) {
        const packed = preview.files.filter((file) => file.packed);
        const total = packed.reduce((sum, file) => sum + file.bytes, 0);
        lines.push(
          el('div', { class: 'save-files', attrs: { 'data-save-note': 'files' } }, [
            el('b', {
              text: `Files: ${packed.length} packed (${formatBytes(total)})${named.length > 0 ? `, ${named.length} only referred to` : ''}`,
            }),
            ...preview.files.map((file) => {
              const box = el('input', {
                attrs: { type: 'checkbox', 'data-save-pack': file.sha256 },
              });
              box.checked = file.packed;
              box.disabled = !file.packed && file.block !== null;
              box.addEventListener('change', () => {
                if (box.checked) unpacked.delete(file.sha256);
                else unpacked.add(file.sha256);
                changed();
              });
              return el('label', { class: 'layout-preset-file' }, [
                box,
                el('span', { class: 'layout-preset-file__name', text: file.name }),
                el('span', {
                  class: 'faint',
                  text: file.packed ? 'packed' : (file.block ?? 'not packed'),
                  attrs: { 'data-save-pack-note': file.sha256 },
                }),
                el('span', { text: formatBytes(file.bytes) }),
              ]);
            }),
          ]),
        );
      }
      if (named.length > 0) {
        lines.push(
          note(
            'named',
            `${notPackedText(named.map((file) => file.name)) ?? ''} A file that is not ticked is only referred to: Replace file… points it to a file. Files over 300 MB, past 1 GB in all, or linked cannot be ticked.`,
            true,
          ),
        );
      }
      notes.replaceChildren(...lines);
      go.disabled = preview.problem !== null || (input.name !== null && name.value.trim() === '');
    });
    keep.addEventListener('change', changed);
    name.addEventListener('input', changed);
    keep.checked = true;

    const section = (title: string, hint: string, rows: HTMLElement[]): HTMLElement =>
      el('div', { class: 'save-section' }, [
        el('div', { class: 'save-section__head' }, [
          el('b', { text: title }),
          el('small', { class: 'faint', text: hint }),
        ]),
        el('div', { class: 'save-tree' }, rows),
      ]);
    /** The elements of the layout, folded away: most of the time all of them go in. */
    const elementsSection = (rows: HTMLElement[]): HTMLElement => {
      const count = el('span', { class: 'faint', attrs: { 'data-save-elements': '' } });
      redraw.push(() => {
        count.textContent = `${rows.length - leftOut.size} of ${rows.length} saved`;
      });
      return el('details', { class: 'save-section save-elements' }, [
        el('summary', { class: 'save-section__head' }, [
          el('b', { text: 'Layout elements' }),
          count,
        ]),
        el('small', {
          class: 'faint',
          text: 'An element you leave out is not in the layout preset. A shown element without a saved clip gets its default clip in a new project.',
        }),
        el('div', { class: 'save-tree' }, rows),
      ]);
    };
    dialog.body.append(
      ...(input.name === null ? [] : [el('label', { class: 'input' }, [name])]),
      ...(treeRows.length === 0
        ? [
            el('p', {
              class: 'faint',
              text: 'The time line has no element or sound tracks to save; the layout and the rest of the look are saved.',
            }),
          ]
        : [
            section(
              'Tracks & clips',
              'Tick what goes in the layout preset. The background, the playfield, the cards, the game audio and the cards’ music follow the rules of each play.',
              treeRows,
            ),
          ]),
      ...(elementRows.length === 0 ? [] : [elementsSection(elementRows)]),
      el('label', { class: 'save-keep' }, [keep, el('span', { text: 'Keep keyframes' })]),
      el('small', {
        class: 'faint save-keep__hint',
        text: 'When off, every property keeps the value where its clip starts, and so does what a track that left its group had baked in from the group (its adjustments become one value).',
      }),
      notes,
    );
    go.addEventListener('click', () => {
      const chosen = name.value.trim();
      if (input.name !== null && chosen === '') return;
      result = { ...choice(), name: chosen };
      dialog.close();
    });
    dialog.footer.append(cancel, go);
    changed();
    (input.name === null ? go : name).focus();
  });
}
