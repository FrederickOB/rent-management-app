import { isOpen, type ApprovalStatus } from '@rent/domain/approvals';
import { errorCode } from './errors';

/**
 * Platform-wide session revocation (M12 plan 4.9; AD-06), for incidents: a platform admin asks with
 * a reason, a second platform admin approves it on the approvals screen, and on approval every
 * session on the platform ends. These are its words and checks; the API decides and records it.
 */

/** The approval's action type. */
export const SIGN_EVERYONE_OUT = 'platform.sessions.revoke_all';

export const SIGN_EVERYONE_OUT_LABEL = 'Sign everyone out, on every device';

export const SIGN_EVERYONE_OUT_REASON_MIN = 10;
export const SIGN_EVERYONE_OUT_REASON_MAX = 500;

/** The reason goes into the audit chain by value, so it carries no personal data. */
export const SIGN_EVERYONE_OUT_HINT =
  'What happened, and why every session must end now. No names or personal details: it is kept in the audit log.';

export function signEveryoneOutReasonProblem(reason: string): string | null {
  const length = reason.trim().length;
  if (length < SIGN_EVERYONE_OUT_REASON_MIN)
    return `Give a reason of at least ${SIGN_EVERYONE_OUT_REASON_MIN} characters. It is kept in the audit log.`;
  if (length > SIGN_EVERYONE_OUT_REASON_MAX)
    return `Keep the reason under ${SIGN_EVERYONE_OUT_REASON_MAX} characters.`;
  return null;
}

/** What approving it does, said plainly wherever it is asked for or decided. */
export const SIGN_EVERYONE_OUT_IMPACT =
  'Everyone who is signed in is signed out at once, on every device: landlords, agency staff and owners on the web, caretakers, tenants in the app, and every platform admin, you included. Passwords, authenticators and records stay as they are. Tenants stop getting app notifications until they sign in again; meanwhile messages reach them by WhatsApp, SMS or email where they have agreed to it. Each person signs in again: staff with their password and authenticator, caretakers and tenants with a code sent to their phone.';

/** Shown to the person who asked, once the request is made. */
export const SIGN_EVERYONE_OUT_ASKED =
  'Asked. Nothing has changed yet: every session ends only once a second platform admin approves it on the Approvals page. With no other platform admin, you confirm it there yourself after the cooling-off.';

/** The words of the approver's confirmation. */
export const SIGN_EVERYONE_OUT_CONFIRM =
  'Approve signing everyone out? Every session on the platform ends as soon as you confirm, your own included, and you will be asked to sign in again.';

/** A lone platform admin's confirmation after the cooling-off (OQ-29), before the code is sent. */
export const SIGN_EVERYONE_OUT_SELF_CONFIRM =
  'Sign everyone out now? Every session on the platform ends as soon as you confirm, your own included, and you will be asked to sign in again.';

/** After approval or self-confirmation: the decider's own session has ended too. */
export const SIGN_EVERYONE_OUT_DONE = 'Done: every session has ended. Sign in again to carry on.';

/** The request's facts for the approvals card: its reason. Its impact is the card's warning. */
export function signEveryoneOutFacts(
  payload: unknown,
): { readonly label: string; readonly value: string }[] {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return [];
  const data = payload as Record<string, unknown>;
  const facts: { label: string; value: string }[] = [];
  if (typeof data.reason === 'string' && data.reason.trim())
    facts.push({ label: 'Reason given', value: data.reason.trim() });
  return facts;
}

/**
 * The API's refusals when asking, by code. A reason that is too short or too long never reaches
 * the API: the form checks it first (`signEveryoneOutReasonProblem`), with the contract's bounds.
 */
export const SIGN_EVERYONE_OUT_MESSAGES: Record<string, string> = {
  // 409 `approval_open` (approvals engine): one request at a time.
  APPROVAL_OPEN:
    'A request to sign everyone out is already waiting. Decide it, or withdraw it, on the Approvals page.',
};

export const signEveryoneOutMessage = (error: unknown): string | null =>
  SIGN_EVERYONE_OUT_MESSAGES[errorCode(error)] ?? null;

/** Whether asking was refused because a request is already waiting: the card then shows it. */
export const alreadyWaiting = (error: unknown): boolean => errorCode(error) === 'APPROVAL_OPEN';

/**
 * The asking platform admin's name, by person, from each request's payload (`initiatedByName`),
 * so the second admin can check with them out of band before approving. Platform admins cannot
 * list a company's people, so the name comes with the request.
 */
export function requesterNames(
  rows: readonly { readonly initiatedBy: string; readonly payload: unknown }[],
): Map<string, string> {
  const names = new Map<string, string>();
  for (const row of rows) {
    const payload = row.payload;
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) continue;
    const name = (payload as Record<string, unknown>).initiatedByName;
    if (typeof name === 'string' && name.trim()) names.set(row.initiatedBy, name.trim());
  }
  return names;
}

/**
 * The platform's revocation requests for one tab of the approvals screen. The API lists the open
 * ones first, then the last 20 closed, in one answer; the screen shows them as it shows a company's.
 */
export function revocationsFor<T extends { readonly status: ApprovalStatus }>(
  rows: readonly T[],
  which: 'open' | 'closed',
): T[] {
  return rows.filter((row) => isOpen(row.status) === (which === 'open'));
}

/** Where nobody else can approve (a lone platform admin), the cooling-off words (OQ-29). */
export const NO_OTHER_PLATFORM_ADMIN =
  'No other platform admin can approve this. You can confirm it yourself after';
