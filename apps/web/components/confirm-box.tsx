'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from './ui/button';

/** An inline "are you sure" for actions that cannot be undone from the screen (archiving). */
export function ConfirmBox({
  label,
  children,
  confirmText,
  pending = false,
  onConfirm,
  onCancel,
}: {
  /** Names the group for assistive technology, for example "Confirm archiving ACC-LEG". */
  readonly label: string;
  readonly children: ReactNode;
  readonly confirmText: string;
  readonly pending?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) {
  // M10 review N6: focus moves to the question when it appears, so it is read out and the keyboard
  // is where the choice is. The group itself takes the focus, never the confirming button.
  const group = useRef<HTMLDivElement>(null);
  useEffect(() => {
    group.current?.focus();
  }, []);
  return (
    <div
      ref={group}
      tabIndex={-1}
      role="group"
      aria-label={label}
      className="flex flex-wrap items-center gap-3 rounded-card border border-destructive/40 bg-destructive-soft p-4"
    >
      <div className="text-sm text-destructive-soft-foreground">{children}</div>
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" size="sm" pending={pending} onClick={onConfirm}>
          {confirmText}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Keep
        </Button>
      </div>
    </div>
  );
}
