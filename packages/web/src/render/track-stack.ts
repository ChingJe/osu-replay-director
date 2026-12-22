import { Container } from 'pixi.js';

/** What the player draws around a play, ordered by the tracks of the time line and parted by the play's. */
export class TrackStack {
  /** Behind the play: what is on its track or on a lower one. */
  readonly under = new Container({ sortableChildren: true });
  readonly over = new Container({ sortableChildren: true });
  private play = -1;

  /** Nodes of one track keep the order they were added in. */
  add(node: Container, track: number): void {
    node.zIndex = track;
    this.put(node);
  }

  splitAt(track: number): void {
    if (track === this.play) return;
    this.play = track;
    for (const node of [...this.under.children, ...this.over.children]) this.put(node);
  }

  private put(node: Container): void {
    (node.zIndex <= this.play ? this.under : this.over).addChild(node);
  }
}
