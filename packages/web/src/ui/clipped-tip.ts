/**
 * Makes `node` show `text` (by default what is written in it then) as its tip while the text is cut
 * short in the node (an ellipsis or a clip). The tooltip reads the tip as the pointer arrives or the
 * focus does, so the tip is set on `pointerover` and `focusin`. A tip that is not the text set here
 * is left as it is.
 */
export function tipWhenClipped(node: HTMLElement, text?: string): void {
  const measure = (): void => {
    const ours = node.dataset.tip !== undefined && node.dataset.tip === node.dataset.clipped;
    if (node.hasAttribute('disabled') || (node.dataset.tip !== undefined && !ours)) return;
    if (node.scrollWidth > node.clientWidth) {
      const tip = text ?? node.textContent;
      node.dataset.tip = tip;
      node.dataset.clipped = tip;
    } else if (ours) {
      delete node.dataset.tip;
      delete node.dataset.clipped;
    }
  };
  node.addEventListener('pointerover', measure);
  node.addEventListener('focusin', measure);
}
