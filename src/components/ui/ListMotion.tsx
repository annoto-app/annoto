import { Component, createRef, type ReactElement } from 'react';
import { moveFrom, placesOf, type Places } from '../../lib/motion/places';

interface Props {
  /** The order that, when it changes, is worth following: the rows' ids, or what they are sorted by. */
  order: string;
}

/**
 * Put it anywhere inside a `data-move-root`: when `order` changes, everything there with a `data-move="name"` slides
 * from where it was, what is new fades in, and what left fades out. Leave out of `order` what changes with every key
 * (a list filtered as one types): it would never rest.
 *
 * A class for getSnapshotBeforeUpdate, React's one moment to measure the page right before it changes.
 */
export class ListMotion extends Component<Props> {
  private readonly marker = createRef<HTMLSpanElement>();

  private root(): Element | null {
    return this.marker.current?.closest('[data-move-root]') ?? null;
  }

  getSnapshotBeforeUpdate(before: Props): Places | null {
    const root = before.order === this.props.order ? null : this.root();
    return root && placesOf(root);
  }

  componentDidUpdate(_props: Props, _state: unknown, was: Places | null): void {
    const root = was && this.root();
    if (root) moveFrom(root, was);
  }

  render(): ReactElement {
    return <span ref={this.marker} hidden />;
  }
}
