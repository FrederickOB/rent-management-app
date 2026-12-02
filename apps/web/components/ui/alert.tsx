import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

type Tone = 'info' | 'success' | 'warning' | 'error';

/** A banner says what is wrong or what happened (M13 plan 4.1, Polaris): a soft fill, a darker edge. */
const TONES: Record<Tone, string> = {
  info: 'border-info/40 bg-info-soft text-info-soft-foreground',
  success: 'border-success/40 bg-success-soft text-success-soft-foreground',
  warning: 'border-warning/40 bg-warning-soft text-warning-soft-foreground',
  error: 'border-destructive/40 bg-destructive-soft text-destructive-soft-foreground',
};

export interface AlertProps {
  readonly tone?: Tone;
  readonly title?: ReactNode;
  readonly children?: ReactNode;
  readonly className?: string;
  /**
   * False for a second copy of a message already announced elsewhere on the page, such as a
   * refusal repeated next to a form's button: it is shown, not announced twice.
   */
  readonly live?: boolean;
}

/** Errors interrupt screen readers (`role="alert"`); everything else is announced politely. */
export function Alert({ tone = 'info', title, children, className, live = true }: AlertProps) {
  return (
    <div
      role={live ? (tone === 'error' ? 'alert' : 'status') : undefined}
      className={cn('rounded-card border px-4 py-3 text-sm', TONES[tone], className)}
    >
      {title ? <p className="font-semibold">{title}</p> : null}
      {children ? <div className={title ? 'mt-1' : undefined}>{children}</div> : null}
    </div>
  );
}
