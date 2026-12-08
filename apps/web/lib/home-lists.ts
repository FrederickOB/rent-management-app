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

/** How many rows each side of "Needs you" shows before its link to the full list. */
export const NEEDS_YOU_ROWS = 3;

/**
 * The waiting requests for "Needs you" (M14 plan 4.4): the ones this person can act on first, then
 * the rest, each side in the API's order. `canAct` is the approvals screen's own rule
 * (`approvalMoves`), so Home never offers a decision the screen would not.
 */
export function waitingFirstYours<Row>(
  rows: readonly Row[],
  canAct: (row: Row) => boolean,
  take: number = NEEDS_YOU_ROWS,
): { readonly row: Row; readonly yours: boolean }[] {
  const marked = rows.map((row) => ({ row, yours: canAct(row) }));
  return [...marked.filter((m) => m.yours), ...marked.filter((m) => !m.yours)].slice(0, take);
}
