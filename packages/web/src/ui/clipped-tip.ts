/**
 * Makes `node` show `text` as its tip while the text is cut short in the node (an ellipsis or a
 * clip). The tooltip reads the tip as the pointer arrives, so the tip is set on `pointerover`.
 * A tip the node already has is left as it is.
 */
export function tipWhenClipped(node: HTMLElement, text: string): void {
  node.addEventListener('pointerover', () => {
    const ours = node.dataset.clipped !== undefined;
    if (node.hasAttribute('disabled') || (node.dataset.tip !== undefined && !ours)) return;
    if (node.scrollWidth > node.clientWidth) {
      node.dataset.tip = text;
      node.dataset.clipped = '';
    } else if (ours) {
      delete node.dataset.tip;
      delete node.dataset.clipped;
    }
  });
}
