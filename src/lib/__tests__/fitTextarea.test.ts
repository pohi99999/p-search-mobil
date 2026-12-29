import { fitTextarea } from '../fitTextarea';

// Round 12-29: "Segítség" brings a question of three lines to a phone's chat, and the third was cut in half.
describe('fitTextarea', () => {
  /** As a browser: the text's height, never less than the height the field has now. */
  const field = (text: number, height = '') => ({
    style: { height },
    get scrollHeight() { return Math.max(text, parseFloat(this.style.height) || 0); },
  });

  it('is as tall as the text, up to the limit', () => {
    const three = field(86);
    fitTextarea(three, 124);
    expect(three.style.height).toBe('86px');
    const long = field(300);
    fitTextarea(long, 124);
    expect(long.style.height).toBe('124px');
  });

  it('gets smaller again when the text was sent', () => {
    const sent = field(66, '124px');
    fitTextarea(sent, 124);
    expect(sent.style.height).toBe('66px');
  });

  it('leaves a hidden field alone, and does nothing without one', () => {
    const hidden = field(0, '86px');
    fitTextarea(hidden, 124);
    expect(hidden.style.height).toBe('auto');
    expect(() => fitTextarea(null, 124)).not.toThrow();
  });
});
