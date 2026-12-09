import { motion as tokens, type MotionCurve, type MotionDuration } from '@rent/tokens';
import { createContext, createElement, useContext, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform } from 'react-native';

/**
 * Motion in the tenant app (ADR-019; M15 plan 4.4). This is the one place that starts an
 * animation: a screen asks for a value here and draws with it, and never starts one itself.
 *
 * - Three uses only: arriving (`useEntrance`), answering a touch (`usePressDepth`) and showing
 *   which tab is chosen (`useSlide`, `useFlip`). Nothing loops.
 * - Transforms only, so nothing is laid out again and no figure changes: an amount, a date and a
 *   reference are whole, and fully visible, in the first frame they appear. Nothing fades: the
 *   theme test has held since M13 that no source here sets a transparency, so that a pressed
 *   control never dims its words, and an arriving card keeps to the same rule.
 * - With "Reduce motion" on (the phone's setting; `prefers-reduced-motion` on the web), and until
 *   the phone has answered, every value here is its final value and nothing is started. Nothing
 *   is ever hidden while waiting to be told it may move.
 * - On iOS and Android the native driver runs it, off the JavaScript thread. The web has no such
 *   driver; the same values drive CSS transforms there.
 */

/** Null until the phone answers; then whether its "Reduce motion" setting is on. */
let reduced: boolean | null = null;

/** Whether anything may move: only once the phone has said that "Reduce motion" is off. */
export function motionAllowed(): boolean {
  return reduced === false;
}

/**
 * Asks the phone for its setting. The module asks once when it loads and listens for changes; a
 * phone that cannot answer is treated as asking for no motion.
 */
export async function readMotionSetting(): Promise<void> {
  try {
    reduced = await AccessibilityInfo.isReduceMotionEnabled();
  } catch {
    reduced = true;
  }
}

void readMotionSetting();
AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => {
  reduced = on;
});

const useNativeDriver = Platform.OS !== 'web';

function curve(name: MotionCurve) {
  const [x1, y1, x2, y2] = tokens.curve[name];
  return Easing.bezier(x1, y1, x2, y2);
}

function timing(
  value: Animated.Value,
  toValue: number,
  duration: MotionDuration,
  easing: MotionCurve = 'settle',
  delay = 0,
): Animated.CompositeAnimation {
  return Animated.timing(value, {
    toValue,
    duration: tokens.duration[duration],
    easing: curve(easing),
    delay,
    useNativeDriver,
  });
}

/** The things that have arrived since the app opened: `<screen>/<thing>`. */
const played = new Set<string>();

/** The screen whose things may arrive: its name, or null where nothing arrives. */
const Showing = createContext<string | null>(null);

/**
 * A screen whose cards arrive (Home). Each thing on it plays its entrance once, the first time it
 * is shown after the app opens: a second visit to the tab, or signing in again, draws it in
 * place. Outside one of these nothing arrives at all.
 */
export function Entrance({ name, children }: { name: string; children: ReactNode }) {
  return createElement(Showing.Provider, { value: name }, children);
}

/**
 * How far a thing has arrived, from 0 to 1. It is 1 from the start when nothing may move, outside
 * an `Entrance`, with no `id`, or once the thing has arrived before. `order` is its place among
 * those arriving together; each follows the one before by the tokens' stagger, and none past the
 * fourth waits longer, so the whole entrance stays inside the tokens' limit.
 */
export function useEntrance(id: string | null, order = 0): Animated.Value {
  const name = useContext(Showing);
  const key = name !== null && id !== null ? `${name}/${id}` : null;
  const play = useRef(key !== null && motionAllowed() && !played.has(key)).current;
  const progress = useRef(new Animated.Value(play ? 0 : 1)).current;
  useEffect(() => {
    if (!play || key === null) return;
    played.add(key);
    const delay = Math.min(order, MAX_STAGGERED) * tokens.stagger;
    const animation = timing(progress, 1, 'slow', 'settle', delay);
    animation.start();
    return () => animation.stop();
  }, [play, key, order, progress]);
  return progress;
}

const MAX_STAGGERED = 3;

/** A card tilting up into place: 16 degrees back to flat, and a short rise. */
export function tiltIn(progress: Animated.Value) {
  return {
    transform: [
      { perspective: 900 },
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [36, 0] }) },
      { rotateX: progress.interpolate({ inputRange: [0, 1], outputRange: ['16deg', '0deg'] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
    ],
  };
}

