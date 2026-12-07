import { Tabs } from 'expo-router/js-tabs';
import { useCallback, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, Text, View, type ColorValue } from 'react-native';
import { TABS, tabTestId } from '../../src/tabs';
import { colours, fontFamily, fontWeight, MIN_TOUCH_TARGET, space, text } from '../../src/theme';
import { InTabBar } from '../../src/ui';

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
        // Labels only. Without these the navigator draws its placeholder icon ("⏷") above each
        // label on a phone, and VoiceOver reads it twice in every tab's name (device run, M13c).
        tabBarIcon: () => null,
        tabBarIconStyle: styles.noIcon,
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

/**
 * Renders a tab's screen only while that tab is the chosen one, telling its `Screen` that the tab
 * bar is below it (src/ui.tsx `InTabBar`).
 */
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
  return chosen ? <InTabBar.Provider value>{children}</InTabBar.Provider> : null;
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
      {/* One line that grows with the phone's text size, to twice its size (WCAG 1.4.4), as far
          as the tab's width allows, then shrinks to fit: at the largest sizes the words ran past
          their tab into the next (device run, M13c). Held down on an iPhone, a tab also shows its
          name large (the navigator turns on the Large Content Viewer). */}
      <Text
        style={[styles.labelText, { color }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={2}
      >
        {children}
      </Text>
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
  noIcon: { display: 'none' },
  // Fills the tab's height and centres the words in it: the navigator stacks a tab's contents
  // from the top, which left the labels against the bar's top edge once there was no icon.
  label: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space(1) },
  labelText: { ...text.caption, fontFamily, fontWeight: fontWeight.semibold },
  mark: { width: space(4), height: 2, borderRadius: 1, backgroundColor: 'transparent' },
  markChosen: { backgroundColor: colours.foreground },
});
