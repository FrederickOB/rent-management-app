import { StatusBar } from 'expo-status-bar';
import { Children, createContext, Fragment, useContext, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaInsetsContext, SafeAreaView } from 'react-native-safe-area-context';
import { Building, HeroGlow, PaidMark, Rings, Wash } from './art';
import { figureStep } from './fit';
import type { Tone } from './format';
import { HIDDEN, Icon, type IconName } from './icons';
import { closeUp, growIn, lean, riseIn, sink, useEntrance, usePressDepth } from './motion';
import {
  colours,
  depth,
  figures,
  fontFamily,
  fontWeight,
  hero,
  highlight,
  highlightEdge,
  MIN_TOUCH_TARGET,
  monoEmphasis,
  monoFamily,
  offline,
  pressed as pressedFill,
  radius,
  soft,
  space,
  text,
  tints,
  tones,
  type Tint,
} from './theme';

/**
 * The tenant app's primitives (M13 plan 4.7; M14 plan 4.5), on the shared tokens through
 * `src/theme.ts`: evergreen for the main action, gold for the one action on a hero, the phone's
 * own font, 44-point targets, grouped inset lists. Every screen builds from these, so their names
 * and props stay as they were; what a screen reader hears (roles, names, test ids and words) does
 * not change with the look.
 */
export { colours } from './theme';

/** Android's touch feedback; iOS and the web show a pressed fill instead. */
const ripple = (color: string) =>
  Platform.OS === 'android' ? { color, foreground: true } : undefined;

/**
 * True inside one of the tab bar's places (app/(tabs)/_layout.tsx provides it). The tab bar keeps
 * clear of the phone's home indicator itself, so a place leaves the bottom edge to it: kept here
 * too, it left a blank band the height of the indicator between the content and the bar (device
 * run, M13c). A screen pushed on top has no tab bar and keeps all four edges.
 */
export const InTabBar = createContext(false);

/**
 * How much of a place's end the floating tab bar covers, from the screen's bottom edge to the top
 * of the bar (M15 plan 4.3). The page scrolls under the bar, so a `Screen` keeps this much clear
 * after its last line, and nothing ends up behind the bar. Zero where there is no tab bar.
 */
export const TabBarSpace = createContext(0);

/**
 * True inside a hero (`LeadCard` provides it): the text primitives then take the hero's own
 * colours, white for what matters and mint for labels, so nothing dark lands on evergreen.
 */
const OnHero = createContext(false);

/**
 * True inside a hero that carries its picture (M15): the hero's figure then starts below the
 * picture's row, so the building in the corner never sits behind an amount.
 */
const BesidePicture = createContext(false);

/** The building's size on a hero, and how far down the hero's first label starts to clear it. */
const HERO_PICTURE = 64;
const HERO_PICTURE_ROW = space(8);

/** The height of the edge the gold action stands on, which closes up when it is pressed. */
const BUTTON_EDGE = 4;

/** The screen's side padding and a hero's own, which a hero's figure has to fit between. */
const SCREEN_PADDING = space(4);
const HERO_PADDING = space(5);
const SCREEN_MAX_WIDTH = 480;

/** The rings on Home's band, and how far its colour reaches above it when the page is pulled down. */
const BAND_RINGS = 160;
const BAND_ABOVE = 600;

const EVERY_EDGE = ['top', 'right', 'bottom', 'left'] as const;
const ABOVE_THE_TAB_BAR = ['top', 'right', 'left'] as const;
// Under a band, which reaches the top of the screen itself.
const UNDER_A_BAND = ['right', 'bottom', 'left'] as const;
const UNDER_A_BAND_ABOVE_THE_TAB_BAR = ['right', 'left'] as const;

