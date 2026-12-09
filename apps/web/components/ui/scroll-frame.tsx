'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface Edges {
  readonly left: boolean;
  readonly right: boolean;
}

const NONE: Edges = { left: false, right: false };

/**
 * The frame a table sits in (M16 plan 4.1). It is the container whose width decides whether the
 * rows are drawn as cards, and it scrolls sideways when the table is still wider than it.
 *
 * A frame that scrolls says so three ways, and only while it does: a soft edge on the side that
 * has more, a name ("Payments, scrolls sideways") and a place in the tab order, so it can be
 * scrolled with the arrow keys. A frame whose table fits is none of those, and adds no tab stop.
 *
 * The inner element is positioned so screen-reader-only text inside cannot escape it and widen
 * the page.
 */
export function ScrollFrame({
  name,
  cards,
  children,
}: {
  readonly name: string;
  /** Whether the table inside may be drawn as cards, which makes this frame a size container. */
  readonly cards: boolean;
  readonly children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<Edges>(NONE);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const read = () => {
      const more = frame.scrollWidth - frame.clientWidth;
      const next: Edges = { left: frame.scrollLeft > 1, right: more - frame.scrollLeft > 1 };
      setEdges((now) => (now.left === next.left && now.right === next.right ? now : next));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(frame);
    if (frame.firstElementChild) watch.observe(frame.firstElementChild);
    frame.addEventListener('scroll', read, { passive: true });
    return () => {
      watch.disconnect();
      frame.removeEventListener('scroll', read);
    };
  }, []);

  const scrolls = edges.left || edges.right;
  return (
    <div className="relative" data-scrolls={scrolls || undefined}>
      <div
        ref={ref}
        className={cn(
          'relative overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          cards && '@container',
        )}
        {...(scrolls
          ? { role: 'region', 'aria-label': `${name}, scrolls sideways`, tabIndex: 0 }
          : {})}
      >
        {children}
      </div>
      {edges.left ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-linear-to-r from-foreground/10 to-transparent"
        />
      ) : null}
      {edges.right ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-linear-to-l from-foreground/10 to-transparent"
        />
      ) : null}
    </div>
  );
}
