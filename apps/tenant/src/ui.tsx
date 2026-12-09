import { Children, createContext, Fragment, useContext, type ReactNode } from 'react';
import {
  ActivityIndicator,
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
import { SafeAreaView } from 'react-native-safe-area-context';
import { figureStep } from './fit';
import type { Tone } from './format';
import { Icon, type IconName } from './icons';
import {
  colours,
  depth,
  figures,
  fontFamily,
  fontWeight,
  hero,
  highlight,
  MIN_TOUCH_TARGET,
  monoEmphasis,
  monoFamily,
  offline,
  pressed as pressedFill,
  radius,
  soft,
  space,
  text,
  tones,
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
 * True inside a hero (`LeadCard` provides it): the text primitives then take the hero's own
 * colours, white for what matters and mint for labels, so nothing dark lands on evergreen.
 */
const OnHero = createContext(false);

/** The screen's side padding and a hero's own, which a hero's figure has to fit between. */
const SCREEN_PADDING = space(4);
const HERO_PADDING = space(5);
const SCREEN_MAX_WIDTH = 480;

const EVERY_EDGE = ['top', 'right', 'bottom', 'left'] as const;
const ABOVE_THE_TAB_BAR = ['top', 'right', 'left'] as const;

/** A screen with its title. `scroll` for screens whose content can outgrow a 5-inch phone. */
export function Screen({
  title,
  children,
  scroll,
  top,
}: {
  title: string;
  children: ReactNode;
  scroll?: boolean;
  /** Shown above the title, such as a Back link. */
  top?: ReactNode;
}) {
  const edges = useContext(InTabBar) ? ABOVE_THE_TAB_BAR : EVERY_EDGE;
  const heading = (
    <Text accessibilityRole="header" style={styles.title}>
      {title}
    </Text>
  );
  if (!scroll) {
    return (
      <SafeAreaView style={styles.page} edges={edges}>
        <View style={styles.body}>
          {top}
          {heading}
          {children}
        </View>
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView style={styles.page} edges={edges}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollBody}>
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
  return (
    <Pressable
      accessibilityRole="button"
      // Its name stays while it works and shows a spinner instead of its words (NFR-A11Y).
      accessibilityLabel={label}
      accessibilityState={{ busy: Boolean(busy), disabled: Boolean(busy) }}
      disabled={busy}
      onPress={onPress}
      testID={testID}
      android_ripple={ripple(look.ripple)}
      style={({ pressed }) => [styles.button, look.fill, pressed && look.pressed]}
    >
      {busy ? <ActivityIndicator color={look.ink} /> : <Text style={look.text}>{label}</Text>}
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

/** An icon on a mint tile, beside the words that say what it stands for. */
export function IconTile({ icon, testID }: { icon: IconName; testID?: string }) {
  return (
    <View style={styles.iconTile} testID={testID}>
      <Icon name={icon} color={soft.ink} size={20} />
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
}: {
  /** Names the group for screen readers. */
  label: string;
  /** The quiet words above the title, such as "Rented from". */
  eyebrow: string;
  title: string;
  children: ReactNode;
  testID?: string;
}) {
  return (
    <View testID={testID} role="group" aria-label={label} style={styles.section}>
      <View style={styles.sectionHead}>
        <Small>{eyebrow}</Small>
        <Heading>{title}</Heading>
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
}: {
  lead?: ReactNode;
  hero?: boolean;
  children?: ReactNode;
  testID?: string;
}) {
  return (
    <View
      testID={testID}
      style={[styles.leadCard, asHero ? styles.leadCardHero : styles.leadCardPlain]}
    >
      <View style={[styles.leadClip, asHero && styles.leadClipHero]}>
        {lead ? (
          <OnHero.Provider value={asHero}>
            <View style={[styles.lead, asHero && styles.leadHero]}>{lead}</View>
          </OnHero.Provider>
        ) : null}
        {lead && children && !asHero ? <Divider /> : null}
        {children}
      </View>
    </View>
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
 */
export function MonthStrip({
  marks,
  testID,
}: {
  marks: readonly ('paid' | 'part' | 'open')[];
  testID?: string;
}) {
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
        <View key={index} style={[styles.monthMark, track, mark === 'paid' && fill]}>
          {mark === 'part' ? <View style={[styles.monthPart, fill]} /> : null}
        </View>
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
}: {
  label: string;
  /** One line, or one line each. */
  value: string | readonly string[];
  testID?: string;
  /** The figure a screen leads with, such as what is due now: shown large. */
  emphasis?: boolean;
}) {
  const lines = typeof value === 'string' ? [value] : value;
  const onHero = useContext(OnHero);
  const { width } = useWindowDimensions();
  if (onHero && emphasis) {
    // The hero's figure: as large as stays on one line (48, 36 or 24). A phone also shrinks it to
    // fit when the person's text size is turned up; the web has no such setting and lets it wrap.
    const available = Math.min(width, SCREEN_MAX_WIDTH) - 2 * SCREEN_PADDING - 2 * HERO_PADDING;
    return (
      <View style={styles.fact} testID={testID}>
        <Text style={[styles.factLabel, styles.onHeroQuiet]}>{label}</Text>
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
  return (
    <View style={styles.fact} testID={testID}>
      <Text style={[styles.factLabel, onHero && styles.onHeroQuiet]}>{label}</Text>
      {lines.map((line, index) => (
        <Text
          key={index}
          style={[styles.factValue, emphasis && styles.factValueLarge, onHero && styles.onHeroInk]}
        >
          {line}
        </Text>
      ))}
    </View>
  );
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
  section: { gap: space(3) },
  sectionHead: { paddingHorizontal: space(1) },
  // The shadow sits on the outer view; the inner one clips its corners (a view that clips its
  // children on Apple also clips its own shadow).
  leadCard: { backgroundColor: colours.card },
  leadCardPlain: { borderRadius: radius.card, borderWidth: 1, borderColor: colours.border },
  leadCardHero: { borderRadius: radius.sheet, ...depth.raised },
  leadClip: { borderRadius: radius.card - 1, overflow: 'hidden' },
  leadClipHero: { borderRadius: radius.sheet },
  lead: { padding: space(4), gap: space(2) },
  leadHero: { padding: HERO_PADDING, gap: space(3), backgroundColor: hero.fill },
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
