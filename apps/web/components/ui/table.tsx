import type { CSSProperties, HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { columnLabelStyle, ownColumnStyle, type ColumnLabel } from '@/lib/table-labels';
import { ScrollFrame } from './scroll-frame';

/**
 * The width of the table's own frame below which its rows are drawn as cards (M16 plan 4.1):
 * 40, 48 or 54 rem. A list picks the one just under the width its columns need, so it is a table
 * wherever a table fits and cards wherever it would be cut off. The frame's width decides, not the
 * screen's, so a list in a narrow column behaves the same on a phone, a tablet and a laptop.
 *
 * Written out in full, because Tailwind reads class names from the source.
 */
const STACK = {
  sm: '@max-[40rem]:rows-as-cards',
  md: '@max-[48rem]:rows-as-cards',
  lg: '@max-[54rem]:rows-as-cards',
} as const;

export type TableStack = keyof typeof STACK;

/**
 * A table whose rows become cards when its frame is too narrow for its columns (M16 plan 4.1).
 *
 * `labels` names the columns, in order, as the header row does. A card shows each cell under its
 * column's name; the first cell is the card's heading and needs none. One set of markup serves
 * both: the same rows, links, buttons and test ids at every width.
 *
 * The roles are written out, here and on the rows (`role="row"`, `role="rowgroup"`), because some
 * browsers stop treating a table as a table once its rows are drawn as blocks. With the roles a
 * screen reader hears rows, cells and column headers at every width; the header row is hidden from
 * sight on cards, not from assistive technology.
 *
 * A table that is still wider than its frame scrolls sideways inside it, and says so
 * (ScrollFrame). A row under the pointer is tinted, so a wide row is easy to follow across.
 */
export function Table({
  className,
  caption,
  labels,
  stack = 'md',
  style,
  children,
  ...rest
}: HTMLAttributes<HTMLTableElement> & {
  readonly caption?: string;
  /** The columns' names, in order; an entry that is not text (a column left out) is skipped. */
  readonly labels?: readonly ColumnLabel[];
  readonly stack?: TableStack;
}) {
  const labelStyle: CSSProperties | undefined = labels ? columnLabelStyle(labels) : undefined;
  return (
    <ScrollFrame name={caption ?? 'Table'} cards={Boolean(labels)}>
      <table
        role="table"
        className={cn(
          'min-w-full divide-y divide-border text-left text-sm [&_tbody_tr:hover]:bg-muted/50',
          labels && STACK[stack],
          className,
        )}
        style={labelStyle ? { ...labelStyle, ...style } : style}
        {...rest}
      >
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        {children}
      </table>
    </ScrollFrame>
  );
}

/**
 * For the few tables written by hand, with their own look (the dashboard's, the audit log's):
 * what makes their rows cards on a narrow frame. Put the table in a `ScrollFrame` with `cards`,
 * spread this on the `<table>`, and write the roles on its rows and cells.
 */
export function cardTable(labels: readonly ColumnLabel[], stack: TableStack = 'md') {
  return { role: 'table', className: STACK[stack], style: columnLabelStyle(labels) } as const;
}

/**
 * A cell that follows a spanning cell (a totals row) sits at the wrong place for its column, so
 * it says which column it is: `column` is the column's number, from 1, in the table's `labels`.
 */
const ownLabel = ownColumnStyle;

export function Th({
  className,
  scope = 'col',
  column,
  style,
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement> & { readonly column?: number }) {
  return (
    <th
      role={scope === 'row' ? 'rowheader' : 'columnheader'}
      scope={scope}
      style={ownLabel(column, style)}
      className={cn('bg-muted/70 px-4 py-2.5 text-xs font-medium text-muted-foreground', className)}
      {...rest}
    />
  );
}

export function Td({
  className,
  column,
  style,
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement> & { readonly column?: number }) {
  return (
    <td
      role="cell"
      style={ownLabel(column, style)}
      className={cn('px-4 py-3 align-top text-foreground', className)}
      {...rest}
    />
  );
}
