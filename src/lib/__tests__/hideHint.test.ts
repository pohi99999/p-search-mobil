// Round 2026-12-29 (P8): the line after the first hide on a device, and never after a later one.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HIDE_HINT, HIDE_HINT_KEY, confirmHideHint, hideHintMatch, offerHideHint, resetHideHintForTest, retireHideHint, subscribeHideHint, withdrawHideHint } from '../hideHint';

describe('hideHint', () => {
  beforeEach(async () => {
    resetHideHintForTest();
    await AsyncStorage.clear();
    jest.restoreAllMocks();
  });

  it('the first hide on a device gets the line, and the listeners hear of it', async () => {
    const heard = jest.fn();
    subscribeHideHint(heard);
    expect(hideHintMatch()).toBeNull();
    await offerHideHint('a');
    expect(hideHintMatch()).toBe('a');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('the second hide gets none: the line stays with the first row', async () => {
    await offerHideHint('a');
    await confirmHideHint('a');
    await offerHideHint('b');
    expect(hideHintMatch()).toBe('a');
  });

  it('once the hide is saved the device remembers, and the next app session offers nothing', async () => {
    await offerHideHint('a');
    await expect(AsyncStorage.getItem(HIDE_HINT_KEY)).resolves.toBeNull(); // not before the save
    await confirmHideHint('a');
    await expect(AsyncStorage.getItem(HIDE_HINT_KEY)).resolves.toBe('1');
    resetHideHintForTest(); // a new session
    await offerHideHint('b');
    expect(hideHintMatch()).toBeNull();
  });

  it('a hide that was not saved leaves no trace: the next one gets the line', async () => {
    const heard = jest.fn();
    subscribeHideHint(heard);
    await offerHideHint('a');
    await withdrawHideHint('a');
    expect(hideHintMatch()).toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
    await expect(AsyncStorage.getItem(HIDE_HINT_KEY)).resolves.toBeNull();
    await offerHideHint('b');
    expect(hideHintMatch()).toBe('b');
  });

  it('taking the answer back ends the line: hiding the same match again does not bring it back', async () => {
    const heard = jest.fn();
    await offerHideHint('a');
    await confirmHideHint('a');
    subscribeHideHint(heard);
    retireHideHint('a');
    expect(hideHintMatch()).toBeNull();
    expect(heard).toHaveBeenCalledTimes(1);
    await offerHideHint('a');
    expect(hideHintMatch()).toBeNull();
    // another row's undo changes nothing
    resetHideHintForTest();
    await AsyncStorage.clear();
    await offerHideHint('a');
    retireHideHint('b');
    expect(hideHintMatch()).toBe('a');
  });

  it('an undo that comes before the save was confirmed still leaves the device knowing', async () => {
    await offerHideHint('a');
    retireHideHint('a');
    await Promise.resolve();
    await expect(AsyncStorage.getItem(HIDE_HINT_KEY)).resolves.toBe('1');
    resetHideHintForTest(); // a new session
    await offerHideHint('b');
    expect(hideHintMatch()).toBeNull();
  });

  it('only the row that has the line can confirm or withdraw it', async () => {
    await offerHideHint('a');
    await confirmHideHint('b');
    await expect(AsyncStorage.getItem(HIDE_HINT_KEY)).resolves.toBeNull();
    await withdrawHideHint('b');
    expect(hideHintMatch()).toBe('a');
  });

  it('of two presses close together only the first gets the line', async () => {
    await Promise.all([offerHideHint('a'), offerHideHint('b')]);
    expect(hideHintMatch()).toBe('a');
  });

  it('a save that ends before the storage was read still counts: the outcome waits for its own offer', async () => {
    // saved at once
    const offered = offerHideHint('a');
    const confirmed = confirmHideHint('a');
    await Promise.all([offered, confirmed]);
    expect(hideHintMatch()).toBe('a');
    await expect(AsyncStorage.getItem(HIDE_HINT_KEY)).resolves.toBe('1');
    // failed at once
    resetHideHintForTest();
    await AsyncStorage.clear();
    const again = offerHideHint('b');
    const withdrawn = withdrawHideHint('b');
    await Promise.all([again, withdrawn]);
    expect(hideHintMatch()).toBeNull();
    await expect(AsyncStorage.getItem(HIDE_HINT_KEY)).resolves.toBeNull();
  });

  it('an unreadable storage means no line (rather none than one at every start)', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('storage'));
    await offerHideHint('a');
    expect(hideHintMatch()).toBeNull();
  });

  it('a storage that cannot be written does not break the hide', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('storage'));
    await offerHideHint('a');
    await expect(confirmHideHint('a')).resolves.toBeUndefined();
    expect(hideHintMatch()).toBe('a');
  });

  it('the line says what was done and that it can be taken back, and promises nothing about later searches', () => {
    expect(HIDE_HINT).toBe('Elrejtettük. Visszavonhatod.');
  });
});
