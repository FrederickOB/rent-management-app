import Link from 'next/link';
import { primaryLink } from '@/components/link-styles';
import { Card, CardBody } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import { setupCountText, type SetupProgress, type SetupStepState } from '@/lib/setup';
import { SetupPrefButton } from './setup/setup-controls';

const SEGMENT: Record<SetupStepState, string> = {
  done: 'bg-primary',
  waiting: 'bg-warning',
  skipped: 'bg-border',
  current: 'border border-primary bg-card',
  todo: 'border border-border bg-card',
  unknown: 'border border-border bg-card',
};

/**
 * The set-up panel on Home (M16 plan 4.2), shown while set-up is unfinished and not hidden. It
 * points to the guide and holds no form. Its heading is second-level, under the page's one title,
 * and it has no live region: nothing in it changes while the page is open.
 */
export function SetupPanel({
  progress,
  companyId,
}: {
  readonly progress: SetupProgress;
  readonly companyId: string;
}) {
  const next = progress.steps.find((step) => step.key === progress.current);
  const waiting = progress.steps.filter((step) => step.state === 'waiting');
  return (
    <Card data-testid="setup-panel">
      <CardBody className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-64 space-y-2">
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Set up your company
          </h2>
          {/* Decoration: the count beside it says the same thing in words. */}
          <div aria-hidden className="flex max-w-xs gap-1">
            {progress.steps.map((step) => (
              <span key={step.key} className={cn('h-2 flex-1 rounded-full', SEGMENT[step.state])} />
            ))}
          </div>
          <p className="text-sm text-foreground" data-testid="setup-panel-count">
            {setupCountText(progress)}.
          </p>
          {next ? (
            <p className="text-sm text-muted-foreground" data-testid="setup-panel-next">
              Next: {next.title}.
            </p>
          ) : null}
          {waiting.length ? (
            <p className="text-sm text-muted-foreground" data-testid="setup-panel-waiting">
              Waiting, not done yet: {waiting.map((step) => step.title).join(', ')}.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/setup" className={primaryLink}>
            Continue set-up
          </Link>
          <SetupPrefButton companyId={companyId} change={{ kind: 'hide' }}>
            Hide this
          </SetupPrefButton>
        </div>
      </CardBody>
    </Card>
  );
}
