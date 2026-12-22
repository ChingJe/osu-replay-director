import { BACKGROUND_LIMITS } from '@ord/core/edit';
import type { SceneClip, TimelineEdit } from '@ord/core/edit';
import type { StudioState } from '../../project/studio-state.ts';
import { formRow, numberField } from '../../ui/options-form.ts';
import { section, withTip } from './parts.ts';

const SECTION_TIP =
  'Dims and blurs everything under the card while it shows. It comes and goes with the card.';

export function cardBehindRows(state: StudioState, cards: readonly SceneClip[]): HTMLElement[] {
  if (cards.length === 0) return [];
  const clips = cards.map((card) => card.id);
  const field = (
    name: 'dim' | 'blur',
    label: string,
    unit: string,
    scale: number,
    perPixel: number,
  ): HTMLElement => {
    const values = new Set(cards.map((card) => card.behind?.[name] ?? 0));
    const [first] = values;
    const { min, max } = BACKGROUND_LIMITS[name];
    const edit = (shown: number): TimelineEdit => ({
      op: 'setBehind',
      clips,
      patch: { [name]: shown / scale },
    });
    const input = numberField({
      value: values.size > 1 ? null : first! * scale,
      name: `behind-${name}`,
      unit,
      step: 1,
      scrub: {
        perPixel,
        min: min * scale,
        max: max * scale,
        decimals: 0,
        live: (shown) => state.previewEdit(edit(shown)),
        end: () => state.finish('Behind the card'),
        cancel: () => state.cancel(),
      },
      onCommit: (shown) => state.edit(edit(shown)),
    });
    if (values.size > 1) input.querySelector('input')!.placeholder = 'Mixed';
    return formRow(label, input, name === 'dim' ? 'behindDim' : 'behindBlur');
  };
  return [
    withTip(section('Behind the card'), SECTION_TIP),
    field('dim', 'Dim', '%', 100, 0.5),
    field('blur', 'Blur', 'px', 1, 0.25),
  ];
}
