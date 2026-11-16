/**
 * The one confirmation of taking files out of the library, for Delete and for Remove link, from
 * the Media tab and from the media library window: who else uses the files, what the export
 * queue will meet, what happens to the files, and (when a project is open) whether to take them
 * out of that project too, as one step of its history. What the confirmation says is
 * `removal-model.ts`; this reads who uses the files, draws it and answers.
 */

import { el } from '../../dom.ts';
import { describeError } from '../../messages.ts';
import { usageForRemoval } from '../../project/asset-keep.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { confirmDialog } from '../../ui/confirm-dialog.ts';
import { icon } from '../../ui/icons.ts';
import { commitRemoval, projectWithoutAll } from './media-remove.ts';
import { useText } from './media-rows.ts';
import { describeRemoval } from './removal-model.ts';
import type { RemovalAct, RemovalFacts, RemovalFile } from './removal-model.ts';

/** The project the confirmation is asked from. */
export interface RemovalProject {
  readonly state: StudioState;
  /** The id of the project the studio has open; null while it is a draft with no file. */
  projectId(): string | null;
}

/** What the user answered. */
export type RemovalAnswer =
  | { readonly status: 'failed'; readonly message: string }
  | { readonly status: 'cancelled' }
  | {
      readonly status: 'confirmed';
      /** Who else is left with Media offline ("2 other projects"); null when none. */
      readonly affects: string | null;
      /**
       * Takes the files out of the project as one step when the user ticked the box (nothing
       * otherwise); null when it is done or not asked for, else why it could not be. `only`
       * limits it to the files with those hashes (the ones whose removal worked).
       */
      removeFromProject(only?: readonly string[]): string | null;
    };

/** What the box of "Also remove it from this project" says, or null when there is nothing to remove. */
interface ProjectBox {
  readonly uses: string;
  /** Why the box is off (a locked track holds a clip to delete); null when it can be ticked. */
  readonly locked: string | null;
}

/** What taking `files` out of the project involves; null when the project has nothing of them. */
function projectBox(project: RemovalProject, files: readonly RemovalFile[]): ProjectBox | null {
  const { committed } = project.state;
  const removal = projectWithoutAll(
    committed,
    files.map((file) => file.sha256),
  );
  if (!removal.ok) return { uses: 'in use', locked: removal.reason };
  const inList = removal.change.media.length !== committed.media.length;
  if (!inList && removal.uses.clips + removal.uses.elements === 0) return null;
  const { clips, elements } = removal.uses;
  return {
    uses: clips + elements === 0 ? 'in the media list' : useText(removal.uses),
    locked: null,
  };
}

/** The list of the projects and layout presets that use the files. */
function usersList(facts: RemovalFacts): HTMLElement {
  return el(
    'ul',
    { class: 'library-users', attrs: { 'data-users': '' } },
    facts.users.map((user) =>
      el('li', { attrs: { 'data-user': user.name } }, [
        el('b', { text: user.name }),
        el('span', { text: user.detail }),
      ]),
    ),
  );
}

/** A sentence of the confirmation, marked for tests. */
function line(text: string, mark: string, warn: boolean): HTMLElement {
  return el('p', { class: warn ? 'library-warn' : 'faint', attrs: { [mark]: '' }, text });
}

/** The box and its note, drawn when a project is open and has something of the files. */
function boxRows(box: ProjectBox, count: number): { rows: HTMLElement[]; input: HTMLInputElement } {
  const input = el('input', { attrs: { type: 'checkbox', 'data-also-remove': '' } });
  if (box.locked !== null) input.disabled = true;
  const rows = [
    el('label', { class: 'studio-check' }, [
      input,
      el('span', { text: `Also remove it from this project (${box.uses})` }),
    ]),
    el('p', {
      class: 'faint',
      text:
        box.locked === null
          ? 'Left unchecked, this project shows Media offline too, like the others.'
          : `${box.locked}: unlock it to remove ${count === 1 ? 'the file' : 'the files'} from this project too.`,
    }),
  ];
  return { rows, input };
}

/**
 * Asks whether to take `files` out of the library (`act`: delete the copies, or remove the
 * links). With a `project` (not from the settings) the box to take them out of it too is offered.
 * Who uses the files is read again once the user confirms: when it changed meanwhile (a project
 * was saved with one of them), the dialog is shown again with what is true now. Never rejects.
 */
export async function askRemoval(
  act: RemovalAct,
  files: readonly RemovalFile[],
  project: RemovalProject | null,
): Promise<RemovalAnswer> {
  const subject = files.length === 1 ? `“${files[0]!.name}”` : 'the files';
  const read = async (): Promise<RemovalFacts | string> => {
    try {
      const judged = await usageForRemoval(files.map((file) => file.sha256));
      return describeRemoval({
        act,
        files,
        usage: judged.usage,
        held: judged.held,
        currentProjectId: project?.projectId() ?? null,
      });
    } catch (error) {
      return `Could not tell where ${subject} ${files.length === 1 ? 'is' : 'are'} used. ${describeError(error)}`;
    }
  };
  let facts = await read();
  for (;;) {
    if (typeof facts === 'string') return { status: 'failed', message: facts };
    const shown = facts;
    const drawn = await confirmFacts(shown, act, files, project);
    if (drawn === null) return { status: 'cancelled' };
    const now = await read();
    if (typeof now !== 'string' && JSON.stringify(now) === JSON.stringify(shown)) {
      return {
        status: 'confirmed',
        affects: shown.affects,
        removeFromProject: (only) =>
          project === null || !drawn.checked()
            ? null
            : commitRemoval(
                project.state,
                only === undefined ? files : files.filter((file) => only.includes(file.sha256)),
              ),
      };
    }
    facts = now;
  }
}

/** Shows the confirmation of `facts`; null when cancelled, else whether the project box is ticked. */
async function confirmFacts(
  facts: RemovalFacts,
  act: RemovalAct,
  files: readonly RemovalFile[],
  project: RemovalProject | null,
): Promise<{ checked(): boolean } | null> {
  const box = project === null ? null : projectBox(project, files);
  const body: (Node | string)[] = [];
  if (facts.usersLead !== null) body.push(el('p', { text: facts.usersLead }), usersList(facts));
  if (facts.offline !== null) body.push(line(facts.offline, 'data-warning', true));
  if (facts.unlisted !== null) body.push(line(facts.unlisted, 'data-unlisted', false));
  if (facts.held !== null) body.push(line(facts.held, 'data-held', true));
  if (facts.queued !== null) body.push(line(facts.queued, 'data-queued', false));
  for (const sentence of facts.fate)
    body.push(el('p', { text: sentence, attrs: { 'data-fate': '' } }));
  const drawn = box === null ? null : boxRows(box, files.length);
  if (drawn !== null) body.push(...drawn.rows);
  const confirmed = await confirmDialog({
    title: facts.title,
    name: 'library-remove',
    size: 'md',
    body,
    confirmLabel: act === 'delete' ? [icon('trash-2'), facts.confirmLabel] : facts.confirmLabel,
  });
  if (!confirmed) return null;
  const checked = drawn?.input.checked === true;
  return { checked: () => checked };
}
