import type { LeaseStatus } from '@rent/domain/tenancy';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from './api';
import {
  dueNowLabel,
  formatDate,
  formatMoney,
  formatTime,
  monthsPaidLabel,
  nextDueLabel,
  paidUntilLabel,
  rentToCome,
  termStrip,
} from './format';
import { openFetchedUrl } from './open-url';
import { toProblem, type Problem } from './problems';
import { useSession } from './session';
import { space } from './theme';
import { Button, Code, ErrorText, Fact, HeroRule, LeadCard, MonthStrip, Paid, Small } from './ui';
import { useCachedLoad } from './use-cached-load';

/** Leases that can have money on them: signed, in force, or over with something still owed. */
const BILLED = new Set(['signed', 'active', 'ending', 'holding_over', 'ended', 'terminated']);
export const isBilled = (status: string): boolean => BILLED.has(status);

/** Why the pay page could not be opened, in words for the tenant. */
function payLinkMessage(problem: Problem): string {
  if (problem.status === 404) return 'Nothing is waiting to be paid on this lease just now.';
  if (problem.status === 409 || problem.status === 422) return problem.message;
  return `We could not open the pay page. ${problem.message}`;
}

/**
 * One tenancy's card, led by its money (M4b plan 4.10): due now, paid-until and the next payment,
 * from the ledger, with Pay; then `children`, the tenancy's terms. Pay asks the API for a fresh
 * pay link and opens the pay page in the app's browser, as To sign does; the link is used once and
 * never kept. The figures reload when the person comes back (`refreshTick`), and, offline, the
 * last copy shows with when it was fetched.
 *
 * Under paid-until sits the strip of the term's months and "3 of 12 months paid" (M14 plan 12.5),
 * when the API sends the term.
 *
 * With rent due the money is an evergreen hero: the figure large, and Pay in gold (M14 plan 4.5).
 * With nothing due it is a plain part of a white card. Which it is comes from the API's own
 * figure being above zero; nothing is worked out here.
 *
 * M15 (ADR-019) added pictures and nothing else: the hero has a gradient and a small building,
 * and Pay stands on a solid edge; the plain card has a mint wash and a check beside "Nothing due
 * now". Every figure is drawn whole the moment it arrives. None counts up, fades or moves.
 */
