// Ellenőr, #422 (D3): the screen wrapped by withSideMenu keeps its state when a browser window crosses WIDE_MIN_WIDTH.
import React, { useState, useEffect } from 'react';
import { Platform, Text, useWindowDimensions } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { withSideMenu } from '../src/components/withTabBar';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: 'MaterialCommunityIcons' }));
jest.mock('../src/context/BillingContext', () => ({ useBilling: () => ({ isPro: true }) }));

const os = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
afterEach(() => Object.defineProperty(Platform, 'OS', os));

it.each([
  [1440, 960],
  [960, 1440],
])('the wrapped screen is not mounted again when the window goes %s -> %s px', async (from, to) => {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'web' });
  const width = (w: number) => (useWindowDimensions as jest.Mock).mockReturnValue({ width: w, height: 800, scale: 1, fontScale: 1 });
  let mounts = 0;
  let make: () => void = () => {};
  function Screen(_: { navigation: any }) {
    const [busy, setBusy] = useState(false); // stands for pdfLoading, the open dialog, the scroll position
    make = () => setBusy(true);
    useEffect(() => { mounts += 1; }, []);
    return <Text testID="busy">{String(busy)}</Text>;
  }
  const Wrapped = withSideMenu(Screen);
  const navigation = { popTo: jest.fn(), navigate: jest.fn(), replace: jest.fn(), reset: jest.fn() };
  width(from);
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<Wrapped navigation={navigation} />); });
  await act(async () => make());
  width(to);
  await act(async () => { tree.update(<Wrapped navigation={navigation} />); });
  const busy = tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'busy')[0].props.children;
  expect({ mounts, busy }).toEqual({ mounts: 1, busy: 'true' });
  act(() => tree.unmount());
});
