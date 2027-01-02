import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { actionButton } from './settings-context.ts';
import type { SettingsContext, TutorialEntry } from './settings-context.ts';
import './tutorial-rows.css';

function buttonsOf({ id, progress }: TutorialEntry, ctx: SettingsContext): HTMLElement[] {
  const start = (label: string, modifiers = ''): HTMLElement =>
    actionButton(
      label,
      'tutorial-start',
      () => ctx.host.startTutorial(id, 'the beginning'),
      modifiers,
    );
  if (typeof progress !== 'number') return [start(progress === 'done' ? 'Run again' : 'Start')];
  return [
    start('Start over', 'btn--ghost'),
    actionButton('Continue', 'tutorial-continue', () =>
      ctx.host.startTutorial(id, 'where it stopped'),
    ),
  ];
}

function statusOf({ progress }: TutorialEntry): (Node | string)[] {
  if (progress === null) return [];
  return progress === 'done' ? [icon('check', 'sm'), 'Done'] : [`Stopped at step ${progress}`];
}

function tutorialRow(entry: TutorialEntry, ctx: SettingsContext): HTMLElement {
  const { id, name, steps } = entry;
  const list = el(
    'ol',
    { class: 'setting-tour__steps', attrs: { id: `tutorial-steps-${id}`, hidden: '' } },
    steps.map((text) => el('li', { text })),
  );
  const title = el(
    'button',
    {
      class: 'setting-tour__name',
      attrs: {
        type: 'button',
        'aria-expanded': 'false',
        'aria-controls': list.id,
        'data-action': 'tutorial-steps',
      },
    },
    [icon('chevron-right', 'sm'), name],
  );
  title.addEventListener('click', () => {
    list.hidden = !list.hidden;
    title.setAttribute('aria-expanded', String(!list.hidden));
  });
  return el('li', { class: 'setting-tour', attrs: { 'data-tutorial': id } }, [
    title,
    el('span', { class: 'setting-tour__count', text: `${steps.length} steps` }),
    el(
      'span',
      { class: 'setting-tour__status', attrs: { 'data-field': 'status' } },
      statusOf(entry),
    ),
    el('span', { class: 'setting-tour__buttons' }, buttonsOf(entry, ctx)),
    list,
  ]);
}

export function tutorialsControl(ctx: SettingsContext): HTMLElement {
  return el(
    'ul',
    { class: 'setting-tours' },
    ctx.host.tutorials().map((entry) => tutorialRow(entry, ctx)),
  );
}

export function tutorialsSearchText(ctx: SettingsContext): string {
  return ctx.host
    .tutorials()
    .flatMap(({ name, steps }) => [name, ...steps])
    .join('\n');
}
