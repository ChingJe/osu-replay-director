import { elementsOf } from './targets.ts';
import type { TargetName } from './targets.ts';

const FOCUSABLE = 'button, input, a[href], [tabindex]:not([tabindex="-1"])';

/** Gives the focus to what `name` stands for, or to the first thing in it that takes it. */
export function focusWithin(name: TargetName): void {
  for (const element of elementsOf(name)) {
    const control = element.matches(FOCUSABLE)
      ? element
      : element.querySelector<HTMLElement>(FOCUSABLE);
    if (control === null) continue;
    control.focus({ focusVisible: true } as FocusOptions);
    return;
  }
}
