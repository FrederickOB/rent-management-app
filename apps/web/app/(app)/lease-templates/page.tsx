import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { PageHeader } from '@/components/page-header';
import { allowed } from '@/lib/policy';
import { getMe, loadTemplates } from '@/lib/server/session';
import { TemplatesList } from './templates-list';

const TEMPLATES_DESCRIPTION =
  'The clauses your leases are built from. Each published version is kept as it was, and a lease keeps the version it was built from.';

export const metadata: Metadata = { title: 'Lease templates' };

/** Lease templates (TL-05): versioned clauses, the starters, and the counsel review of each. */
export default async function LeaseTemplatesPage() {
  const me = await getMe();
  if (!me || !allowed(me, 'lease.view_terms')) {
    return (
      <>
        <PageHeader title="Lease templates" />
        <NoAccess what="lease templates" />
      </>
    );
  }
  const templates = await loadTemplates();
  if (!templates.ok)
    return (
      <>
        <PageHeader title="Lease templates" description={TEMPLATES_DESCRIPTION} />
        <NoAccess what="lease templates" />
      </>
    );
  return (
    <TemplatesList
      initial={templates.data}
      canManage={allowed(me, 'lease_template.manage')}
      description={TEMPLATES_DESCRIPTION}
    />
  );
}
