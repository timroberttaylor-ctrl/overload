/**
 * Read models for the Progress tab (Overview / Lifts / Log) and a lift's own page.
 * One query loads every logged working set; everything else is worked out in memory.
 */
import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';

import { addDays, weekStart } from '@/core/dates';
import { movementGroup, MOVEMENT_GROUPS, recordsBySession, sessionE1rm, trend, type MovementGroup, type TimedSet } from '@/core/history';
import type { PR } from '@/core/records';

import { PLAN_LABEL } from '@/core/planner';

import { enrolments, exercises, sessions, setLogs } from '../schema';
import type { DB } from '../types';
import { cycleOrder } from './enrolments';
import { getWeekPlan } from './planner';
import { getTemplateDetail } from './programs';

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

// ---------------------------------------------------------------------------
// A program's own history: runs, week by week, main lifts and progression
// ---------------------------------------------------------------------------

export type ProgramRun = { id: string; startedOn: string; status: string; lastDate: string | null };
export type CellState = 'done' | 'partial' | 'missed' | 'upcoming';
export type ProgressionCell = { weightKg: number; reps: number; dir: 'up' | 'same' | 'down' | null; record: boolean } | null;

export type ProgramHistory = {
  runs: ProgramRun[];
  run: ProgramRun | null;
  totalWeeks: number;
  /** The week the run is in (or its last week, once finished) */
  currentWeek: number;
  /** Training days of the cycle, in the run's order */
  columns: { dayIndex: number; name: string }[];
  weeks: { week: number; cells: { state: CellState; record: boolean }[]; plan: string | null; deload: boolean; future: boolean }[];
  workoutsDone: number;
  /** Training days that have come round so far (done or not) */
  workoutsDue: number;
  records: number;
  mainLifts: { exerciseId: string; name: string; from: { weightKg: number; reps: number }; to: { weightKg: number; reps: number }; changePct: number }[];
  /** Per training day: each exercise's top set, week by week (index 0 = week 1) */
  progression: { dayIndex: number; name: string; weeks: number[]; deloadWeeks: number[]; rows: { slotId: string; exerciseId: string; name: string; cells: ProgressionCell[] }[] }[];
};

const top = <T extends { weightKg: number; reps: number }>(sets: T[]): T => sets.reduce((a, b) => (b.weightKg > a.weightKg || (b.weightKg === a.weightKg && b.reps > a.reps) ? b : a));

/**
 * How a program has gone for you: each run, a week-by-week grid (done / partial / missed, records,
 * the weekly plan), main lifts from the first session to the latest, and each exercise's top set
 * week by week. `runId` picks a run; by default the latest.
 */
