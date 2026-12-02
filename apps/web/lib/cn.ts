import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Joins class names, skipping the empty ones, and lets a later Tailwind class win over an earlier
 * one for the same property (shadcn's helper): `cn('px-4', 'px-2')` is `px-2`, so a caller's
 * `className` overrides a primitive's default instead of fighting it.
 */
export function cn(...parts: ClassValue[]): string {
  return twMerge(clsx(parts));
}
