import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { colours, MIN_TOUCH_TARGET } from '../src/theme';
import { BackLink, Button, Fact, Group, Notice, OfflineBanner, Row, Screen } from '../src/ui';

// M13 plan 4.7: the primitives on the tokens. What they look like is the tokens' business
// (theme.test.ts); these check what a finger and a screen reader get from them.

const flat = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID).props.style) as Record<string, unknown>;

describe('NFR-A 44-point targets: every pressable primitive is at least 44 points tall', () => {
  it('a button, quiet or not, a Back link and a list row', async () => {
    await render(
      <>
        <Button label="Pay rent" testID="primary" onPress={() => undefined} />
        <Button label="Try again" variant="quiet" testID="quiet" onPress={() => undefined} />
        <BackLink label="Home" onPress={() => undefined} />
        <Row label="Payments and receipts" testID="row" onPress={() => undefined} />
      </>,
    );
    for (const id of ['primary', 'quiet', 'back', 'row'])
      expect(Number(flat(id).minHeight)).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
  });

  it('the main action is ink, not a brand colour (M13 decision 3)', async () => {
    await render(<Button label="Pay rent" testID="primary" onPress={() => undefined} />);
    expect(flat('primary').backgroundColor).toBe(colours.primary);
  });
});

describe('M13 grouped inset lists', () => {
  it('a row keeps the name it is given and its own words, with a badge beside them', async () => {
    await render(
      <Row
        label="Messages"
        accessibilityLabel="Messages, new messages"
        testID="open-messages"
        onPress={() => undefined}
        trailing={<Text>New</Text>}
      />,
    );
    const row = screen.getByTestId('open-messages');
    expect(row).toHaveAccessibleName('Messages, new messages');
    expect(screen.getByRole('button')).toBe(row);
    expect(row).toHaveTextContent('MessagesNew');
  });

  it('puts one hairline between rows, none for a row that renders nothing', async () => {
    const { toJSON } = await render(
      <Group>
        <Text>One</Text>
        {null}
        <Text>Two</Text>
      </Group>,
    );
    const group = toJSON() as { children: unknown[] };
    expect(group.children).toHaveLength(3);
  });
});

describe('M13 one offline banner', () => {
  it('reads as an alert, as the notices it replaces did, with its words unchanged', async () => {
    await render(
      <>
        <OfflineBanner testID="offline">You are offline.</OfflineBanner>
        <Notice testID="notice">Your session has ended.</Notice>
      </>,
    );
    expect(screen.getByTestId('offline').props.accessibilityRole).toBe('alert');
    expect(screen.getByTestId('notice').props.accessibilityRole).toBe('alert');
    expect(screen.getByTestId('offline')).toHaveTextContent('You are offline.');
  });
});

describe('M13 Home leads with what is due', () => {
  it('a fact keeps its label before its value, shown large when it is the one that matters', async () => {
    await render(<Fact label="Due now" value="GH₵2,200.00" testID="due-now" emphasis />);
    expect(screen.getByTestId('due-now')).toHaveTextContent('Due nowGH₵2,200.00');
    const value = StyleSheet.flatten(screen.getByText('GH₵2,200.00').props.style) as {
      fontSize: number;
    };
    const label = StyleSheet.flatten(screen.getByText('Due now').props.style) as {
      fontSize: number;
    };
    expect(value.fontSize).toBeGreaterThan(label.fontSize);
  });

  it('a screen still has exactly one title, its header', async () => {
    await render(
      <Screen title="Hello, Abena Mensah" scroll>
        <Text>Body</Text>
      </Screen>,
    );
    expect(screen.getAllByRole('header')).toHaveLength(1);
  });
});
