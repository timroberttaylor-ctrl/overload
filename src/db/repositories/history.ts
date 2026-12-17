/**
 * Read models for the Progress tab (Overview / Lifts / Log) and a lift's own page.
 * One query loads every logged working set; everything else is worked out in memory.
 */
import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';

import { addDays, weekStart } from '@/core/dates';
import { movementGroup, MOVEMENT_GROUPS, recordsBySession, sessionE1rm, trend, type MovementGroup, type TimedSet } from '@/core/history';
import type { PR } from '@/core/records';

import { exercises, sessions, setLogs } from '../schema';
import type { DB } from '../types';

const DONE = ['completed', 'partial'] as const;

type Row = TimedSet & { name: string; pattern: string; primaryMuscle: string; sessionName: string; endedAt: number | null };

function loggedSets(db: DB): Row[] {
  return db
    .select({ l: setLogs, s: sessions, e: exercises })
    .from(setLogs)
    .innerJoin(sessions, eq(setLogs.sessionId, sessions.id))
    .innerJoin(exercises, eq(setLogs.exerciseId, exercises.id))
    .where(and(eq(setLogs.completed, true), isNull(setLogs.deletedAt), ne(setLogs.setType, 'warmup'), inArray(sessions.status, [...DONE]), isNull(sessions.deletedAt)))
    .orderBy(asc(sessions.startedAt), asc(setLogs.exerciseOrder), asc(setLogs.setIndex))
    .all()
    .filter(({ l }) => l.weightKg != null && l.reps != null)
    .map(({ l, s, e }) => ({
      weightKg: l.weightKg!,
      reps: l.reps!,
      rpe: l.rpe,
      date: s.date,
      sessionId: s.id,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      sessionName: s.name,
      exerciseId: e.id,
      name: e.name,
      pattern: e.pattern,
      primaryMuscle: e.primaryMuscle,
    }));
}

export type RecordItem = { sessionId: string; date: string; exerciseId: string; exerciseName: string; pr: PR };

/** One record per exercise per workout: the headline (heaviest > rep record > 1RM). */
function headline(prs: { exerciseId: string; pr: PR }[]): { exerciseId: string; pr: PR }[] {
  const rank = (p: PR) => (p.kind === 'weight' ? 0 : p.kind === 'reps_at_weight' ? 1 : 2);
  const best = new Map<string, { exerciseId: string; pr: PR }>();
  for (const x of prs) {
    const cur = best.get(x.exerciseId);
    if (!cur || rank(x.pr) < rank(cur.pr)) best.set(x.exerciseId, x);
  }
  return [...best.values()];
}

export type LiftRow = {
  exerciseId: string;
  name: string;
  group: MovementGroup;
  e1rmKg: number;
  lastDate: string;
  /** Estimated 1RM of the last (up to) 8 sessions, oldest first */
  spark: number[];
  /** Change over the last 8 weeks, whole percent; null if there's nothing to compare */
  changePct: number | null;
};

export type WeekDay = { date: string; label: string; state: 'done' | 'today' | 'rest' | 'future' };

export type Overview = {
  week: WeekDay[];
  weekWorkouts: number;
  weekSets: number;
  weekVolumeKg: number;
  weekRecords: number;
  /** Latest first, last 30 days */
  records: RecordItem[];
  /** Biggest 8-week gains */
  movers: LiftRow[];
};

export type LogSession = { id: string; date: string; name: string; exercises: string[]; sets: number; volumeKg: number; minutes: number | null; records: number; status: string };
export type LogWeek = { start: string; sessions: LogSession[]; sets: number; volumeKg: number; records: number };

export type History = { overview: Overview; lifts: { group: MovementGroup; lifts: LiftRow[] }[]; log: LogWeek[] };

