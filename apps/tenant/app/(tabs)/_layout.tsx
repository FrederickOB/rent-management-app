import { BottomTabBar, Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import {
  createContext,
  useCallback,
  useContext,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Animated, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../src/icons';
import { flipIn, useFlip, useSlide } from '../../src/motion';
import {
  BAR_MAX_WIDTH,
  BAR_SIDE_MARGIN,
  PILL_WIDTH,
  pillLeft,
  pillTestId,
  TABS,
  tabTestId,
} from '../../src/tabs';
import {
  colours,
  depth,
  fontFamily,
  fontWeight,
  MIN_TOUCH_TARGET,
  radius,
  space,
  text,
} from '../../src/theme';
import { InTabBar, TabBarSpace } from '../../src/ui';

/**
 * The tab bar (M13 plan 4.7): Home, Payments, Repairs, Messages and Profile, the app's few
 * top-level places, with the tab navigator that ships inside Expo Router. A tenancy, a
 * conversation, a new repair, To sign and sign-in are pushed on top from the root stack.
 *
 * - The bar floats (M15 plan 4.3; ADR-019 point 5): white, with the sheet's corner and the raised
 *   shadow, inset from the sides and lifted clear of the phone's home indicator. The page scrolls
 *   under it, so each place keeps that much clear at its end (`TabBarSpace`).
 * - An icon above each label, drawn from paths (M14 decision 7; src/icons.tsx). The chosen tab has
 *   an evergreen pill behind a white icon, a heavier drawing and heavier words, so the choice
 *   shows in more than colour (WCAG 1.4.1). The words are the tab's whole name; the icon is
 *   decoration. The pill is one element that slides to the chosen tab, and the icon turns to
 *   face the front as it arrives; with "Reduce motion" on, both are simply there (src/motion.ts).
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
  const barHeight = BAR_PADDING * 2 + PILL_HEIGHT + LABEL_GAP + labelHeight;
  // Above the home indicator where the phone has one, and never against the screen's edge.
  const lift = Math.max(insets.bottom, BAR_LIFT);
  const clear = barHeight + lift;
  return (
    <Tabs
      backBehavior="firstRoute"
      tabBar={(props) => <FloatingBar {...props} lift={lift} />}
      screenLayout={({ children, navigation, route }) => (
        <WhileChosen navigation={navigation} routeKey={route.key} clear={clear}>
          {children}
        </WhileChosen>
      )}
      screenOptions={{
        headerShown: false,
        sceneStyle: styles.scene,
        tabBarStyle: [styles.bar, { height: barHeight }],
        tabBarBackground: () => <Pill />,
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

/** Which tab is chosen, by its place in the bar, for the pill drawn behind the tabs. */
const Chosen = createContext(0);

/**
 * The navigator's own bar, floating: held clear of the screen's bottom edge by `lift`, inset from
 * its sides and no wider than a phone, so it does not stretch across a desktop browser. Touches
 * beside it reach the page underneath.
 */
function FloatingBar({ lift, ...props }: BottomTabBarProps & { lift: number }) {
  return (
    <View pointerEvents="box-none" style={[styles.dock, { bottom: lift }]}>
      <Chosen.Provider value={props.state.index}>
        {/* The bar no longer reaches the home indicator, so it keeps no room for it inside. */}
        <BottomTabBar {...props} insets={{ ...props.insets, bottom: 0 }} />
      </Chosen.Provider>
    </View>
  );
}

/**
 * The evergreen pill behind the chosen tab's icon: one element, drawn behind all five tabs, that
 * slides to the chosen one. Its place comes from the bar's measured width, and from the window's
 * until the bar has been laid out. It is decoration: the tab's own state says it is selected.
 */
function Pill() {
  const index = useContext(Chosen);
  const { width: windowWidth } = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const width = measured ?? Math.min(windowWidth - 2 * BAR_SIDE_MARGIN, BAR_MAX_WIDTH);
  const left = useSlide(pillLeft(index, width), width);
  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(event) => setMeasured(event.nativeEvent.layout.width)}
    >
      <Animated.View
        testID={pillTestId(TABS[index]?.title ?? '')}
        style={[styles.pillChosen, { transform: [{ translateX: left }] }]}
      />
    </View>
  );
}

/** What `screenLayout` hands each tab: enough of its navigation to know whether it is chosen. */
interface TabNavigation {
  getState(): { readonly index: number; readonly routes: readonly { readonly key: string }[] };
  addListener(type: 'state', listener: () => void): () => void;
}

/**
 * Renders a tab's screen only while that tab is the chosen one, telling its `Screen` that the tab
 * bar is over its end and how much of it to keep clear (src/ui.tsx `InTabBar`, `TabBarSpace`).
 */
function WhileChosen({
  navigation,
  routeKey,
  clear,
  children,
}: {
  navigation: TabNavigation;
  routeKey: string;
  /** From the screen's bottom edge to the top of the bar. */
  clear: number;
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
  return chosen ? (
    <InTabBar.Provider value>
      <TabBarSpace.Provider value={clear}>{children}</TabBarSpace.Provider>
    </InTabBar.Provider>
  ) : null;
}

/** A tab: its icon, white when it is the chosen one and the pill is behind it, above its name. */
function TabLabel({
  focused,
  icon,
  children,
}: {
  focused: boolean;
  icon: IconName;
  children: string;
}) {
  const flip = useFlip(focused);
  return (
    <View style={styles.label}>
      <Animated.View style={[styles.pill, flipIn(flip)]} testID={`icon-${tabTestId(children)}`}>
        <Icon
          name={icon}
          size={ICON}
          color={focused ? colours.primaryForeground : colours.mutedForeground}
          strokeWidth={focused ? 2.2 : 1.8}
        />
      </Animated.View>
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
/** The least the bar stands off the screen's bottom edge, on a phone with no home indicator. */
const BAR_LIFT = space(3);
/** The navigator pads each tab by this much; the icon's slot starts `BAR_PADDING` from the top. */
const ITEM_PADDING = 5;
const LABEL_MAX_SCALE = 2;

const styles = StyleSheet.create({
  scene: { backgroundColor: colours.background },
  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: BAR_SIDE_MARGIN,
    alignItems: 'center',
  },
  // Depth's fourth place in this app (ADR-019 point 5), with the shadow a hero has.
  bar: {
    width: '100%',
    maxWidth: BAR_MAX_WIDTH,
    backgroundColor: colours.card,
    borderRadius: radius.sheet,
    borderTopWidth: 0,
    ...depth.raised,
  },
  item: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  noIcon: { display: 'none' },
  // Fills the tab's height, with the icon's slot a fixed way down from the bar's top, where the
  // pill is drawn, and the words under it: the navigator stacks a tab's contents from the top,
  // with its own icon slot empty.
  label: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: BAR_PADDING - ITEM_PADDING,
    gap: LABEL_GAP,
  },
  pill: {
    width: PILL_WIDTH,
    height: PILL_HEIGHT,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillChosen: {
    position: 'absolute',
    top: BAR_PADDING,
    left: 0,
    width: PILL_WIDTH,
    height: PILL_HEIGHT,
    borderRadius: radius.pill,
    backgroundColor: colours.primary,
  },
  labelText: {
    ...text.caption,
    fontFamily,
    fontWeight: fontWeight.regular,
    color: colours.mutedForeground,
  },
  labelChosen: { fontWeight: fontWeight.semibold, color: colours.foreground },
});
