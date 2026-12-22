import { createSwitch } from '../ui/switch.ts';
import type { SettingsContext } from './settings-context.ts';

export function askBeforeDeletingControl(ctx: SettingsContext): HTMLElement {
  return createSwitch({
    label: 'Ask before deleting',
    checked: ctx.prefs().library.confirmDelete,
    name: 'confirmDelete',
    onChange: (confirmDelete) => ctx.update({ library: { ...ctx.prefs().library, confirmDelete } }),
  });
}
