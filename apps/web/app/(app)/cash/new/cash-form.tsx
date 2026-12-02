'use client';

import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import { AdvanceCapNote } from '@/components/advance-cap-note';
import { useApp } from '@/components/app-context';
import { CancelLink } from '@/components/cancel-link';
import { FileField } from '@/components/file-field';
import { LeasePicker } from '@/components/lease-picker';
import { secondaryLink } from '@/components/link-styles';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { SelectField, TextAreaField, TextField } from '@/components/ui/field';
import { advanceRefusal, type AdvanceRefusal } from '@/lib/advance-refusal';
import { keyedApi } from '@/lib/api';
import { todayIn } from '@/lib/business-dates';
import { isKeyReused, moneyProblem, sendOnce, useIdempotencyKeeper } from '@/lib/idempotency';
import { useHoldWhileSending } from '@/lib/in-flight';
import type { PickedLease } from '@/lib/lease-pick';
import { waitingNote } from '@/lib/money-requests';
import { cashForm, emptyCash, type CashDraft } from '@/lib/payment-form';
import {
  CASH_PHOTO_UPLOAD,
  fileAgainMessage,
  needsFileAgain,
  uploadOnce,
} from '@/lib/payment-upload';
import { formatMinor } from '@/lib/tenancy-format';
import { fileProblem, StorageUploadError } from '@/lib/upload';

interface Done {
  readonly text: string;
  readonly leaseId: string;
}

/**
 * The cash and cheque form (BC-05). The photo comes from the phone's camera and goes straight to
 * storage. One submission keeps one Idempotency-Key and one upload until the API answers, so
 * tapping "Record" again on a slow connection never records the money twice.
 */
