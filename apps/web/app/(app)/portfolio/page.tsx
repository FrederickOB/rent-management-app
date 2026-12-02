import type { Metadata } from 'next';
import Link from 'next/link';
import { primaryLink, secondaryLink } from '@/components/link-styles';
import { NoAccess } from '@/components/no-access';
import { PageHeader } from '@/components/page-header';
import { filtersFromQuery } from '@/lib/portfolio-filters';
import { allowed } from '@/lib/policy';
import { getMe } from '@/lib/server/session';
import { PortfolioView } from './portfolio-view';

export const metadata: Metadata = { title: 'Portfolio' };

/** Every unit and property this person may see, across owners (PRD section 5; M2 plan 4.11). */
export default async function PortfolioPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [me, query] = await Promise.all([getMe(), searchParams]);
  if (!me || !allowed(me, 'register.view')) {
    return (
      <>
        <PageHeader title="Portfolio" />
        <NoAccess what="the property register" />
      </>
    );
  }
  const { tab, filters } = filtersFromQuery(query);
  const canManage = allowed(me, 'register.manage');
  const canImport = allowed(me, 'register.import');
  return (
    <>
      <PageHeader
        title="Portfolio"
        description="Every unit and property you can see, with their status. The list refreshes every 30 seconds."
        actions={
          canManage || canImport ? (
            <>
              {canImport ? (
                <Link href="/portfolio/import" className={secondaryLink}>
                  Import from a spreadsheet
                </Link>
              ) : null}
              {canManage ? (
                <Link href="/portfolio/new" className={primaryLink}>
                  New property
                </Link>
              ) : null}
            </>
          ) : undefined
        }
      />
      <PortfolioView initialTab={tab} initialFilters={filters} />
    </>
  );
}
