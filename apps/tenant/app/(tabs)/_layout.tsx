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
import { flipIn, raise, useFlip, useSlide } from '../../src/motion';
import {
  BAR_MAX_WIDTH,
  DISC_RING,
  PILL_WIDTH,
  pillLeft,
  pillTestId,
  TAB_LIFT,
  TABS,
  tabTestId,
} from '../../src/tabs';
import {
  colours,
  depth,
  fontFamily,
  fontWeight,
  hero,
  highlight,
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
 * - The bar is an evergreen dock (M15 plan 4.3, option B, the founder's choice; ADR-019 point 5):
 *   the hero's own evergreen, with the sheet's corner at its top and the raised shadow, down to
 *   the screen's bottom edge. The page scrolls under it, so each place keeps that much clear at
 *   its end (`TabBarSpace`).
 * - An icon above each label, drawn from paths (M14 decision 7; src/icons.tsx). The chosen tab
 *   stands above the others on a gold disc, with a heavier drawing and heavier, whiter words, so
 *   the choice shows in more than colour (WCAG 1.4.1). The words are the tab's whole name; the
 *   icon is decoration. The disc is one element that slides to the chosen tab; the icon rises onto
 *   it and turns to face the front as it arrives. With "Reduce motion" on, all of it is simply
 *   there (src/motion.ts).
 * - Back from a tab goes to Home (`firstRoute`), which is what each tab's "‹ Home" link says.
 * - A tab is on the page only while it is the chosen one, as a screen was before the tab bar:
 *   leaving one for another tab takes it off, as Back did, and it loads afresh when chosen again.
 *   A screen pushed on top leaves the chosen tab in place beneath it.
 */
export default function TabsLayout() {
  // The navigator's own bar is 49 points tall, made for its 25-point icon and 10-point label. Ours
  // holds a 44-point slot for the icon and a 12-point label that grows with the phone's text
  // size, to twice, and runs on under the home indicator where the phone has one.
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const labelHeight = text.caption.lineHeight * Math.min(Math.max(fontScale, 1), LABEL_MAX_SCALE);
  const barHeight =
    BAR_TOP + SLOT_HEIGHT + LABEL_GAP + labelHeight + Math.max(insets.bottom, BAR_BOTTOM);
  // The disc stands a little above the dock's top edge: the page keeps clear of that too.
  const clear = barHeight + DISC_RISE;
  return (
    <Tabs
      backBehavior="firstRoute"
      tabBar={(props) => <Dock {...props} />}
      screenLayout={({ children, navigation, route }) => (
        <WhileChosen navigation={navigation} routeKey={route.key} clear={clear}>
          {children}
        </WhileChosen>
      )}
      screenOptions={{
        headerShown: false,
        sceneStyle: styles.scene,
        tabBarStyle: [styles.bar, { height: barHeight }],
        tabBarBackground: () => <Disc />,
        tabBarItemStyle: styles.item,
        tabBarActiveTintColor: hero.ink,
        tabBarInactiveTintColor: hero.quiet,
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

/** Which tab is chosen, by its place in the bar, for the disc drawn behind the tabs. */
const Chosen = createContext(0);

/**
 * The navigator's own bar as a dock on the screen's bottom edge, over the page, no wider than a
 * phone so it does not stretch across a desktop browser. Touches beside it reach the page
 * underneath. The navigator keeps the home indicator's room inside the bar, as it always did.
 */
function Dock(props: BottomTabBarProps) {
  const bottom = Math.max(props.insets.bottom, BAR_BOTTOM);
  return (
    <View pointerEvents="box-none" style={styles.dock}>
      <Chosen.Provider value={props.state.index}>
        <BottomTabBar {...props} insets={{ ...props.insets, bottom }} />
      </Chosen.Provider>
    </View>
  );
}

/**
 * The gold disc the chosen tab's icon stands on (ADR-019 point 7): one element, drawn behind all
 * five tabs, that slides to the chosen one. A ring of the dock's own evergreen goes round it, so
 * where it stands above the dock's top edge it still reads as part of the dock. Its place comes
 * from the dock's measured width, and from the window's until the dock has been laid out. It is
 * decoration: the tab's own state says it is selected.
 */
function Disc() {
  const index = useContext(Chosen);
  const { width: windowWidth } = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const width = measured ?? Math.min(windowWidth, BAR_MAX_WIDTH);
  const left = useSlide(pillLeft(index, width), width);
  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(event) => setMeasured(event.nativeEvent.layout.width)}
    >
      <Animated.View
        testID={pillTestId(TABS[index]?.title ?? '')}
        style={[styles.disc, { transform: [{ translateX: left }] }]}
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

/** A tab: its icon above its name. The chosen one's icon is dark and stands up on the gold disc. */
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
  const lifted = useSlide(focused ? 1 : 0, null);
  return (
    <View style={styles.label}>
      <Animated.View
        style={[
          styles.slot,
          { transform: [...raise(lifted, TAB_LIFT).transform, ...flipIn(flip).transform] },
        ]}
        testID={`icon-${tabTestId(children)}`}
      >
        <Icon
          name={icon}
          size={ICON}
          color={focused ? highlight.ink : hero.quiet}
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
/** The icon's slot: the disc is a little larger and stands above it. */
const SLOT_HEIGHT = MIN_TOUCH_TARGET;
const LABEL_GAP = space(1);
const BAR_TOP = space(3);
/** The least room under the labels, on a phone with no home indicator. */
const BAR_BOTTOM = space(3);
/** The navigator pads each tab by this much; the icon's slot starts `BAR_TOP` from the top. */
const ITEM_PADDING = 5;
const LABEL_MAX_SCALE = 2;
/** Where the disc's ring starts, from the dock's top edge: above it, by `DISC_RISE`. */
const DISC_TOP = BAR_TOP + (SLOT_HEIGHT - PILL_WIDTH) / 2 - TAB_LIFT - DISC_RING;
const DISC_RISE = Math.max(0, -DISC_TOP);

const styles = StyleSheet.create({
  scene: { backgroundColor: colours.background },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  // Depth's fourth place in this app (ADR-019 point 5), with the shadow a hero has, and a hero's
  // evergreen.
  bar: {
    width: '100%',
    maxWidth: BAR_MAX_WIDTH,
    backgroundColor: hero.fill,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderTopWidth: 0,
    ...depth.raised,
  },
  item: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  noIcon: { display: 'none' },
  // Fills the tab's height, with the icon's slot a fixed way down from the dock's top, where the
  // disc is drawn, and the words under it: the navigator stacks a tab's contents from the top,
  // with its own icon slot empty.
  label: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: BAR_TOP - ITEM_PADDING,
    gap: LABEL_GAP,
  },
  slot: {
    width: PILL_WIDTH,
    height: SLOT_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disc: {
    position: 'absolute',
    top: DISC_TOP,
    left: -DISC_RING,
    width: PILL_WIDTH + 2 * DISC_RING,
    height: PILL_WIDTH + 2 * DISC_RING,
    borderRadius: radius.pill,
    borderWidth: DISC_RING,
    borderColor: hero.fill,
    backgroundColor: highlight.fill,
  },
  labelText: {
    ...text.caption,
    fontFamily,
    fontWeight: fontWeight.regular,
    color: hero.quiet,
  },
  labelChosen: { fontWeight: fontWeight.semibold, color: hero.ink },
});
