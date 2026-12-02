import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PushProvider } from '../src/push-context';
import { RepairRunner } from '../src/repair-runner';
import { SessionProvider } from '../src/session';
import { colours } from '../src/theme';

/**
 * The root stack: the tab bar's places (app/(tabs)/) and, pushed on top with the platform's own
 * back gesture, the screens they open: a tenancy, a conversation, a new repair, To sign. Sign-in
 * replaces the tabs when the session ends.
 */
export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <PushProvider>
          <StatusBar style="dark" />
          <RepairRunner />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colours.background },
            }}
          />
        </PushProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