export function CashForm({
  initialLease,
  collectors,
  seeLease,
}: {
  readonly initialLease: PickedLease | null;
  /**
   * Other people who may hold the money: offered only to someone who may record another person's
   * cash (cash.bank_others) and list the company's people. Empty otherwise: they record as themselves.
   */
  readonly collectors: readonly { readonly id: string; readonly name: string }[];
  readonly seeLease: boolean;
}) {
  const { me, timeZone } = useApp();
  const today = todayIn(timeZone);
  const keeper = useIdempotencyKeeper();
  const [uploads] = useState(() => uploadOnce());
  const photo = useRef<HTMLInputElement>(null);
  const [lease, setLease] = useState<PickedLease | null>(initialLease);
  const [draft, setDraft] = useState<CashDraft>(() => ({
    ...emptyCash(today, initialLease?.id ?? null),
    payerName: initialLease?.tenantName ?? '',
  }));
  const [tried, setTried] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // The first attempt was recorded with other details: offer a fresh form, never a silent retry.
  const [reused, setReused] = useState(false);
  // AR-05 under `block`: the API refused more months ahead than the limit, and said the most.
  const [cap, setCap] = useState<AdvanceRefusal | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const parsed = cashForm({ ...draft, leaseId: lease?.id ?? null }, today);
  const errors = tried ? parsed.errors : {};
  const cheque = draft.method === 'cheque';
  const set = (patch: Partial<CashDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const working = status !== null;
  useHoldWhileSending(working);

  function pickLease(next: PickedLease | null) {
    setLease(next);
    // The payer is usually the tenant: fill it in until someone types another name.
    setDraft((d) =>
      !d.payerName.trim() || d.payerName === lease?.tenantName
        ? { ...d, payerName: next?.tenantName ?? '' }
        : d,
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTried(true);
    setProblem(null);
    setReused(false);
    setCap(null);
    const file = photo.current?.files?.[0];
    const fileError = file
      ? fileProblem(file, CASH_PHOTO_UPLOAD)
      : `Take a photo of the ${cheque ? 'cheque' : 'receipt-book page'}.`;
    setPhotoError(fileError);
    const input = parsed.input;
    if (!input || fileError || !file || !lease) return;
    try {
      setStatus('Uploading the photo…');
      const photoUploadId = await uploads.idFor(file, 'cash_photo');
      setStatus('Recording it…');
      const { approval } = await sendOnce(keeper, (key) =>
        keyedApi(key).payments.recordCash({ ...input, photoUploadId }),
      );
      setStatus(null);
      setDone({
        text: `${formatMinor(input.amountMinor)} ${cheque ? 'by cheque' : 'in cash'} for ${lease.unitCode}, from ${input.payerName}. Nothing posts, and no receipt is issued, until it is confirmed. ${waitingNote(approval, timeZone)}`,
        leaseId: lease.id,
      });
    } catch (failure) {
      setStatus(null);
      if (failure instanceof StorageUploadError) {
        setProblem(failure.message);
        return;
      }
      // The upload itself was refused (expired or missing): the photo must be chosen again. For
      // anything else the same upload is sent again, which the API accepts.
      if (needsFileAgain(failure)) {
        uploads.forget(file);
        if (photo.current) photo.current.value = '';
        setPhotoError(fileAgainMessage('photo'));
        setProblem(fileAgainMessage('photo'));
        return;
      }
      const refused = advanceRefusal(failure);
      if (refused) {
        setCap(refused);
        setProblem(refused.text);
        return;
      }
      setProblem(moneyProblem(failure));
      setReused(isKeyReused(failure));
    }
  }

  function another() {
    keeper.reset();
    setReused(false);
    setCap(null);
    setDone(null);
    setTried(false);
    setProblem(null);
    setPhotoError(null);
    setLease(null);
    setDraft(emptyCash(today));
    if (photo.current) photo.current.value = '';
  }

  if (done)
    return (
      <Card data-testid="cash-recorded">
        <CardBody>
          <Alert tone="success" title="Recorded, waiting for confirmation">
            {done.text}
          </Alert>
          <div className="flex flex-wrap gap-2">
            <Button onClick={another}>Record more cash</Button>
            <Link href="/cash" className={secondaryLink}>
              Cash on hand
            </Link>
            {seeLease ? (
              <Link href={`/leases/${done.leaseId}`} className={secondaryLink}>
                Back to the lease
              </Link>
            ) : null}
          </div>
        </CardBody>
      </Card>
    );

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label="Record cash or cheque"
      className="max-w-3xl space-y-6"
    >
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      <Card>
        <CardHeader title="What it pays for" />
        <CardBody>
          <LeasePicker
            value={lease}
            onChange={pickLease}
            error={errors.leaseId}
            disabled={working}
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="The money" />
        <CardBody className="grid gap-4 sm:grid-cols-2 sm:space-y-0">
          <SelectField
            label="Cash or cheque"
            value={draft.method}
            options={[
              { value: 'cash', label: 'Cash' },
              { value: 'cheque', label: 'Cheque' },
            ]}
            onChange={(event) =>
              set({ method: event.target.value === 'cheque' ? 'cheque' : 'cash' })
            }
          />
          <TextField
            label="Amount (GH₵)"
            inputMode="decimal"
            autoComplete="off"
            value={draft.amount}
            error={errors.amount}
            onChange={(event) => {
              setCap(null);
              set({ amount: event.target.value });
            }}
          />
          {cap ? (
            <AdvanceCapNote
              refusal={cap}
              onUse={(amount) => {
                setCap(null);
                set({ amount });
              }}
            />
          ) : null}
          <TextField
            label="Date received"
            type="date"
            max={today}
            value={draft.receivedOn}
            error={errors.receivedOn}
            onChange={(event) => set({ receivedOn: event.target.value })}
          />
          <TextField
            label="Paid by"
            hint="The name of the person who handed it over."
            autoComplete="off"
            value={draft.payerName}
            error={errors.payerName}
            onChange={(event) => set({ payerName: event.target.value })}
          />
          {cheque ? (
            <>
              <TextField
                label="Cheque number"
                autoComplete="off"
                inputMode="numeric"
                value={draft.chequeNumber}
                error={errors.chequeNumber}
                onChange={(event) => set({ chequeNumber: event.target.value })}
              />
              <TextField
                label="Bank"
                hint="The bank the cheque is drawn on."
                autoComplete="off"
                value={draft.chequeBank}
                error={errors.chequeBank}
                onChange={(event) => set({ chequeBank: event.target.value })}
              />
            </>
          ) : null}
          {collectors.length ? (
            <SelectField
              label="Who holds it now"
              hint="It counts as their cash on hand until it is banked."
              value={draft.collectorPersonId}
              options={[
                { value: '', label: `Me (${me.name})` },
                ...collectors.map((c) => ({ value: c.id, label: c.name })),
              ]}
              onChange={(event) => set({ collectorPersonId: event.target.value })}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              It counts as your cash on hand until you bank it.
            </p>
          )}
          <TextAreaField
            label="Note (optional)"
            rows={2}
            maxLength={500}
            value={draft.note}
            error={errors.note}
            onChange={(event) => set({ note: event.target.value })}
            className="sm:col-span-2 [&_textarea]:font-sans"
          />
          <div className="sm:col-span-2">
            <FileField
              ref={photo}
              label={cheque ? 'Photo of the cheque' : 'Photo of the receipt-book page'}
              rule={CASH_PHOTO_UPLOAD}
              disabled={working}
              error={photoError}
              note={
                cheque
                  ? 'The front of the cheque, with the amount and the date readable.'
                  : 'The page you wrote the receipt on, with the amount and the date readable.'
              }
            />
          </div>
        </CardBody>
      </Card>

      {status ? <Alert tone="info">{status}</Alert> : null}
      {problem ? (
        <Alert tone="error" live={false}>
          {problem}
        </Alert>
      ) : null}
      {reused ? (
        <Button variant="secondary" onClick={another}>
          Start again
        </Button>
      ) : null}
      {tried && !working && !problem && (!parsed.input || photoError) ? (
        <p className="text-sm text-muted-foreground">Check the fields marked above.</p>
      ) : null}
      {/* The form template (M13 plan 4.5): the action bar stays in reach on a long form. */}
      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-card sm:border">
        <Button type="submit" pending={working}>
          {cheque ? 'Record the cheque' : 'Record the cash'}
        </Button>
        <CancelLink href="/cash" disabled={working} />
      </div>
    </form>
  );
}
