import type { CSSProperties } from 'react';
import { cn } from '@/lib/cn';
import { buildingFloors, BUILDING } from '@/lib/setup-building';
import { FloorsArrival } from './motion';

/**
 * The set-up building (ADR-020 points 5 and 6; M16 plan 4.3): the tenant app's block, drawn in
 * three faces, with a floor for each set-up step. A floor is solid once a step is done; the rest
 * are dashed outlines. A floor this browser has not yet seen in place drops in, once.
 *
 * Decoration only: it is hidden from screen readers, holds no text, and the count beside it
 * ("2 of 6 steps done") says the same thing in words. It follows the count, not which step: three
 * steps done is three floors, whichever three they are.
 */
export function SetupBuilding({
  companyId,
  total,
  done,
  seen,
  className,
}: {
  readonly companyId: string;
  /** The steps this person sees: the building's height in floors. */
  readonly total: number;
  /** The steps that are done: the floors in place. */
  readonly done: number;
  /** The floors this browser has already seen in place (lib/motion `floorsSeen`). */
  readonly seen: number;
  readonly className?: string;
}) {
  const { floors, viewBox, ground } = buildingFloors(total, done);
  if (floors.length === 0) return null;
  return (
    <FloorsArrival
      companyId={companyId}
      floors={Math.min(done, floors.length)}
      seen={seen}
      className={cn('block shrink-0', className)}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox={viewBox}
        className="block h-full w-auto"
        data-testid="setup-building"
        data-floors={Math.min(done, floors.length)}
      >
        {ground ? (
          <path d={ground} className="fill-none stroke-input" strokeDasharray={BUILDING.dash} />
        ) : null}
        {floors.map((floor) =>
          floor.solid ? (
            <g
              key={floor.index}
              // Only a floor not seen before carries the drop, and only in its first showing.
              className={floor.index >= seen ? 'motion-drop' : undefined}
              style={
                floor.index >= seen
                  ? ({ '--motion-order': floor.index - seen } as CSSProperties)
                  : undefined
              }
              data-floor="in-place"
            >
              <path d={floor.left} className="fill-primary" />
              <path d={floor.right} className="fill-hero" />
              <path d={floor.top} className="fill-primary-soft stroke-primary" strokeWidth={0.75} />
              {floor.windows.map((d) => (
                <path key={d} d={d} className="fill-card/80" />
              ))}
            </g>
          ) : (
            <path
              key={floor.index}
              d={floor.outline}
              className="fill-none stroke-input"
              strokeDasharray={BUILDING.dash}
              data-floor="to-come"
            />
          ),
        )}
      </svg>
    </FloorsArrival>
  );
}
