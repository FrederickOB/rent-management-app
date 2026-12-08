import { Tabs } from 'expo-router/js-tabs';
import { useCallback, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../src/icons';
import { TABS, tabTestId } from '../../src/tabs';
import {
  colours,
  fontFamily,
  fontWeight,
  MIN_TOUCH_TARGET,
  radius,
  soft,
  space,
  text,
} from '../../src/theme';
import { InTabBar } from '../../src/ui';

/**
 * The tab bar (M13 plan 4.7): Home, Payments, Repairs, Messages and Profile, the app's few
 * top-level places, with the tab navigator that ships inside Expo Router. A tenancy, a
 * conversation, a new repair, To sign and sign-in are pushed on top from the root stack.
 *
 * - An icon above each label, drawn from paths (M14 decision 7; src/icons.tsx). The chosen tab has
 *   a mint pill behind its icon, a heavier drawing and heavier words, so the choice shows in more
 *   than colour (WCAG 1.4.1). The words are the tab's whole name; the icon is decoration.
 * - Back from a tab goes to Home (`firstRoute`), which is what each tab's "‹ Home" link says.
 * - A tab is on the page only while it is the chosen one, as a screen was before the tab bar:
 *   leaving one for another tab takes it off, as Back did, and it loads afresh when chosen again.
 *   A screen pushed on top leaves the chosen tab in place beneath it.
 */
export default function TabsLayout() {
  // The navigator's own bar is 49 points tall, made for its 25-point icon and 10-point label. Ours
  // holds a 28-point pill and a 12-point label that grows with the phone's text size, to twice.
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const labelHeight = text.caption.lineHeight * Math.min(Math.max(fontScale, 1), LABEL_MAX_SCALE);
  const barHeight = BAR_PADDING * 2 + PILL_HEIGHT + LABEL_GAP + labelHeight + insets.bottom;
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
        tabBarStyle: [styles.bar, { height: barHeight }],
        tabBarItemStyle: styles.item,
        tabBarActiveTintColor: colours.foreground,
        tabBarInactiveTintColor: colours.mutedForeground,
        // The navigator's own icon slot stays empty and hidden: it draws each icon twice, to fade
        // between them, and without these it draws a placeholder ("⏷") that VoiceOver reads in
        // every tab's name (device run, M13c). The icon is drawn with the label instead.
        tabBarIcon: () => null,
        tabBarIconStyle: styles.noIcon,
        tabBarLabelPosition: 'below-icon',
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarButtonTestID: tabTestId(tab.title),
            tabBarLabel: ({ focused, children }) => (
              <TabLabel focused={focused} icon={tab.icon}>
                {children}
              </TabLabel>
            ),
          }}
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

/** A tab: its icon, on a mint pill when it is the chosen one, above its name. */
function TabLabel({
  focused,
  icon,
  children,
}: {
  focused: boolean;
  icon: IconName;
  children: string;
}) {
  return (
    <View style={styles.label}>
      <View
        style={[styles.pill, focused && styles.pillChosen]}
        testID={`icon-${tabTestId(children)}`}
      >
        <Icon
          name={icon}
          size={ICON}
          color={focused ? soft.ink : colours.mutedForeground}
          strokeWidth={focused ? 2.2 : 1.8}
        />
      </View>
      {/* One line that grows with the phone's text size, to twice its size (WCAG 1.4.4), as far
          as the tab's width allows, then shrinks to fit: at the largest sizes the words ran past
          their tab into the next (device run, M13c). Held down on an iPhone, a tab also shows its
          name large (the navigator turns on the Large Content Viewer). */}
      <Text
        style={[styles.labelText, focused && styles.labelChosen]}
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={LABEL_MAX_SCALE}
      >
        {children}
      </Text>
    </View>
  );
}

const ICON = 20;
const PILL_HEIGHT = space(7);
const LABEL_GAP = space(1) / 2;
const BAR_PADDING = space(2);
const LABEL_MAX_SCALE = 2;

const styles = StyleSheet.create({
  scene: { backgroundColor: colours.background },
  bar: {
    backgroundColor: colours.card,
    borderTopColor: colours.border,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  item: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  noIcon: { display: 'none' },
  // Fills the tab's height and centres the icon and the words in it: the navigator stacks a
  // tab's contents from the top, with its own icon slot empty.
  label: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: LABEL_GAP },
  pill: {
    width: space(12),
    height: PILL_HEIGHT,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillChosen: { backgroundColor: soft.fill },
  labelText: {
    ...text.caption,
    fontFamily,
    fontWeight: fontWeight.regular,
    color: colours.mutedForeground,
  },
  labelChosen: { fontWeight: fontWeight.semibold, color: colours.foreground },
});
