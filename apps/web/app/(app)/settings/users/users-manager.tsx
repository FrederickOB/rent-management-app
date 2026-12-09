'use client';

import type { MembershipRow } from '@rent/contracts';
import type { CompanyKind } from '@rent/domain/policy';
import Link from 'next/link';
import { Fragment, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Table, Td, Th } from '@/components/ui/table';
import { api } from '@/lib/api';
import { toProblem } from '@/lib/errors';
import { AWAITING_APPROVAL_TEXT } from '@/lib/membership-approval';
import { formatDate, roleLabel } from '@/lib/format';
import { EditMembership, type ScopeOptions } from './edit-membership';
import { InviteForm } from './invite-form';
import { scopeSummary, type ScopeNames } from './scope';

const STATUS_LABELS: Record<MembershipRow['status'], string> = {
  invited: 'Invited',
  active: 'Active',
  revoked: 'Removed',
};

export interface UsersManagerProps {
  readonly initialRows: readonly MembershipRow[];
  /** From the policy (membership.manage); the API refuses anything else regardless. */
  readonly canManage: boolean;
  readonly canSearchAudit: boolean;
  readonly selfPersonId: string;
  readonly timeZone: string;
  readonly companyKind: CompanyKind;
  /** Owners and properties for the access pickers (AD-02), when this session may list them. */
  readonly scopeOptions: ScopeOptions;
}

type Notice = {
  readonly tone: 'success' | 'error';
  readonly text: string;
  /** It waits for a second person (founder D1): Approvals is linked. */
  readonly approvals?: boolean;
} | null;

