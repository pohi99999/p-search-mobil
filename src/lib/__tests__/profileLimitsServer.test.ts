// The Copilot's server function writes the company's two numbers too (supabase/functions/_shared/chat-profile.ts).
// It cannot import the app's module, so it has its own copy of the limits; this keeps the two in step.
import { readFileSync } from 'fs';
import { join } from 'path';
import { MAX_EMPLOYEES, MAX_FORINT_DIGITS } from '../profileCompleteness';

describe("the server's copy of the company number limits", () => {
  it('is the same two numbers as the forms have', () => {
    const server = readFileSync(join(__dirname, '../../../supabase/functions/_shared/chat-profile.ts'), 'utf8');
    const said = (name: string) => Number((new RegExp(`^export const ${name} = ([0-9_]+);$`, 'm').exec(server)?.[1] ?? '').replace(/_/g, ''));
    expect([said('MAX_EMPLOYEES'), said('MAX_FORINT_DIGITS')]).toEqual([MAX_EMPLOYEES, MAX_FORINT_DIGITS]);
  });
});
