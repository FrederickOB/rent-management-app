'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/components/app-context';
import { ConfirmBox } from '@/components/confirm-box';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { TextAreaField } from '@/components/ui/field';
import { api } from '@/lib/api';
import type { ApprovalRow } from '@/lib/approvals';
import { toProblem } from '@/lib/errors';
import { formatTime } from '@/lib/format';
import {
  alreadyWaiting,
  revocationsFor,
  signEveryoneOutMessage,
  signEveryoneOutReasonProblem,
  SIGN_EVERYONE_OUT_ASKED,
  SIGN_EVERYONE_OUT_HINT,
  SIGN_EVERYONE_OUT_IMPACT,
  SIGN_EVERYONE_OUT_REASON_MAX,
} from '@/lib/session-revocation';

const problemText = (failure: unknown): string =>
  signEveryoneOutMessage(failure) ?? toProblem(failure).message;

/**
 * Platform-wide session revocation (M12 plan 4.9; AD-06), for incidents such as a leaked session
 * secret: a platform admin asks, with a reason, for every session on the platform to end. Nothing
 * happens until a second platform admin approves it on the approvals screen (or, with no other
 * platform admin, the one who asked confirms it there after the cooling-off, OQ-29).
 */
export function SignEveryoneOut() {
  const { me, timeZone } = useApp();
  const [waiting, setWaiting] = useState<ApprovalRow | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [asked, setAsked] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  /** The request waiting for a decision, if there is one; the API allows one at a time. */
  const loadWaiting = useCallback(async (): Promise<ApprovalRow | null> => {
    const rows = await api().platformAdmin.sessionRevocations({});
    return revocationsFor(rows, 'open')[0] ?? null;
  }, []);

  useEffect(() => {
    let current = true;
    loadWaiting().then(
      (row) => {
        if (current) setWaiting(row);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [loadWaiting]);

  async function confirm() {
    setPending(true);
    setError(null);
    setRefused(null);
    try {
      setWaiting(await api().platformAdmin.startSessionRevocation({ reason: reason.trim() }));
      setAsked(true);
      setOpen(false);
      setConfirming(false);
      setReason('');
    } catch (failure) {
      setConfirming(false);
      // Review (4): someone asked in the meantime (409 approval_open). Show that request, with its
      // link to the approvals screen, instead of the form.
      const open = alreadyWaiting(failure) ? await loadWaiting().catch(() => null) : null;
      if (open) {
        setWaiting(open);
        setOpen(false);
        setRefused(problemText(failure));
      } else setError(problemText(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card data-testid="sign-everyone-out">
      <CardHeader
        title="Sign everyone out"
        description="For a security incident: end every session on the platform at once. Nothing happens until a second platform admin approves it."
      />
      <CardBody className="space-y-3 text-sm">
        {asked ? <Alert tone="success">{SIGN_EVERYONE_OUT_ASKED}</Alert> : null}
        {refused ? <Alert tone="warning">{refused}</Alert> : null}
        {waiting ? (
          <Alert tone="info" live={false}>
            {waiting.initiatedBy === me.personId ? 'You asked' : 'Another platform admin asked'} to
            sign everyone out, {formatTime(waiting.createdAt, timeZone)}. It is waiting on the{' '}
            <Link href="/approvals" className="font-semibold underline underline-offset-2">
              Approvals
            </Link>{' '}
            page.
          </Alert>
        ) : !open ? (
          <Button size="sm" variant="danger" onClick={() => setOpen(true)}>
            Sign everyone out
          </Button>
        ) : (
          <div className="space-y-2 rounded-control border border-border p-3">
            <TextAreaField
              label="Why everyone must be signed out"
              hint={SIGN_EVERYONE_OUT_HINT}
              rows={3}
              maxLength={SIGN_EVERYONE_OUT_REASON_MAX}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              error={error}
              className="[&_textarea]:font-sans"
            />
            {confirming ? (
              <ConfirmBox
                label="Confirm: sign everyone out"
                confirmText="Yes, ask for approval"
                pending={pending}
                onConfirm={() => void confirm()}
                onCancel={() => setConfirming(false)}
              >
                <span data-testid="sign-everyone-out-impact">{SIGN_EVERYONE_OUT_IMPACT}</span> It
                happens only once the request is approved.
              </ConfirmBox>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    const problem = signEveryoneOutReasonProblem(reason);
                    setError(problem);
                    if (!problem) setConfirming(true);
                  }}
                >
                  Ask for approval
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
              </div>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
