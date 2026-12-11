import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { ANSWER_TEXT, EligibilityPanel, MAX_ACTION_FONT_SCALE } from '../EligibilityPanel';
import { SAVE_FAILED } from '../EligibilityQuestionForm';
import type { CallText } from '../../../lib/eligibility';
import { ELIGIBILITY_QUESTIONS, saveEligibilityAnswers } from '../../../lib/eligibilityData';
import { grantEligibility } from '../../../lib/matchExclusion';
import type { BusinessProfile } from '../../../types/database';
import { tokens } from '../../../config/tokens';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));
jest.mock('../../../lib/eligibilityData', () => ({
  ...jest.requireActual('../../../lib/eligibilityData'),
  saveEligibilityAnswers: jest.fn(),
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn(() => ({ width: 360, height: 780, scale: 2, fontScale: 1 })) }));
const save = saveEligibilityAnswers as jest.Mock;

const CALLS: CallText[] = JSON.parse(readFileSync(join(__dirname, '../../../lib/__tests__/fixtures/callTexts.json'), 'utf8'));
const NOW = new Date(2026, 11, 10, 10);
const company = (p: Partial<BusinessProfile> = {}) =>
  ({ id: 'b1', company_name: 'Minta Kft.', employee_count: 12, yearly_revenue: 180_000_000, ...p }) as BusinessProfile;
const FULL = company({ closed_years: 3, closed_years_on: '2026-12-10', project_county: 'Vas', company_size: 'micro', legal_form: 'company' });

function panel(code: string, start: BusinessProfile) {
  const onProfile = jest.fn();
  const onEditCompany = jest.fn();
  const onOpenSource = jest.fn();
  const source_url = `https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=${encodeURIComponent(code)}`;
  const element = (profile: BusinessProfile) => (
    <EligibilityPanel
      eligibility={grantEligibility({ source_url }, CALLS, profile, NOW)!}
      profile={profile}
      onProfile={onProfile}
      onEditCompany={onEditCompany}
      onOpenSource={onOpenSource}
      headingLevel={2}
    />
  );
  let t!: renderer.ReactTestRenderer;
  act(() => {
    t = renderer.create(element(start));
  });
  const host = (id: string) => t.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
  const strings = (n: renderer.ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(strings).join(''));
  const text = (id: string) => host(id).map(strings).join('|').replace(/\u00a0/g, ' ');
  const button = (id: string) => t.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
  return {
    t, host, text, button, onProfile, onEditCompany, onOpenSource,
    all: () => strings(t.root).replace(/\u00a0/g, ' '),
    press: (id: string) => act(async () => { button(id).props.onPress(); }),
    type: (value: string) => act(() => { t.root.findAll((n) => n.props.testID === 'eligibility-input' && n.props.onChangeText)[0].props.onChangeText(value); }),
    show: (p: BusinessProfile) => act(() => { t.update(element(p)); }),
  };
}
const ZALA = company({ project_county: 'Zala' });

beforeEach(() => save.mockReset());

describe('the verdict', () => {
  it('excluded: the reason, the day of the source, and the way to correct it', () => {
    const p = panel('KEHOP_PLUSZ-5.1.0-26', ZALA);
    expect(p.text('eligibility-verdict')).toBe('Kizáró ok: a megvalósítás helye (a kiírásban: csak Baranya, Borsod-Abaúj-Zemplén vagy Heves, a profilodban: Zala)');
    expect(p.text('eligibility-source')).toBe('A felhívás 2026. 10. 27-i szövege alapján');
    expect(p.text('eligibility-correct')).toBe('Nem így van?Pontosítsd a cégprofilt');
    expect(p.text('eligibility-answer-location')).toBe('A megvalósítás helye: nem felelsz meg');
  });

  it('something missing: it is named and asked for, and nothing is offered to correct', () => {
    const p = panel('GINOP_PLUSZ-2.1.3-24', company({ project_county: 'Vas' }));
    expect(p.text('eligibility-verdict')).toBe('Nem tudjuk, hiányzik: a teljes, lezárt üzleti évek száma; a cégméret; a vállalkozási forma');
    expect(p.host('eligibility-correct')).toHaveLength(0);
    expect(p.button('eligibility-edit-size').props.accessibilityLabel).toBe('Megadom: cégméret');
  });

  it('nothing found: it says so, promises nothing, and lists what was not looked at', () => {
    const p = panel('GINOP_PLUSZ-2.1.3-24', FULL);
    expect(p.text('eligibility-verdict')).toBe('Ezekben a feltételekben nem találtunk kizáró okot');
    expect(p.text('eligibility-checks')).toContain('Ezt még nézd meg');
    expect(p.text('eligibility-checks')).toContain('saját tőke');
  });

  it('no call and no answer says "jogosult", in any state', () => {
    for (const c of CALLS) {
      for (const profile of [company(), FULL, ZALA]) expect(panel(c.call_code, profile).all()).not.toMatch(/jogosult/i);
    }
  });
});

