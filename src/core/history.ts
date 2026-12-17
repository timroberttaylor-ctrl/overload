/**
 * History and records, organised so they can be taken in at a glance:
 * movement groups for lifts, week buckets for the log, records found session by session,
 * and the trend of a lift over recent weeks. Pure functions.
 */
import { addDays, parseIsoDate, weekStart } from './dates';
import { estimate1RM } from './overload';
import { findPRs, type DatedSet, type PR } from './records';
import { groupOf } from './volume';

export type MovementGroup = 'Push' | 'Pull' | 'Legs' | 'Core & other';
export const MOVEMENT_GROUPS: MovementGroup[] = ['Push', 'Pull', 'Legs', 'Core & other'];

/** Push / pull / legs from the movement pattern; isolation lifts go by their main muscle. */
export function movementGroup(pattern: string, primaryMuscle: string): MovementGroup {
  if (pattern === 'push_h' || pattern === 'push_v') return 'Push';
  if (pattern === 'pull_h' || pattern === 'pull_v') return 'Pull';
  if (pattern === 'squat' || pattern === 'hinge' || pattern === 'lunge') return 'Legs';
  if (pattern === 'core' || pattern === 'carry') return 'Core & other';
  const g = groupOf(primaryMuscle);
  if (g === 'chest' || g === 'shoulders' || g === 'triceps') return primaryMuscle === 'rear delts' ? 'Pull' : 'Push';
  if (g === 'back' || g === 'biceps') return 'Pull';
  if (g === 'quads' || g === 'hamstrings' || g === 'glutes' || g === 'calves') return 'Legs';
  if (['adductors', 'abductors', 'hip flexors'].includes(primaryMuscle)) return 'Legs';
  return 'Core & other';
}

export type TimedSet = DatedSet & { exerciseId: string; startedAt: number };

/**
 * Records set in each workout, worked out the same way as the PR toast and the summary
 * (findPRs against everything earlier). Keyed by session id; each entry names the exercise.
 */
export function recordsBySession(sets: TimedSet[]): Map<string, { exerciseId: string; pr: PR }[]> {
  const out = new Map<string, { exerciseId: string; pr: PR }[]>();
  const byExercise = new Map<string, TimedSet[]>();
  for (const s of sets) byExercise.set(s.exerciseId, [...(byExercise.get(s.exerciseId) ?? []), s]);
  for (const [exerciseId, list] of byExercise) {
    const sessions = new Map<string, { at: number; sets: TimedSet[] }>();
    for (const s of list) {
      const e = sessions.get(s.sessionId) ?? { at: s.startedAt, sets: [] };
      e.sets.push(s);
      sessions.set(s.sessionId, e);
    }
    const ordered = [...sessions.entries()].sort((a, b) => a[1].at - b[1].at);
    const previous: DatedSet[] = [];
    for (const [sessionId, { sets: cur }] of ordered) {
      for (const pr of findPRs(previous, cur)) out.set(sessionId, [...(out.get(sessionId) ?? []), { exerciseId, pr }]);
      previous.push(...cur);
    }
  }
  return out;
}

/** "This week", "Last week", or the date range ("1–7 Dec", "29 Dec – 4 Jan"). */
export function weekLabel(start: string, today: string): string {
  const thisWeek = weekStart(today);
  if (start === thisWeek) return 'This week';
  if (start === addDays(thisWeek, -7)) return 'Last week';
  const a = parseIsoDate(start);
  const b = parseIsoDate(addDays(start, 6));
  const month = (d: Date) => d.toLocaleDateString('en-AU', { month: 'short' });
  const sameYear = start.slice(0, 4) === today.slice(0, 4);
  const year = sameYear ? '' : ` ${b.getFullYear()}`;
  return a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ${month(b)}${year}` : `${a.getDate()} ${month(a)} – ${b.getDate()} ${month(b)}${year}`;
}

/** "December", or "December 2025" outside the current year. */
export function monthLabel(date: string, today: string): string {
  const d = parseIsoDate(date);
  return d.toLocaleDateString('en-AU', date.slice(0, 4) === today.slice(0, 4) ? { month: 'long' } : { month: 'long', year: 'numeric' });
}

export type TrendPoint = { date: string; e1rmKg: number };

/**
 * How a lift has moved over the last `days`: the latest estimated 1RM against the first
 * session in the window (or the last one before it). Null with fewer than two sessions.
 */
export function trend(points: TrendPoint[], today: string, days = 56): { changePct: number; fromKg: number; toKg: number } | null {
  const chron = [...points].filter((p) => p.e1rmKg > 0).sort((a, b) => a.date.localeCompare(b.date));
  if (chron.length < 2) return null;
  const since = addDays(today, -days);
  const before = chron.filter((p) => p.date < since);
  const inWindow = chron.filter((p) => p.date >= since);
  if (!inWindow.length) return null;
  const from = before.length ? before[before.length - 1] : inWindow[0];
  const to = inWindow[inWindow.length - 1];
  if (from === to) return null;
  return { changePct: Math.round(((to.e1rmKg - from.e1rmKg) / from.e1rmKg) * 100), fromKg: from.e1rmKg, toKg: to.e1rmKg };
}

/** Best estimated 1RM of a set list (helper for summaries). */
export function sessionE1rm(sets: { weightKg: number; reps: number; rpe?: number | null }[]): number {
  return sets.reduce((m, s) => Math.max(m, estimate1RM(s.weightKg, s.reps, s.rpe)), 0);
}

/** Short words for a record, for lists: "Heaviest set", "Best est. 1RM", "Rep record at 100 kg". */
export function recordLabel(pr: PR, fmt: (kg: number) => string): { title: string; value: string; gain: string } {
  switch (pr.kind) {
    case 'e1rm':
      return { title: 'Best est. 1RM', value: fmt(pr.valueKg), gain: pr.previousKg != null ? `+${fmt(pr.valueKg - pr.previousKg)}` : '' };
    case 'weight':
      return { title: 'Heaviest set', value: `${fmt(pr.valueKg)} × ${pr.set.reps}`, gain: pr.previousKg != null ? `+${fmt(pr.valueKg - pr.previousKg)}` : '' };
    case 'reps_at_weight':
      return { title: `Rep record at ${fmt(pr.weightKg)}`, value: `${fmt(pr.weightKg)} × ${pr.reps}`, gain: pr.previousReps != null ? `+${pr.reps - pr.previousReps} rep${pr.reps - pr.previousReps === 1 ? '' : 's'}` : '' };
  }
}
