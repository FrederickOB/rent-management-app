'use client';

import { useSyncExternalStore, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { buttonVariants } from './button-variants';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
type Size = 'md' | 'sm';

const noSubscription = () => () => {};

/** False in the server-rendered HTML and while hydrating; true once React runs in the browser. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: Variant;
  readonly size?: Size;
  /** Disables the button and tells assistive technology that work is in progress. */
  readonly pending?: boolean;
}

/**
 * Buttons default to `type="button"`, so only an explicit submit button submits a form.
 *
 * Every button stays disabled until React has hydrated. Before that a click does nothing,
 * except on a submit button, where the browser would submit the form itself as a GET and put
 * its fields (a password, an email address) in the URL and the server's request log. While
 * waiting, buttons look normal; only a real `disabled` or `pending` dims them.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  pending = false,
  type = 'button',
  disabled,
  className,
  children,
  ...rest
}: ButtonProps) {
  const hydrated = useHydrated();
  const off = Boolean(disabled) || pending;
  return (
    <button
      type={type}
      disabled={off || !hydrated}
      aria-busy={pending || undefined}
      className={cn(
        buttonVariants({ variant, size }),
        off && 'cursor-not-allowed opacity-60',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