/** A screen with its title. `scroll` for screens whose content can outgrow a 5-inch phone. */
export function Screen({
  title,
  children,
  scroll,
  top,
  band,
}: {
  title: string;
  children: ReactNode;
  scroll?: boolean;
  /** Shown above the title, such as a Back link. */
  top?: ReactNode;
  /**
   * Home's greeting (M15 plan 4.2): the title on an evergreen band that reaches the top of the
   * screen, with the person's initials on a disc beside it. The title is the same one heading
   * with the same words. For a screen that scrolls.
   */
  band?: { initials: string | null };
}) {
  const inTabs = useContext(InTabBar);
  const edges = inTabs ? ABOVE_THE_TAB_BAR : EVERY_EDGE;
  const insets = useContext(SafeAreaInsetsContext);
  const underBar = useContext(TabBarSpace);
  // Room for the tab bar, on top of the page's own padding.
  const clear = underBar > 0 ? { paddingBottom: underBar + space(6) } : null;
  const heading = (
    <Text accessibilityRole="header" style={styles.title}>
      {title}
    </Text>
  );
  if (band && scroll) {
    return (
      <SafeAreaView
        style={styles.page}
        edges={inTabs ? UNDER_A_BAND_ABOVE_THE_TAB_BAR : UNDER_A_BAND}
      >
        {/* White clock and battery on the evergreen, while this screen is the one showing. */}
        <StatusBar style="light" />
        {/* The band's colour behind the phone's status bar, which stays when the page scrolls. */}
        <View style={[styles.bandCap, { height: insets?.top ?? 0 }]} />
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollBody, clear]}
          testID="screen-scroll"
        >
          {/* Evergreen above the band too, for when the page is pulled down past its top. */}
          <View style={styles.bandAbove} />
          <View style={styles.band} testID="band">
            <View style={styles.bandRings}>
              <Rings size={BAND_RINGS} />
            </View>
            {band.initials ? (
              <Initials letters={band.initials} tint="mint" size={space(11)} />
            ) : null}
            <Text accessibilityRole="header" style={[styles.title, styles.bandTitle]}>
              {title}
            </Text>
          </View>
          {children}
        </ScrollView>
      </SafeAreaView>
    );
  }
  if (!scroll) {
    return (
      <SafeAreaView style={styles.page} edges={edges}>
        <View style={[styles.body, clear]} testID="screen-body">
          {top}
          {heading}
          {children}
        </View>
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView style={styles.page} edges={edges}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollBody, clear]}
        testID="screen-scroll"
      >
        {top}
        {heading}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function Body({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <Text style={styles.text} testID={testID}>
      {children}
    </Text>
  );
}

/** Smaller, quieter text: a date sent, a hint. */
export function Small({ children, testID }: { children: ReactNode; testID?: string }) {
  const onHero = useContext(OnHero);
  return (
    <Text style={[styles.small, onHero && styles.onHeroQuiet]} testID={testID}>
      {children}
    </Text>
  );
}

/**
 * A code inside a line of words, in the phone's monospace (M14 decision 6): a receipt number, a
 * payment reference. It takes the colour and size of the line it is in.
 */
export function Code({ children }: { children: string }) {
  return <Text style={styles.code}>{children}</Text>;
}

export function Heading({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={styles.heading}>
      {children}
    </Text>
  );
}

export function Field({ label, ...input }: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colours.mutedForeground}
        style={[styles.input, input.multiline && styles.inputMultiline]}
        {...input}
      />
    </View>
  );
}

export function Button({
  label,
  onPress,
  busy,
  testID,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  testID?: string;
  /** `highlight` is gold: only for the one action a hero exists for. */
  variant?: 'primary' | 'quiet' | 'highlight';
}) {
  const look = BUTTON_LOOKS[variant];
  const raised = variant === 'highlight';
  const { depth: pressedIn, onPressIn, onPressOut } = usePressDepth();
  return (
    <Pressable
      accessibilityRole="button"
      // Its name stays while it works and shows a spinner instead of its words (NFR-A11Y).
      accessibilityLabel={label}
      accessibilityState={{ busy: Boolean(busy), disabled: Boolean(busy) }}
      disabled={busy}
      onPress={onPress}
      onPressIn={raised ? onPressIn : undefined}
      onPressOut={raised ? onPressOut : undefined}
      testID={testID}
      android_ripple={ripple(look.ripple)}
      style={({ pressed }) => [
        styles.button,
        look.fill,
        raised && styles.buttonRaised,
        pressed && look.pressed,
      ]}
    >
      {/* The gold action stands on a solid lower edge (ADR-019 point 7), drawn inside the button
          so the button stays one element. Pressed, the edge closes up under it and its words
          move down: the button sinks onto its edge. */}
      {raised ? (
        <Animated.View style={[styles.buttonEdge, closeUp(pressedIn)]} pointerEvents="none" />
      ) : null}
      {busy ? (
        <ActivityIndicator color={look.ink} />
      ) : raised ? (
        <Animated.Text style={[look.text, sink(pressedIn, BUTTON_EDGE / 2)]}>{label}</Animated.Text>
      ) : (
        <Text style={look.text}>{label}</Text>
      )}
    </Pressable>
  );
}