describe('the rows', () => {
  it('a condition the call does not have is not a met one: apart from the rows, without the green', () => {
    const p = panel('KEHOP_PLUSZ-5.1.0-26', ZALA);
    expect(p.host('eligibility-row-headcount')).toHaveLength(0);
    expect(p.text('eligibility-no-condition')).toContain('A felhívás nem ír elő ilyet: létszám, éves árbevétel.');
    const row = p.host('eligibility-no-condition')[0];
    expect(row.findAll((n) => n.props.color === tokens.good)).toHaveLength(0);
    expect(row.findAll((n) => n.props.source === 'check')).toHaveLength(0);
    expect(new Set(Object.values(ANSWER_TEXT)).size).toBe(4);
  });

  it('a worked-out threshold says how it was worked out, without opening anything', () => {
    expect(panel('GINOP_PLUSZ-2.1.3-24', FULL).text('eligibility-derived-revenue')).toMatch(/^Számított küszöb: legalább 30 M Ft támogatás/);
  });

  it('the quotes with their page open on request, for the conditions the call does not have too', async () => {
    const p = panel('KEHOP_PLUSZ-5.1.0-26', ZALA);
    expect(p.host('eligibility-quote-location')).toHaveLength(0);
    await p.press('eligibility-quotes');
    const rule = CALLS.find((c) => c.call_code === 'KEHOP_PLUSZ-5.1.0-26')!.rules.find((r) => r.condition === 'location')!;
    expect(p.text('eligibility-quote-location')).toBe(`„${rule.quote}” (${rule.quote_page}. oldal)`.replace(/\u00a0/g, ' '));
    expect(p.host('eligibility-quote-headcount')).toHaveLength(1);
  });

  it('the text of the call opens from the panel', async () => {
    const p = panel('KEHOP_PLUSZ-5.1.0-26', ZALA);
    await p.press('eligibility-document');
    expect(p.onOpenSource).toHaveBeenCalledWith(CALLS.find((c) => c.call_code === 'KEHOP_PLUSZ-5.1.0-26')!.document_url);
  });
});