export function TenancyMoney({
  leaseId,
  status,
  endDate,
  refreshTick,
  children,
  testID,
}: {
  leaseId: string;
  status: LeaseStatus;
  endDate: string;
  refreshTick: number;
  /** The rest of the tenancy's card, under its money. */
  children?: ReactNode;
  testID?: string;
}) {
  const { expire } = useSession();
  // Async, so even a client that throws at once becomes a failed load.
  const load = useCallback(async () => api.tenantMoney.billing({ leaseId }), [leaseId]);
  const billing = useCachedLoad(`billing:${leaseId}`, load);
  const { reload } = billing;
  const seenTick = useRef(refreshTick);
  useEffect(() => {
    if (refreshTick === seenTick.current) return;
    seenTick.current = refreshTick;
    reload();
  }, [refreshTick, reload]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const opening = useRef(false);

  function pay() {
    if (opening.current) return;
    opening.current = true;
    setBusy(true);
    setProblem(null);
    // Straight from the tap: on the web the tab has to open before anything is awaited.
    void openFetchedUrl(() => api.tenantMoney.payLink({ leaseId }), 'Opening the pay page…')
      .then((result) => {
        if (result === 'returned') reload();
      })
      .catch((error: unknown) => {
        const found = toProblem(error);
        if (found.status === 401) return expire();
        setProblem(payLinkMessage(found));
        reload();
      })
      .finally(() => {
        opening.current = false;
        setBusy(false);
      });
  }

  const view = billing.view;
  // Its place is held at about the figures' height while they load (M11 review), so the card
  // and what is below it do not move when they arrive.
  if (view.status === 'loading')
    return (
      <LeadCard
        testID={testID}
        lead={
          <View style={styles.moneyLoading}>
            <Small testID="money-loading">Loading what is due…</Small>
          </View>
        }
      >
        {children}
      </LeadCard>
    );
  if (view.status === 'error') {
    // Not billed (404), or the session ended (401, handled by the loader): nothing to say here.
    if (view.problem.status === 404 || view.problem.status === 401)
      return <LeadCard testID={testID}>{children}</LeadCard>;
    return (
      <LeadCard
        testID={testID}
        lead={
          <Small testID="money-error">We could not load what is due. {view.problem.message}</Small>
        }
      >
        {children}
      </LeadCard>
    );
  }
  const figures = view.data;
  const due = figures.dueNowMinor > 0;
  // The months of the term (M14 plan 12.5). An API from before part d sends no `term`, and the
  // card is then as it was.
  const strip = termStrip(figures.term, figures.partial, figures.fetchedAt);
  const money = (
    <View style={due ? styles.moneyDue : styles.money} testID="tenancy-money">
      <Fact
        label="Due now"
        value={dueNowLabel(figures.dueNowMinor)}
        testID="due-now"
        emphasis
        // With nothing due, a check beside the words that say so (M15 plan 4.2). A picture only.
        mark={due ? undefined : <Paid />}
      />
      {due ? <HeroRule /> : null}
      <Fact
        label="Paid until"
        value={paidUntilLabel(figures.paidUntil, figures.partial)}
        testID="paid-until"
      />
      {strip && figures.term ? (
        <View style={styles.term} testID="term">
          <MonthStrip marks={strip.marks} testID="month-strip" arrival={`strip:${leaseId}`} />
          <Small testID="months-paid">
            {monthsPaidLabel(figures.term)}
            {strip.from
              ? `. The strip shows the ${strip.marks.length} months from ${formatDate(strip.from)}.`
              : ''}
          </Small>
        </View>
      ) : null}
      <Fact
        label="Next payment"
        value={nextDueLabel(figures.nextDue, rentToCome(status, endDate, figures.paidUntil))}
        testID="next-due"
      />
      {figures.creditMinor > 0 ? (
        <Fact
          label="Credit"
          value={`${formatMoney(figures.creditMinor)}, kept for the months ahead`}
          testID="credit"
        />
      ) : null}
      {view.offline ? (
        <Small testID="money-as-of">
          As of {formatTime(figures.fetchedAt)}. You are offline, so this may be out of date.
          Connect to the internet to pay.
        </Small>
      ) : figures.canPay ? (
        <Button
          label="Pay rent"
          variant={due ? 'highlight' : 'primary'}
          testID="pay"
          busy={busy}
          onPress={pay}
        />
      ) : figures.cannotPayReason ? (
        <Small testID="cannot-pay">{figures.cannotPayReason}</Small>
      ) : null}
      {view.refreshProblem && view.refreshProblem.status !== 401 ? (
        <Small testID="money-refresh-problem">
          We could not update these figures just now, so they may be out of date.
        </Small>
      ) : null}
      {problem ? <ErrorText testID="pay-error">{problem}</ErrorText> : null}
      {figures.paymentReference ? (
        <Small testID="payment-reference">
          Payment reference <Code>{figures.paymentReference}</Code>
        </Small>
      ) : null}
    </View>
  );
  return (
    <LeadCard testID={testID} hero={due} lead={money} picture={`picture:${leaseId}`}>
      {children}
    </LeadCard>
  );
}

/**
 * About the figures' height on a phone, less the card's own padding. Measured on the web with
 * the M14 styles: a hero with Pay and a payment reference stands 317 to 329 points tall, and the
 * plain figures with nothing due 244. The months strip and its line of words (M14 plan 12.5) add
 * 44 to the hero and 40 to the plain figures: 8 of strip, a 20-point line, and the gaps. This
 * held 337, nearer the hero, where Pay is. M15 made the hero 36 taller (32 for the row its picture
 * stands in, 4 for the edge under Pay) and left the plain figures as they were: on an iPhone 17
 * Pro the hero's part of the card now stands 412 and the plain part 302. This holds 373, still
 * nearer the hero.
 */
const FIGURES_HEIGHT = 341;

const styles = StyleSheet.create({
  money: { gap: space(2) },
  moneyDue: { gap: space(3) },
  moneyLoading: { minHeight: FIGURES_HEIGHT },
  term: { gap: space(1) },
});