/**
 * A square button that shows an icon instead of words (M14 decision 8a), 44 points each way. Its
 * name is its `label`, which a screen reader reads and the web shows on hover.
 */
export function IconButton({
  label,
  icon,
  onPress,
  busy,
  testID,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
  busy?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: Boolean(busy), disabled: Boolean(busy) }}
      disabled={busy}
      onPress={onPress}
      testID={testID}
      android_ripple={ripple(pressedFill.quiet)}
      style={({ pressed }) => [styles.iconButton, pressed && styles.quietPressed]}
    >
      {busy ? (
        <ActivityIndicator color={colours.secondaryForeground} />
      ) : (
        <Icon name={icon} color={colours.secondaryForeground} />
      )}
    </Pressable>
  );
}

/** An icon on a mint tile, or one of the other tints, beside the words that say what it stands for. */
export function IconTile({ icon, testID, tint }: { icon: IconName; testID?: string; tint?: Tint }) {
  const colour = tint ? tints[tint] : soft;
  return (
    <View style={[styles.iconTile, { backgroundColor: colour.fill }]} testID={testID}>
      <Icon name={icon} color={colour.ink} size={20} />
    </View>
  );
}

/**
 * A person's or a landlord's initials on a tinted disc (M15 plan 4.2). Decoration: the name is
 * written beside it, so a screen reader is not told the letters as well.
 */
export function Initials({
  letters,
  tint,
  size = space(10),
  testID,
}: {
  letters: string;
  tint: Tint;
  size?: number;
  testID?: string;
}) {
  const colour = tints[tint];
  return (
    <View
      testID={testID}
      style={[
        styles.initials,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: colour.fill },
      ]}
      {...HIDDEN}
    >
      <Text style={[styles.initialsText, { color: colour.ink }]} maxFontSizeMultiplier={1.3}>
        {letters}
      </Text>
    </View>
  );
}

/** "‹ Back" at the top of a screen reached from another one. */
export function BackLink({ onPress, label = 'Back' }: { onPress: () => void; label?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID="back"
      hitSlop={12}
      style={styles.back}
    >
      {({ pressed }) => (
        <Text style={[styles.backText, pressed && styles.backTextPressed]}>‹ {label}</Text>
      )}
    </Pressable>
  );
}

export function ErrorText({
  children,
  testID = 'error',
}: {
  children: ReactNode;
  testID?: string;
}) {
  const onHero = useContext(OnHero);
  return (
    <Text
      accessibilityRole="alert"
      testID={testID}
      style={[styles.error, onHero && styles.onHeroProblem]}
    >
      {children}
    </Text>
  );
}

/** A box of related content, such as one landlord's tenancies or one lease to sign. */
export function Card({
  children,
  testID,
  label,
  highlight,
}: {
  children: ReactNode;
  testID?: string;
  /** Names the group for screen readers. */
  label?: string;
  highlight?: boolean;
}) {
  return (
    <View
      testID={testID}
      role={label ? 'group' : undefined}
      aria-label={label}
      style={[styles.card, highlight && styles.cardHighlight]}
    >
      {children}
    </View>
  );
}

/**
 * One landlord's part of a screen (TL-12): who it is, then that landlord's cards and nothing
 * else. A group with a name, as a card with a label is, so a screen reader announces whose it is.
 */
export function Section({
  label,
  eyebrow,
  title,
  children,
  testID,
  mark,
}: {
  /** Names the group for screen readers. */
  label: string;
  /** The quiet words above the title, such as "Rented from". */
  eyebrow: string;
  title: string;
  children: ReactNode;
  testID?: string;
  /** Drawn before the words, such as the landlord's initials. Decoration. */
  mark?: ReactNode;
}) {
  return (
    <View testID={testID} role="group" aria-label={label} style={styles.section}>
      <View style={[styles.sectionHead, mark ? styles.sectionHeadMarked : null]}>
        {mark}
        <View style={mark ? styles.sectionWords : null}>
          <Small>{eyebrow}</Small>
          <Heading>{title}</Heading>
        </View>
      </View>
      {children}
    </View>
  );
}

