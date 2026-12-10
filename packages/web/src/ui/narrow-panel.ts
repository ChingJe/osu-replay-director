/**
 * Marks `panel` with `data-narrow` while it is narrower than `below` pixels (and shown), so the
 * style sheets can give a narrow panel's rows another layout without touching its usual look. The
 * panel's own size is what is watched: a container query would contain the menus in it.
 */
export function watchNarrow(panel: HTMLElement, below = 300): void {
  // A page without resize observers (a test page) keeps the usual layout.
  if (typeof ResizeObserver === 'undefined') return;
  new ResizeObserver((entries) => {
    // The border box: the panel's width as the layout sets it (300 px by default), borders included.
    const width = entries.at(-1)?.borderBoxSize[0]?.inlineSize ?? 0;
    panel.toggleAttribute('data-narrow', width > 0 && width < below);
  }).observe(panel);
}