/** Everything the Progress tab shows, from one read of the log. */
export function progressHistory(db: DB, today: string): History {
  const rows = loggedSets(db);
  const prs = recordsBySession(rows);

  // Sessions
  const bySession = new Map<string, Row[]>();
  for (const r of rows) bySession.set(r.sessionId, [...(bySession.get(r.sessionId) ?? []), r]);
  const statusRows = db
    .select({ id: sessions.id, status: sessions.status })
    .from(sessions)
    .where(and(inArray(sessions.status, [...DONE]), isNull(sessions.deletedAt)))
    .all();
  const status = new Map(statusRows.map((s) => [s.id, s.status]));
  const sessionList: LogSession[] = [...bySession.entries()]
    .map(([id, rs]) => ({
      id,
      date: rs[0].date,
      name: rs[0].sessionName,
      exercises: [...new Set(rs.map((r) => r.name))],
      sets: rs.length,
      volumeKg: rs.reduce((n, r) => n + r.weightKg * r.reps, 0),
      minutes: rs[0].endedAt ? Math.max(1, Math.round((rs[0].endedAt - rs[0].startedAt) / 60000)) : null,
      records: headline(prs.get(id) ?? []).length,
      status: status.get(id) ?? 'completed',
      startedAt: rs[0].startedAt,
    }))
    .sort((a, b) => b.startedAt - a.startedAt)
    .map(({ startedAt: _s, ...x }) => x);

  // Log, grouped by week (Monday start), newest first
  const weeks = new Map<string, LogWeek>();
  for (const s of sessionList) {
    const k = weekStart(s.date);
    const w = weeks.get(k) ?? { start: k, sessions: [], sets: 0, volumeKg: 0, records: 0 };
    w.sessions.push(s);
    w.sets += s.sets;
    w.volumeKg += s.volumeKg;
    w.records += s.records;
    weeks.set(k, w);
  }
  const log = [...weeks.values()].sort((a, b) => b.start.localeCompare(a.start));

  // Lifts: per exercise, session e1RMs
  const perEx = new Map<string, { name: string; group: MovementGroup; points: { sessionId: string; date: string; e1rmKg: number }[] }>();
  for (const [sessionId, rs] of bySession) {
    const byEx = new Map<string, Row[]>();
    for (const r of rs) byEx.set(r.exerciseId, [...(byEx.get(r.exerciseId) ?? []), r]);
    for (const [exId, sets] of byEx) {
      const e = perEx.get(exId) ?? { name: sets[0].name, group: movementGroup(sets[0].pattern, sets[0].primaryMuscle), points: [] };
      e.points.push({ sessionId, date: sets[0].date, e1rmKg: sessionE1rm(sets) });
      perEx.set(exId, e);
    }
  }
  const liftRows: LiftRow[] = [...perEx.entries()].map(([exerciseId, e]) => {
    const chron = [...e.points].sort((a, b) => a.date.localeCompare(b.date));
    const tr = trend(chron, today);
    return {
      exerciseId,
      name: e.name,
      group: e.group,
      e1rmKg: chron[chron.length - 1].e1rmKg,
      lastDate: chron[chron.length - 1].date,
      spark: chron.slice(-8).map((p) => p.e1rmKg),
      changePct: tr ? tr.changePct : null,
    };
  });
  const lifts = MOVEMENT_GROUPS.map((group) => ({ group, lifts: liftRows.filter((l) => l.group === group).sort((a, b) => b.lastDate.localeCompare(a.lastDate) || a.name.localeCompare(b.name)) })).filter((g) => g.lifts.length);

  // Overview
  const mon = weekStart(today);
  const doneDates = new Set(sessionList.map((s) => s.date));
  const week: WeekDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(mon, i);
    const label = ['M', 'T', 'W', 'T', 'F', 'S', 'S'][i];
    const state = doneDates.has(date) ? 'done' : date === today ? 'today' : date > today ? 'future' : 'rest';
    return { date, label, state };
  });
  const thisWeek = weeks.get(mon);
  const since = addDays(today, -30);
  const names = new Map([...perEx.entries()].map(([id, e]) => [id, e.name]));
  const records: RecordItem[] = sessionList
    .filter((s) => s.date >= since)
    .flatMap((s) => headline(prs.get(s.id) ?? []).map((x) => ({ sessionId: s.id, date: s.date, exerciseId: x.exerciseId, exerciseName: names.get(x.exerciseId) ?? '', pr: x.pr })));
  const movers = liftRows
    .filter((l) => l.changePct != null && l.changePct > 0)
    .sort((a, b) => b.changePct! - a.changePct!)
    .slice(0, 3);

  return {
    overview: {
      week,
      weekWorkouts: thisWeek?.sessions.length ?? 0,
      weekSets: thisWeek?.sets ?? 0,
      weekVolumeKg: thisWeek?.volumeKg ?? 0,
      weekRecords: thisWeek?.records ?? 0,
      records,
      movers,
    },
    lifts,
    log,
  };
}