/**
 * A card that leads with what matters now, then the rest (M14 plan 4.5). With `hero`, the lead is
 * the evergreen block with depth, for the one figure the card exists for, such as rent that is
 * due; without it, the lead is a plain part of a white card, with a hairline under it.
 */
export function LeadCard({
  lead,
  hero: asHero = false,
  children,
  testID,
  picture,
}: {
  lead?: ReactNode;
  hero?: boolean;
  children?: ReactNode;
  testID?: string;
  /**
   * Gives the lead its picture (M15 plan 4.2; ADR-019 point 6): on a hero, a gradient and a small
   * building; on a plain lead, a mint wash. The string names the picture for its entrance
   * (src/motion.ts), which plays once.
   */
  picture?: string;
}) {
  const pictured = picture !== undefined;
  return (
    <View
      testID={testID}
      style={[styles.leadCard, asHero ? styles.leadCardHero : styles.leadCardPlain]}
    >
      <View style={[styles.leadClip, asHero && styles.leadClipHero]}>
        {lead ? (
          <OnHero.Provider value={asHero}>
            <BesidePicture.Provider value={asHero && pictured}>
              <View style={[styles.lead, asHero && styles.leadHero]}>
                {pictured ? asHero ? <HeroPicture arrival={picture} /> : <Wash /> : null}
                {lead}
              </View>
            </BesidePicture.Provider>
          </OnHero.Provider>
        ) : null}
        {lead && children && !asHero ? <Divider /> : null}
        {children}
      </View>
    </View>
  );
}

/** A hero's gradient, and the building that rises in its top corner the first time it shows. */
function HeroPicture({ arrival }: { arrival: string }) {
  const progress = useEntrance(arrival);
  return (
    <>
      <HeroGlow />
      <Animated.View style={[styles.heroBuilding, riseIn(progress)]} pointerEvents="none">
        <Building size={HERO_PICTURE} />
      </Animated.View>
    </>
  );
}

/** A hairline drawn on a hero, between its figure and the lines under it. */
export function HeroRule() {
  return <View style={styles.heroRule} />;
}

/**
 * A strip of months, one mark each (M14 plan 12.5): filled when paid, half filled when partly
 * paid, an empty track when not. It is a picture only, hidden from screen readers: the words
 * beside it say the same and more. On a hero it takes the hero's own colours.
 *
 * With `arrival`, its name for its entrance, each paid bar grows from its left edge, in order,
 * the first time the strip shows (M15 plan 4.4). At rest, and with "Reduce motion" on, it is
 * drawn whole; its words never move.
 */
export function MonthStrip({
  marks,
  testID,
  arrival,
}: {
  marks: readonly ('paid' | 'part' | 'open')[];
  testID?: string;
  arrival?: string;
}) {
  const progress = useEntrance(arrival ?? null);
  const onHero = useContext(OnHero);
  const track = onHero ? styles.monthOnHero : styles.month;
  const fill = onHero ? styles.monthPaidOnHero : styles.monthPaid;
  return (
    <View
      style={styles.monthStrip}
      testID={testID}
      accessible={false}
      aria-hidden
      importantForAccessibility="no-hide-descendants"
    >
      {marks.map((mark, index) => (
        <Animated.View
          key={index}
          style={[
            styles.monthMark,
            track,
            mark === 'paid' && fill,
            mark === 'paid' && growIn(progress, index, marks.length),
          ]}
        >
          {mark === 'part' ? (
            <Animated.View
              style={[styles.monthPart, fill, growIn(progress, index, marks.length)]}
            />
          ) : null}
        </Animated.View>
      ))}
    </View>
  );
}

export function Badge({ label, tone, testID }: { label: string; tone: Tone; testID?: string }) {
  const colour = tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: colour.fill }]} testID={testID}>
      <Text style={[styles.badgeText, { color: colour.ink }]}>{label}</Text>
    </View>
  );
}

