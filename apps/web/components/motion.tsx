'use client';

import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import {
  type Arrival as ArrivalName,
  ARRIVAL_SETTLED_MS,
  floorsCookie,
  forgetSeenCookie,
  LEAD_WAIT_MS,
  leanAngles,
  parseSeen,
  prefersReducedMotion,
  SEEN_COOKIE,
  seenCookie,
} from '@/lib/motion';

// The script side of motion (ADR-020; M16 plan 4.3). The stylesheet's motion block does the
// moving; these parts only decide whether an arrival plays and tell the stylesheet where the
// pointer is. None of them draws anything of its own.

/**
 * What has played since this page was loaded. The server's cookie covers a reload and a new
 * tab; this covers going back to a page the browser kept, whose server answer still says "first
 * time".
 */
const played = new Set<string>();

const isSecure = (): boolean => window.location.protocol === 'https:';

function cookieValue(name: string): string | null {
  const found = document.cookie.split('; ').find((part) => part.startsWith(`${name}=`));
  return found ? found.slice(name.length + 1) : null;
}

/**
 * The cards inside arrive once per sign-in (ADR-020 point 10). `fresh` is the server's reading of
 * the session cookie (lib/motion `arrives`), so the first frame is already right. Once shown, the
 * arrival is written to the cookie and does not play again until the next sign-in.
 *
 * It renders one plain element around its children, marked `data-arriving` while the arrival may
 * play; the stylesheet's arrival classes do nothing outside one. The mark comes off once the
 * arrival has had its time, so a card or a bar that first appears later (a filter changed) is
 * simply there. `lead` is for a page whose lead card loads after the page: the mark waits for it.
 */
export function Arrival({
  name,
  fresh,
  lead = false,
  children,
  ...rest
}: {
  readonly name: ArrivalName;
  readonly fresh: boolean;
  readonly lead?: boolean;
  readonly children: ReactNode;
} & Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
    readonly [attribute: `data-${string}`]: string | undefined;
  }) {
  const [arriving, setArriving] = useState(() => fresh && !played.has(name));
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = element.current;
    if (!arriving || !node) return;
    let timer = 0;
    const settle = (after: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setArriving(false), after);
    };
    const isLead = (running: Animation) =>
      'animationName' in running && running.animationName === 'motion-lead';
    const onStart = (event: AnimationEvent) => {
      if (event.animationName === 'motion-lead') settle(ARRIVAL_SETTLED_MS);
    };
    // Without a lead to wait for, or with one already on its way, the arrival is under way now.
    const underWay = !lead || (node.getAnimations?.({ subtree: true }) ?? []).some(isLead);
    settle(underWay ? ARRIVAL_SETTLED_MS : LEAD_WAIT_MS);
    if (lead) node.addEventListener('animationstart', onStart);
    return () => {
      window.clearTimeout(timer);
      node.removeEventListener('animationstart', onStart);
    };
  }, [arriving, lead]);
  useEffect(() => {
    // Only an arrival that was offered is spent: a step opened before its turn keeps its own.
    if (!fresh) return;
    played.add(name);
    const seen = parseSeen(cookieValue(SEEN_COOKIE));
    if (!seen.includes(name)) document.cookie = seenCookie([...seen, name], isSecure());
  }, [fresh, name]);
  return (
    <div {...rest} ref={element} data-arriving={arriving ? '' : undefined}>
      {children}
    </div>
  );
}

/**
 * The set-up building: floors beyond those this browser has already seen in place drop in, once.
 * `seen` is the server's reading of the floors cookie (lib/motion `floorsSeen`).
 */
export function FloorsArrival({
  companyId,
  floors,
  seen,
  className,
  children,
}: {
  readonly companyId: string;
  /** Floors in place now: the steps that are done. */
  readonly floors: number;
  readonly seen: number;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const key = `floors-${companyId}-${floors}`;
  const [arriving] = useState(() => floors > seen && !played.has(key));
  useEffect(() => {
    played.add(key);
    if (floors === seen) return;
    const cookie = floorsCookie(companyId, floors, isSecure());
    if (cookie) document.cookie = cookie;
  }, [companyId, floors, key, seen]);
  return (
    <span className={className} data-arriving={arriving ? '' : undefined}>
      {children}
    </span>
  );
}

/** Sign-in and sign-out forget which arrivals have played, so the next sign-in has them again. */
export function forgetArrivals(): void {
  played.clear();
  document.cookie = forgetSeenCookie(isSecure());
}

/** On the pages before the app (sign-in, choosing a company): the next Home arrives afresh. */
export function ForgetArrivals() {
  useEffect(forgetArrivals, []);
  return null;
}

/**
 * A link card leans toward a mouse pointer (M16 plan 4.3). One listener for the whole app: it
 * finds the card under the pointer by the stylesheet's `motion-lean` class and gives it the two
 * angles. Nothing happens for a finger, a pen, or a person who has asked for less motion; the
 * card's lift under the pointer or focus is the stylesheet's own.
 */
export function LeanPointer() {
  useEffect(() => {
    let last: HTMLElement | null = null;
    const rest = (card: HTMLElement | null) => {
      card?.style.removeProperty('--lean-x');
      card?.style.removeProperty('--lean-y');
    };
    const onMove = (event: PointerEvent) => {
      const card =
        event.pointerType === 'mouse' && event.target instanceof Element && !prefersReducedMotion()
          ? event.target.closest<HTMLElement>('.motion-lean')
          : null;
      if (card !== last) rest(last);
      last = card;
      if (!card) return;
      const angles = leanAngles(card.getBoundingClientRect(), event.clientX, event.clientY);
      card.style.setProperty('--lean-x', `${angles.x}deg`);
      card.style.setProperty('--lean-y', `${angles.y}deg`);
    };
    const onLeave = () => {
      rest(last);
      last = null;
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      rest(last);
    };
  }, []);
  return null;
}
