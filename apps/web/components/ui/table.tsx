import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

/**
 * A table that scrolls sideways on narrow screens instead of squeezing its columns. The wrapper
 * is positioned so screen-reader-only text inside cannot escape it and widen the page. A row under
 * the pointer is tinted, so a wide row is easy to follow across.
 */
export function Table({
  className,
  caption,
  children,
  ...rest
}: HTMLAttributes<HTMLTableElement> & { readonly caption?: string }) {
  return (
    <div className="relative overflow-x-auto">
      <table
        className={cn(
          'min-w-full divide-y divide-border text-left text-sm [&_tbody_tr:hover]:bg-muted/50',
          className,
        )}
        {...rest}
      >
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        {children}
      </table>
    </div>
  );
}

export function Th({ className, ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope="col"
      className={cn(
        'bg-muted/70 px-4 py-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground',
        className,
      )}
      {...rest}
    />
  );
}

export function Td({ className, ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-4 py-3 align-top text-foreground', className)} {...rest} />;
}
