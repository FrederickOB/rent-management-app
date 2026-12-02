import { Children, createContext, Fragment, useContext, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Tone } from './format';
import {
  colours,
  figures,
  fontFamily,
  fontWeight,
  MIN_TOUCH_TARGET,
  offline,
  pressed as pressedFill,
  radius,
  space,
  text,
  tones,
} from './theme';

/**
 * The tenant app's primitives (M13 plan 4.7), on the shared tokens through `src/theme.ts`: ink for
 * the main action, the phone's own font, 44-point targets, grouped inset lists. Every screen builds
 * from these, so their names and props stay as they were; what a screen reader hears (roles,
 * names, test ids and words) does not change with the look.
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
  return (
    <Text style={styles.small} testID={testID}>
      {children}
    </Text>
  );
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
  variant?: 'primary' | 'quiet';
}) {
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      // Its name stays while it works and shows a spinner instead of its words (NFR-A11Y).
      accessibilityLabel={label}
      accessibilityState={{ busy: Boolean(busy), disabled: Boolean(busy) }}
      disabled={busy}
      onPress={onPress}
      testID={testID}
      android_ripple={ripple(primary ? pressedFill.primary : pressedFill.quiet)}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.primary : styles.quiet,
        pressed && (primary ? styles.primaryPressed : styles.quietPressed),
      ]}
    >
      {busy ? (
        <ActivityIndicator
          color={primary ? colours.primaryForeground : colours.secondaryForeground}
        />
      ) : (
        <Text style={primary ? styles.primaryText : styles.quietText}>{label}</Text>
      )}
    </Pressable>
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
  return (
    <Text accessibilityRole="alert" testID={testID} style={styles.error}>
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
  return (
    <View style={styles.fact} testID={testID}>
      <Text style={styles.factLabel}>{label}</Text>
      {lines.map((line, index) => (
        <Text key={index} style={[styles.factValue, emphasis && styles.factValueLarge]}>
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
});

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
  primary: { backgroundColor: colours.primary },
  primaryPressed: { backgroundColor: pressedFill.primary },
  quiet: { backgroundColor: colours.secondary },
  quietPressed: { backgroundColor: pressedFill.quiet },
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