export type LiftSession = { sessionId: string; date: string; sets: { weightKg: number; reps: number; rpe: number | null }[]; e1rmKg: number; volumeKg: number; records: PR[] };

export type LiftHistory = {
  /** Oldest first */
  sessions: LiftSession[];
  bestE1rm: { valueKg: number; date: string } | null;
  heaviest: { weightKg: number; reps: number; date: string } | null;
  bestSession: { volumeKg: number; date: string } | null;
  /** Best weight for 1–12 reps */
  repBests: { reps: number; weightKg: number; date: string }[];
};

/** One lift's whole story: every session with its records, plus its bests. */
export function liftHistory(db: DB, exerciseId: string): LiftHistory {
  const rows = loggedSets(db).filter((r) => r.exerciseId === exerciseId);
  const prs = recordsBySession(rows);
  const bySession = new Map<string, Row[]>();
  for (const r of rows) bySession.set(r.sessionId, [...(bySession.get(r.sessionId) ?? []), r]);
  const list: LiftSession[] = [...bySession.entries()]
    .map(([sessionId, rs]) => ({
      sessionId,
      date: rs[0].date,
      at: rs[0].startedAt,
      sets: rs.map((r) => ({ weightKg: r.weightKg, reps: r.reps, rpe: r.rpe ?? null })),
      e1rmKg: sessionE1rm(rs),
      volumeKg: rs.reduce((n, r) => n + r.weightKg * r.reps, 0),
      records: (prs.get(sessionId) ?? []).map((x) => x.pr),
    }))
    .sort((a, b) => a.at - b.at)
    .map(({ at: _a, ...x }) => x);
  let bestE1rm: LiftHistory['bestE1rm'] = null;
  let bestSession: LiftHistory['bestSession'] = null;
  for (const s of list) {
    if (s.e1rmKg > 0 && (!bestE1rm || s.e1rmKg > bestE1rm.valueKg)) bestE1rm = { valueKg: s.e1rmKg, date: s.date };
    if (s.volumeKg > 0 && (!bestSession || s.volumeKg > bestSession.volumeKg)) bestSession = { volumeKg: s.volumeKg, date: s.date };
  }
  let heaviest: LiftHistory['heaviest'] = null;
  for (const r of rows) if (r.weightKg > 0 && (!heaviest || r.weightKg > heaviest.weightKg || (r.weightKg === heaviest.weightKg && r.reps > heaviest.reps))) heaviest = { weightKg: r.weightKg, reps: r.reps, date: r.date };
  const repBests: LiftHistory['repBests'] = [];
  for (let n = 1; n <= 12; n++) {
    const c = rows.filter((r) => r.reps >= n && r.weightKg > 0);
    if (!c.length) continue;
    const b = c.reduce((a, x) => (x.weightKg > a.weightKg ? x : a));
    repBests.push({ reps: n, weightKg: b.weightKg, date: b.date });
  }
  return { sessions: list, bestE1rm, heaviest, bestSession, repBests };
}
