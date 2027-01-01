import React from 'react';
import { Platform, Share } from 'react-native';
import { Button } from 'react-native-paper';
import renderer, { act } from 'react-test-renderer';
import type { Grant } from '../../../types/database';
import { grantShareText } from '../../../lib/shareGrant';
import { notify } from '../../../lib/notify';
import { COPIED_LABEL, COPY_LABEL, SHARE_LABEL, ShareGrantButton } from '../ShareGrantButton';

jest.mock('../../../lib/notify', () => ({ notify: jest.fn() }));

const NOW = new Date(2026, 11, 31, 12);
const URL = 'https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=GINOP';
const grant = (over: Partial<Grant> = {}) => ({ id: 'g-1', title: ' KKV-k technológiafejlesztése ', deadline: new Date(2027, 1, 2, 12).toISOString(), amount_min: 30_000_000, amount_max: 100_000_000, source_url: URL, ...over }) as Grant;
const text = (over: Partial<Grant> = {}, url: string | null = URL) => grantShareText(grant(over), url, NOW).replace(/\u00a0/g, ' ').split('\n');

describe('grantShareText', () => {
  it('the name, the deadline as a date, the amount, the official link, and which one counts; nothing else', () => {
    expect(text()).toEqual([
      'KKV-k technológiafejlesztése',
      'Beadási határidő: 2027. 02. 02.',
      'Összeg: 30 000 000 Ft - 100 000 000 Ft',
      `Hivatalos kiírás: ${URL}`,
      'A hivatalos kiírás a mérvadó.',
    ]);
  });

  it.each<[string, Partial<Grant>, string[]]>([
    ['opens later', { opens_at: new Date(2027, 0, 15, 12).toISOString() }, ['Beadás kezdete: 2027. 01. 15.', 'Beadási határidő: 2027. 02. 02.']],
    ['opens again', { reopens_at: new Date(2027, 3, 2, 12).toISOString() }, ['Beadási határidő: 2027. 02. 02.', 'Újra nyílik: 2027. 04. 02.']],
    ['no deadline', { deadline: null }, ['A kiírás nem ad meg határidőt.']],
    ['expired', { deadline: new Date(2026, 10, 2, 12).toISOString() }, ['Lejárt: 2026. 11. 02.']],
  ])('%s', (_name, over, lines) => {
    expect(text(over).slice(1, 1 + lines.length)).toEqual(lines);
    expect(text(over)[1 + lines.length]).toMatch(/^Összeg/);
  });

  it('a missing amount or link leaves no empty line, and a programme\'s budget is called that', () => {
    expect(text({ amount_min: null, amount_max: null }, null)).toEqual(['KKV-k technológiafejlesztése', 'Beadási határidő: 2027. 02. 02.', 'A hivatalos kiírás a mérvadó.']);
    expect(text({ amount_min: null, amount_max: 138_937_500_000 })[2]).toBe('Keretösszeg 138 937 500 000 Ft');
  });
});

// The words are written out on purpose: a changed or emptied constant must not pass. The types are the live spellings of grantKind.ts.
describe('grantShareText: a loan says that it is paid back', () => {
  const LOAN_LINE = 'Hitel: vissza kell fizetni.';

  it.each(['Pénzügyi eszköz– hitel', 'hitel'])('%s: under the amount', (grant_type) => {
    expect(text({ grant_type }).slice(2, 5)).toEqual(['Összeg: 30 000 000 Ft - 100 000 000 Ft', LOAN_LINE, `Hivatalos kiírás: ${URL}`]);
  });

  it('without an amount too', () => {
    expect(text({ grant_type: 'hitel', amount_min: null, amount_max: null })[2]).toBe(LOAN_LINE);
  });

  // Péter, 2027-01-01: the label of the page, for an offer that is paid back in part or under another name.
  it.each([
    ['Vissza nem térítendő és hitel', 'Vegyes: támogatás és hitel'],
    ['hitel és kockázati tőke', 'Vegyes: hitel és kockázati tőke'],
    ['Visszatérítendő támogatás', 'Visszatérítendő támogatás'],
  ])('%s: the label of the page under the amount', (grant_type, line) => {
    expect(text({ grant_type }).slice(2)).toEqual(['Összeg: 30 000 000 Ft - 100 000 000 Ft', line, `Hivatalos kiírás: ${URL}`, 'A hivatalos kiírás a mérvadó.']);
    expect(text({ grant_type, amount_min: null, amount_max: null })[2]).toBe(line);
  });

  it.each(['Vissza nem térítendő támogatás (VNT)', 'támogatás', 'Nem visszatérítendő támogatás', 'Pénzügyi eszköz – kockázati tőke', 'Egyéb', '', null])('%s: the text is as it was', (grant_type) => {
    expect(text({ grant_type: grant_type as string })).toEqual(text());
  });
});

describe('ShareGrantButton', () => {
  const os = Platform.OS;
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const browser = (navigator: object) => {
    Platform.OS = 'web' as typeof Platform.OS;
    Object.defineProperty(globalThis, 'navigator', { value: navigator, configurable: true, writable: true });
  };
  let share: jest.SpyInstance;
  beforeEach(() => {
    jest.useFakeTimers();
    (notify as jest.Mock).mockClear();
    share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
  });
  afterEach(() => {
    jest.useRealTimers();
    share.mockRestore();
    Platform.OS = os;
    if (nav) Object.defineProperty(globalThis, 'navigator', nav);
  });
  const mount = () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => { tree = renderer.create(<ShareGrantButton grant={grant()} sourceUrl={URL} />); });
    const button = () => tree.root.findByType(Button);
    return { tree, label: () => button().props.children, press: () => act(async () => { button().props.onPress(); }) };
  };

  it('on a phone it opens the share sheet with the text', async () => {
    const { tree, label, press } = mount();
    expect(label()).toBe(SHARE_LABEL);
    await press();
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0][0]).toEqual({ message: grantShareText(grant(), URL) });
    expect(label()).toBe(SHARE_LABEL);
    expect(notify).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('a browser with a share sheet uses it; closing it is not an error, a refusal is', async () => {
    browser({ share: jest.fn() });
    const { tree, label, press } = mount();
    expect(label()).toBe(SHARE_LABEL);
    share.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'AbortError' }));
    await press();
    expect(notify).not.toHaveBeenCalled();
    share.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    await press();
    expect(notify).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it('a browser without one says "copy", copies, and says so for a moment', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    browser({ clipboard: { writeText } });
    const { tree, label, press } = mount();
    expect(label()).toBe(COPY_LABEL);
    await press();
    expect(writeText.mock.calls).toEqual([[grantShareText(grant(), URL)]]);
    expect(share).not.toHaveBeenCalled();
    expect(label()).toBe(COPIED_LABEL);
    act(() => { jest.advanceTimersByTime(5000); });
    expect(label()).toBe(COPY_LABEL);
    act(() => tree.unmount());
  });

  it('a copy that is refused, or a browser without a clipboard, is said', async () => {
    for (const navigator of [{ clipboard: { writeText: jest.fn().mockRejectedValue(new Error('no')) } }, {}]) {
      (notify as jest.Mock).mockClear();
      browser(navigator);
      const { tree, label, press } = mount();
      await press();
      expect(notify).toHaveBeenCalledTimes(1);
      expect(label()).toBe(COPY_LABEL);
      act(() => tree.unmount());
    }
  });
});
