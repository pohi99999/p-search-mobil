import { Platform } from 'react-native';
import { bringIntoView } from '../bringIntoView';

const os = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
const on = (platform: string) => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => platform });
afterEach(() => Object.defineProperty(Platform, 'OS', os));

describe('bringIntoView', () => {
  it('a browser scrolls the element itself', () => {
    on('web');
    const part = { scrollIntoView: jest.fn() };
    bringIntoView(part as never, null);
    expect(part.scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
  });

  it.each([[500, 420], [30, 0]])('a phone scrolls the list to a part at %s, with a little of what is above it', (at, to) => {
    on('android');
    const content = {};
    const scroll = { getInnerViewRef: () => content, scrollTo: jest.fn() };
    const part = { measureLayout: jest.fn((_from: unknown, done: (x: number, y: number) => void) => done(0, at)) };
    bringIntoView(part as never, scroll as never);
    expect(part.measureLayout.mock.calls[0][0]).toBe(content);
    expect(scroll.scrollTo).toHaveBeenCalledWith({ y: to });
  });

  it('nothing to scroll to: nothing happens', () => {
    expect(() => { bringIntoView(null, null); on('android'); bringIntoView({} as never, null); }).not.toThrow();
  });
});
