import React from 'react';
import renderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { TesterProgress } from './TesterProgress';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

describe('TesterProgress', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders null initially while loading', async () => {
    let resolvePromise: (value: any) => void = () => {};
    const promise = new Promise((resolve) => {
      resolvePromise = resolve;
    });
    (AsyncStorage.getItem as jest.Mock).mockReturnValue(promise);

    let root: renderer.ReactTestRenderer | undefined;

    // Create the component - it will immediately start the useEffect
    await act(async () => {
      root = renderer.create(<TesterProgress />);
    });

    // Since the promise is not resolved yet, it should be in loading state
    // But due to how act works with initial render + effect, the effect runs synchronously in test
    // So we need to check the tree immediately after render but before resolving the promise
    expect(root?.toJSON()).toBeNull();

    // Now resolve the promise to complete the effect
    await act(async () => {
      resolvePromise(null);
      // Give the next tick a chance to run so state updates
      await new Promise(resolve => setTimeout(resolve, 0));
    });
  });

  it('renders correctly when AsyncStorage throws an error (0 days active)', async () => {
    // Mock AsyncStorage to throw an error
    (AsyncStorage.getItem as jest.Mock).mockRejectedValue(new Error('AsyncStorage error'));

    let root;
    await act(async () => {
      root = renderer.create(<TesterProgress />);
    });

    // We expect 0 days active because the mock data was removed
    const daysTextInstances = root.root.findAll(
      (node) =>
        node.type === 'Text' &&
        node.props.children &&
        (
          node.props.children === '0/14 nap aktív' ||
          (Array.isArray(node.props.children) && node.props.children.join('') === '0/14 nap aktív')
        )
    );

    expect(daysTextInstances.length).toBeGreaterThan(0);
  });

  it('handles empty storage correctly and adds today', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);

    let root;
    await act(async () => {
      root = renderer.create(<TesterProgress />);
    });

    // We expect 1 day active
    const daysTextInstances = root.root.findAll(
      (node) =>
        node.type === 'Text' &&
        node.props.children &&
        (
          node.props.children === '1/14 nap aktív' ||
          (Array.isArray(node.props.children) && node.props.children.join('') === '1/14 nap aktív')
        )
    );

    expect(daysTextInstances.length).toBeGreaterThan(0);
    expect(AsyncStorage.setItem).toHaveBeenCalled();
  });

  it('handles existing storage and does not add today if already present', async () => {
    const today = new Date().toISOString().split('T')[0];
    const existingDays = ['2026-06-13', '2026-06-14', today];
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify(existingDays));

    let root;
    await act(async () => {
      root = renderer.create(<TesterProgress />);
    });

    // We expect 3 days active
    const daysTextInstances = root.root.findAll(
      (node) =>
        node.type === 'Text' &&
        node.props.children &&
        (
          node.props.children === '3/14 nap aktív' ||
          (Array.isArray(node.props.children) && node.props.children.join('') === '3/14 nap aktív')
        )
    );

    expect(daysTextInstances.length).toBeGreaterThan(0);
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  });

  it('shows completion message when required days are met', async () => {
    const today = new Date().toISOString().split('T')[0];
    const existingDays = Array.from({ length: 14 }, (_, i) => `2026-06-${i+1}`);
    if (!existingDays.includes(today)) {
        existingDays.push(today);
    }

    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify(existingDays));

    let root;
    await act(async () => {
      root = renderer.create(<TesterProgress />);
    });

    const completionInstances = root.root.findAll(
      (node) =>
        node.type === 'Text' &&
        node.props.children === 'Köszönjük! Teljesítetted a 14 napos kötelező tesztelési fázist. 🎉'
    );

    expect(completionInstances.length).toBeGreaterThan(0);
  });
});

// Round 2 (Lumen P2-5): the progress bar had no accessible name.
it('the tester progress bar is named with the day count', async () => {
  const { ProgressBar } = require('react-native-paper');
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify(['2026-10-29', '2026-10-30']));
  let root!: renderer.ReactTestRenderer;
  await act(async () => { root = renderer.create(<TesterProgress />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const bar = root.root.findByType(ProgressBar);
  expect(bar.props.accessibilityLabel).toMatch(/^Tesztelési napok: \d+ a 14-ből$/);
});

// vc23 (Lumen L1): on web Paper's ProgressBar is height: 100%, which stretched it over the card and pushed the
// description out. The bar sits in a box with a fixed height, so the 100% resolves to the bar's own 6 px.
it('the progress bar sits in a fixed-height box', async () => {
  const { ProgressBar } = require('react-native-paper');
  const { StyleSheet } = require('react-native');
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify(['2026-11-20']));
  let root!: renderer.ReactTestRenderer;
  await act(async () => { root = renderer.create(<TesterProgress />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const [box] = root.root.findAll((n) => n.props.testID === 'tester-progress-bar-box');
  expect(box).toBeDefined();
  expect(StyleSheet.flatten(box.props.style).height).toBe(6);
  expect(box.findAllByType(ProgressBar)).toHaveLength(1);
});

// Feature 5 (Péter 20014, 12-05): the card folds to its header line, and the choice is kept.
describe('TesterProgress folding', () => {
  beforeEach(() => jest.clearAllMocks());
  const bar = (root: renderer.ReactTestRenderer) => root.root.findAll((n) => n.props.testID === 'tester-progress-bar-box');
  const toggle = (root: renderer.ReactTestRenderer) =>
    root.root.findAll((n) => n.props.testID === 'tester-progress-toggle' && typeof n.props.onPress === 'function')[0];

  it('open by default; a tap folds it to the header line and stores the choice; a second tap opens it', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    let root!: renderer.ReactTestRenderer;
    await act(async () => {
      root = renderer.create(<TesterProgress />);
    });
    expect(bar(root).length).toBeGreaterThan(0);
    expect(toggle(root).props.accessibilityState).toEqual({ expanded: true });
    await act(async () => toggle(root).props.onPress());
    expect(bar(root)).toHaveLength(0);
    expect(AsyncStorage.setItem).toHaveBeenLastCalledWith('@beta_banner_collapsed', '1');
    expect(JSON.stringify(root.toJSON())).toContain('nap aktív');
    await act(async () => toggle(root).props.onPress());
    expect(bar(root).length).toBeGreaterThan(0);
    expect(AsyncStorage.setItem).toHaveBeenLastCalledWith('@beta_banner_collapsed', '0');
  });

  it('a stored fold is kept on the next visit', async () => {
    (AsyncStorage.getItem as jest.Mock).mockImplementation((key: string) => Promise.resolve(key === '@beta_banner_collapsed' ? '1' : null));
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    let root!: renderer.ReactTestRenderer;
    await act(async () => {
      root = renderer.create(<TesterProgress />);
    });
    expect(bar(root)).toHaveLength(0);
    expect(toggle(root).props.accessibilityState).toEqual({ expanded: false });
  });
});
