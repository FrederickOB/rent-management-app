'use client';

import type { CompanyProfile } from '@rent/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { inlineLink } from '@/components/link-styles';
import { Alert } from '@/components/ui/alert';
import { Button, type ButtonProps } from '@/components/ui/button';
import { api } from '@/lib/api';
import { ownerCreateInput } from '@/lib/owner-form';
import {
  changeSetupPrefs,
  parseSetupPrefs,
  SETUP_COOKIE,
  setupCookie,
  setupCookieValue,
  type SetupStepKey,
} from '@/lib/setup';
import { OwnerForm } from '../owners/owners-manager';
import { BrandingForm } from '../settings/company/branding-form';
import { InviteForm } from '../settings/users/invite-form';

/**
 * The guide's own controls (M16 plan 4.2). They hold no form of their own: each step's form is the
 * one its page uses, with the same call to the API, so there is still one form per job. What is
 * written here is only a preference, in a cookie (decision 2); nothing is sent to the server.
 */

export type SetupChange = Parameters<typeof changeSetupPrefs>[1];

function cookieNow(): string | null {
  const entry = document.cookie.split('; ').find((part) => part.startsWith(`${SETUP_COOKIE}=`));
  return entry ? decodeURIComponent(entry.slice(SETUP_COOKIE.length + 1)) : null;
}

/** Writes one preference for this company and asks the server to draw the page again. */
function useSetupPrefs(companyId: string): (change: SetupChange) => void {
  const router = useRouter();
  return (change) => {
    const current = cookieNow();
    const next = changeSetupPrefs(parseSetupPrefs(current, companyId), change);
    document.cookie = setupCookie(
      setupCookieValue(current, companyId, next),
      window.location.protocol === 'https:',
    );
    router.refresh();
  };
}

/** "Skip for now", "Undo skip", "Hide this", "Show it on Home again", "These are right". */
export function SetupPrefButton({
  companyId,
  change,
  children,
  variant = 'ghost',
  ...rest
}: {
  readonly companyId: string;
  readonly change: SetupChange;
  readonly children: ReactNode;
} & Pick<ButtonProps, 'variant' | 'size'> & { readonly 'data-testid'?: string }) {
  const apply = useSetupPrefs(companyId);
  return (
    <Button variant={variant} onClick={() => apply(change)} {...rest}>
      {children}
    </Button>
  );
}

/** Step 1: the company settings page's own profile form. Saving it is "I have checked these". */
export function CompanyStepForm({
  company,
  companyId,
}: {
  readonly company: CompanyProfile;
  readonly companyId: string;
}) {
  const apply = useSetupPrefs(companyId);
  return <BrandingForm company={company} canEdit onSaved={() => apply({ kind: 'check' })} />;
}

interface Saved {
  readonly text: string;
  readonly approvals: boolean;
}

/** Step 2: the Users and roles page's own invitation form. */
export function InviteStep({ canSeeApprovals }: { readonly canSeeApprovals: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  return (
    <div className="space-y-4">
      {saved ? (
        <Alert tone="success">
          {saved.text}
          {saved.approvals && canSeeApprovals ? (
            <>
              {' '}
              <Link href="/approvals" className={inlineLink}>
                Open Approvals
              </Link>
            </>
          ) : null}
        </Alert>
      ) : null}
      {open ? (
        <InviteForm
          onInvited={(text, approvals) => {
            setSaved({ text, approvals });
            setOpen(false);
            router.refresh();
          }}
          onCancel={() => setOpen(false)}
        />
      ) : (
        <Button
          variant="secondary"
          onClick={() => {
            setSaved(null);
            setOpen(true);
          }}
        >
          Invite someone
        </Button>
      )}
    </div>
  );
}

/** Step 3: the Owners page's own form, and its own call. */
export function OwnerStep({ first }: { readonly first: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(first);
  const [saved, setSaved] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      {saved ? <Alert tone="success">{saved}</Alert> : null}
      {open ? (
        <OwnerForm
          submitText="Add owner"
          onSubmit={async (draft) => {
            const created = await api().owners.create(ownerCreateInput(draft));
            setSaved(`Added ${created.displayName} as ${created.reference}.`);
            setOpen(false);
            router.refresh();
          }}
          onCancel={() => setOpen(false)}
        />
      ) : (
        <Button
          variant="secondary"
          onClick={() => {
            setSaved(null);
            setOpen(true);
          }}
        >
          {first ? 'Add an owner' : 'Add another owner'}
        </Button>
      )}
    </div>
  );
}

/** The step a skip or a hide was about, for the tests and for nothing else. */
export const stepTestId = (step: SetupStepKey, what: string) => `setup-${what}-${step}`;