export function programHistory(db: DB, templateId: string, runId?: string): ProgramHistory {
  const tpl = getTemplateDetail(db, templateId);
  const runsRaw = db.select().from(enrolments).where(and(eq(enrolments.templateId, templateId), isNull(enrolments.deletedAt))).all();
  const sessRows = runsRaw.length
    ? db
        .select()
        .from(sessions)
        .where(and(inArray(sessions.enrolmentId, runsRaw.map((r) => r.id)), inArray(sessions.status, [...DONE]), isNull(sessions.deletedAt)))
        .all()
    : [];
  const runs: ProgramRun[] = runsRaw
    .map((r) => {
      const ds = sessRows.filter((s) => s.enrolmentId === r.id).map((s) => s.date).sort();
      return { id: r.id, startedOn: r.startedOn, status: r.status, lastDate: ds.length ? ds[ds.length - 1] : null, createdAt: r.createdAt };
    })
    .sort((a, b) => b.startedOn.localeCompare(a.startedOn) || b.createdAt - a.createdAt)
    .map(({ createdAt: _c, ...x }) => x);
  const empty: ProgramHistory = { runs, run: null, totalWeeks: tpl?.template.weeks ?? 0, currentWeek: 1, columns: [], weeks: [], workoutsDone: 0, workoutsDue: 0, records: 0, mainLifts: [], progression: [] };
  const enrolment = runsRaw.find((r) => r.id === (runId ?? runs[0]?.id));
  if (!tpl || !enrolment) return empty;
  const run = runs.find((r) => r.id === enrolment.id)!;

  const cycle = tpl.template.cycleLength;
  const totalWeeks = tpl.template.weeks;
  const order = cycleOrder(enrolment, cycle);
  const dayByIndex = new Map(tpl.days.map((d) => [d.day.dayIndex, d]));
  const dayById = new Map(tpl.days.map((d) => [d.day.id, d]));
  const columns = order.map((i) => dayByIndex.get(i)).filter((d) => d && !d.day.isRest).map((d) => ({ dayIndex: d!.day.dayIndex, name: d!.day.name }));
  const posOf = (dayIndex: number) => order.indexOf(dayIndex);
  const finished = enrolment.status !== 'active';
  const currentWeek = finished ? totalWeeks : Math.min(totalWeeks, Math.floor(enrolment.currentDayIndex / cycle) + 1);

  // Records in this run's sessions (against everything before them, any program)
  const runSessions = sessRows.filter((s) => s.enrolmentId === enrolment.id);
  const runIds = new Set(runSessions.map((s) => s.id));
  const all = loggedSets(db);
  const recs = recordsBySession(all);
  const recordsIn = (sessionId: string, exerciseId?: string) => (recs.get(sessionId) ?? []).filter((r) => !exerciseId || r.exerciseId === exerciseId);
  const setsIn = all.filter((r) => runIds.has(r.sessionId));
  const slotOf = new Map(
    db
      .select({ id: setLogs.id, sessionId: setLogs.sessionId, slot: setLogs.programExerciseId, exerciseId: setLogs.exerciseId, weightKg: setLogs.weightKg, reps: setLogs.reps })
      .from(setLogs)
      .where(and(runIds.size ? inArray(setLogs.sessionId, [...runIds]) : eq(setLogs.sessionId, '-'), eq(setLogs.completed, true), isNull(setLogs.deletedAt), ne(setLogs.setType, 'warmup')))
      .all()
      .map((r) => [r.id, r]),
  );

  // Which (week, day) each session fulfilled
  const at = new Map<string, (typeof runSessions)[number]>();
  for (const s of runSessions) {
    if (s.programDay == null) continue;
    const day = s.templateDayId ? dayById.get(s.templateDayId) : undefined;
    const dayIndex = day ? day.day.dayIndex : order[s.programDay % cycle];
    const week = Math.floor(s.programDay / cycle) + 1;
    const key = `${week}:${dayIndex}`;
    const prev = at.get(key);
    if (!prev || (prev.status !== 'completed' && s.status === 'completed') || (prev.status === s.status && s.startedAt > prev.startedAt)) at.set(key, s);
  }

  const deloadWeek = (w: number) => {
    const ph = tpl.phases.find((p) => w >= p.weekFrom && w <= p.weekTo);
    return ph?.kind === 'deload';
  };
  const planFor = (w: number): string | null => {
    const p = getWeekPlan(db, enrolment.id, w);
    if (p) return p.row.accepted ? (p.decision.kind === 'planned_deload' ? 'Deload' : PLAN_LABEL[p.decision.kind].replace(' week', '')) : 'As written';
    if (deloadWeek(w)) return 'Deload';
    return null;
  };

  let workoutsDone = 0;
  let workoutsDue = 0;
  const weeks = Array.from({ length: totalWeeks }, (_, i) => {
    const week = i + 1;
    const cells = columns.map((c) => {
      const s = at.get(`${week}:${c.dayIndex}`);
      const pd = (week - 1) * cycle + posOf(c.dayIndex);
      const past = finished || pd < enrolment.currentDayIndex;
      if (s || past) workoutsDue++;
      if (s) workoutsDone++;
      const state: CellState = s ? (s.status === 'completed' ? 'done' : 'partial') : past ? 'missed' : 'upcoming';
      return { state, record: !!s && recordsIn(s.id).length > 0 };
    });
    return { week, cells, plan: planFor(week), deload: deloadWeek(week) || !!getWeekPlan(db, enrolment.id, week)?.decision.kind.includes('deload'), future: !finished && week > currentWeek };
  });

  // Main lifts: compound exercises, first session's top set → latest
  const byEx = new Map<string, { name: string; sessions: Map<string, { at: number; sets: Row[] }> }>();
  const exIds = [...new Set(setsIn.map((r) => r.exerciseId))];
  const compound = new Set(
    (exIds.length ? db.select({ id: exercises.id, isCompound: exercises.isCompound }).from(exercises).where(inArray(exercises.id, exIds)).all() : []).filter((e) => e.isCompound).map((e) => e.id),
  );
  for (const r of setsIn) {
    if (!compound.has(r.exerciseId)) continue;
    const e = byEx.get(r.exerciseId) ?? { name: r.name, sessions: new Map() };
    const s = e.sessions.get(r.sessionId) ?? { at: r.startedAt, sets: [] };
    s.sets.push(r);
    e.sessions.set(r.sessionId, s);
    byEx.set(r.exerciseId, e);
  }
  const mainLifts = [...byEx.entries()]
    .map(([exerciseId, e]) => {
      const ss = [...e.sessions.values()].sort((a, b) => a.at - b.at);
      if (ss.length < 2) return null;
      const a = ss[0].sets;
      const b = ss[ss.length - 1].sets;
      const ea = sessionE1rm(a);
      const eb = sessionE1rm(b);
      return { exerciseId, name: e.name, from: top(a), to: top(b), changePct: ea ? Math.round(((eb - ea) / ea) * 100) : 0 };
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .map((x) => ({ ...x, from: { weightKg: x.from.weightKg, reps: x.from.reps }, to: { weightKg: x.to.weightKg, reps: x.to.reps } }))
    .sort((a, b) => b.changePct - a.changePct);

  // Progression table per training day
  const lastWeek = Math.max(1, Math.min(totalWeeks, Math.max(currentWeek, ...runSessions.filter((s) => s.programDay != null).map((s) => Math.floor(s.programDay! / cycle) + 1))));
  const weekNums = Array.from({ length: lastWeek }, (_, i) => i + 1);
  const progression = columns.map((c) => {
    const day = dayByIndex.get(c.dayIndex)!;
    const rows = day.slots.map(({ slot, exercise }) => {
      let prev: { weightKg: number; reps: number } | null = null;
      const cells: ProgressionCell[] = weekNums.map((w) => {
        const s = at.get(`${w}:${c.dayIndex}`);
        if (!s) return null;
        const sets = [...slotOf.values()].filter((r) => r.sessionId === s.id && r.slot === slot.id && r.weightKg != null && r.reps != null).map((r) => ({ weightKg: r.weightKg!, reps: r.reps!, exerciseId: r.exerciseId }));
        if (!sets.length) return null;
        const tp = top(sets);
        const dir: 'up' | 'same' | 'down' | null = !prev ? null : tp.weightKg > prev.weightKg || (tp.weightKg === prev.weightKg && tp.reps > prev.reps) ? 'up' : tp.weightKg === prev.weightKg && tp.reps === prev.reps ? 'same' : 'down';
        prev = tp;
        return { weightKg: tp.weightKg, reps: tp.reps, dir, record: recordsIn(s.id, tp.exerciseId).length > 0 };
      });
      return { slotId: slot.id, exerciseId: exercise.id, name: exercise.name, cells };
    });
    return { dayIndex: c.dayIndex, name: c.name, weeks: weekNums, deloadWeeks: weekNums.filter((w) => weeks[w - 1]?.deload), rows };
  });

  return {
    runs,
    run,
    totalWeeks,
    currentWeek,
    columns,
    weeks,
    workoutsDone,
    workoutsDue,
    records: runSessions.reduce((n, s) => n + headline(recordsIn(s.id)).length, 0),
    mainLifts,
    progression,
  };
}
