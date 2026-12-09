import { useId, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { HIDDEN } from './icons';
import { colours, hero, heroGlow, soft } from './theme';

/**
 * The app's few pictures (M15 plan 4.2; ADR-019 point 6): a hero's gradient and its small
 * building, the rings on Home's band, the mint wash and the paid mark of a card with nothing due.
 * Paths drawn with react-native-svg in the theme's own colours, so nothing downloads. Each is
 * decoration, hidden from screen readers: the words beside it say everything it shows.
 */

/**
 * A drawing that fills the box it is in, behind that box's content. The view takes the box's
 * whole size, padding included, and the drawing takes the view's: a drawing sized in percent
 * straight inside a padded box came out narrower by the padding (phone run, M15).
 */
function Fill({ children }: { children: ReactNode }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" {...HIDDEN}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        {children}
      </Svg>
    </View>
  );
}

/** A gradient's name within the page, which the web needs to be its own. */
const useGradientId = () => `g${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

/**
 * A hero's gradient: lighter in the top corner, fading into the hero's own evergreen. It fills
 * the hero and sits over its flat fill, which is still there underneath.
 */
export function HeroGlow() {
  const id = useGradientId();
  return (
    <Fill>
      <Defs>
        <RadialGradient id={id} cx="100%" cy="0%" r="110%" fx="100%" fy="0%">
          <Stop offset="0" stopColor={heroGlow} />
          <Stop offset="0.6" stopColor={hero.fill} />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Fill>
  );
}

/**
 * A small block of flats seen from a corner, in three faces: a lit roof, a wall in half light and
 * one in shade, with two windows lit. Drawn in the hero's own white and mint at part strength.
 */
export function Building({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="14 32 96 96" {...HIDDEN}>
      <Ellipse cx="62" cy="118" rx="44" ry="7" fill={colours.foreground} fillOpacity={0.28} />
      <Path d="M22 58 62 38l40 20-40 20z" fill={hero.ink} fillOpacity={0.36} />
      <Path d="M22 58l40 20v40L22 98z" fill={hero.ink} fillOpacity={0.2} />
      <Path d="M62 78l40-20v40l-40 20z" fill={hero.ink} fillOpacity={0.1} />
      {/* The stair head on the roof. */}
      <Path d="M52 47l10-5 10 5-10 5z" fill={hero.ink} fillOpacity={0.5} />
      <Path d="M52 47l10 5v7l-10-5z" fill={hero.ink} fillOpacity={0.28} />
      <Path d="M62 52l10-5v7l-10 5z" fill={hero.ink} fillOpacity={0.16} />
      {/* Windows and the door on the nearer wall. */}
      <Path d="M29 69l10 5v9l-10-5z" fill={hero.quiet} />
      <Path d="M45 77l10 5v9l-10-5z" fill={hero.fill} />
      <Path d="M29 85l10 5v9l-10-5z" fill={hero.fill} />
      <Path d="M45 95l10 5v12l-10-5z" fill={hero.fill} />
      {/* Windows on the far wall. */}
      <Path d="M69 82l10-5v9l-10 5z" fill={hero.fill} />
      <Path d="M85 74l10-5v9l-10 5z" fill={hero.quiet} />
      <Path d="M69 98l10-5v9l-10 5z" fill={hero.fill} />
      <Path d="M85 90l10-5v9l-10 5z" fill={hero.fill} />
    </Svg>
  );
}

/** Three faint rings, drawn in the corner of Home's band. */
export function Rings({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 160 160" {...HIDDEN}>
      {[44, 76, 108].map((r) => (
        <Circle key={r} cx="124" cy="36" r={r} fill="none" stroke={hero.line} strokeWidth="1.5" />
      ))}
    </Svg>
  );
}

/**
 * A mint wash from the top corner of a card with nothing due, fading to the card's white. The
 * card's text colours are held against mint at full strength, which is more than the wash is.
 */
export function Wash() {
  const id = useGradientId();
  return (
    <Fill>
      <Defs>
        <RadialGradient id={id} cx="100%" cy="0%" r="95%" fx="100%" fy="0%">
          <Stop offset="0" stopColor={soft.fill} stopOpacity={1} />
          <Stop offset="1" stopColor={soft.fill} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Fill>
  );
}

/** A check on an evergreen disc, beside the words that say nothing is due. */
export function PaidMark({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28" {...HIDDEN}>
      <Circle cx="14" cy="14" r="14" fill={colours.primary} />
      <Path
        d="M8.5 14.5l3.6 3.6 7.4-8"
        fill="none"
        stroke={colours.primaryForeground}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
