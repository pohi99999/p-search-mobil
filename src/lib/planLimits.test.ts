import fs from 'fs';
import path from 'path';
import { FREE_DAILY_COPILOT_MESSAGES, FREE_DAILY_SEARCHES, FREE_FOLLOW_LIMIT } from './planLimits';

jest.mock('./supabase', () => ({ supabase: {} }));

// The paywall table must say what the server enforces: read the server's constants from its source.
describe('planLimits', () => {
  const server = fs.readFileSync(path.join(__dirname, '../../supabase/functions/_shared/entitlement.ts'), 'utf8');
  const cap = (name: string) => Number((server.match(new RegExp(`export const ${name} = (\\d+);`)) || [])[1]);

  it('the free daily search and Copilot numbers equal the server caps', () => {
    expect(FREE_DAILY_SEARCHES).toBe(cap('FREE_DAILY_SEARCH_CAP'));
    expect(FREE_DAILY_COPILOT_MESSAGES).toBe(cap('FREE_DAILY_CHAT_CAP'));
  });

  it('the free follow limit equals the one followedGrants enforces', () => {
    expect(FREE_FOLLOW_LIMIT).toBe(require('./followedGrants').FREE_FOLLOW_LIMIT);
  });
});
