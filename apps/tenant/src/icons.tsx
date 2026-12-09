import { Platform, type ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/**
 * The app's icons (M14 decision 7): a dozen line drawings on a 24-point grid, as paths in this one
 * file, drawn with react-native-svg. No icon font and no image, so nothing more downloads on 3G.
 * An icon always sits beside the words that say what it means, so it is hidden from screen
 * readers: the control or the line it is in carries the name.
 */
const PATHS = {
  // The tab bar's five places.
  home: ['M4 10.5 12 4l8 6.5', 'M6 9.5V19a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V9.5', 'M10 20v-5h4v5'],
  receipt: ['M6 3.5h12V20l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 20z', 'M9 8h6', 'M9 12h6'],
  wrench: [
    'M11.8 8.2a4.6 4.6 0 0 1 6-5.6l-2.6 2.6.3 2.3 2.3.3 2.6-2.6a4.6 4.6 0 0 1-5.6 6l-8 8a2.12 2.12 0 0 1-3-3z',
  ],
  message: [
    'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4.5 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
    'M8 9h8',
    'M8 12h5',
  ],
  person: ['M12 4a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z', 'M5 20a7 7 0 0 1 14 0'],
  // How a payment was made.
  phone: [
    'M8 2.5h8A1.5 1.5 0 0 1 17.5 4v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5z',
    'M11 18.5h2',
  ],
  card: [
    'M3.5 5.5h17a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1z',
    'M2.5 10h19',
    'M6 15h3',
  ],
  bank: [
    'M3.5 9.5 12 4l8.5 5.5z',
    'M5.5 12.5v5',
    'M9.8 12.5v5',
    'M14.2 12.5v5',
    'M18.5 12.5v5',
    'M3.5 20.5h17',
  ],
  cash: [
    'M3 6.5h18a.5.5 0 0 1 .5.5v10a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V7a.5.5 0 0 1 .5-.5z',
    'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
    'M6 12h.01',
    'M18 12h.01',
  ],
  cheque: [
    'M3 6.5h18a.5.5 0 0 1 .5.5v10a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V7a.5.5 0 0 1 .5-.5z',
    'M6 10.5h7',
    'M6 14h4',
    'M14.5 14.5c1-1.5 1.5-1.5 2 0s1 1.5 2 0',
  ],
  // What a control does.
  download: ['M12 4v11', 'M7.5 10.5 12 15l4.5-4.5', 'M5 20h14'],
  // Something to sign.
  pen: ['M4 20l4.6-1 10.3-10.3a2.1 2.1 0 0 0-3-3L5.6 16z', 'M14 7.6l3 3'],
} as const satisfies Record<string, readonly string[]>;

export type IconName = keyof typeof PATHS;

export const ICON_NAMES = Object.keys(PATHS) as readonly IconName[];

/** The least and usual sizes: 24 points, the grid the paths are drawn on. */
export const ICON_SIZE = 24;

/**
 * Decoration beside its words: not a stop for VoiceOver or TalkBack, nor in the web's tree. Each
 * platform is told in its own terms; the web's `<svg>` takes none of React Native's.
 */
export const HIDDEN =
  Platform.OS === 'web'
    ? { 'aria-hidden': true }
    : ({
        accessible: false,
        accessibilityElementsHidden: true,
        importantForAccessibility: 'no-hide-descendants',
      } as const);

export function Icon({
  name,
  color,
  size = ICON_SIZE,
  strokeWidth = 1.8,
  testID,
}: {
  name: IconName;
  color: ColorValue;
  size?: number;
  strokeWidth?: number;
  testID?: string;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...HIDDEN}
      testID={testID}
    >
      {PATHS[name].map((d) => (
        <Path key={d} d={d} />
      ))}
    </Svg>
  );
}

const METHOD_ICONS: Readonly<Record<string, IconName>> = {
  momo: 'phone',
  mobile_money: 'phone',
  card: 'card',
  cash: 'cash',
  cheque: 'cheque',
  bank_transfer: 'bank',
};

/**
 * The drawing for how a payment was made; a receipt for a method this app does not know. The API
 * names the method in words ("Bank transfer"); an older copy cached on the phone may hold its key
 * (`bank_transfer`). Both find the same drawing.
 */
export function paymentMethodIcon(method: string): IconName {
  const key = method.trim().toLowerCase().replace(/\s+/g, '_');
  return Object.hasOwn(METHOD_ICONS, key) ? METHOD_ICONS[key]! : 'receipt';
}
