/** Reads the training log for Level Up mode. Nothing is written: the profile is always derived. */
import { and, eq, inArray, isNull, ne } from 'drizzle-orm';

import { isoDate } from '@/core/dates';
import { buildLevelProfile, type LevelProfile, type LevelSession, type SessionXp } from '@/core/leveling';

import { exercises, sessions, setLogs } from '../schema';
import type { DB } from '../types';

export function levelSessions(db: DB): LevelSession[] {
  const rows = db
    .select()
    .from(sessions)
    .where(and(inArray(sessions.status, ['completed', 'partial']), isNull(sessions.deletedAt)))
    .all();
  if (!rows.length) return [];
  const logs = db
    .select({ sessionId: setLogs.sessionId, exerciseId: setLogs.exerciseId, weightKg: setLogs.weightKg, reps: setLogs.reps, rpe: setLogs.rpe, isCompound: exercises.isCompound })
    .from(setLogs)
    .innerJoin(exercises, eq(setLogs.exerciseId, exercises.id))
    .innerJoin(sessions, eq(setLogs.sessionId, sessions.id))
    .where(and(eq(setLogs.completed, true), isNull(setLogs.deletedAt), ne(setLogs.setType, 'warmup'), inArray(sessions.status, ['completed', 'partial']), isNull(sessions.deletedAt)))
    .all();
  const bySession = new Map<string, LevelSession['sets']>();
  for (const l of logs) {
    if (l.reps == null) continue;
    const list = bySession.get(l.sessionId) ?? [];
    list.push({ exerciseId: l.exerciseId, weightKg: l.weightKg ?? 0, reps: l.reps, rpe: l.rpe, isCompound: l.isCompound });
    bySession.set(l.sessionId, list);
  }
  return rows.map((r) => ({ id: r.id, name: r.name, date: r.date, startedAt: r.startedAt, status: r.status as 'completed' | 'partial', sets: bySession.get(r.id) ?? [] }));
}

export function getLevelProfile(db: DB, today = isoDate()): LevelProfile {
  return buildLevelProfile(levelSessions(db), today);
}

/** XP earned by one finished workout, with any level, rank or title it unlocked. */
export function sessionXp(db: DB, sessionId: string): SessionXp | undefined {
  return getLevelProfile(db).log.find((l) => l.sessionId === sessionId);
}

export type LiveQuest = {
  /** EXP this workout would earn if finished now (completion, sets, volume, records, weekly quest) */
  xp: number;
  parts: SessionXp['parts'];
  level: number;
  /** Progress into the current level before this workout, 0–1 */
  progressBefore: number;
  /** Progress into the current level after it (may pass 1 when it levels you up) */
  progressAfter: number;
  levelAfter: number;
  setsDone: number;
  setsPlanned: number;
};

/**
 * Level Up mode, during a workout: what finishing it right now would earn. Works it out
 * exactly as the summary will, by running the profile with this workout counted as finished.
 * Null until at least one working set is logged.
 */
export function liveSessionXp(db: DB, sessionId: string, today = isoDate()): LiveQuest | null {
  const s = db.select().from(sessions).where(eq(sessions.id, sessionId)).get();
  if (!s || s.status !== 'in_progress') return null;
  const rows = db
    .select({ completed: setLogs.completed, exerciseId: setLogs.exerciseId, weightKg: setLogs.weightKg, reps: setLogs.reps, rpe: setLogs.rpe, isCompound: exercises.isCompound })
    .from(setLogs)
    .innerJoin(exercises, eq(setLogs.exerciseId, exercises.id))
    .where(and(eq(setLogs.sessionId, sessionId), isNull(setLogs.deletedAt), ne(setLogs.setType, 'warmup')))
    .all();
  const done = rows.filter((r) => r.completed && r.reps != null);
  const base = levelSessions(db);
  const before = buildLevelProfile(base, today);
  const status = done.length >= rows.length ? 'completed' : 'partial';
  const live: LevelSession = {
    id: s.id,
    name: s.name,
    date: s.date,
    startedAt: s.startedAt,
    status,
    sets: done.map((r) => ({ exerciseId: r.exerciseId, weightKg: r.weightKg ?? 0, reps: r.reps!, rpe: r.rpe, isCompound: r.isCompound })),
  };
  const empty = { level: before.level, progressBefore: before.progress, progressAfter: before.progress, levelAfter: before.level, setsDone: 0, setsPlanned: rows.length, xp: 0, parts: [] };
  if (!done.length) return empty;
  const after = buildLevelProfile([...base, live], today);
  const entry = after.log.find((l) => l.sessionId === s.id);
  if (!entry) return empty;
  const gainedInLevel = before.xpIntoLevel + entry.xp;
  return {
    xp: entry.xp,
    parts: entry.parts,
    level: before.level,
    progressBefore: before.progress,
    progressAfter: gainedInLevel / before.xpForNext,
    levelAfter: after.level,
    setsDone: done.length,
    setsPlanned: rows.length,
  };
}
