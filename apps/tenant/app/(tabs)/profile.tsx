import { Redirect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet, Switch, Text, View } from 'react-native';
import { api } from '../../src/api';
import { authClient } from '../../src/auth-client';
import { toProblem } from '../../src/problems';
import { usePush } from '../../src/push-context';
import { markPromptAnswered } from '../../src/push-prompt';
import type { PushConsent } from '../../src/push-registration';
import { useSession } from '../../src/session';
import { colours, space } from '../../src/theme';
import {
  BackLink,
  Badge,
  Body,
  Button,
  Card,
  ErrorText,
  Group,
  Heading,
  Loading,
  Notice,
  Screen,
  textStyles,
} from '../../src/ui';
import { useLoad } from '../../src/use-load';

interface DeviceSession {
  readonly id: string;
  readonly token: string;
  readonly userAgent?: string | null;
  readonly createdAt: string | Date;
}

/**
 * The devices signed in. A list that failed to load says so, and is never shown as empty. `current`
 * is this device's session id, or null when the API did not say (then no row is marked).
 */
type Devices =
  | { readonly status: 'loading' }
  | {
      readonly status: 'ready';
      readonly list: readonly DeviceSession[];
      readonly current: string | null;
    }
  | { readonly status: 'error'; readonly message: string };

/**
 * This device's session id (M12 plan 4.10: the device list marks this device). Null when it cannot
 * be known: the list is then shown as before, with nothing marked.
 */
async function currentSessionId(): Promise<string | null> {
  try {
    const result = await authClient.getSession();
    const id = (result?.data as { session?: { id?: unknown } } | null | undefined)?.session?.id;
    return typeof id === 'string' && id.length > 0 ? id : null;
  } catch {
    return null;
  }
}

/** This device first, then the rest as the API lists them. */
function thisDeviceFirst(list: readonly DeviceSession[], current: string | null) {
  const mine = list.filter((device) => device.id === current);
  return [...mine, ...list.filter((device) => device.id !== current)];
}

const loadPushConsent = async () => api.tenantMessaging.pushConsent();

/** Profile: notifications (M6 decision 5), devices signed in, remote sign-out and sign-out (AD-06). */
export default function Profile() {
  const router = useRouter();
  const { me, loading, signOut, expire } = useSession();
  const [devices, setDevices] = useState<Devices>({ status: 'loading' });

  const load = useCallback(async () => {
    const failed = (error: unknown) => {
      const problem = toProblem(error);
      if (problem.status === 401) return expire();
      setDevices({ status: 'error', message: problem.message });
    };
    try {
      const [result, current] = await Promise.all([authClient.listSessions(), currentSessionId()]);
      if (result.error) return failed(result.error);
      setDevices({ status: 'ready', list: (result.data ?? []) as DeviceSession[], current });
    } catch (error) {
      failed(error);
    }
  }, [expire]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!loading && !me) return <Redirect href="/sign-in" />;

  const shown = devices.status === 'ready' ? thisDeviceFirst(devices.list, devices.current) : [];
  // A visible way back, as on the other screens: an iPhone has no back button of its own.
  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));

  return (
    <Screen title="Profile" top={<BackLink onPress={back} label="Home" />} scroll>
      <Notifications />
      <Heading>Devices</Heading>
      <Body>Devices signed in to your account. Sign out any you do not recognise.</Body>
      {devices.status === 'error' ? (
        <View style={styles.stack}>
          <ErrorText testID="devices-error">
            We could not load the devices signed in to your account. {devices.message}
          </ErrorText>
          <Button
            label="Load devices again"
            variant="quiet"
            testID="retry-devices"
            onPress={() => {
              setDevices({ status: 'loading' });
              void load();
            }}
          />
        </View>
      ) : null}
      {shown.length > 0 ? (
        <Group>
          {shown.map((device) => {
            const here = devices.status === 'ready' && device.id === devices.current;
            return (
              <View key={device.id} style={styles.device} testID={here ? 'this-device' : 'device'}>
                <Text style={textStyles.body}>{device.userAgent || 'Unknown device'}</Text>
                {here ? <Badge label="This device" tone="ok" testID="this-device-badge" /> : null}
                <Text style={textStyles.small}>
                  Signed in {new Date(device.createdAt).toUTCString()}
                </Text>
                {here ? (
                  // Signing out here also removes this phone's notifications and what the app keeps
                  // on it, which only Sign out does.
                  <Text style={textStyles.small}>
                    You are using this device now. To sign out here, use Sign out below.
                  </Text>
                ) : (
                  <Button
                    label="Sign out this device"
                    variant="quiet"
                    onPress={() =>
                      void authClient.revokeSession({ token: device.token }).then(load)
                    }
                  />
                )}
              </View>
            );
          })}
        </Group>
      ) : null}
      <Button
        label="Sign out"
        testID="sign-out"
        onPress={() => void signOut().then(() => router.replace('/sign-in'))}
      />
    </Screen>
  );
}

