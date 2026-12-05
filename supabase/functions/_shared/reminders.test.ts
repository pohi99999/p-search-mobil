import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { budapestDay, daysBetween, deadlineReminders, isReminderSlot, reminderKey, reminderSubject, renderReminder, trialReminder } from './reminders.ts';
import type { DigestGrant } from './digest.ts';

// 2026-12-05 07:10 Budapest (UTC+1 in winter)
const NOW = new Date('2026-12-05T06:10:00Z');
// A deadline as the grants table stores it: Budapest midnight of the day, in UTC.
const midnight = (day: string) => new Date(new Date(`${day}T00:00:00Z`).getTime() - 3600000).toISOString();
const grant = (id: string, day: string | null, extra: Partial<DigestGrant> = {}): DigestGrant => ({
  id, title: `Pályázat ${id}`, amount_min: 1_000_000, amount_max: 10_000_000, deadline: day ? midnight(day) : null, ...extra,
});

Deno.test('budapestDay and daysBetween use the Budapest calendar', () => {
  assertEquals(budapestDay(new Date('2026-12-04T23:30:00Z')), '2026-12-05');
  assertEquals(budapestDay(new Date('2026-07-04T22:30:00Z')), '2026-07-05'); // summer time, UTC+2
  assertEquals(daysBetween('2026-12-05', '2026-12-19'), 14);
  assertEquals(daysBetween('2027-03-27', '2027-03-29'), 2); // across the spring clock change
});

Deno.test('deadline: the 14-day reminder within 14 days, the 3-day one within 3, nothing further out or past', () => {
  const items = deadlineReminders([
    grant('far', '2026-12-20'), // 15 days
    grant('d14', '2026-12-19'), // 14
    grant('d10', '2026-12-15'), // 10: followed late, still one reminder
    grant('d4', '2026-12-09'), // 4
    grant('d3', '2026-12-08'), // 3
    grant('d0', '2026-12-05'), // today: still open
    grant('past', '2026-12-04'),
    grant('none', null),
  ], new Set(), NOW);
  assertEquals(items.map((i) => [i.grant!.id, i.kind, i.daysLeft]), [
    ['d0', 'deadline_3', 0],
    ['d3', 'deadline_3', 3],
    ['d4', 'deadline_14', 4],
    ['d10', 'deadline_14', 10],
    ['d14', 'deadline_14', 14],
  ]);
});

Deno.test('deadline: each reminder once per grant and deadline day; a moved deadline is a new one', () => {
  const g = grant('g', '2026-12-15');
  const [first] = deadlineReminders([g], new Set(), NOW);
  assertEquals(reminderKey(first), `deadline_14:g:2026-12-15`);
  assertEquals(deadlineReminders([g], new Set([reminderKey(first)]), NOW), []);
  // the 14-day one was sent; 3 days before, the 3-day one still comes
  const later = new Date('2026-12-12T06:10:00Z');
  assertEquals(deadlineReminders([g], new Set([reminderKey(first)]), later).map((i) => i.kind), ['deadline_3']);
  // the kiíró moved the deadline: new ref, new reminder
  assertEquals(deadlineReminders([grant('g', '2026-12-17')], new Set([reminderKey(first)]), NOW).map(reminderKey), ['deadline_14:g:2026-12-17']);
});

Deno.test('deadline: closed at the source, not financial, or listed twice: no reminder / one reminder', () => {
  assertEquals(deadlineReminders([grant('c', '2026-12-10', { source_closed_at: '2026-12-01T00:00:00Z' })], new Set(), NOW), []);
  assertEquals(deadlineReminders([grant('n', '2026-12-10', { title: 'Klaszter tagság', amount_min: null, amount_max: null })], new Set(), NOW), []);
  assertEquals(deadlineReminders([grant('t', '2026-12-10', { title: 'Technikai segítségnyújtás' })], new Set(), NOW), []);
  assertEquals(deadlineReminders([grant('x', '2026-12-10'), grant('x', '2026-12-10')], new Set(), NOW).length, 1);
});