/** A label and its value, stacked so long values wrap on a narrow phone. */
export function Fact({
  label,
  value,
  testID,
  emphasis,
  mark,
}: {
  label: string;
  /** One line, or one line each. */
  value: string | readonly string[];
  testID?: string;
  /** The figure a screen leads with, such as what is due now: shown large. */
  emphasis?: boolean;
  /** A picture before the value, such as the paid mark. Decoration: the value says it in words. */
  mark?: ReactNode;
}) {
  const lines = typeof value === 'string' ? [value] : value;
  const onHero = useContext(OnHero);
  const besidePicture = useContext(BesidePicture);
  const { width } = useWindowDimensions();
  if (onHero && emphasis) {
    // The hero's figure: as large as stays on one line (48, 36 or 24). A phone also shrinks it to
    // fit when the person's text size is turned up; the web has no such setting and lets it wrap.
    const available = Math.min(width, SCREEN_MAX_WIDTH) - 2 * SCREEN_PADDING - 2 * HERO_PADDING;
    return (
      <View style={styles.fact} testID={testID}>
        <Text
          style={[
            styles.factLabel,
            styles.onHeroQuiet,
            besidePicture && styles.factLabelBesidePicture,
          ]}
        >
          {label}
        </Text>
        {lines.map((line, index) => (
          <Text
            key={index}
            style={[styles.heroFigure, text[figureStep(line, available)]]}
            {...(Platform.OS === 'web' ? null : { numberOfLines: 1, adjustsFontSizeToFit: true })}
          >
            {line}
          </Text>
        ))}
      </View>
    );
  }
  const values = lines.map((line, index) => (
    <Text
      key={index}
      style={[
        styles.factValue,
        emphasis && styles.factValueLarge,
        onHero && styles.onHeroInk,
        mark ? styles.factValueMarked : null,
      ]}
    >
      {line}
    </Text>
  ));
  return (
    <View style={styles.fact} testID={testID}>
      <Text style={[styles.factLabel, onHero && styles.onHeroQuiet]}>{label}</Text>
      {mark ? (
        <View style={styles.factMarked}>
          {mark}
          {values}
        </View>
      ) : (
        values
      )}
    </View>
  );
}

/** The check on an evergreen disc, for a figure that says nothing is owed. */
export function Paid() {
  return <PaidMark size={space(7)} />;
}

/** A message that does not block the screen, such as "the session has ended". */
export function Notice({
  children,
  testID,
  tone = 'waiting',
}: {
  children: ReactNode;
  testID?: string;
  tone?: Tone;
}) {
  const colour = tones[tone];
  return (
    <View
      accessibilityRole="alert"
      testID={testID}
      style={[styles.notice, { backgroundColor: colour.fill }]}
    >
      <Text style={[styles.noticeText, { color: colour.ink }]}>{children}</Text>
    </View>
  );
}

/**
 * The one banner for being offline (M13 plan 4.7): figures or a list last fetched on this phone,
 * or a request saved here to send later. It reads as a Notice does (an alert), with one look on
 * every screen.
 */
export function OfflineBanner({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View accessibilityRole="alert" testID={testID} style={styles.offline}>
      <Text style={styles.offlineText}>{children}</Text>
    </View>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <View style={styles.loading} testID="loading">
      <ActivityIndicator accessibilityLabel={label} color={colours.mutedForeground} />
    </View>
  );
}

/**
 * A grouped inset list (Apple's grouped lists): rows on one rounded surface, with a hairline
 * between them. Rows that render nothing leave no line behind.
 */
