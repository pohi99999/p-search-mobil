// The public account-deletion page (public/fiok-torlese.html, the URL given to Google Play). P-Search kör 12-03
// (Marveen 10136): the way without the app is the browser (sign in, Settings, Fiók törlése), not a mailto to a
// personal address; and a Pro user is told that deleting the account does not cancel the Play subscription.
import { readFileSync } from 'fs';
import { join } from 'path';

const page = readFileSync(join(__dirname, '..', 'public', 'fiok-torlese.html'), 'utf8');
const [hu, en] = page.split('<section id="en"');

describe('public/fiok-torlese.html', () => {
  it('no mailto and no gmail.com address on the deletion page', () => {
    expect(page).not.toMatch(/mailto:/i);
    expect(page).not.toMatch(/@gmail\.com/i);
  });

  it('both languages give the browser way: the web app, sign-in, Settings, the delete card, the forgotten password', () => {
    for (const part of [hu, en]) {
      expect(part).toContain('href="https://p-search-mobil.vercel.app"');
      expect(part).toMatch(/Fiók törlése/);
      expect(part).toMatch(/Elfelejtett jelszó\?/);
    }
    expect(hu).toMatch(/<h2>2\. Törlés az alkalmazás nélkül, a böngészőben<\/h2>/);
    expect(en).toMatch(/<h2>2\. Without the app, in a browser<\/h2>/);
  });

  it('both languages warn that deleting the account does not cancel the Play subscription, with the Play link', () => {
    const playLink = 'https://play.google.com/store/account/subscriptions?sku=psearch_pro_monthly&amp;package=com.pohankaestarsa.psearch';
    expect(hu).toContain(playLink);
    expect(en).toContain(playLink);
    expect(hu).toMatch(/nem mondja le a Google Play-előfizetést/);
    expect(en).toMatch(/does not cancel a Google Play subscription/);
  });

  it('the in-app steps and the "what we delete / keep" parts are still there', () => {
    expect(hu).toMatch(/<h2>1\. Törlés az alkalmazásban<\/h2>/);
    expect(hu).toMatch(/<h2>3\. Mit törlünk<\/h2>/);
    expect(hu).toMatch(/<h2>4\. Mit őrzünk meg, és meddig<\/h2>/);
    expect(en).toMatch(/<h2>1\. In the app<\/h2>/);
  });
});
