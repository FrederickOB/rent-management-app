import type { CSSProperties } from 'react';

/** A column's name, or anything else where a column is left out (`canEdit && 'Change'`). */
export type ColumnLabel = string | false | null | undefined;

/** The most columns a card can name. The widest list has twelve. */
export const MAX_COLUMNS = 14;

/**
 * A CSS string holding `text`. Backslashes and double quotes are escaped, and a line break, which
 * would end a CSS string early, becomes a space.
 */
export function cssString(text: string): string {
  const flat = text.replace(/[\r\n\f]+/g, ' ');
  return `"${flat.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * The columns' names as custom properties on the table (`--col-1`, `--col-2`, …), which the
 * stylesheet's `rows-as-cards` shows before each cell (M16 plan 4.1). The names travel in the
 * server's HTML, so a card is labelled before any script runs.
 */
export function columnLabelStyle(labels: readonly ColumnLabel[]): CSSProperties {
  const names = labels.filter((label): label is string => typeof label === 'string');
  if (names.length > MAX_COLUMNS)
    throw new Error(`A table names ${names.length} columns; cards can show ${MAX_COLUMNS}.`);
  const style: Record<string, string> = {};
  names.forEach((name, index) => {
    style[`--col-${index + 1}`] = cssString(name);
  });
  return style as CSSProperties;
}

/**
 * For a cell that follows a spanning cell (a totals row): it sits at the wrong place for its
 * column, so it names the column itself. `column` counts from 1 in the table's shown columns.
 */
export function ownColumnStyle(
  column: number | undefined,
  style?: CSSProperties,
): CSSProperties | undefined {
  if (column === undefined) return style;
  if (!Number.isInteger(column) || column < 1 || column > MAX_COLUMNS)
    throw new Error(`A cell names column ${column}; a table has columns 1 to ${MAX_COLUMNS}.`);
  return { '--label': `var(--col-${column}, '')`, ...style } as CSSProperties;
}
