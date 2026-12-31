/**
 * Exporting a project as a `.ordproject` file: the dialog lists everything the file can take
 * along, each with a tick and its size (the project's pictures, videos and sounds, with where
 * each is used; the replay; the beatmap set; the website data it keeps) and the total of what is
 * ticked. A picture, video or sound not ticked is only named in the file and shows as missing
 * where the project is opened; website data not ticked is not in it at all. A file over the
 * limit of one file, or one that would take the files past the total, cannot be ticked, and the
 * dialog says why.
 */

import { planPacking } from '@ord/core';
import type { ProjectExportPlan, ProjectSummary } from '@ord/core';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import { formatBytes } from '../../text-format.ts';
import { settleSaves } from '../../project/save-guard.ts';
import { whyNotSaved } from '../../save-problems.ts';
import { websiteDay } from '../../project/website-hint.ts';
import { openDialog } from '../../ui/dialog.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import { replayLabels, replaySubjects, unreadLines } from './project-names.ts';
import {
  WEBSITE_NOTE,
  beatmapSetBlock,
  notPackedText,
  packBlocks,
  replayBlock,
  websiteBlock,
} from '../../assets/pack-model.ts';

/**
 * Exports the project after what is waiting has been written; when it cannot be, nothing is
 * exported (the file would hold an older version of the project than the page has).
 */
export async function exportProject(project: Pick<ProjectSummary, 'id' | 'meta'>): Promise<void> {
  if (!(await settleSaves())) {
    showToast(
      whyNotSaved('The file would hold an older version of the project, so it was not exported.'),
      'error',
    );
    return;
  }
  try {
    openExportProjectDialog(project, await call('projects.exportPlan', { id: project.id }));
  } catch (error) {
    showToast(describeError(error), 'error');
  }
}

/** One row of ticks: the box, what it packs, its size, and why it cannot be ticked. */
function row(box: HTMLInputElement, name: string, bytes: number, extra: string): HTMLElement {
  return el('label', { class: 'pack-row' }, [
    box,
    el('span', { class: 'pack-row__what' }, [
      el('b', { text: name }),
      el('small', { class: 'faint', text: extra, attrs: { 'data-pack-note': '' } }),
    ]),
    el('span', { class: 'pack-row__size', text: formatBytes(bytes) }),
  ]);
}