Deno.test('trial: a running trial ending within 2 days, once per end day; not for Pro, not after the end', () => {
  const ends = '2026-12-07T13:48:54.832Z'; // 2 days
  const t = trialReminder({ subscription_tier: 'free', trial_ends_at: ends }, new Set(), NOW)!;
  assertEquals([t.kind, t.ref, t.daysLeft], ['trial_end', '2026-12-07', 2]);
  assertEquals(trialReminder({ subscription_tier: 'free', trial_ends_at: ends }, new Set([reminderKey(t)]), NOW), null);
  assertEquals(trialReminder({ subscription_tier: 'free', trial_ends_at: '2026-12-08T13:48:54Z' }, new Set(), NOW), null, '3 days: too early');
  assertEquals(trialReminder({ subscription_tier: 'pro', trial_ends_at: ends }, new Set(), NOW), null, 'bought Pro');
  assertEquals(trialReminder({ subscription_tier: 'free', trial_ends_at: '2026-12-05T05:00:00Z' }, new Set(), NOW), null, 'already ended');
  assertEquals(trialReminder({ subscription_tier: 'free', trial_ends_at: null }, new Set(), NOW), null);
  assertEquals(trialReminder({ subscription_tier: 'free', trial_ends_at: '2026-12-05T20:00:00Z' }, new Set(), NOW)!.daysLeft, 0, 'ends tonight');
});

Deno.test('the send slot is 07:xx in Budapest, winter and summer', () => {
  assert(isReminderSlot(new Date('2026-12-05T06:00:00Z')));
  assert(!isReminderSlot(new Date('2026-12-05T05:00:00Z')));
  assert(isReminderSlot(new Date('2026-07-05T05:00:00Z')));
  assert(!isReminderSlot(new Date('2026-07-05T06:00:00Z')));
});

Deno.test('the text: subject by content, the deadline line, the trial paragraph with the free caps, unsubscribe', () => {
  const d = deadlineReminders([grant('a', '2026-12-08')], new Set(), NOW);
  assertEquals(reminderSubject(d), 'P-Search: 3 nap múlva lejár egy követett pályázat határideje');
  const two = deadlineReminders([grant('a', '2026-12-08'), grant('b', '2026-12-15')], new Set(), NOW);
  assertEquals(reminderSubject(two), 'P-Search: közelgő határidők a követett pályázataidnál');
  const t = trialReminder({ subscription_tier: 'free', trial_ends_at: '2026-12-05T20:00:00Z' }, new Set(), NOW)!;
  assertEquals(reminderSubject([t]), 'P-Search: ma lejár a Pro-próbád');
  assertEquals(reminderSubject([...d, t]), 'P-Search: határidő-emlékeztető');

  const out = renderReminder({ companyName: 'Teszt <Kft>', items: [...two, t], appUrl: 'https://app.example', unsubscribeUrl: 'https://u.example/x?u=1&t=2' });
  assert(out.text.startsWith('Kedves Teszt <Kft> csapata!'));
  assert(out.text.includes('- Pályázat a: beadási határidő 2026. 12. 08. (még 3 nap)'));
  assert(out.text.includes('napi 3 keresés, napi 5 Copilot-üzenet'));
  assert(out.text.includes('A Pro-próbád ma lejár (2026. 12. 05. 21:00).'));
  assert(out.text.endsWith('Leiratkozás egy kattintással: https://u.example/x?u=1&t=2'));
  assert(out.html.includes('Kedves Teszt &lt;Kft&gt; csapata!'), 'html escaped');
  assert(out.html.includes('href="https://u.example/x?u=1&amp;t=2"'));
  assert(!/[—]/.test(out.text + out.subject), 'no em dash');
});

// Ellenőr 10566 R24: the grant title comes from a third party (the grants table), so the HTML line must be escaped.
Deno.test('the grant title is escaped in the HTML, plain in the text', () => {
  const [item] = deadlineReminders([grant('x', '2026-12-08', { title: '<b>"Zöld" & Társa</b>' })], new Set(), NOW);
  const out = renderReminder({ companyName: null, items: [item], appUrl: 'https://app.example', unsubscribeUrl: 'https://u.example/x' });
  assert(out.html.includes('&lt;b&gt;&quot;Zöld&quot; &amp; Társa&lt;/b&gt;: beadási határidő'), out.html);
  assert(!out.html.includes('<b>'));
  assert(out.text.includes('<b>"Zöld" & Társa</b>: beadási határidő'));
});
