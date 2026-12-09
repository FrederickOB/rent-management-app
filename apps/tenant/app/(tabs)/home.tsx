import type { TenancyGroupView, TenantSigningView } from '@rent/contracts';
import { Redirect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { api } from '../../src/api';
import { initialsOf, tintFor } from '../../src/avatar';
import { cachedName, cachedTenancyCounts } from '../../src/cache-peek';
import {
  formatTime,
  leaseStatusLabel,
  leaseStatusTone,
  rentLabel,
  termLabel,
} from '../../src/format';
import { conversationsForCache, loadConversations } from '../../src/messages';
import { Entrance, tiltIn, useEntrance } from '../../src/motion';
import { loadRepairs } from '../../src/repair-queue';
import { toProblem } from '../../src/problems';
import { usePush } from '../../src/push-context';
import { landlordList, markPromptAnswered, promptAnswered } from '../../src/push-prompt';
import type { TurnOn } from '../../src/push-registration';
import { useSession } from '../../src/session';
import { toSignSummary } from '../../src/signing-items';
import { isBilled, TenancyMoney } from '../../src/tenancy-money';
import { colours, pressed as pressedFill, space } from '../../src/theme';
import {
  Badge,
  Body,
  Button,
  Card,
  ErrorText,
  Heading,
  IconTile,
  Initials,
  Loading,
  Notice,
  OfflineBanner,
  LeadCard,
  Screen,
  Section,
  Small,
  textStyles,
  Tile,
  Tiles,
} from '../../src/ui';
import { useCachedLoad, type CachedView } from '../../src/use-cached-load';
import { useLoad, useReloadOnReturn, type LoadState } from '../../src/use-load';

type Tenancy = TenancyGroupView['tenancies'][number];

const loadTenancies = () => api.tenantApp.tenancies();
const loadSigning = () => api.tenantApp.signing();

/**
 * Home (TL-01): the tenant's tenancies, grouped by landlord, each with what is due, paid-until
 * and the next payment, and Pay (M4b plan 4.10); and what is waiting for their signature (TL-07).
 * Each landlord's tenancies and money stay in a box of their own (TL-12): the screen never merges,
 * totals or compares one landlord's records with another's. Offline, the figures last fetched on
 * this device show, with the time they were fetched.
 *
 * M15 (ADR-019) made it livelier without changing what it says: the greeting sits on an evergreen
 * band, each landlord has its initials on a disc, the ways in are four tinted tiles, and each
 * tenancy's card tilts up into place the first time Home shows after the app opens.
 */
export default function Home() {
  const router = useRouter();
  const { me, loading } = useSession();
  // The person last remembered here, read once during the first render, greets until the session
  // answers: the band is its full size from the first frame, so nothing under it moves (NFR-PERF).
  const [remembered] = useState(cachedName);
  const name = me?.name ?? remembered;
  const tenancies = useCachedLoad('tenancies', loadTenancies, Boolean(me));
  // The tenancies last cached here, read during this render, size their place while they load.
  const personId = me?.personId ?? null;
  const loadingHeight = useMemo(() => placeholderHeight(cachedTenancyCounts(personId)), [personId]);
  const signing = useLoad(loadSigning, Boolean(me));
  const conversations = useCachedLoad(
    'conversations',
    loadConversations,
    Boolean(me),
    conversationsForCache,
  );
  // Each tenancy's money reloads when this goes up: on coming back to the screen or the app.
  const [moneyTick, setMoneyTick] = useState(0);
  const { reload: reloadTenancies } = tenancies;
  const { reload: reloadSigning } = signing;
  const repairs = useCachedLoad('repairs', loadRepairs, Boolean(me));
  const { reload: reloadConversations } = conversations;
  const { reload: reloadRepairs } = repairs;
  useReloadOnReturn(
    useCallback(() => {
      reloadTenancies();
      reloadSigning();
      reloadConversations();
      reloadRepairs();
      setMoneyTick((tick) => tick + 1);
    }, [reloadTenancies, reloadSigning, reloadConversations, reloadRepairs]),
  );
  const newMessages =
    conversations.view.status === 'ready' &&
    conversations.view.data.some((conversation) => conversation.unreadCount > 0);

  if (!loading && !me) return <Redirect href="/sign-in" />;
  return (
    <Screen
      title={name ? `Hello, ${name}` : 'Hello'}
      scroll
      band={{ initials: name ? initialsOf(name) : null }}
    >
      {/* The cards below arrive once, the first time Home shows after the app opens. */}
      <Entrance name="home">
        <ToSignEntry state={signing.state} onOpen={() => router.push('/to-sign')} />
        <Tenancies
          view={tenancies.view}
          loadingHeight={loadingHeight}
          onRetry={tenancies.retry}
          onReload={tenancies.reload}
          moneyTick={moneyTick}
          onOpen={(leaseId) => router.push(`/tenancy/${leaseId}`)}
        />
        {me && tenancies.view.status === 'ready' ? <PushPrompt personId={me.personId} /> : null}
        {/* The ways in (M13 plan 4.7): the same places as the tab bar, as four tiles (M15). */}
        <Tiles>
          <MessagesEntry newMessages={newMessages} onOpen={() => router.push('/messages')} />
          <RepairsEntry
            waiting={
              repairs.view.status === 'ready' &&
              repairs.view.data.some((group) =>
                group.repairs.some((repair) => repair.awaitingResponse),
              )
            }
            onOpen={() => router.push('/repairs')}
          />
          <Tile
            label="Payments and receipts"
            icon="receipt"
            tint="mint"
            testID="open-payments"
            onPress={() => router.push('/payments')}
          />
          <Tile
            label="Profile and devices"
            icon="person"
            tint="rose"
            testID="open-profile"
            onPress={() => router.push('/profile')}
          />
        </Tiles>
      </Entrance>
    </Screen>
  );
}

/**
 * Messages (CM-05): the way in, marked when any landlord has written since the tenant last looked.
 * The marker says only that there is something new: Home never totals one landlord's records with
 * another's (TL-12).
 */
function MessagesEntry({ newMessages, onOpen }: { newMessages: boolean; onOpen: () => void }) {
  return (
    <Tile
      label="Messages"
      icon="message"
      tint="sky"
      accessibilityLabel={newMessages ? 'Messages, new messages' : 'Messages'}
      testID="open-messages"
      onPress={onOpen}
      trailing={newMessages ? <Badge label="New" tone="ok" testID="new-messages" /> : null}
    />
  );
}

/**
 * Repairs (MI-01, MI-06): the way in, marked when a repair's work is done and waits for the
 * tenant to confirm it or say what is still wrong.
 */
function RepairsEntry({ waiting, onOpen }: { waiting: boolean; onOpen: () => void }) {
  return (
    <Tile
      label="Repairs"
      icon="wrench"
      tint="sand"
      accessibilityLabel={waiting ? 'Repairs, waiting for you' : 'Repairs'}
      testID="open-repairs"
      onPress={onOpen}
      trailing={
        waiting ? <Badge label="Waiting for you" tone="waiting" testID="repairs-waiting" /> : null
      }
    />
  );
}

type PromptStage = 'checking' | 'ask' | 'busy' | 'on' | 'denied' | 'unavailable' | 'hidden';

/**
 * Asks once whether the tenant wants notifications on this phone (M6 decision 5), after Home has
 * shown their tenancies, never on first launch. It names each landlord the notifications would
 * come from: each decides what it sends. It asks while the phone has not been asked, and also
 * when the phone already allows notifications (Android 12 and older never ask) but a landlord
 * has no consent from the app yet. "Turn on" shows the phone's own prompt where needed, then
 * registers this device and records consent from the app for the landlords named. "Not now" is
 * remembered on this phone for this person; Profile has the toggles either way.
 */
function PushPrompt({ personId }: { personId: string }) {
  const { expire } = useSession();
  const push = usePush();
  const [stage, setStage] = useState<PromptStage>('checking');
  const [named, setNamed] = useState<{ companyId: string; landlordName: string }[]>([]);
  const [everyone, setEveryone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const allowedAlready = push.permission === 'granted';
  const askable = push.supported && (push.permission === 'undetermined' || allowedAlready);

  useEffect(() => {
    if (!askable) return;
    let live = true;
    void (async () => {
      const answered = await promptAnswered(personId);
      const consent = answered ? null : await api.tenantMessaging.pushConsent().catch(() => null);
      if (!live) return;
      const landlords = consent
        ? allowedAlready
          ? consent.filter((landlord) => !landlord.granted)
          : consent
        : [];
      setNamed(landlords);
      setEveryone(consent !== null && landlords.length === consent.length);
      // Without the landlords' names there is nothing honest to ask.
      setStage((current) =>
        current === 'checking' ? (landlords.length > 0 ? 'ask' : 'hidden') : current,
      );
    })();
    return () => {
      live = false;
    };
  }, [askable, allowedAlready, personId]);

  if (stage === 'on')
    return (
      <Notice testID="push-on" tone="ok">
        Notifications are on. You can turn them off in Profile.
      </Notice>
    );
  if (stage === 'denied')
    return (
      <Notice testID="push-denied">
        Notifications are off for this app. To get them later, allow them in your phone’s settings,
        then turn them on in Profile.
      </Notice>
    );
  if (stage === 'unavailable')
    return (
      <Notice testID="push-unavailable">
        Notifications are not available on this phone just now. Your landlord will reach you by
        WhatsApp, SMS or email.
      </Notice>
    );
  if (!askable || (stage !== 'ask' && stage !== 'busy')) return null;

  async function turnOnFor(): Promise<TurnOn> {
    // One consent for every landlord when all are named; otherwise one for each named.
    if (everyone) return push.turnOn();
    let outcome: TurnOn = { result: 'denied' };
    for (const landlord of named) {
      outcome = await push.turnOn(landlord.companyId);
      if (outcome.result !== 'on') break;
    }
    return outcome;
  }

  function turnOn() {
    setStage('busy');
    setProblem(null);
    turnOnFor().then(
      (outcome) => {
        void markPromptAnswered(personId);
        setStage(outcome.result);
      },
      (error: unknown) => {
        const found = toProblem(error);
        if (found.status === 401) return expire();
        setProblem(`We could not turn notifications on. ${found.message}`);
        setStage('ask');
      },
    );
  }

  function notNow() {
    setStage('hidden');
    void markPromptAnswered(personId);
  }

  return (
    <Card testID="push-prompt" label="Notifications">
      <Heading>Get notifications on this phone</Heading>
      <Body>
        We can tell you when a receipt is ready, when rent is due and when your landlord writes to
        you. A notification says what has arrived; the details open in the app.
      </Body>
      <Body testID="push-landlords">
        {`Notifications from ${landlordList(named.map((landlord) => landlord.landlordName))}. You can turn each one off in Profile.`}
      </Body>
      {problem ? <ErrorText testID="push-error">{problem}</ErrorText> : null}
      <Button
        label="Turn on notifications"
        testID="push-turn-on"
        busy={stage === 'busy'}
        onPress={turnOn}
      />
      <Button label="Not now" variant="quiet" testID="push-not-now" onPress={notNow} />
    </Card>
  );
}

/** Leases out for the tenant's signature, or waiting on the others once the tenant has signed. */
function ToSignEntry({
  state,
  onOpen,
}: {
  state: LoadState<TenantSigningView[]>;
  onOpen: () => void;
}) {
  // Nothing to say until it is known; a failure is said quietly, under the tenancies' own state.
  if (state.status === 'loading') return null;
  if (state.status === 'error') {
    return state.problem.status === 401 ? null : (
      <Small testID="to-sign-error">
        We could not check for anything to sign. {state.problem.message}
      </Small>
    );
  }
  const items = state.data;
  if (items.length === 0) return null;
  // Leases to sign and notices to acknowledge (M7 plan 4.10).
  const summary = toSignSummary(items);
  // The card sits over the band's lower edge, with a pen on a sand tile beside its heading (M15).
  return (
    <View style={styles.overBand}>
      <Card testID="to-sign-entry" label="To sign" highlight={summary.waiting}>
        <View style={styles.toSignHead}>
          <IconTile icon="pen" tint="sand" />
          <Heading>To sign</Heading>
        </View>
        <Body>{summary.text}</Body>
        <Button
          label={summary.action}
          variant={summary.waiting ? 'primary' : 'quiet'}
          testID="open-to-sign"
          onPress={onOpen}
        />
      </Card>
    </View>
  );
}

function Tenancies({
  view,
  onRetry,
  onReload,
  moneyTick,
  onOpen,
  loadingHeight,
}: {
  view: CachedView<TenancyGroupView[]>;
  loadingHeight: number;
  onRetry: () => void;
  onReload: () => void;
  moneyTick: number;
  onOpen: (leaseId: string) => void;
}) {
  // Their place is held while they load (M11 review, founder decision 8's layout budget), so
  // Messages and the entries below stay where they will be.
  if (view.status === 'loading')
    return (
      <View style={{ minHeight: loadingHeight }} testID="tenancies-loading">
        <Loading label="Loading your tenancies" />
      </View>
    );
  if (view.status === 'error') {
    return (
      <View style={styles.stack}>
        <ErrorText>We could not load your tenancies. {view.problem.message}</ErrorText>
        <Button label="Try again" variant="quiet" testID="retry" onPress={onRetry} />
      </View>
    );
  }
  const groups = view.data;
  return (
    <View style={styles.stack}>
      {view.offline ? (
        <View style={styles.offline}>
          <OfflineBanner testID="offline">
            You are offline. This is what we last fetched, at {formatTime(view.fetchedAt)}, so it
            may be out of date.
          </OfflineBanner>
          <Button label="Try again" variant="quiet" testID="retry-offline" onPress={onReload} />
        </View>
      ) : null}
      {view.refreshProblem && view.refreshProblem.status !== 401 ? (
        <Notice testID="refresh-problem">
          We could not update this just now, so it may be out of date. {view.refreshProblem.message}
        </Notice>
      ) : null}
      {groups.length === 0 ? (
        <Body testID="no-tenancies">
          You have no tenancies yet. When your landlord adds your tenancy, it will appear here.
        </Body>
      ) : (
        groups.map((group, index) => (
          <LandlordGroup
            key={group.landlord.companyId}
            group={group}
            // Its first card's place among all the cards on Home, for the order they arrive in.
            first={groups.slice(0, index).reduce((sum, before) => sum + before.tenancies.length, 0)}
            moneyTick={moneyTick}
            onOpen={onOpen}
          />
        ))
      )}
    </View>
  );
}

/** One landlord's tenancies and their money, in a group of their own (TL-12). */
function LandlordGroup({
  group,
  first,
  moneyTick,
  onOpen,
}: {
  group: TenancyGroupView;
  first: number;
  moneyTick: number;
  onOpen: (leaseId: string) => void;
}) {
  return (
    <Section
      testID="landlord-group"
      label={`Rented from ${group.landlord.name}`}
      eyebrow="Rented from"
      title={group.landlord.name}
      // The landlord's initials, on a tint that is always the same for this landlord (M15).
      mark={
        <Initials
          letters={initialsOf(group.landlord.name)}
          tint={tintFor(group.landlord.companyId)}
          testID="landlord-initials"
        />
      }
    >
      {group.tenancies.map((tenancy, index) => (
        <TenancyRow
          key={tenancy.leaseId}
          tenancy={tenancy}
          order={first + index}
          moneyTick={moneyTick}
          onOpen={onOpen}
        />
      ))}
    </Section>
  );
}

/**
 * A tenancy, one card: first what matters now, its money and Pay (M13 plan 4.7: Home leads with
 * what is due), an evergreen hero while rent is due (M14 plan 4.5); then its terms, a row that
 * opens the lease. The card tilts up into place the first time it shows after the app opens
 * (M15 plan 4.4; src/motion.ts); its figures are drawn whole and do not move within it.
 */
function TenancyRow({
  tenancy,
  order,
  moneyTick,
  onOpen,
}: {
  tenancy: Tenancy;
  /** Its place among the cards arriving on Home. */
  order: number;
  moneyTick: number;
  onOpen: (leaseId: string) => void;
}) {
  const arrived = useEntrance(`card:${tenancy.leaseId}`, order);
  const terms = (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Opens the lease terms"
      testID="tenancy-card"
      onPress={() => onOpen(tenancy.leaseId)}
      style={({ pressed }) => [styles.terms, pressed && styles.termsPressed]}
    >
      <View style={styles.rowTop}>
        <Text style={textStyles.code}>{tenancy.unitCode}</Text>
        <Badge label={leaseStatusLabel(tenancy.status)} tone={leaseStatusTone(tenancy.status)} />
      </View>
      <Text style={textStyles.body}>{tenancy.propertyName}</Text>
      <Small>{rentLabel(tenancy.monthlyRentMinor, tenancy.cycle)}</Small>
      <Small>{termLabel(tenancy.startDate, tenancy.endDate)}</Small>
      <Text style={textStyles.link}>See the lease ›</Text>
    </Pressable>
  );
  return (
    <Animated.View style={tiltIn(arrived)}>
      {isBilled(tenancy.status) ? (
        <TenancyMoney
          testID="tenancy-row"
          leaseId={tenancy.leaseId}
          status={tenancy.status}
          endDate={tenancy.endDate}
          refreshTick={moneyTick}
        >
          {terms}
        </TenancyMoney>
      ) : (
        <LeadCard testID="tenancy-row">{terms}</LeadCard>
      )}
    </Animated.View>
  );
}

/**
 * A landlord's group with one tenancy, on a phone, while its figures load with their place held
 * (src/tenancy-money.tsx): about 556 points, which is the group's heading (48, the landlord's
 * disc being 40), a gap (12) and the tenancy's card (496). Each further tenancy adds its card and
 * a gap, 508; groups stand 24 apart. Measured on the web at 360 and 393 wide with the M14 styles
 * (one line per figure), plus the 36 points M15 added to the held figures.
 */
const ONE_CARD_HEIGHT = 556;
const FURTHER_TENANCY_HEIGHT = 508;
const CARD_GAP = space(6);

/**
 * The tenancies' place while they load: one card each landlord and one block each tenancy, as
 * last cached on this device; about one card when nothing is cached, and none when the copy had
 * no tenancy.
 */
function placeholderHeight(counts: readonly number[] | null): number {
  if (counts === null) return ONE_CARD_HEIGHT;
  return counts.reduce(
    (height, tenancies, i) =>
      height +
      (i > 0 ? CARD_GAP : 0) +
      ONE_CARD_HEIGHT +
      Math.max(0, tenancies - 1) * FURTHER_TENANCY_HEIGHT,
    0,
  );
}

const styles = StyleSheet.create({
  stack: { gap: space(6) },
  offline: { gap: space(2) },
  // Up over the band's rounded lower edge: the page's gap, and a little of the band itself.
  overBand: { marginTop: -space(9) },
  toSignHead: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  terms: { gap: space(1), padding: space(4), backgroundColor: colours.card },
  termsPressed: { backgroundColor: pressedFill.row },
  rowTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space(2),
  },
});