function openExportProjectDialog(
  project: Pick<ProjectSummary, 'id' | 'meta'>,
  plan: ProjectExportPlan,
): void {
  const { body, footer, close } = openDialog({
    title: 'Export project',
    name: 'export-project',
    size: 'md',
  });
  /** The asset files ticked (by hash). By default every one that can be packed. */
  const packedAssets = new Set<string>(planPacking(plan.assets).packed);
  const assetBlocksNow = (): Map<string, string | null> => packBlocks(plan.assets, packedAssets);
  const redraw: (() => void)[] = [];
  const changed = (): void => {
    for (const run of redraw) run();
  };

  const assetRows = plan.assets.map((asset) => {
    const box = el('input', { attrs: { type: 'checkbox', 'data-pack-asset': asset.sha256 } });
    box.addEventListener('change', () => {
      if (box.checked) packedAssets.add(asset.sha256);
      else packedAssets.delete(asset.sha256);
      changed();
    });
    const node = row(
      box,
      asset.name,
      asset.bytes,
      asset.usedBy.join(' · ') || 'Used by the project',
    );
    const note = node.querySelector<HTMLElement>('[data-pack-note]')!;
    redraw.push(() => {
      const block = assetBlocksNow().get(asset.sha256) ?? null;
      box.checked = packedAssets.has(asset.sha256);
      box.disabled = block !== null;
      node.classList.toggle('is-blocked', block !== null);
      note.textContent = [asset.usedBy.join(' · ') || 'Used by the project', block]
        .filter((text) => text !== null)
        .join(' — ');
    });
    return node;
  });

  const two = plan.replays.length > 1;
  const subject = replaySubjects(plan.replays);
  const replays = plan.replays.flatMap(({ hash, bytes }) =>
    bytes === null ? [] : [{ hash, bytes, name: subject(hash) }],
  );
  const packedReplays = new Set(
    replays.filter(({ bytes }) => replayBlock(bytes) === null).map(({ hash }) => hash),
  );
  let setOn = false;
  const setBox = el('input', { attrs: { type: 'checkbox', 'data-field': 'include-beatmap-set' } });
  setBox.addEventListener('change', () => {
    setOn = setBox.checked;
    changed();
  });
  let websiteOn = plan.website !== null && websiteBlock(plan.website) === null;
  const websiteBox = el('input', { attrs: { type: 'checkbox', 'data-pack-website': '' } });
  websiteBox.addEventListener('change', () => {
    websiteOn = websiteBox.checked;
    changed();
  });
  const total = el('b', { attrs: { 'data-pack-total': '' } });
  const sections: HTMLElement[] = [];
  if (assetRows.length > 0) {
    sections.push(
      el('div', { class: 'pack-section' }, [
        el('b', { text: 'Pictures, videos and sounds' }),
        ...assetRows,
      ]),
    );
  }
  const others: HTMLElement[] = [];
  if (replays.length > 0 || plan.beatmapSet !== null || plan.website !== null) {
    for (const { hash, bytes, name } of replays) {
      const box = el('input', { attrs: { type: 'checkbox', 'data-pack-replay': hash } });
      box.addEventListener('change', () => {
        if (box.checked) packedReplays.add(hash);
        else packedReplays.delete(hash);
        changed();
      });
      const node = row(
        box,
        name,
        bytes,
        'Without it, the other computer looks for it by its hash, and tells you if it has none',
      );
      const note = node.querySelector<HTMLElement>('[data-pack-note]')!;
      redraw.push(() => {
        const block = replayBlock(bytes);
        box.checked = packedReplays.has(hash);
        box.disabled = block !== null;
        if (block !== null) note.textContent = block;
      });
      others.push(node);
    }
    if (plan.beatmapSet !== null) {
      const node = row(
        setBox,
        'The beatmap set',
        plan.beatmapSet.bytes,
        'Without it, the other computer looks for the beatmap by its MD5 in its library and osu! folders',
      );
      const note = node.querySelector<HTMLElement>('[data-pack-note]')!;
      redraw.push(() => {
        const block = beatmapSetBlock(plan.beatmapSet!.bytes);
        setBox.checked = setOn;
        setBox.disabled = block !== null;
        if (block !== null) note.textContent = block;
      });
      others.push(node);
    }
    if (plan.website !== null) {
      const website = plan.website;
      const { fetchedAt, bytes } = website;
      const name = fetchedAt === null ? 'Website data' : `Website data of ${websiteDay(fetchedAt)}`;
      const node = row(websiteBox, name, bytes, WEBSITE_NOTE);
      const note = node.querySelector<HTMLElement>('[data-pack-note]')!;
      redraw.push(() => {
        const block = websiteBlock(website);
        websiteBox.checked = websiteOn;
        websiteBox.disabled = block !== null;
        node.classList.toggle('is-blocked', block !== null);
        if (block !== null) note.textContent = block;
      });
      others.push(node);
    }
  }
  if (others.length > 0) sections.push(el('div', { class: 'pack-section' }, others));
  const notPacked = el('p', { class: 'faint', attrs: { 'data-pack-not-packed': '' } });
  redraw.push(() => {
    const text = notPackedText(
      plan.assets.filter((asset) => !packedAssets.has(asset.sha256)).map((asset) => asset.name),
    );
    notPacked.textContent = text ?? '';
    notPacked.hidden = text === null;
  });
  redraw.push(() => {
    const bytes =
      plan.assets.reduce((sum, a) => sum + (packedAssets.has(a.sha256) ? a.bytes : 0), 0) +
      replays.reduce((sum, r) => sum + (packedReplays.has(r.hash) ? r.bytes : 0), 0) +
      (setOn && plan.beatmapSet !== null ? plan.beatmapSet.bytes : 0) +
      (websiteOn && plan.website !== null ? plan.website.bytes : 0);
    total.textContent = `Total: ${formatBytes(bytes)} (and the project)`;
  });
  body.append(
    el('p', {}, [
      el('b', { text: project.meta?.title ?? '' }),
      el('br'),
      two ? replayLabels(plan.replays).join(' vs ') : (project.meta?.subtitle ?? ''),
    ]),
    el('p', {
      class: 'faint',
      text:
        'Tick what the file takes along. A picture, video or sound that is not ticked is only named in the file: it shows as missing where the project is opened, and can be pointed to a file with Replace file….' +
        (plan.website === null ? '' : ' Website data that is not ticked is not in the file.'),
    }),
    ...sections,
    notPacked,
  );
  const cancel = el('button', { class: 'btn', text: 'Cancel', attrs: { type: 'button' } });
  cancel.addEventListener('click', close);
  const exportButton = el(
    'button',
    { class: 'btn btn--primary', attrs: { type: 'button', 'data-action': 'export' } },
    [icon('upload'), 'Export…'],
  );
  exportButton.addEventListener('click', () => {
    exportButton.disabled = true;
    call('projects.exportFile', {
      id: project.id,
      pack: {
        assets: [...packedAssets],
        replays: [...packedReplays],
        beatmapSet: setOn && plan.beatmapSet !== null,
        website: websiteOn,
      },
    }).then(
      (result) => {
        if (result === null) {
          exportButton.disabled = false;
          return;
        }
        close();
        showToast(`Exported ${result.fileName}.`, 'success');
        for (const notice of [...unreadLines(plan.replays, result.unread), ...result.notices]) {
          showToast(notice, 'warning');
        }
      },
      (error: unknown) => {
        exportButton.disabled = false;
        showToast(describeError(error), 'error');
      },
    );
  });
  // The total stays in view while the list scrolls.
  footer.append(total, el('span', { class: 'toolbar__spacer' }), cancel, exportButton);
  changed();
  exportButton.focus();
}
