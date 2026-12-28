const FRAME_ID = 'print-document';

/**
 * Opens the browser's print dialog ("Save as PDF") with the given document. expo-print's web version ignores the
 * HTML and prints the visible screen. The document gets a frame of its own, where its scripts cannot run.
 */
export function printDocument(html: string, fileName: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // The last frame stays until the next print: print() may return while the dialog is still open.
    document.getElementById(FRAME_ID)?.remove();
    const frame = document.createElement('iframe');
    frame.id = FRAME_ID;
    frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    // Off the screen, not display:none, which some browsers print as an empty page.
    Object.assign(frame.style, { position: 'fixed', left: '-10000px', top: '0', width: '794px', height: '1123px', border: '0' });
    frame.onload = () => {
      // The tab's title is the name offered for the file, the document's own title goes to the top of the pages.
      const name = fileName.replace(/\.pdf$/, '');
      const tabTitle = document.title;
      document.title = name;
      // One step later: the browser has not taken the new title over yet (measured in Chrome).
      setTimeout(() => {
        try {
          frame.contentDocument!.title = name;
          frame.contentWindow!.print();
          resolve();
        } catch (error) {
          reject(error);
        } finally {
          document.title = tabTitle;
        }
      }, 0);
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}
