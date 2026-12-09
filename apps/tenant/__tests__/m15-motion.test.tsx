import { motion as tokens } from '@rent/tokens';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type * as ReactNative from 'react-native';
import { AccessibilityInfo, Animated, Pressable, Text } from 'react-native';
import {
  closeUp,
  Entrance,
  flipIn,
  growIn,
  lean,
  raise,
  motionAllowed,
  readMotionSetting,
  riseIn,
  sink,
  tiltIn,
  useEntrance,
  useFlip,
  usePressDepth,
  useSlide,
} from '../src/motion';
import type * as Motion from '../src/motion';

// ADR-019 and M15 plan 4.4: what may move, and that "Reduce motion" turns all of it off. Jest
// finishes an animation the moment it starts, so these tests read each value as it is first drawn
// (before anything starts) and count what was started.

const fs = jest.requireActual('fs') as {
  readFileSync(path: string, encoding: 'utf8'): string;
  readdirSync(
    path: string,
    options: { withFileTypes: true },
  ): {
    name: string;
    isDirectory(): boolean;
  }[];
};
const root = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();

/** Every TypeScript source under a folder of the app, relative to the app. */
function sources(dir: string): string[] {
  return fs
    .readdirSync(`${root}/${dir}`, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? sources(`${dir}/${entry.name}`)
        : /\.tsx?$/.test(entry.name)
          ? [`${dir}/${entry.name}`]
          : [],
    );
}

const valueOf = (value: Animated.Value) =>
  (value as unknown as { __getValue(): number }).__getValue();

/** What each hook handed back on its first drawing. */
const first: { entrance: number[]; slide: number[]; flip: number[] } = {
  entrance: [],
  slide: [],
  flip: [],
};

function Card({ id, order }: { id: string; order: number }) {
  const progress = useEntrance(id, order);
  first.entrance.push(valueOf(progress));
  return <Text>card {order}</Text>;
}

function Probe({
  name,
  tab = 0,
  chosen = false,
}: {
  name: string;
  tab?: number;
  chosen?: boolean;
}) {
  const { depth, onPressIn, onPressOut } = usePressDepth();
  const slide = useSlide(tab * 70, 'bar');
  const flip = useFlip(chosen);
  first.slide.push(valueOf(slide));
  first.flip.push(valueOf(flip));
  return (
    <Entrance name={name}>
      <Card id="first" order={0} />
      <Card id="second" order={2} />
      <Pressable testID="press" onPressIn={onPressIn} onPressOut={onPressOut}>
        <Text testID="depth">{String(valueOf(depth))}</Text>
      </Pressable>
    </Entrance>
  );
}

async function phoneSays(reduceMotion: boolean) {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduceMotion);
  await readMotionSetting();
}

let timing: jest.SpyInstance;
let spring: jest.SpyInstance;

beforeEach(() => {
  first.entrance = [];
  first.slide = [];
  first.flip = [];
  timing = jest.spyOn(Animated, 'timing');
  spring = jest.spyOn(Animated, 'spring');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('M15 ADR-019 motion: "Reduce motion" turns all of it off', () => {
  it('with it on, every value starts at its final value and nothing is started', async () => {
    await phoneSays(true);
    expect(motionAllowed()).toBe(false);

    const view = await render(<Probe name="reduced" />);
    expect(first.entrance).toEqual([1, 1]);
    expect(first.slide).toEqual([0]);
    expect(first.flip).toEqual([1]);

    await fireEvent(screen.getByTestId('press'), 'pressIn');
    await fireEvent(screen.getByTestId('press'), 'pressOut');
    await view.rerender(<Probe name="reduced" tab={3} chosen />);

    expect(timing).not.toHaveBeenCalled();
    expect(spring).not.toHaveBeenCalled();
    // The pill is simply on the chosen tab, and the icon simply faces the front.
    expect(first.slide.at(-1)).toBe(0);
    await view.rerender(<Probe name="reduced" tab={3} chosen />);
    expect(first.slide.at(-1)).toBe(210);
    expect(first.flip.every((value) => value === 1)).toBe(true);
  });

  it('a phone that cannot say is treated as asking for no motion', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockRejectedValue(new Error('no'));
    await readMotionSetting();
    expect(motionAllowed()).toBe(false);
  });

  it('until the phone has answered, nothing may move, so nothing waits hidden', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fresh = require('react-native') as typeof ReactNative;
      fresh.AccessibilityInfo.isReduceMotionEnabled = jest.fn(() => new Promise<boolean>(() => {}));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const motion = require('../src/motion') as typeof Motion;
      expect(motion.motionAllowed()).toBe(false);
    });
  });

  it('the setting is listened to, so turning it on later stops what follows', async () => {
    const listen = jest.spyOn(AccessibilityInfo, 'addEventListener');
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fresh = require('react-native') as typeof ReactNative;
      fresh.AccessibilityInfo.addEventListener = listen as never;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('../src/motion');
    });
    expect(listen).toHaveBeenCalledWith('reduceMotionChanged', expect.any(Function));
  });
});

