/**
 * The home page's two short lists (M14 plan 4.4). Nothing here adds money up: every amount shown
 * is one the API returned. This only picks which of the API's rows to show.
 */
export const HOME_LIST_ROWS = 5;

/**
 * The rows whose oldest unpaid line fell due first, oldest first; rows with the same date keep the
 * API's order. `oldestDueDate` is a business date, `YYYY-MM-DD`, so it compares as text.
 */
export function longestOverdue<Row extends { readonly oldestDueDate: string }>(
  rows: readonly Row[],
  take: number = HOME_LIST_ROWS,
): Row[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => a.row.oldestDueDate.localeCompare(b.row.oldestDueDate) || a.index - b.index)
    .slice(0, take)
    .map(({ row }) => row);
}
