import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { FEATURE_TITLE_LINES, FREE_SEARCH_AND_QUESTIONS, PAYWALL_FEATURES, PRO_SEARCH_AND_QUESTIONS, PaywallFeatures, paywallFeatures } from '../PaywallFeatures';
import { FREE_DAILY_COPILOT_MESSAGES, FREE_DAILY_SEARCHES } from '../../../lib/planLimits';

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
  // The reviewer's reproducing test on #452 (2026-12-30): the list's describing sentence still said "felkészülési tervet"
  // on the page whose table already said "Akcióterv". The owner's "one name everywhere" covers the sentence too.
  it('the paywall feature list calls the plan by its one name, "akcióterv"', () => {
    for (const f of PAYWALL_FEATURES) expect(`${f.title} ${f.description}`).not.toMatch(/felkészülési terv/i);
    expect(PAYWALL_FEATURES[0].description).toBe('Az AI lépésenkénti akciótervet és dokumentum-vázlatot készít a kiválasztott pályázathoz, PDF-ben letölthetően.');
  });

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
      'Új keresés, ahányszor módosítod a cégprofilod, és korlátlan kérdés az AI\u2011segítőhöz',
    ]);
    const text = items.map((n) => `${n.props.title} ${n.props.description}`).join(' ');
    expect(text).not.toMatch(/DOCX|Hitel|OCR/);
    expect(text).not.toMatch(/emlékeztet/i);
    expect(text).toContain('Ingyen naponta 3 keresés és 5 kérdés jár.');
    // owner, Telegram 22817: the table's words; "korlátlan keresés" and "Copilot" are gone from the list
    expect(text).not.toMatch(/korlátlan keresés|Copilot/i);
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

  // Owner, Telegram 22817 (12-29): the search feature in the comparison table's words. Its title is a whole sentence,
  // 4 lines at 360 px in the browser, so the cap is well above that.
  it('the search title is the shared wording, and no title is cut under 6 lines', () => {
    const search = PAYWALL_FEATURES.find((f) => f.icon === 'magnify')!;
    // the hyphen is the non-breaking one (U+2011): "AI-" must not end a line; read with a plain hyphen it is the owner's sentence
    expect(PRO_SEARCH_AND_QUESTIONS).toBe('új keresés, ahányszor módosítod a cégprofilod, és korlátlan kérdés az AI\u2011segítőhöz');
    expect(PRO_SEARCH_AND_QUESTIONS.replace('\u2011', '-')).toBe('új keresés, ahányszor módosítod a cégprofilod, és korlátlan kérdés az AI-segítőhöz');
    expect(PRO_SEARCH_AND_QUESTIONS).not.toContain('AI-');
    expect(search.title).toBe('Új' + PRO_SEARCH_AND_QUESTIONS.slice(2));
    expect(FEATURE_TITLE_LINES).toBeGreaterThanOrEqual(6);
    let component: renderer.ReactTestRenderer;
    act(() => {
      component = renderer.create(<PaywallFeatures />);
    });
    const items = component!.root.findAll((n) => n.props['data-testID'] === 'list-item' && typeof n.props.title === 'string');
    for (const n of items) expect(n.props.titleNumberOfLines).toBe(FEATURE_TITLE_LINES);
  });

  it('the free numbers are the limits themselves, not written a second time', () => {
    const search = PAYWALL_FEATURES.find((f) => f.icon === 'magnify')!;
    expect(search.description).toBe(FREE_SEARCH_AND_QUESTIONS);
    expect(FREE_SEARCH_AND_QUESTIONS).toBe(`Ingyen naponta ${FREE_DAILY_SEARCHES} keresés és ${FREE_DAILY_COPILOT_MESSAGES} kérdés jár.`);
    expect([FREE_DAILY_SEARCHES, FREE_DAILY_COPILOT_MESSAGES]).toEqual([3, 5]);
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
