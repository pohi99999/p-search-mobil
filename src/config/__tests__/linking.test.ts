// Round 12-18 (web review, item 4): the web addresses of the screens. The browser's own history was measured on the web
// build (the PR lists it); these hold what an address may and may not carry.
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { linking, SCREEN_PATHS } from '../linking';
import { SCREEN_TITLES } from '../screenTitles';

const ID = '00000000-0000-4000-8000-000000000100';
type Route = { name: string; params?: object };
const pathOf = (...routes: Route[]) => linking.getPathFromState!({ index: routes.length - 1, routes } as never, linking.config as never);
const routesOf = (path: string) => linking.getStateFromPath!(path, linking.config as never)?.routes.map(({ name, params }) => (params ? { name, params } : { name }));
const HOME: Route = { name: 'Home' };

describe('web addresses', () => {
  it('every screen has one, all different, none the home address but the home screen', () => {
    expect(Object.keys(SCREEN_PATHS).sort()).toEqual(Object.keys(SCREEN_TITLES).sort());
    const firstParts = Object.values(SCREEN_PATHS).map((p) => p.split('/')[0]);
    expect(new Set(firstParts).size).toBe(firstParts.length);
    expect(firstParts.filter((p) => p === '')).toHaveLength(1);
  });

  it('none is the name of a page in public/ or of a redirect in vercel.json: the host would answer instead of the app', () => {
    const root = join(__dirname, '..', '..', '..');
    const pages = readdirSync(join(root, 'public')).map((f) => f.replace(/\.html$/, ''));
    const redirects = (JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).redirects as { source: string }[]).map((r) => r.source.slice(1));
    const taken = [...pages, ...redirects];
    expect(taken).toContain('adatvedelem');
    expect(Object.values(SCREEN_PATHS).map((p) => p.split('/')[0]).filter((p) => taken.includes(p))).toEqual([]);
  });

  // Measured live on 2026-12-24: every address but "/" was a 404 when opened or refreshed. With cleanUrls the host serves
  // index.html as "/" only, and a rewrite to "/index.html" found nothing.
  it('the host serves the app at every address, and no page in place of a missing file', () => {
    const host = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'vercel.json'), 'utf8')) as {
      cleanUrls: boolean;
      rewrites: { source: string; destination: string }[];
    };
    expect(host.cleanUrls).toBe(true);
    expect(host.rewrites.map((r) => r.destination)).toEqual(['/']);
    const served = (path: string) => new RegExp(`^${host.rewrites[0].source}$`).test(path);
    const addresses = Object.values(SCREEN_PATHS).flatMap((p) => {
      const [screen, param] = p.split('/');
      return param ? [`/${screen}`, `/${screen}/${ID}`, `/${screen}/kiiras-${ID}`] : [`/${screen}`];
    });
    expect(addresses).toContain(`/akcioterv/${ID}`);
    expect(addresses.filter((p) => !served(p))).toEqual([]);
    // A script asked for by a page opened before a release: HTML in its place would break the page without a word.
    const files = ['/_expo/static/js/web/index-0.js', '/_expo/static/js/web/index-0', '/assets/node_modules/x/icon.png', '/favicon.ico', '/robots.txt'];
    expect(files.filter(served)).toEqual([]);
  });

  it('a screen opened from its address has the home screen under it, so its back arrow works', () => {
    expect(routesOf('/')).toEqual([HOME]);
    expect(routesOf('/beallitasok')).toEqual([HOME, { name: 'Settings' }]);
    expect(routesOf('/dokumentumok')).toEqual([HOME, { name: 'DocumentUpload' }]);
    expect(routesOf('/sajat-palyazataim')).toEqual([HOME, { name: 'FollowedGrants' }]);
    expect(routesOf('/palyazatok')).toEqual([HOME, { name: 'AllGrants' }]);
    expect(routesOf('/elofizetes')).toEqual([HOME, { name: 'Paywall' }]);
    expect(routesOf(`/akcioterv/${ID}`)).toEqual([HOME, { name: 'ActionPlan', params: { matchId: ID } }]);
    expect(routesOf('/akcioterv')).toEqual([HOME, { name: 'ActionPlan', params: {} }]);
    expect(routesOf(`/copilot/${ID}`)).toEqual([HOME, { name: 'CopilotChat', params: { matchId: ID } }]);
    expect(routesOf('/copilot')).toEqual([HOME, { name: 'CopilotChat', params: {} }]);
  });

  it('an unknown address is no screen (the navigator then opens the home one)', () => {
    expect(routesOf('/nincs-ilyen')).toBeUndefined();
  });

  it('the details are addressed by the id of the match, not by the match itself', () => {
    const path = pathOf(HOME, { name: 'GrantDetail', params: { match: { id: ID, grants: { title: 'Titkos terv' } }, rank: 3 } });
    expect(path).toBe(`/palyazat/${ID}`);
    expect(routesOf(path)).toEqual([HOME, { name: 'GrantDetail', params: { match: ID } }]);
    // and opened from there it keeps the same address
    expect(pathOf(HOME, { name: 'GrantDetail', params: { match: ID } })).toBe(path);
  });

  it('no other parameter gets into an address', () => {
    expect(pathOf({ name: 'Home', params: { search: 'idle' } })).toBe('/');
    expect(pathOf(HOME, { name: 'ActionPlan', params: { matchId: ID, create: true, deadline: '2027-01-01' } })).toBe(`/akcioterv/${ID}`);
    expect(pathOf(HOME, { name: 'CopilotChat', params: { matchId: undefined } })).toBe('/copilot');
    expect(pathOf(HOME, { name: 'Paywall', params: { source: 'grant_detail', grantTitle: 'KKV pályázat', matchId: ID } })).toBe('/elofizetes');
  });

  it('an address cannot start an AI run: its query is dropped', () => {
    expect(routesOf('/?search=true')).toEqual([HOME]);
    expect(routesOf(`/akcioterv/${ID}?create=true`)).toEqual([HOME, { name: 'ActionPlan', params: { matchId: ID } }]);
  });

  it('the profile address edits the stored profile; the first filling keeps the home address, so a refresh decides again', () => {
    expect(pathOf(HOME, { name: 'Onboarding', params: { edit: true } })).toBe('/cegprofil');
    expect(routesOf('/cegprofil')).toEqual([HOME, { name: 'Onboarding', params: { edit: true } }]);
    expect(pathOf({ name: 'Onboarding' })).toBe('/');
  });
});
