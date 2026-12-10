import Link from 'next/link';
import { primaryLink } from '@/components/link-styles';
import { SetupBuilding } from '@/components/setup-building';
import { Card, CardBody } from '@/components/ui/card';
import { rise } from '@/lib/motion';
import { setupCountText, type SetupProgress } from '@/lib/setup';
import { SetupPrefButton } from './setup/setup-controls';

/**
 * The set-up panel on Home (M16 plan 4.2), shown while set-up is unfinished and not hidden. It
 * points to the guide and holds no form. Its heading is second-level, under the page's one title,
 * and it has no live region: nothing in it changes while the page is open.
 */
export function SetupPanel({
  progress,
  companyId,
  floorsSeen,
}: {
  readonly progress: SetupProgress;
  readonly companyId: string;
  /** The building's floors this browser has already seen in place (lib/motion `floorsSeen`). */
  readonly floorsSeen: number;
}) {
  const next = progress.steps.find((step) => step.key === progress.current);
  const waiting = progress.steps.filter((step) => step.state === 'waiting');
  return (
    <Card data-testid="setup-panel" {...rise(0)}>
      <CardBody className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-4">
          {/* Decoration: a floor for each step done. The count beside it says so in words. */}
          <SetupBuilding
            companyId={companyId}
            total={progress.total}
            done={progress.done}
            seen={floorsSeen}
            className="h-24"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Set up your company
            </h2>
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
