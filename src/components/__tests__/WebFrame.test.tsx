// Feature 6 (12-05): the web frame keeps the reading width on every screen, and widens on the home screen only.
import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Platform, StyleSheet, Text } from 'react-native';
import { WebFrame, WEB_MAX_CONTENT_WIDTH } from '../WebFrame';
import { WIDE_MAX_WIDTH } from '../../lib/layoutMode';

const frameWidth = (wide?: boolean, full?: boolean) => {
  let t!: renderer.ReactTestRenderer;
  act(() => { t = renderer.create(<WebFrame wide={wide} full={full}><Text>x</Text></WebFrame>); });
  const frame = t.root.findAll((n) => n.props.testID === 'web-frame' && typeof n.type !== 'string')[0];
  return StyleSheet.flatten(frame.props.style).maxWidth;
};

describe('WebFrame', () => {
  const os = Platform.OS;
  beforeAll(() => { (Platform as { OS: string }).OS = 'web'; });
  afterAll(() => { (Platform as { OS: string }).OS = os; });

  it('keeps the reading width by default', () => {
    expect(frameWidth()).toBe(WEB_MAX_CONTENT_WIDTH);
  });

  it('widens to the two-column width for the home screen', () => {
    expect(frameWidth(true)).toBe(WIDE_MAX_WIDTH);
    expect(WIDE_MAX_WIDTH).toBeGreaterThan(WEB_MAX_CONTENT_WIDTH);
  });

  it('fills the window for the sign-in screen, and for a main screen beside the side menu (round 12-10)', () => {
    expect(frameWidth(false, true)).toBe('100%');
    expect(frameWidth(true, true)).toBe('100%');
    const app = readFileSync(join(__dirname, '../../../App.tsx'), 'utf8');
    expect(app).toContain("<WebFrame wide={routeName === 'Home'} full={!session?.user || (layout === 'wide' && TABS.some((t) => t.route === routeName))}>");
  });
});