describe('the questions', () => {
  it('"Pontosítsd a cégprofilt" opens the question right there, with its hint; "Mégse" closes it', async () => {
    const p = panel('KEHOP_PLUSZ-5.1.0-26', ZALA);
    await p.press('eligibility-fix');
    const q = ELIGIBILITY_QUESTIONS.find((x) => x.field === 'project_county')!;
    expect(p.text('eligibility-question-project_county')).toContain(q.question);
    expect(p.text('eligibility-question-project_county')).toContain(q.hint);
    expect(p.host('eligibility-correct')[0].findAll((n) => typeof n.type === 'string' && n.props.testID === 'eligibility-question-project_county')).toHaveLength(1);
    expect(p.host('eligibility-question-project_county')).toHaveLength(1); // not in its row as well
    expect(p.text('eligibility-fix')).toBe('Mégse');
    await p.press('eligibility-fix');
    expect(p.host('eligibility-question-project_county')).toHaveLength(0);
  });

  it('an option is saved by the tap, and the saved profile goes up as the database gave it back', async () => {
    const saved = company({ project_county: 'Heves' });
    save.mockResolvedValue(saved);
    const p = panel('KEHOP_PLUSZ-5.1.0-26', ZALA);
    await p.press('eligibility-edit-location');
    expect(p.button('eligibility-option-Zala').props.accessibilityState.checked).toBe(true);
    await p.press('eligibility-option-Heves');
    expect(save).toHaveBeenCalledWith('b1', { project_county: 'Heves' });
    expect(p.onProfile).toHaveBeenCalledWith(saved);
    expect(p.host('eligibility-question-project_county')).toHaveLength(0);
    p.show(saved);
    expect(p.text('eligibility-answer-location')).toBe('A megvalósítás helye: megfelelsz');
  });

  it('a number: a wrong one is said and not saved, a failed save keeps what was typed', async () => {
    const p = panel('GINOP_PLUSZ-2.1.3-24', company({ project_county: 'Vas' }));
    await p.press('eligibility-edit-closed_years');
    for (const wrong of ['sok', '', '-2', '2,5']) {
      p.type(wrong);
      await p.press('eligibility-save');
      expect(p.text('eligibility-error')).toBe('Egész számot írj, például 3.');
    }
    expect(save).not.toHaveBeenCalled();

    save.mockResolvedValueOnce(null);
    p.type('3');
    expect(p.host('eligibility-error')).toHaveLength(0);
    await p.press('eligibility-save');
    expect(p.text('eligibility-error')).toBe(SAVE_FAILED);
    expect(p.onProfile).not.toHaveBeenCalled();
    expect(p.t.root.findAll((n) => n.props.testID === 'eligibility-input' && n.props.onChangeText)[0].props.value).toBe('3');
    expect(save).toHaveBeenCalledWith('b1', { closed_years: 3 });
  });

  it('a second tap while the first is being saved sends nothing', async () => {
    let done!: (p: BusinessProfile) => void;
    save.mockReturnValue(new Promise((r) => { done = r; }));
    const p = panel('KEHOP_PLUSZ-5.1.0-26', ZALA);
    await p.press('eligibility-edit-location');
    await p.press('eligibility-option-Heves');
    await p.press('eligibility-option-Baranya');
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => { done(company({ project_county: 'Heves' })); });
  });

  it('"Nem tudom" takes a stored answer back; without one it is not offered', async () => {
    save.mockResolvedValue(company());
    const p = panel('GINOP_PLUSZ-2.1.3-24', FULL);
    await p.press('eligibility-edit-size');
    await p.press('eligibility-clear');
    expect(save).toHaveBeenCalledWith('b1', { company_size: null });
    const empty = panel('GINOP_PLUSZ-2.1.3-24', company());
    await empty.press('eligibility-edit-size');
    expect(empty.button('eligibility-clear')).toBeUndefined();
  });

  it('the revenue has no question here: the company form opens', async () => {
    const p = panel('GINOP_PLUSZ-2.1.3-24', FULL);
    await p.press('eligibility-edit-revenue');
    expect(p.onEditCompany).toHaveBeenCalledTimes(1);
    const low = panel('GINOP_PLUSZ-2.1.3-24', { ...FULL, yearly_revenue: 5_000_000 });
    await low.press('eligibility-fix');
    expect(low.onEditCompany).toHaveBeenCalledTimes(1);
  });
});

// Ellenőr 11489: from x1.75 the buttons ran off a 360 px screen, with nothing to scroll.
describe('large system font', () => {
  it('a row gives its button a line of its own when the title has no room beside it, and the button stays on the right', () => {
    const basisAt = (fontScale: number) => {
      (useWindowDimensions as jest.Mock).mockReturnValue({ width: 360, height: 780, scale: 2, fontScale });
      const p = panel('KEHOP_PLUSZ-5.1.0-26', ZALA);
      const title = p.host('eligibility-answer-location')[0];
      expect(StyleSheet.flatten(p.button('eligibility-edit-location').props.style).marginLeft).toBe('auto');
      const heads = p.host('eligibility-row-location')[0].findAll((n) => typeof n.type === 'string' && StyleSheet.flatten(n.props.style)?.flexWrap === 'wrap');
      expect(heads).toHaveLength(1);
      return StyleSheet.flatten(title.props.style).flexBasis as number;
    };
    const normal = basisAt(1);
    expect(basisAt(2)).toBe(2 * normal);
    // 360 px: 272 px are left for the title and the button; "Módosítom" is about 93 px wide at the normal size.
    expect(normal + 93).toBeLessThan(272);
    expect(1.75 * (normal + 93)).toBeGreaterThan(272);
  });

  it('the long buttons, which Paper keeps on one line, stop growing while they still fit', () => {
    const p = panel('KEHOP_PLUSZ-5.1.0-26', ZALA);
    for (const id of ['eligibility-fix', 'eligibility-quotes', 'eligibility-document']) {
      expect(p.button(id).props.maxFontSizeMultiplier).toBe(MAX_ACTION_FONT_SCALE);
    }
    // Ellenőr 11561: the cap itself. Measured in the browser: the panel has 254 px inside on a 320 px screen; the texts
    // are 153 and 147 px wide at the normal size, and the second has an icon beside it.
    expect(153 * MAX_ACTION_FONT_SCALE + 16).toBeLessThanOrEqual(254);
    expect(147 * MAX_ACTION_FONT_SCALE + 40).toBeLessThanOrEqual(254);
    // and the text still grows visibly for who asked for a larger one
    expect(MAX_ACTION_FONT_SCALE).toBeGreaterThanOrEqual(1.3);
  });
});
