import type { ApprovalRow } from './approvals';
import { api } from './api';
import { revocationsFor } from './session-revocation';

/**
 * Where the approvals screen reads and decides requests (AD-05): a company's, on M1's endpoints,
 * or the platform's own (M12 plan 4.9: signing everyone out), which platform admins ask for and
 * decide between themselves on the platform's endpoints. The cards, and the rules for who may do
 * what, are the same for both.
 */
export type ApprovalSourceName = 'company' | 'platform';

export interface ApprovalSource {
  readonly list: (which: 'open' | 'closed') => Promise<ApprovalRow[]>;
  readonly decide: (
    id: string,
    decision: 'approve' | 'reject',
    reason: string | undefined,
  ) => Promise<ApprovalRow>;
  readonly selfConfirm: (id: string, code: string) => Promise<ApprovalRow>;
  readonly cancel: (id: string) => Promise<ApprovalRow>;
}

const company: ApprovalSource = {
  list: (which) => api().approvals.list({ status: which }),
  decide: (id, decision, reason) =>
    api().approvals.decide({ id, decision, ...(reason ? { reason } : {}) }),
  selfConfirm: (id, code) => api().approvals.decide({ id, decision: 'self_confirm', code }),
  cancel: (id) => api().approvals.cancel({ id }),
};

const platform: ApprovalSource = {
  list: async (which) => revocationsFor(await api().platformAdmin.sessionRevocations({}), which),
  decide: (requestId, decision, reason) =>
    api().platformAdmin.decideSessionRevocation({
      requestId,
      decision,
      ...(reason ? { reason } : {}),
    }),
  selfConfirm: (requestId, code) =>
    api().platformAdmin.decideSessionRevocation({ requestId, decision: 'self_confirm', code }),
  cancel: (requestId) => api().platformAdmin.cancelSessionRevocation({ requestId }),
};

export const approvalSource = (name: ApprovalSourceName): ApprovalSource =>
  name === 'platform' ? platform : company;
