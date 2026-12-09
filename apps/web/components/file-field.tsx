'use client';

import { useId, type ReactNode, type Ref } from 'react';
import { acceptFor, fileTypesLabel, sizeLabel, type UploadRule } from '@/lib/upload';

/**
 * A file picker with its label and the limits it takes. The parent reads the file from the input
 * itself when the form is sent, so a choice made before the page finished loading still counts.
 */
export function FileField({
  ref,
  label,
  rule,
  disabled,
  error,
  note,
}: {
  readonly ref: Ref<HTMLInputElement>;
  readonly label: string;
  readonly rule: UploadRule;
  readonly disabled?: boolean;
  readonly error?: string | null;
  /** What the file must or must not contain, read with the field. */
  readonly note?: ReactNode;
}) {
  const id = useId();
  const noteId = note ? `${id}-note` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        type="file"
        accept={acceptFor(rule)}
        disabled={disabled}
        aria-describedby={[noteId, `${id}-hint`, errorId].filter(Boolean).join(' ')}
        aria-invalid={error ? true : undefined}
        className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-control file:border file:border-input file:bg-card file:px-3 file:py-2 file:text-sm file:font-medium"
      />
      {note ? (
        <p id={noteId} className="text-sm font-medium text-foreground">
          {note}
        </p>
      ) : null}
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {fileTypesLabel(rule)}, up to {sizeLabel(rule.maxBytes)}.
      </p>
      {error ? (
        <p id={errorId} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
