import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { generateAndSharePDF } from './documentGenerator';

jest.mock('expo-print', () => ({ printToFileAsync: jest.fn() }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));

// The test environment has no DOM: just enough of one to see what is printed and when.
interface Frame {
  id: string;
  srcdoc: string;
  onload: () => void;
  attributes: Record<string, string>;
  style: Record<string, string>;
  contentDocument: { title: string };
  contentWindow: { print: jest.Mock };
  setAttribute(name: string, value: string): void;
  remove(): void;
}

const HTML = '<h1>Üzleti terv</h1>';
const realOS = Platform.OS;
const appPrint = jest.fn();
let frames: Frame[];
let printed: { html: string; tabTitle: string; documentTitle: string }[];
let printFails: boolean;
let page: { title: string };

beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'web';
  frames = [];
  printed = [];
  printFails = false;
  page = {
    title: 'Akcióterv | P-Search',
    getElementById: (id: string) => frames.find((f) => f.id === id) ?? null,
    createElement: () => {
      const frame: Frame = {
        id: '', srcdoc: '', onload: () => {}, attributes: {}, style: {},
        contentDocument: { title: '' },
        contentWindow: {
          print: jest.fn(() => {
            if (printFails) throw new Error('print blocked');
            printed.push({ html: frame.srcdoc, tabTitle: page.title, documentTitle: frame.contentDocument.title });
          }),
        },
        setAttribute: (name, value) => { frame.attributes[name] = value; },
        remove: () => { frames = frames.filter((f) => f !== frame); },
      };
      return frame;
    },
    body: { appendChild: (frame: Frame) => { frames.push(frame); } },
  } as unknown as typeof page;
  Object.assign(globalThis, { document: page, print: appPrint });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  Platform.OS = realOS;
  Reflect.deleteProperty(globalThis, 'document');
  Reflect.deleteProperty(globalThis, 'print');
  (console.error as jest.Mock).mockRestore();
});

describe('the PDF in a browser', () => {
  it('prints the document, not the visible screen, and only once it is loaded', async () => {
    const done = generateAndSharePDF(HTML, 'Terv_uzleti_terv.pdf');
    expect(printed).toEqual([]);
    frames[0].onload();
    expect(printed).toEqual([]); // one step after the title, or the file gets the tab's old name
    await done;
    expect(printed).toEqual([{ html: HTML, tabTitle: 'Terv_uzleti_terv', documentTitle: 'Terv_uzleti_terv' }]);
    expect(appPrint).not.toHaveBeenCalled();
    expect(Print.printToFileAsync).not.toHaveBeenCalled();
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });

  it('gives the tab its title back, after a failed print too', async () => {
    const done = generateAndSharePDF(HTML, 'a.pdf');
    frames[0].onload();
    await done;
    expect(page.title).toBe('Akcióterv | P-Search');

    printFails = true;
    const failed = generateAndSharePDF(HTML, 'a.pdf');
    frames[0].onload();
    await expect(failed).rejects.toThrow('print blocked');
    expect(page.title).toBe('Akcióterv | P-Search');
  });

  it('a script in the document cannot run, but the document can be printed', async () => {
    const done = generateAndSharePDF(HTML, 'a.pdf');
    frames[0].onload();
    await done;
    expect(frames[0].attributes.sandbox.split(' ').sort()).toEqual(['allow-modals', 'allow-same-origin']);
  });

  it('the frame is off the screen, but not display:none, and the next print replaces it', async () => {
    for (const html of [HTML, '<h1>Második</h1>']) {
      const done = generateAndSharePDF(html, 'a.pdf');
      frames[0].onload();
      await done;
    }
    expect(printed.map((x) => x.html)).toEqual([HTML, '<h1>Második</h1>']);
    expect(frames).toHaveLength(1);
    expect(frames[0].style).toMatchObject({ position: 'fixed', left: '-10000px' });
    expect(frames[0].style.display).toBeUndefined();
    expect(frames[0].attributes['aria-hidden']).toBe('true');
  });
});
