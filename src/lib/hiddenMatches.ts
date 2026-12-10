// Round 12-10 (Péter: three of the four matches on top were ones already marked "Nem releváns"). Pure module.
import type { FeedbackValue } from './matchFeedbackStore';

interface Row {
  id: string;
  feedback?: FeedbackValue;
}

/** The answer given in this session wins over the loaded one; null there means it was taken back. */
export function isRejected(row: Row, answers: ReadonlyMap<string, FeedbackValue>): boolean {
  const given = answers.get(row.id);
  return (given !== undefined ? given : row.feedback) === 'not_relevant';
}

export function rejectedIds(rows: Row[], answers: ReadonlyMap<string, FeedbackValue>): ReadonlySet<string> {
  return new Set(rows.filter((r) => isRejected(r, answers)).map((r) => r.id));
}

export interface HiddenSplit<T> {
  /** What the list draws: the visible matches, and in their place the ones rejected since the list was loaded. */
  listed: T[];
  /** Counted, filtered, and named in the summaries: only the ones not rejected. */
  visible: T[];
  /** Under "Elrejtettek". */
  hidden: T[];
}

/** `settled`: the matches already under "Elrejtettek"; a match rejected later keeps its place until the next load. */
export function splitHidden<T extends Row>(rows: T[], answers: ReadonlyMap<string, FeedbackValue>, settled: ReadonlySet<string>): HiddenSplit<T> {
  const hidden = rows.filter((r) => isRejected(r, answers) && settled.has(r.id));
  const away = new Set(hidden.map((r) => r.id));
  return {
    listed: rows.filter((r) => !away.has(r.id)),
    visible: rows.filter((r) => !isRejected(r, answers)),
    hidden,
  };
}