describe('M15 ADR-019 motion: with motion allowed', () => {
  beforeEach(async () => {
    await phoneSays(false);
  });

  it('the entrance runs once: on a card’s first showing, and not on its second', async () => {
    expect(motionAllowed()).toBe(true);
    const view = await render(<Probe name="home-once" />);
    expect(first.entrance.slice(0, 2)).toEqual([0, 0]);
    expect(timing).toHaveBeenCalledTimes(2);
    for (const [, config] of timing.mock.calls as [unknown, Animated.TimingAnimationConfig][]) {
      expect(config.toValue).toBe(1);
      expect(config.duration).toBe(tokens.duration.slow);
    }
    await view.unmount();

    timing.mockClear();
    first.entrance = [];
    await render(<Probe name="home-once" />);
    expect(first.entrance).toEqual([1, 1]);
    expect(timing).not.toHaveBeenCalled();
  });

  it('cards follow one another by the stagger, and the whole entrance ends inside the limit', async () => {
    function Many() {
      return (
        <Entrance name="home-many">
          {[0, 1, 2, 3, 9].map((order) => (
            <Card key={order} id={`card-${order}`} order={order} />
          ))}
        </Entrance>
      );
    }
    await render(<Many />);
    const configs = (timing.mock.calls as [unknown, Animated.TimingAnimationConfig][]).map(
      ([, config]) => config,
    );
    expect(configs.map((config) => config.delay)).toEqual([0, 80, 160, 240, 240]);
    for (const config of configs)
      expect((config.delay ?? 0) + (config.duration ?? 0)).toBeLessThanOrEqual(tokens.limit);
  });

  it('a press moves a control in and lets it back out', async () => {
    await render(<Probe name="press" />);
    timing.mockClear();
    await fireEvent(screen.getByTestId('press'), 'pressIn');
    await fireEvent(screen.getByTestId('press'), 'pressOut');
    const configs = (timing.mock.calls as [unknown, Animated.TimingAnimationConfig][]).map(
      ([, config]) => config,
    );
    expect(configs.map((config) => config.toValue)).toEqual([1, 0]);
    expect(configs[0]!.duration).toBe(tokens.duration.fast);
  });

  it('the pill slides to a newly chosen tab in under 400 ms, and jumps when the bar is measured anew', async () => {
    function Bar({ tab, width }: { tab: number; width: number }) {
      const slide = useSlide(tab * width, width);
      first.slide.push(valueOf(slide));
      return <Text>bar</Text>;
    }
    const view = await render(<Bar tab={1} width={70} />);
    // It starts on the chosen tab: nothing slides in when the bar first appears.
    expect(first.slide).toEqual([70]);
    expect(timing).not.toHaveBeenCalled();

    await view.rerender(<Bar tab={4} width={70} />);
    expect(timing).toHaveBeenCalledTimes(1);
    const [, config] = timing.mock.calls[0] as [unknown, Animated.TimingAnimationConfig];
    expect(config.toValue).toBe(280);
    expect(config.duration).toBeLessThan(400);

    timing.mockClear();
    await view.rerender(<Bar tab={4} width={80} />);
    expect(timing).not.toHaveBeenCalled();
    await view.rerender(<Bar tab={4} width={80} />);
    expect(first.slide.at(-1)).toBe(320);
  });

  it('a tab’s icon flips when the tab is chosen, and not when it is first drawn chosen', async () => {
    function Tab({ chosen }: { chosen: boolean }) {
      first.flip.push(valueOf(useFlip(chosen)));
      return <Text>tab</Text>;
    }
    const view = await render(<Tab chosen />);
    expect(timing).not.toHaveBeenCalled();
    await view.rerender(<Tab chosen={false} />);
    expect(timing).not.toHaveBeenCalled();
    await view.rerender(<Tab chosen />);
    expect(timing).toHaveBeenCalledTimes(1);
    expect(first.flip.slice(0, 3)).toEqual([1, 1, 1]);
  });
});

describe('M15 ADR-019 motion: what moves, and where it is started', () => {
  const value = new Animated.Value(0);

  it('only transforms move: never a size, a place in the layout, or how solid a thing is', () => {
    const styles = [
      tiltIn(value),
      riseIn(value),
      growIn(value, 0, 12),
      sink(value, 4),
      closeUp(value),
      lean(value),
      raise(value, 12),
      flipIn(value),
    ];
    for (const style of styles)
      for (const key of Object.keys(style)) expect(['transform', 'transformOrigin']).toContain(key);
  });

  it('nothing arrives outside a screen that says its cards do, or without a name of its own', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    await readMotionSetting();
    first.entrance = [];
    function Nameless() {
      first.entrance.push(valueOf(useEntrance(null)));
      return <Text>nameless</Text>;
    }
    await render(
      <>
        <Card id="outside" order={0} />
        <Entrance name="home-nameless">
          <Nameless />
        </Entrance>
      </>,
    );
    expect(first.entrance).toEqual([1, 1]);
    expect(timing).not.toHaveBeenCalled();
  });

  it('no screen starts an animation itself, and nothing loops', () => {
    const starts = /Animated\.(timing|spring|decay|loop|sequence|parallel|stagger)\b/;
    const starters = [...sources('src'), ...sources('app')].filter((file) =>
      starts.test(fs.readFileSync(`${root}/${file}`, 'utf8')),
    );
    expect(starters).toEqual(['src/motion.ts']);
    expect(fs.readFileSync(`${root}/src/motion.ts`, 'utf8')).not.toMatch(/Animated\.loop\b/);
  });
});
