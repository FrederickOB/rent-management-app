import { Tabs } from 'expo-router/js-tabs';
import { useCallback, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, Text, View, type ColorValue } from 'react-native';
import { TABS, tabTestId } from '../../src/tabs';
import { colours, fontFamily, fontWeight, MIN_TOUCH_TARGET, space, text } from '../../src/theme';

/**
 * The tab bar (M13 plan 4.7): Home, Payments, Repairs, Messages and Profile, the app's few
 * top-level places, with the tab navigator that ships inside Expo Router. A tenancy, a
 * conversation, a new repair, To sign and sign-in are pushed on top from the root stack.
 *
 * - Labels only: an icon set would add a font or images to the web build for little (plan 7).
 * - Back from a tab goes to Home (`firstRoute`), which is what each tab's "‹ Home" link says.
 * - A tab is on the page only while it is the chosen one, as a screen was before the tab bar:
 *   leaving one for another tab takes it off, as Back did, and it loads afresh when chosen again.
 *   A screen pushed on top leaves the chosen tab in place beneath it.
 */
export default function TabsLayout() {
  return (
    <Tabs
      backBehavior="firstRoute"
      screenLayout={({ children, navigation, route }) => (
        <WhileChosen navigation={navigation} routeKey={route.key}>
          {children}
        </WhileChosen>
      )}
      screenOptions={{
        headerShown: false,
        sceneStyle: styles.scene,
        tabBarStyle: styles.bar,
        tabBarItemStyle: styles.item,
        tabBarActiveTintColor: colours.foreground,
        tabBarInactiveTintColor: colours.mutedForeground,
        tabBarLabel: ({ focused, color, children }) => (
          <TabLabel focused={focused} color={color}>
            {children}
          </TabLabel>
        ),
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{ title: tab.title, tabBarButtonTestID: tabTestId(tab.title) }}
        />
      ))}
    </Tabs>
  );
}

/** What `screenLayout` hands each tab: enough of its navigation to know whether it is chosen. */
interface TabNavigation {
  getState(): { readonly index: number; readonly routes: readonly { readonly key: string }[] };
  addListener(type: 'state', listener: () => void): () => void;
}

/** Renders a tab's screen only while that tab is the chosen one. */
function WhileChosen({
  navigation,
  routeKey,
  children,
}: {
  navigation: TabNavigation;
  routeKey: string;
  children: ReactNode;
}) {
  const subscribe = useCallback(
    (changed: () => void) => navigation.addListener('state', changed),
    [navigation],
  );
  const chosen = useSyncExternalStore(subscribe, () => {
    const state = navigation.getState();
    return state.routes[state.index]?.key === routeKey;
  });
  return chosen ? children : null;
}

/**
 * A tab's name, with a bar under the chosen one, so the choice shows in more than colour
 * (WCAG 1.4.1). The words are the tab's whole name; the bar is drawn.
 */
function TabLabel({
  focused,
  color,
  children,
}: {
  focused: boolean;
  color: ColorValue;
  children: string;
}) {
  return (
    <View style={styles.label}>
      <Text style={[styles.labelText, { color }]}>{children}</Text>
      <View style={[styles.mark, focused && styles.markChosen]} />
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { backgroundColor: colours.background },
  bar: {
    backgroundColor: colours.card,
    borderTopColor: colours.border,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  item: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  label: { alignItems: 'center', gap: space(1) },
  labelText: { ...text.caption, fontFamily, fontWeight: fontWeight.semibold },
  mark: { width: space(4), height: 2, borderRadius: 1, backgroundColor: 'transparent' },
  markChosen: { backgroundColor: colours.foreground },
});
