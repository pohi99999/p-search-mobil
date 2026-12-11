// Round 12-10 (Marveen 11547): the links to the legal pages open from the keyboard too.
import React from 'react';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import renderer, { act } from 'react-test-renderer';
import { Linking, Platform } from 'react-native';
import { LegalLink } from '../LegalLink';
import { logger } from '../../utils/logger';

jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn() } }));

const os = Platform.OS;
afterEach(() => { Platform.OS = os; jest.restoreAllMocks(); });

const render = (platform: typeof Platform.OS) => {
  Platform.OS = platform;
  let t!: renderer.ReactTestRenderer;
  act(() => { t = renderer.create(<LegalLink url="https://example.test/aszf" testID="link">ÁSZF</LegalLink>); });
  return t.root.findAllByProps({ testID: 'link' }).filter((n) => n.type !== LegalLink)[0].props;
};

it('web: a real link in a new tab, with no press handler that would open it a second time', () => {
  const props = render('web');
  expect(props).toMatchObject({ href: 'https://example.test/aszf', hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' }, children: 'ÁSZF' });
  expect(props.onPress).toBeUndefined();
});

it.each(['android', 'ios'] as const)('%s: named a link, and a press opens the page', (platform) => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const props = render(platform);
  expect(props.accessibilityRole).toBe('link');
  expect(props.href).toBeUndefined();
  act(() => { props.onPress(); });
  expect(open).toHaveBeenCalledWith('https://example.test/aszf');
});

// Ellenőr 11589
it('a phone that cannot open the page: it is logged, and nothing is thrown', async () => {
  const refused = new Error('no browser');
  jest.spyOn(Linking, 'openURL').mockRejectedValue(refused);
  const props = render('android');
  await act(async () => { props.onPress(); });
  expect(logger.error).toHaveBeenCalledWith('A jogi oldal nem nyílt meg:', refused);
});

// A "link" role without an href does not open on Enter in a browser, and no render test shows that.
it('no other component uses the link role', () => {
  const root = join(__dirname, '../..');
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.includes('.test.'));
  const users = files.filter((f) => /(?:accessibilityRole|\brole)=(?:"link"|\{'link'\})/.test(readFileSync(join(root, f), 'utf8')));
  expect(files.length).toBeGreaterThan(50);
  expect(users).toEqual([join('components', 'LegalLink.tsx')]);
});