/** Memberships (AD-03): list, invite, change role, scope and approver flag, and remove. */
export function UsersManager({
  initialRows,
  canManage,
  canSearchAudit,
  selfPersonId,
  timeZone,
  companyKind,
  scopeOptions,
}: UsersManagerProps) {
  const [rows, setRows] = useState<readonly MembershipRow[]>(initialRows);
  const [notice, setNotice] = useState<Notice>(null);
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const names = useMemo<ScopeNames>(
    () => ({
      owners: new Map((scopeOptions.owners ?? []).map((o) => [o.value, o.label])),
      properties: new Map((scopeOptions.properties ?? []).map((p) => [p.value, p.label])),
    }),
    [scopeOptions],
  );

  async function refresh(message: string, approvals = false) {
    setNotice({ tone: 'success', text: message, approvals });
    try {
      setRows(await api().memberships.list());
    } catch (failure) {
      setNotice({ tone: 'error', text: toProblem(failure).message });
    }
  }

  async function remove(row: MembershipRow) {
    setBusy(true);
    try {
      await api().memberships.revoke({ membershipId: row.membershipId });
      setRemoving(null);
      await refresh(`${row.name} no longer has access to this company.`);
    } catch (failure) {
      setNotice({ tone: 'error', text: toProblem(failure).message });
    } finally {
      setBusy(false);
    }
  }

  const showActions = canManage || canSearchAudit;
  const columns = showActions ? 6 : 5;

  return (
    <>
      {canManage && inviting ? (
        <Card>
          <CardHeader
            title="Invite someone"
            description="Staff get an email to set a password. Caretakers sign in with a code sent to their phone."
          />
          <CardBody>
            <InviteForm
              onInvited={(message, approvals) => {
                setInviting(false);
                void refresh(message, approvals);
              }}
              onCancel={() => setInviting(false)}
            />
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="People"
          description="Everyone with access to this company, including people who have not accepted their invitation yet."
          actions={
            canManage && !inviting ? (
              <Button
                onClick={() => {
                  setInviting(true);
                  setNotice(null);
                }}
              >
                Invite someone
              </Button>
            ) : null
          }
        />
        <CardBody>
          {notice ? (
            <Alert tone={notice.tone}>
              {notice.text}
              {notice.approvals ? (
                <>
                  {' '}
                  <Link href="/approvals" className="font-medium underline underline-offset-2">
                    Open Approvals
                  </Link>
                </>
              ) : null}
            </Alert>
          ) : null}
          <Table
            stack="lg"
            labels={['Person', 'Role', 'Status', 'Access', 'Added', showActions && '']}
            caption="People in this company"
          >
            <thead role="rowgroup">
              <tr role="row">
                <Th>Person</Th>
                <Th>Role</Th>
                <Th>Status</Th>
                <Th>Access</Th>
                <Th>Added</Th>
                {showActions ? (
                  <Th>
                    <span className="sr-only">Actions</span>
                  </Th>
                ) : null}
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-border">
              {rows.map((row) => {
                const self = row.personId === selfPersonId;
                const open = row.status !== 'revoked';
                return (
                  <Fragment key={row.membershipId}>
                    <tr
                      role="row"
                      data-testid="membership-row"
                      className={open ? undefined : 'text-muted-foreground'}
                    >
                      <Td>
                        <p className="font-medium">
                          {row.name}
                          {self ? (
                            <span className="font-normal text-muted-foreground"> (you)</span>
                          ) : null}
                        </p>
                        <p className="text-muted-foreground">
                          {row.email ?? row.phoneMasked ?? 'No contact details'}
                        </p>
                      </Td>
                      <Td>
                        <p>{roleLabel(row.role)}</p>
                        {row.nominatedApprover ? (
                          <p className="text-muted-foreground">Nominated approver</p>
                        ) : null}
                        {row.whatsappConsent ? (
                          <p className="text-muted-foreground">Emergency alerts on WhatsApp</p>
                        ) : null}
                      </Td>
                      <Td>
                        {STATUS_LABELS[row.status]}
                        {row.status === 'invited' && row.approvalRequestId ? (
                          <p
                            className="text-muted-foreground"
                            data-testid="membership-awaiting-approval"
                          >
                            {AWAITING_APPROVAL_TEXT}.{' '}
                            <Link
                              href="/approvals"
                              className="font-medium underline underline-offset-2"
                            >
                              Approvals
                            </Link>
                          </p>
                        ) : null}
                      </Td>
                      <Td>{scopeSummary(row.scope, names)}</Td>
                      <Td className="whitespace-nowrap">{formatDate(row.createdAt, timeZone)}</Td>
                      {showActions ? (
                        <Td>
                          <div className="flex justify-end gap-2 whitespace-nowrap">
                            {canManage && open && !self ? (
                              <>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  aria-label={`Change ${row.name}`}
                                  aria-expanded={editing === row.membershipId}
                                  onClick={() => {
                                    setEditing(
                                      editing === row.membershipId ? null : row.membershipId,
                                    );
                                    setRemoving(null);
                                    setNotice(null);
                                  }}
                                >
                                  Change
                                </Button>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  aria-label={`Remove ${row.name}`}
                                  aria-expanded={removing === row.membershipId}
                                  onClick={() => {
                                    setRemoving(
                                      removing === row.membershipId ? null : row.membershipId,
                                    );
                                    setEditing(null);
                                    setNotice(null);
                                  }}
                                >
                                  Remove
                                </Button>
                              </>
                            ) : null}
                            {canSearchAudit ? (
                              <Link
                                href={`/audit?recordType=membership&recordId=${encodeURIComponent(row.membershipId)}`}
                                className="inline-flex min-h-11 items-center px-2 text-sm font-medium underline underline-offset-2 fine:min-h-9"
                                aria-label={`History of ${row.name}'s access`}
                              >
                                History
                              </Link>
                            ) : null}
                          </div>
                        </Td>
                      ) : null}
                    </tr>
                    {canManage && removing === row.membershipId ? (
                      <tr role="row">
                        <td role="cell" colSpan={columns} className="px-3 pb-4">
                          <div
                            role="group"
                            aria-label={`Confirm removing ${row.name}`}
                            className="flex flex-wrap items-center gap-3 rounded-control border border-destructive/40 bg-destructive-soft p-4"
                          >
                            <p className="text-sm text-destructive-soft-foreground">
                              Remove {row.name} from this company? They lose access at once. Their
                              history stays in the audit log.
                            </p>
                            <div className="flex gap-2">
                              <Button
                                variant="danger"
                                size="sm"
                                pending={busy}
                                onClick={() => void remove(row)}
                              >
                                Remove access
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => setRemoving(null)}>
                                Keep
                              </Button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                    {canManage && editing === row.membershipId ? (
                      <tr role="row">
                        <td role="cell" colSpan={columns} className="px-3 pb-4">
                          <EditMembership
                            row={row}
                            companyKind={companyKind}
                            scopeOptions={scopeOptions}
                            onSaved={(message, approvals) => {
                              setEditing(null);
                              void refresh(message, approvals);
                            }}
                            onCancel={() => setEditing(null)}
                          />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </Table>
        </CardBody>
      </Card>
    </>
  );
}
