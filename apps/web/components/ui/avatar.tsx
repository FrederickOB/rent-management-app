import { cn } from '@/lib/cn';
import { avatarTint, type AvatarTint } from '@/lib/avatar';
import { initials } from '@/lib/format';

const TINTS: Record<AvatarTint, string> = {
  mint: 'bg-avatar-mint text-avatar-mint-foreground',
  sand: 'bg-avatar-sand text-avatar-sand-foreground',
  sky: 'bg-avatar-sky text-avatar-sky-foreground',
  rose: 'bg-avatar-rose text-avatar-rose-foreground',
};

/**
 * A person's initials on a tint (ADR-018). Decoration: it is hidden from assistive technology,
 * because the name is always written beside it, and the initials are drawn by the stylesheet from
 * `data-initials`, so they are not part of the row's text either (a search of the page, a copy of
 * the row and a test that reads the cell all see the name alone). With no name (a receipt not yet
 * matched to a lease) it is an empty dashed ring.
 */
export function Avatar({
  name,
  className,
}: {
  readonly name: string | null;
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-avatar=""
      data-initials={name ? initials(name) : undefined}
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-pill text-xs font-semibold',
        name
          ? `before:content-[attr(data-initials)] ${TINTS[avatarTint(name)]}`
          : 'border border-dashed border-input',
        className,
      )}
    />
  );
}
