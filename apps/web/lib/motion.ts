/**
 * Motion in the web app (ADR-020; M16 plan 4.3). The stylesheet's motion block does the moving;
 * this module answers what the stylesheet cannot: whether an arrival has already played, which
 * floors of the set-up building have been seen, and how far a card leans toward the pointer.
 *
 * It imports no code (one type), so server components, client components and tests can all use
 * it.
 *
 * An arrival plays once per sign-in (ADR-020 point 10). The server reads a session cookie and
 * marks the page `data-arriving` only the first time, so the first frame is already right and no
 * script runs before paint. The browser writes the cookie once the page has shown
 * (components/motion.tsx), and the sign-in pages and Sign out clear it.
 */

import type { CSSProperties } from 'react';

/** A session cookie: it holds no person, company or figure, only which arrivals have played. */
export const SEEN_COOKIE = 'rent_seen';

/** Home's cards, and each set-up step's card on the guide. */
export type Arrival = 'home' | `step-${string}`;

const ARRIVAL = /^(home|step-[a-z]{1,24})$/;

/** The arrivals a cookie names, each once; anything else in it is ignored. */
export function parseSeen(value: string | null | undefined): Arrival[] {
  if (!value) return [];
  return [...new Set(value.split('.').filter((part): part is Arrival => ARRIVAL.test(part)))];
}

/** Whether an arrival should play: only when it has not played since sign-in. */
export function arrives(seen: readonly Arrival[], arrival: Arrival): boolean {
  return !seen.includes(arrival);
}

/**
 * How long an arrival is given once it is under way, in milliseconds: the tokens' limit (800) and
 * a little over. After it the page is no longer marked as arriving, so nothing that appears later
 * moves in.
 */
export const ARRIVAL_SETTLED_MS = 1000;

/** How long a page waits for a lead card that loads after it, before it gives the arrival up. */
export const LEAD_WAIT_MS = 20_000;

/** The cookie after these arrivals have played. No Max-Age: it ends with the browser session. */
export function seenCookie(seen: readonly Arrival[], secure: boolean): string {
  const attributes = ['Path=/', 'SameSite=Lax', ...(secure ? ['Secure'] : [])];
  return [`${SEEN_COOKIE}=${parseSeen(seen.join('.')).join('.')}`, ...attributes].join('; ');
}

/** The cookie that forgets every arrival, at sign-in and sign-out. */
export function forgetSeenCookie(secure: boolean): string {
  const attributes = ['Path=/', 'Max-Age=0', 'SameSite=Lax', ...(secure ? ['Secure'] : [])];
  return [`${SEEN_COOKIE}=`, ...attributes].join('; ');
}

/**
 * The set-up building's floors already seen in place, per company, on this browser, for a year
 * as the set-up preferences are kept (lib/setup). A floor drops into place the first time it is
 * seen done, and is simply there afterwards.
 */
export const FLOORS_COOKIE = 'rent_floors';

const COMPANY_ID = /^[0-9a-f-]{8,64}$/i;

/** How many floors this browser has seen in place for this company; none for any other value. */
export function floorsSeen(value: string | null | undefined, companyId: string): number {
  if (!value) return 0;
  const [company, count, ...rest] = value.split(':');
  if (rest.length || company !== companyId || !count || !/^\d{1,2}$/.test(count)) return 0;
  return Number(count);
}

export function floorsCookie(companyId: string, floors: number, secure: boolean): string | null {
  if (!COMPANY_ID.test(companyId) || !Number.isInteger(floors) || floors < 0 || floors > 99)
    return null;
  const attributes = ['Path=/', 'Max-Age=31536000', 'SameSite=Lax', ...(secure ? ['Secure'] : [])];
  return [`${FLOORS_COOKIE}=${companyId}:${floors}`, ...attributes].join('; ');
}

/** What a card that rises on arrival is given: its classes and its place in the row. */
export interface RiseProps {
  readonly className?: string;
  readonly style?: CSSProperties;
}

/**
 * The stylesheet's `motion-rise` for a card, with its place among the cards that rise after the
 * lead. A card carries it always: it moves only inside a page that is arriving. Spread it onto
 * the card: `<Card {...rise(2, 'flex flex-col')} />`.
 */
export function rise(order: number, className?: string): RiseProps {
  const style = { '--motion-order': Math.max(0, Math.trunc(order)) } as CSSProperties;
  return { className: className ? `${className} motion-rise` : 'motion-rise', style };
}

/** The most a link card leans toward the pointer, in degrees (M16 plan 4.3). */
export const LEAN_DEGREES = 3;

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * How a card leans toward a pointer at (x, y): the edge under the pointer dips away, by at most
 * LEAN_DEGREES at the card's edge and nothing at its middle. Angles are whole tenths of a degree.
 */
export function leanAngles(
  box: Box,
  x: number,
  y: number,
): { readonly x: number; readonly y: number } {
  if (box.width <= 0 || box.height <= 0) return { x: 0, y: 0 };
  const clamp = (value: number) => Math.min(1, Math.max(-1, value));
  const across = clamp(((x - box.left) / box.width) * 2 - 1);
  const down = clamp(((y - box.top) / box.height) * 2 - 1);
  const tenth = (value: number) => Math.trunc(value * 10) / 10 || 0;
  // Pointer above the middle: the top edge goes back (a positive turn about the x axis).
  return { x: tenth(-down * LEAN_DEGREES), y: tenth(across * LEAN_DEGREES) };
}

/** The media query the stylesheet's one reduced-motion rule answers to. */
export const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/**
 * Whether this person has asked their device for less motion. The one place script asks; the
 * stylesheet's rule covers everything drawn with a class. False on the server.
 */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(REDUCED_MOTION).matches;
}
