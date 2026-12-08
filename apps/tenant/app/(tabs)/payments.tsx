import { Redirect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { api } from '../../src/api';
import { formatDate, formatMoney, formatTime, paymentMethodLabel } from '../../src/format';
import { paymentMethodIcon } from '../../src/icons';
import { openFetchedUrl } from '../../src/open-url';
import { byLandlord, unitsOf, type LandlordPayments, type Payment } from '../../src/payment-groups';
import { toProblem } from '../../src/problems';
import { useSession } from '../../src/session';
import { colours, space } from '../../src/theme';
import {
  BackLink,
  Badge,
  Body,
  Button,
  Code,
  ErrorText,
  Group,
  IconButton,
  IconTile,
  Loading,
  Notice,
  OfflineBanner,
  Screen,
  Section,
  Small,
  textStyles,
} from '../../src/ui';
import { useCachedLoad } from '../../src/use-cached-load';
import { useReloadOnReturn } from '../../src/use-load';

const loadPayments = async () => api.tenantMoney.payments();
const loadTenancies = async () => api.tenantApp.tenancies();

/**
 * Payments and receipts (M4b plan 4.10): every payment the tenant has made, with its receipt to
 * download through a 5-minute link fetched at the tap and never kept. Offline, the last list
 * fetched on this device shows, with the time it was fetched.
 */
export default function Payments() {
  const router = useRouter();
  const { me, loading } = useSession();
  const payments = useCachedLoad('payments', loadPayments, Boolean(me));
  const tenancies = useCachedLoad('tenancies', loadTenancies, Boolean(me));
  const { reload: reloadPayments } = payments;
  const { reload: reloadTenancies } = tenancies;
  useReloadOnReturn(
    useCallback(() => {
      reloadPayments();
      reloadTenancies();
    }, [reloadPayments, reloadTenancies]),
  );

  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  if (!loading && !me) return <Redirect href="/sign-in" />;

  const view = payments.view;
  const groups = tenancies.view.status === 'ready' ? tenancies.view.data : null;
  return (
    <Screen title="Payments and receipts" top={<BackLink onPress={back} label="Home" />} scroll>
      {view.status === 'loading' ? <Loading label="Loading your payments" /> : null}
      {view.status === 'error' ? (
        <View style={styles.stack}>
          <ErrorText>We could not load your payments. {view.problem.message}</ErrorText>
          <Button label="Try again" variant="quiet" testID="retry" onPress={payments.retry} />
        </View>
      ) : null}
      {view.status === 'ready' ? (
        <View style={styles.stack}>
          {view.offline ? (
            <OfflineBanner testID="offline">
              You are offline. This is the list we last fetched, at {formatTime(view.fetchedAt)}, so
              it may be out of date. Receipts download once you are back online.
            </OfflineBanner>
          ) : null}
          {view.refreshProblem && view.refreshProblem.status !== 401 ? (
            <Notice testID="refresh-problem">
              We could not update this just now, so it may be out of date.
            </Notice>
          ) : null}
          {view.data.length === 0 ? (
            <Body testID="no-payments">
              No payments yet. When you pay, the payment and its receipt appear here.
            </Body>
          ) : (
            byLandlord(view.data, groups).map((box) => (
              <LandlordBox key={box.key} box={box} units={unitsOf(groups)} />
            ))
          )}
          <Button label="Refresh" variant="quiet" testID="refresh" onPress={payments.reload} />
        </View>
      ) : null}
    </Screen>
  );
}

/** One landlord's payments, in a group of their own (TL-12): one list, a row each. */
function LandlordBox({ box, units }: { box: LandlordPayments; units: Map<string, string> }) {
  return (
    <Section
      testID="landlord-payments"
      label={`Paid to ${box.name}`}
      eyebrow="Paid to"
      title={box.name}
    >
      <Group>
        {box.payments.map((payment) => (
          <PaymentRow key={payment.id} payment={payment} unitCode={units.get(payment.leaseId)} />
        ))}
      </Group>
    </Section>
  );
}

function PaymentRow({ payment, unitCode }: { payment: Payment; unitCode: string | undefined }) {
  const { expire } = useSession();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const opening = useRef(false);
  const receiptId = payment.receiptId;
  const reversed = payment.status === 'reversed';

  function download() {
    if (!receiptId || opening.current) return;
    opening.current = true;
    setBusy(true);
    setProblem(null);
    // Straight from the tap: on the web the tab has to open before anything is awaited. The file
    // is named by the receipt number in the link's own answer (its Content-Disposition, from the
    // API), so the link is opened exactly as it came; the waiting tab names the receipt too.
    void openFetchedUrl(
      () => api.tenantMoney.receiptDownload({ receiptId }),
      payment.receiptNumber ? `Opening receipt ${payment.receiptNumber}…` : 'Opening your receipt…',
    )
      .catch((error: unknown) => {
        const found = toProblem(error);
        if (found.status === 401) return expire();
        setProblem(
          found.status === 404
            ? 'Your receipt is not ready yet. Try again in a minute.'
            : `We could not open your receipt. ${found.message}`,
        );
      })
      .finally(() => {
        opening.current = false;
        setBusy(false);
      });
  }

  return (
    <View style={styles.row} testID="payment-row">
      {/* How it was paid, drawn; the amount and whether it stands; the receipt, to download
          (M14 plan 4.5 and decision 8a). The words under them say all three again. */}
      <View style={styles.rowTop}>
        <IconTile icon={paymentMethodIcon(payment.method)} testID="method-icon" />
        <View style={styles.amount}>
          <Text style={[textStyles.figure, reversed && styles.struck]}>
            {formatMoney(payment.amountMinor)}
          </Text>
          <Badge label={reversed ? 'Reversed' : 'Received'} tone={reversed ? 'past' : 'ok'} />
        </View>
        {receiptId ? (
          <IconButton
            label="Download the receipt"
            icon="download"
            testID="download-receipt"
            busy={busy}
            onPress={download}
          />
        ) : null}
      </View>
      <Small>
        {formatDate(payment.receivedOn)} · {paymentMethodLabel(payment.method)}
        {unitCode ? ` · ${unitCode}` : ''}
      </Small>
      {payment.receiptNumber ? (
        <Small testID="receipt-number">
          Receipt <Code>{payment.receiptNumber}</Code>
        </Small>
      ) : (
        <Small>The receipt is being prepared.</Small>
      )}
      {reversed ? (
        <Small>This payment was reversed, so it no longer counts towards your rent.</Small>
      ) : null}
      {problem ? <ErrorText testID="download-error">{problem}</ErrorText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space(6) },
  row: { padding: space(4), gap: space(1) },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: space(3), marginBottom: space(1) },
  // The amount, with whether it stands under it: the same on every row, whatever the amount's
  // length and the phone's width.
  amount: { flex: 1, alignItems: 'flex-start', gap: space(1) },
  struck: { textDecorationLine: 'line-through', color: colours.mutedForeground },
});