export function Group({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children);
  return (
    <View style={styles.group}>
      {rows.map((row, index) => (
        <Fragment key={index}>
          {index > 0 ? <View style={styles.separator} /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

/**
 * A row in a grouped list that opens somewhere: its words, anything beside them (a badge), and a
 * chevron. Its name is `accessibilityLabel` when that says more than the words do.
 */
export function Row({
  label,
  onPress,
  testID,
  accessibilityLabel,
  trailing,
}: {
  label: string;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
  trailing?: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      testID={testID}
      onPress={onPress}
      android_ripple={ripple(pressedFill.row)}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <Text style={styles.rowText}>{label}</Text>
      {trailing}
      <Chevron />
    </Pressable>
  );
}

/** The tiles that open a screen's other places, two to a row. A tile that renders nothing leaves no gap. */
export function Tiles({ children }: { children: ReactNode }) {
  return <View style={styles.tiles}>{children}</View>;
}

/**
 * A tile that opens somewhere (M15 plan 4.2): an icon on a white disc above its words, on one of
 * the four tints, with anything under them (a badge). A button, as a `Row` is, with the same name:
 * `accessibilityLabel` when that says more than the words do. It leans back a little while
 * pressed and shows the pressed fill a row has; with "Reduce motion" on, the fill alone.
 */
export function Tile({
  label,
  icon,
  tint,
  onPress,
  testID,
  accessibilityLabel,
  trailing,
}: {
  label: string;
  icon: IconName;
  tint: Tint;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
  trailing?: ReactNode;
}) {
  const colour = tints[tint];
  const { depth: pressedIn, onPressIn, onPressOut } = usePressDepth();
  return (
    <Animated.View style={[styles.tileSlot, lean(pressedIn)]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        testID={testID}
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        android_ripple={ripple(pressedFill.row)}
        style={({ pressed }) => [
          styles.tile,
          { backgroundColor: colour.fill },
          pressed && styles.rowPressed,
        ]}
      >
        <View style={styles.tileIcon}>
          <Icon name={icon} color={colour.ink} size={20} />
        </View>
        <Text style={[styles.tileText, { color: colour.ink }]}>{label}</Text>
        {trailing}
      </Pressable>
    </Animated.View>
  );
}

/** The "opens another screen" mark at a row's end: drawn, so no screen reader reads it. */
export function Chevron() {
  return <View style={styles.chevron} />;
}

/** One line of a row inside a card: a hairline above it, then its own content. */
export function Divider() {
  return <View style={styles.divider} />;
}

/** The text styles a screen's own words share, for the few that are not a primitive. */
export const textStyles = StyleSheet.create({
  body: { ...text.bodyLarge, fontFamily, color: colours.foreground },
  bodyStrong: {
    ...text.bodyLarge,
    fontFamily,
    fontWeight: fontWeight.semibold,
    color: colours.foreground,
  },
  small: { ...text.body, fontFamily, color: colours.mutedForeground },
  caption: { ...text.caption, fontFamily, color: colours.mutedForeground },
  label: {
    ...text.body,
    fontFamily,
    fontWeight: fontWeight.semibold,
    color: colours.mutedForeground,
  },
  figure: {
    ...text.heading,
    ...figures,
    fontFamily,
    fontWeight: fontWeight.semibold,
    color: colours.foreground,
  },
  problem: { ...text.body, fontFamily, color: colours.destructive },
  /** A unit code where it leads a card: the phone's monospace (M14 decision 6). */
  code: {
    ...text.bodyLarge,
    fontFamily: monoFamily,
    fontWeight: monoEmphasis,
    color: colours.foreground,
  },
  /** Words that open something, in the main action's colour. */
  link: {
    ...text.bodyLarge,
    fontFamily,
    fontWeight: fontWeight.semibold,
    color: colours.primary,
  },
});

/** How each kind of button looks, and what it shows when pressed. */
const buttonStyles = StyleSheet.create({
  primary: { backgroundColor: colours.primary },
  primaryPressed: { backgroundColor: pressedFill.primary },
  quiet: { backgroundColor: colours.secondary },
  quietPressed: { backgroundColor: pressedFill.quiet },
  highlight: { backgroundColor: highlight.fill },
  highlightPressed: { backgroundColor: pressedFill.highlight },
  primaryText: {
    ...text.bodyLarge,
    fontFamily,
    fontWeight: fontWeight.semibold,
    color: colours.primaryForeground,
    textAlign: 'center',
  },
  quietText: {
    ...text.bodyLarge,
    fontFamily,
    fontWeight: fontWeight.semibold,
    color: colours.secondaryForeground,
    textAlign: 'center',
  },
  highlightText: {
    ...text.bodyLarge,
    fontFamily,
    fontWeight: fontWeight.semibold,
    color: highlight.ink,
    textAlign: 'center',
  },
});

const BUTTON_LOOKS = {
  primary: {
    fill: buttonStyles.primary,
    pressed: buttonStyles.primaryPressed,
    text: buttonStyles.primaryText,
    ink: colours.primaryForeground,
    ripple: pressedFill.primary,
  },
  quiet: {
    fill: buttonStyles.quiet,
    pressed: buttonStyles.quietPressed,
    text: buttonStyles.quietText,
    ink: colours.secondaryForeground,
    ripple: pressedFill.quiet,
  },
  highlight: {
    fill: buttonStyles.highlight,
    pressed: buttonStyles.highlightPressed,
    text: buttonStyles.highlightText,
    ink: highlight.ink,
    ripple: pressedFill.highlight,
  },
} as const;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colours.background },
  body: {
    flex: 1,
    paddingHorizontal: space(4),
    paddingTop: space(2),
    paddingBottom: space(4),
    gap: space(4),
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  scroll: { flex: 1 },
  scrollBody: {
    paddingHorizontal: space(4),
    paddingTop: space(2),
    paddingBottom: space(10),
    gap: space(4),
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  title: {
    ...text.display,
    fontFamily,
    fontWeight: fontWeight.semibold,
    letterSpacing: -0.5,
    color: colours.foreground,
    marginTop: space(2),
  },
  heading: {
    ...text.heading,
    fontFamily,
    fontWeight: fontWeight.semibold,
    color: colours.foreground,
  },
  text: { ...text.bodyLarge, fontFamily, color: colours.foreground },
  small: { ...text.body, fontFamily, color: colours.mutedForeground },
  code: { fontFamily: monoFamily },
  onHeroInk: { color: hero.ink },
  onHeroQuiet: { color: hero.quiet },
  onHeroProblem: { color: hero.ink, fontWeight: fontWeight.semibold },
  heroFigure: {
    ...figures,
    fontFamily,
    fontWeight: fontWeight.semibold,
    letterSpacing: -1,
    color: hero.ink,
  },
  heroRule: { height: StyleSheet.hairlineWidth, backgroundColor: hero.line },
  monthStrip: { flexDirection: 'row', gap: space(1) },
  monthMark: { flex: 1, height: space(2), borderRadius: space(1), overflow: 'hidden' },
  month: { backgroundColor: colours.border },
  monthOnHero: { backgroundColor: hero.line },
  monthPaid: { backgroundColor: colours.primary },
  monthPaidOnHero: { backgroundColor: hero.ink },
  monthPart: { width: '50%', height: '100%' },
  // Home's greeting band (M15): it cancels the page's own top and side padding to reach the edges.
  bandCap: { backgroundColor: hero.fill },
  bandAbove: {
    position: 'absolute',
    top: -BAND_ABOVE,
    left: 0,
    right: 0,
    height: BAND_ABOVE + space(2),
    backgroundColor: hero.fill,
  },
  band: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    marginTop: -space(2),
    marginHorizontal: -space(4),
    paddingHorizontal: space(5),
    paddingTop: space(4),
    paddingBottom: space(8),
    borderBottomLeftRadius: radius.sheet,
    borderBottomRightRadius: radius.sheet,
    backgroundColor: hero.fill,
    overflow: 'hidden',
  },
  bandRings: { position: 'absolute', top: -space(4), right: -space(4) },
  bandTitle: { flex: 1, marginTop: 0, color: hero.ink },
  initials: { alignItems: 'center', justifyContent: 'center' },
  initialsText: {
    ...text.body,
    fontFamily,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.5,
  },
  section: { gap: space(3) },
  sectionHead: { paddingHorizontal: space(1) },
  sectionHeadMarked: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  sectionWords: { flex: 1 },
  // The shadow sits on the outer view; the inner one clips its corners (a view that clips its
  // children on Apple also clips its own shadow).
  leadCard: { backgroundColor: colours.card },
  leadCardPlain: { borderRadius: radius.card, borderWidth: 1, borderColor: colours.border },
  leadCardHero: { borderRadius: radius.sheet, ...depth.raised },
  leadClip: { borderRadius: radius.card - 1, overflow: 'hidden' },
  leadClipHero: { borderRadius: radius.sheet },
  lead: { padding: space(4), gap: space(2) },
  leadHero: { padding: HERO_PADDING, gap: space(3), backgroundColor: hero.fill },
  heroBuilding: { position: 'absolute', top: space(3), right: space(3) },
  field: { gap: space(2) },
  label: {
    ...text.body,
    fontFamily,
    fontWeight: fontWeight.semibold,
    color: colours.foreground,
  },
  input: {
    ...text.bodyLarge,
    fontFamily,
    minHeight: space(12),
    borderWidth: 1,
    borderColor: colours.input,
    borderRadius: radius.control,
    paddingHorizontal: space(3),
    paddingVertical: space(3),
    color: colours.foreground,
    backgroundColor: colours.card,
  },
  inputMultiline: { minHeight: space(24), textAlignVertical: 'top' },
  button: {
    borderRadius: radius.control,
    paddingVertical: space(3),
    paddingHorizontal: space(4),
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: space(12),
    overflow: 'hidden',
  },
  // The gold action is taller by its edge, which is drawn along its foot; its words stay centred
  // in what is above the edge.
  buttonRaised: {
    minHeight: space(12) + BUTTON_EDGE,
    paddingBottom: space(3) + BUTTON_EDGE,
  },
  buttonEdge: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: BUTTON_EDGE,
    backgroundColor: highlightEdge,
  },
  quietPressed: { backgroundColor: pressedFill.quiet },
  iconButton: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colours.border,
    backgroundColor: colours.secondary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  iconTile: {
    width: space(10),
    height: space(10),
    borderRadius: radius.control,
    backgroundColor: soft.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  back: {
    alignSelf: 'flex-start',
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  backText: {
    ...text.bodyLarge,
    fontFamily,
    fontWeight: fontWeight.semibold,
    color: colours.foreground,
  },
  backTextPressed: { color: colours.mutedForeground },
  error: { ...text.body, fontFamily, color: colours.destructive },
  card: {
    borderWidth: 1,
    borderColor: colours.border,
    borderRadius: radius.card,
    padding: space(4),
    gap: space(3),
    backgroundColor: colours.card,
  },
  cardHighlight: { borderColor: colours.primary, borderWidth: 2 },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    paddingHorizontal: space(2),
    paddingVertical: space(1),
  },
  badgeText: { ...text.caption, fontFamily, fontWeight: fontWeight.semibold },
  fact: { gap: 0 },
  factLabel: { ...text.body, fontFamily, color: colours.mutedForeground },
  factValue: { ...text.bodyLarge, ...figures, fontFamily, color: colours.foreground },
  factValueLarge: { ...text.title, fontWeight: fontWeight.semibold },
  factLabelBesidePicture: { paddingTop: HERO_PICTURE_ROW },
  factMarked: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  factValueMarked: { flexShrink: 1 },
  notice: { borderRadius: radius.card, padding: space(3) },
  noticeText: { ...text.bodyLarge, fontFamily },
  offline: {
    borderRadius: radius.card,
    padding: space(3),
    borderLeftWidth: space(1),
    borderLeftColor: offline.edge,
    backgroundColor: offline.fill,
  },
  offlineText: { ...text.bodyLarge, fontFamily, color: offline.ink },
  loading: { paddingVertical: space(6), alignItems: 'center' },
  group: {
    borderWidth: 1,
    borderColor: colours.border,
    borderRadius: radius.card,
    backgroundColor: colours.card,
    overflow: 'hidden',
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colours.border,
    marginLeft: space(4),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(2),
    minHeight: space(12),
    paddingHorizontal: space(4),
    paddingVertical: space(3),
  },
  rowPressed: { backgroundColor: pressedFill.row },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space(3) },
  // Two to a row: each takes at least two fifths of the width and shares what is left.
  tileSlot: { flexGrow: 1, flexShrink: 1, flexBasis: '40%' },
  tile: {
    flex: 1,
    minHeight: space(24),
    alignItems: 'flex-start',
    gap: space(2),
    padding: space(4),
    borderRadius: radius.card,
    overflow: 'hidden',
  },
  tileIcon: {
    width: space(9),
    height: space(9),
    borderRadius: space(9) / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colours.card,
  },
  tileText: { ...text.bodyLarge, fontFamily, fontWeight: fontWeight.semibold },
  rowText: { ...text.bodyLarge, fontFamily, color: colours.foreground, flex: 1 },
  chevron: {
    width: space(2),
    height: space(2),
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderColor: colours.mutedForeground,
    transform: [{ rotate: '45deg' }],
    marginRight: space(1),
  },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colours.border },
});
