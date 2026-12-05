import type { TextStyle } from 'react-native';
import type { DeadlineTone } from './deadline';

// One deadline look across the app (round 12-09, Lumen 10526): the grant card's pill (MatchCard) and the
// action-plan step's due date (TaskItem) use these, so the two never drift apart.
// Contrast on the white card: #B71C1C 6.57:1, #A15C00 5.19:1 (amber, apart from the red), #424242 10.4:1, #616161 6.19:1.
// UX round 2026-12-03: on the label backgrounds below each stays at least 4.5:1 (MatchCard test).
export const DEADLINE_PILL_BG = { expired: '#FDECEA', soon: '#FFF8EC', normal: '#F1F3F5', unknown: '#F1F3F5' } as const;

export const DEADLINE_TEXT: Record<DeadlineTone, TextStyle & { color: string }> = {
  expired: { color: '#B71C1C', fontWeight: 'bold' },
  soon: { color: '#A15C00', fontWeight: 'bold' },
  normal: { color: '#424242' },
  unknown: { color: '#616161', fontWeight: 'normal' },
};

/** The calendar icon of the pill: crossed out once the date has passed. */
export const deadlineIcon = (tone: DeadlineTone): string => (tone === 'expired' ? 'calendar-remove' : 'calendar-clock');
