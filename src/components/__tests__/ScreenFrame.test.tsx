import fs from 'fs';
import path from 'path';
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ScreenFrame, screenFrameLayout } from '../ScreenFrame';

const metrics = (top: number) => ({ frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top, bottom: 48, left: 0, right: 0 } });
const paddings = (t: renderer.ReactTestRenderer) =>
  t.root.findAll((n) => n.props.testID === 'screen-frame' && typeof n.type === 'string').map((n) => StyleSheet.flatten(n.props.style));

describe('ScreenFrame: no screen stands under the status bar (Péter\'s phone, 2026-12-10)', () => {
  it.each([32, 0])('takes the top inset (%i) and only that; the bottom one belongs to the tab bar and the lists', (top) => {
    let t!: renderer.ReactTestRenderer;
    act(() => {
      t = renderer.create(
        <SafeAreaProvider initialMetrics={metrics(top)}>
          <ScreenFrame><Text>x</Text></ScreenFrame>
        </SafeAreaProvider>
      );
    });
    expect(paddings(t)).toHaveLength(1);
    expect(paddings(t)[0].paddingTop).toBe(top);
    expect(paddings(t)[0].paddingBottom).toBeUndefined();
    expect(paddings(t)[0].flex).toBe(1);
    act(() => t.unmount());
  });

  it('as the navigator\'s layout it frames the screen inside the real stack', async () => {
    const Stack = createNativeStackNavigator<{ A: undefined }>();
    let t!: renderer.ReactTestRenderer;
    await act(async () => {
      t = renderer.create(
        <SafeAreaProvider initialMetrics={metrics(32)}>
          <NavigationContainer>
            <Stack.Navigator screenOptions={{ headerShown: false }} screenLayout={screenFrameLayout}>
              <Stack.Screen name="A">{() => <Text testID="inside">x</Text>}</Stack.Screen>
            </Stack.Navigator>
          </NavigationContainer>
        </SafeAreaProvider>
      );
    });
    const frame = t.root.findAll((n) => n.props.testID === 'screen-frame' && typeof n.type === 'string');
    expect(frame).toHaveLength(1);
    expect(frame[0].findAll((n) => n.props.testID === 'inside').length).toBeGreaterThan(0);
    expect(StyleSheet.flatten(frame[0].props.style).paddingTop).toBe(32);
    await act(async () => t.unmount());
  });

  // App.tsx is not rendered in a unit test (its providers need the network); this only guards the one line.
  it('App.tsx hands it to the navigator', () => {
    expect(fs.readFileSync(path.join(__dirname, '../../../App.tsx'), 'utf8')).toContain('screenLayout={screenFrameLayout}');
  });
});