/**
 * Notifications from each landlord, on or off (M6 decision 5). Turning one on asks the phone first
 * when it has not been asked; the API records the choice as consent from the app. The web build
 * has no push, so it says how the landlord reaches the tenant instead.
 */
function Notifications() {
  const { me, expire } = useSession();
  const push = usePush();
  const consent = useLoad(loadPushConsent, Boolean(me) && push.supported);
  const [changed, setChanged] = useState<PushConsent | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const [noToken, setNoToken] = useState(false);

  if (!push.supported) {
    return (
      <Card testID="notifications" label="Notifications">
        <Heading>Notifications</Heading>
        <Body testID="push-unavailable">
          {Platform.OS === 'web'
            ? 'Notifications come with the app for iPhone and Android. Here on the web, your landlord reaches you by WhatsApp, SMS or email.'
            : 'Notifications are not available in this version of the app. Your landlord reaches you by WhatsApp, SMS or email.'}
        </Body>
      </Card>
    );
  }

  const list = changed ?? (consent.state.status === 'ready' ? consent.state.data : null);
  const blocked = push.permission === 'denied' || refused;
  // A switch is on only when this phone will get the notifications: the landlord may send them
  // and the phone allows them. The phone's settings can turn them off behind the app's back.
  const reaching = push.permission === 'granted' && !noToken;

  function toggle(companyId: string, on: boolean) {
    if (busy || !me) return;
    setBusy(companyId);
    setProblem(null);
    void markPromptAnswered(me.personId);
    const change: Promise<PushConsent | null> = on
      ? push.turnOn(companyId).then((outcome) => {
          if (outcome.result === 'on') return outcome.consent;
          if (outcome.result === 'unavailable') setNoToken(true);
          else setRefused(true);
          return null;
        })
      : push.turnOff(companyId);
    change
      .then(
        (next) => {
          if (next) setChanged(next);
        },
        (error: unknown) => {
          const found = toProblem(error);
          if (found.status === 401) return expire();
          setProblem(`We could not change your notifications. ${found.message}`);
        },
      )
      .finally(() => setBusy(null));
  }

  return (
    <Card testID="notifications" label="Notifications">
      <Heading>Notifications</Heading>
      <Body>
        Choose which landlords may send you notifications in this app: when a receipt is ready, when
        rent is due, and when they write to you. Each landlord decides what it sends.
      </Body>
      {noToken ? (
        <Notice testID="push-no-token">
          Notifications are not available on this phone just now. Your landlord reaches you by
          WhatsApp, SMS or email.
        </Notice>
      ) : null}
      {blocked ? (
        <Notice testID="push-blocked">
          Notifications are turned off for this app in your phone’s settings. Allow them there
          first, then turn them on here.
        </Notice>
      ) : null}
      {consent.state.status === 'loading' && !changed ? (
        <Loading label="Loading your notification choices" />
      ) : null}
      {consent.state.status === 'error' && !changed ? (
        <View style={styles.stack}>
          <ErrorText>
            We could not load your notification choices. {consent.state.problem.message}
          </ErrorText>
          <Button label="Try again" variant="quiet" testID="retry-push" onPress={consent.retry} />
        </View>
      ) : null}
      {list && list.length === 0 ? (
        <Body testID="no-landlords">
          When you rent from a landlord, you can choose here whether they may send you
          notifications.
        </Body>
      ) : null}
      {list?.map((landlord) => (
        <View key={landlord.companyId} style={styles.row} testID="push-row">
          <Text style={styles.label}>Notifications from {landlord.landlordName}</Text>
          <Switch
            testID="push-toggle"
            accessibilityLabel={`Notifications from ${landlord.landlordName}`}
            value={landlord.granted && reaching}
            disabled={busy !== null || blocked || noToken}
            onValueChange={(on) => toggle(landlord.companyId, on)}
            trackColor={{ true: colours.success, false: colours.input }}
          />
        </View>
      ))}
      {problem ? <ErrorText testID="push-error">{problem}</ErrorText> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space(2) },
  device: { padding: space(4), gap: space(1) },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space(3),
    minHeight: space(12),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colours.border,
    paddingTop: space(3),
  },
  label: { ...StyleSheet.flatten(textStyles.body), flex: 1 },
});
