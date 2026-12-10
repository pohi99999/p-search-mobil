import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider } from 'react-native-paper';
import { MatchSummaryHero } from './MatchSummaryHero';
import { contrastRatio, textColor } from '../../test-utils/contrast';
import { tokens } from '../../config/tokens';

const render = (props: React.ComponentProps<typeof MatchSummaryHero>) => {
  let t!: renderer.ReactTestRenderer;
  act(() => {
    t = renderer.create(
      <PaperProvider>
        <MatchSummaryHero {...props} />
      </PaperProvider>
    );
  });
  return t;
};
const box = (t: renderer.ReactTestRenderer) => t.root.find((n) => typeof n.type === 'string' && n.props.testID === 'home-summary-hero');
const texts = (t: renderer.ReactTestRenderer) =>
  t.root.findAll((n) => typeof n.type === 'string' && n.props.children !== undefined && typeof [].concat(n.props.children)[0] !== 'object');

describe('MatchSummaryHero ("B) Idővonal")', () => {
  it('"55 -> 5" with the two sentences, read as one text', () => {
    const t = render({ openCount: 55, matchCount: 5, nearestDays: 9 });
    expect(box(t).props.accessibilityLabel).toBe('55 nyitott kiírásból 5 illik a cégedhez. A legközelebbi határidő 9 nap múlva jár le.');
    const shown = texts(t).map((n) => [].concat(n.props.children).join(''));
    expect(shown).toEqual(expect.arrayContaining(['55', '→', '5']));
  });

  it('without the open count (or a count below the matches) only the matches, never an invented number', () => {
    for (const openCount of [null, 3]) {
      const t = render({ openCount, matchCount: 5, nearestDays: null });
      expect(box(t).props.accessibilityLabel).toBe('5 kiírás illik a cégedhez.');
      expect(texts(t).map((n) => [].concat(n.props.children).join(''))).not.toContain('→');
    }
  });

  it('a deadline today says so', () => {
    expect(box(render({ openCount: 55, matchCount: 5, nearestDays: 0 })).props.accessibilityLabel).toContain('A legközelebbi határidő ma jár le.');
  });

  it('every text is readable on the night blue', () => {
    const t = render({ openCount: 55, matchCount: 5, nearestDays: 9 });
    for (const n of texts(t)) expect(contrastRatio(textColor(n.props.style), tokens.hero)).toBeGreaterThanOrEqual(4.5);
  });
});