/** A picture rising out of the ground into place: it grows from its foot. */
export function riseIn(progress: Animated.Value) {
  return {
    transformOrigin: 'bottom' as const,
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
    ],
  };
}

/**
 * One bar of a strip growing from its left edge, the bars in order: bar `index` of `count` grows
 * during its own share of the entrance.
 */
export function growIn(progress: Animated.Value, index: number, count: number) {
  const from = index / Math.max(count, 1);
  const to = (index + 1) / Math.max(count, 1);
  return {
    transformOrigin: 'left' as const,
    transform: [
      {
        scaleX: progress.interpolate({
          inputRange: [0, from, to, 1],
          outputRange: [0, 0, 1, 1],
        }),
      },
    ],
  };
}

/**
 * How far a control is pressed in, from 0 to 1, and the two handlers that move it. With no motion
 * allowed the value stays at 0 and the control shows its pressed colour alone, as before.
 */
export function usePressDepth(): {
  depth: Animated.Value;
  onPressIn: () => void;
  onPressOut: () => void;
} {
  const depth = useRef(new Animated.Value(0)).current;
  const handlers = useRef({
    onPressIn: () => {
      if (motionAllowed()) timing(depth, 1, 'fast').start();
    },
    onPressOut: () => {
      if (motionAllowed()) timing(depth, 0, 'base', 'overshoot').start();
      else depth.setValue(0);
    },
  }).current;
  return { depth, ...handlers };
}

/** A control's words sinking by `by` points while it is pressed. */
export function sink(depth: Animated.Value, by: number) {
  return {
    transform: [{ translateY: depth.interpolate({ inputRange: [0, 1], outputRange: [0, by] }) }],
  };
}

/** The edge under a pressed control closing up from the top, as the control comes down onto it. */
export function closeUp(depth: Animated.Value) {
  return {
    transformOrigin: 'bottom' as const,
    transform: [{ scaleY: depth.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }],
  };
}

/** A tile leaning back a few degrees while pressed. */
export function lean(depth: Animated.Value) {
  return {
    transform: [
      { perspective: 600 },
      { rotateX: depth.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '7deg'] }) },
      { scale: depth.interpolate({ inputRange: [0, 1], outputRange: [1, 0.97] }) },
    ],
  };
}

/**
 * A value that follows `target`: it starts there, and when the target changes it slides to the
 * new one past it a little and back (the tab bar's pill). With no motion allowed it is simply at
 * the target. `jump` moves it at once without sliding, for when the bar itself is measured anew.
 */
export function useSlide(target: number, jump: unknown): Animated.Value {
  const value = useRef(new Animated.Value(target)).current;
  const last = useRef({ target, jump });
  useEffect(() => {
    const before = last.current;
    last.current = { target, jump };
    if (before.target === target && before.jump === jump) return;
    if (before.jump !== jump || !motionAllowed()) {
      value.stopAnimation();
      value.setValue(target);
      return;
    }
    const animation = timing(value, target, 'base', 'overshoot');
    animation.start();
    return () => animation.stop();
  }, [target, jump, value]);
  return value;
}

/** Standing `by` points above its place as `value` goes from 0 to 1 (the chosen tab's icon). */
export function raise(value: Animated.Value, by: number) {
  return {
    transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [0, -by] }) }],
  };
}

/**
 * Half a turn in depth, once, when `on` becomes true (the icon of a tab just chosen): 0 to 1. It
 * is 1 at rest, on the first drawing, and whenever nothing may move.
 */
export function useFlip(on: boolean): Animated.Value {
  const value = useRef(new Animated.Value(1)).current;
  const was = useRef(on);
  useEffect(() => {
    const before = was.current;
    was.current = on;
    if (!on || before || !motionAllowed()) return;
    value.setValue(0);
    const animation = timing(value, 1, 'base');
    animation.start();
    return () => {
      animation.stop();
      value.setValue(1);
    };
  }, [on, value]);
  return value;
}

/** An icon turning to face the front as its tab is chosen. */
export function flipIn(value: Animated.Value) {
  return {
    transform: [
      { perspective: 400 },
      { rotateY: value.interpolate({ inputRange: [0, 1], outputRange: ['-180deg', '0deg'] }) },
      { scale: value.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.7, 0.85, 1] }) },
    ],
  };
}
