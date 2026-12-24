import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { PAYWALL_FEATURES, PaywallFeatures, paywallFeatures } from '../PaywallFeatures';

jest.mock('react-native-paper', () => {
  const React = require('react');

  const MockCard = (props: any) => {
    return React.createElement('View', props, props.children);
  }

  const MockCardContent = (props: any) => {
    return React.createElement('View', props, props.children);
  }

  MockCard.Content = MockCardContent;

  const List = {
    Item: (props: any) => React.createElement('View', { "data-testID": "list-item", ...props }, props.children)
  };

  return { Card: MockCard, List };
});

describe('PaywallFeatures', () => {
  it('renders correctly', () => {
    let component: any;
    act(() => {
      component = renderer.create(<PaywallFeatures />);
    });
    const tree = component.toJSON();
    expect(tree).toMatchSnapshot();
  });

  // Card bc8e4135: the Paywall may only promise what vc 11+ really does (Play policy). The loan
  // agent, the DOCX export and the OCR document base were promised but not (or not Pro-only) there.
  it('promises only the owner-approved Pro features', () => {
    let component: renderer.ReactTestRenderer;
    act(() => {
      component = renderer.create(<PaywallFeatures />);
    });
    const items = component!.root.findAll((n) => n.props['data-testID'] === 'list-item' && typeof n.props.title === 'string');
    const titles = items.map((n) => n.props.title as string);
    // vc23 (Lumen L7): icons instead of emoji; Péter's free/Pro line (17591): the plan and document lead,
    // daily watching second, unlimited search is not the main argument; no reminder until it ships.
    // jest's react-native preset is iOS: no ads there, so no "Hirdetésmentesség" (Android only, Marveen 10249)
    expect(titles).toEqual([
      'Akcióterv és pályázati dokumentum',
      'Napi automatikus figyelés',
      'Korlátlan keresés és Copilot',
    ]);
    const text = items.map((n) => `${n.props.title} ${n.props.description}`).join(' ');
    expect(text).not.toMatch(/DOCX|Hitel|OCR/);
    expect(text).not.toMatch(/emlékeztet/i);
    expect(text).toContain('Ingyen naponta 3 keresés és 5 Copilot-üzenet jár.');
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(items.every((n) => typeof n.props.left === 'function')).toBe(true);
  });

  // Card a96dd8e2 #4 (common test 2026-10-07): the Copilot description was cut at "...a kiv..." on the phone
  // (3 lines). No description may be capped that tight.
  it('does not cut the feature descriptions at 3 lines', () => {
    let component: renderer.ReactTestRenderer;
    act(() => {
      component = renderer.create(<PaywallFeatures />);
    });
    const items = component!.root.findAll((n) => n.props['data-testID'] === 'list-item' && typeof n.props.title === 'string');
    for (const n of items) {
      const lines = n.props.descriptionNumberOfLines;
      expect(lines === undefined ? 2 : lines === 0 ? Infinity : lines).toBeGreaterThanOrEqual(6);
    }
  });

  // vc23 follow-up: with the icon on the left, the longest title needs 3 lines on a 320 px screen (measured on web).
  it('lets a feature title run to 3 lines', () => {
    let component: renderer.ReactTestRenderer;
    act(() => {
      component = renderer.create(<PaywallFeatures />);
    });
    const items = component!.root.findAll((n) => n.props['data-testID'] === 'list-item' && typeof n.props.title === 'string');
    expect(items.length).toBeGreaterThan(0);
    for (const n of items) expect(n.props.titleNumberOfLines).toBeGreaterThanOrEqual(3);
  });
});

// Ellenőr 10173 / Marveen 10249: "Hirdetésmentesség" only where the free plan has ads (Android).
describe('PaywallFeatures per platform', () => {
  beforeEach(() => { process.env.EXPO_PUBLIC_ADS_ON = 'true'; });
  afterEach(() => { delete process.env.EXPO_PUBLIC_ADS_ON; });

  it('while the ads are off only "Hirdetésmentesség" goes, and the phone lists the same as the web', () => {
    delete process.env.EXPO_PUBLIC_ADS_ON;
    expect(paywallFeatures('android')).toEqual(PAYWALL_FEATURES.slice(0, 3));
    expect(paywallFeatures('android')).toEqual(paywallFeatures('web'));
  });

  it('Android lists all four approved features, the web and iOS the first three', () => {
    expect(paywallFeatures('android').map((f) => f.title)).toEqual(PAYWALL_FEATURES.map((f) => f.title));
    expect(paywallFeatures('android').map((f) => f.title)).toContain('Hirdetésmentesség');
    for (const os of ['web', 'ios']) expect(paywallFeatures(os).map((f) => f.title)).not.toContain('Hirdetésmentesség');
    expect(paywallFeatures('web')).toHaveLength(3);
  });
});
