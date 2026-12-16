import { describe, expect, it } from 'vitest';

import { getActiveEnrolment, startProgram } from '@/db/repositories/enrolments';
import {
  addExerciseToSession,
  addSet,
  finishSession,
  getSessionDetail,
  lastDoneByExercise,
  logSet,
  moveExercise,
  removeExerciseFromSession,
  removeSet,
  renameSession,
  restoreSets,
  setSetType,
  startProgramSession,
  startQuickSession,
  unlogSet,
} from '@/db/repositories/sessions';
import type { DB } from '@/db/types';
import { createTestDb } from './helpers';

const T0 = Date.UTC(2026, 11, 10, 20, 0);
const DAY = 86_400_000;

function logGroup(db: DB, sessionId: string, exerciseId: string, sets: [number, number][], now: number) {
  const g = getSessionDetail(db, sessionId)!.groups.find((x) => x.exercise.id === exerciseId)!;
  const working = g.sets.filter((s) => s.setType !== 'warmup');
  sets.forEach(([w, r], i) => logSet(db, working[i].id, { weightKg: w, reps: r }, now));
}

describe('log-book workouts', () => {
  it('starts empty, adds exercises in any order, and needs no program', async () => {
    const { db } = await createTestDb();
    const s = startQuickSession(db, { date: '2026-12-11', now: T0 });
    expect(s).toMatchObject({ status: 'in_progress', name: 'Workout', enrolmentId: null, programDay: null });
    expect(getSessionDetail(db, s.id)!.groups).toHaveLength(0);
    expect(() => startQuickSession(db, { date: '2026-12-11' })).toThrow(/already in progress/);

    expect(addExerciseToSession(db, s.id, 'bench_press')).toBe(0);
    expect(addExerciseToSession(db, s.id, 'lat_pulldown')).toBe(1);
    const d = getSessionDetail(db, s.id)!;
    expect(d.groups.map((g) => g.exercise.id)).toEqual(['bench_press', 'lat_pulldown']);
    // Never done: three empty working sets and a first-time hint
    expect(d.groups[0].sets.map((x) => [x.setType, x.weightKg, x.reps])).toEqual([
      ['working', null, null],
      ['working', null, null],
      ['working', null, null],
    ]);
    expect(d.groups[0].note).toMatch(/First time/);
    expect(d.groups[0].restS).toBe(150); // compound
    expect(d.groups[1].lastTime).toBeNull();

    renameSession(db, s.id, '  Push (hotel gym) ');
    expect(getSessionDetail(db, s.id)!.session.name).toBe('Push (hotel gym)');
    expect(() => renameSession(db, s.id, '   ')).toThrow();
  });

  it('pre-fills an exercise from the last time you did it and shows that history', async () => {
    const { db } = await createTestDb();
    const s1 = startQuickSession(db, { date: '2026-12-11', now: T0 });
    addExerciseToSession(db, s1.id, 'bench_press');
    addSet(db, s1.id, 0); // 4 sets
    logGroup(db, s1.id, 'bench_press', [
      [80, 8],
      [80, 8],
      [80, 7],
      [75, 10],
    ], T0 + 60_000);
    finishSession(db, s1.id, T0 + 3_600_000);

    const last = lastDoneByExercise(db).get('bench_press')!;
    expect(last.date).toBe('2026-12-11');
    expect(last.sets.map((x) => `${x.weightKg}x${x.reps}`)).toEqual(['80x8', '80x8', '80x7', '75x10']);

    const s2 = startQuickSession(db, { date: '2026-12-14', now: T0 + 3 * DAY });
    addExerciseToSession(db, s2.id, 'bench_press');
    const g = getSessionDetail(db, s2.id)!.groups[0];
    expect(g.sets.map((x) => [x.weightKg, x.reps, x.completed])).toEqual([
      [80, 8, false],
      [80, 8, false],
      [80, 7, false],
      [75, 10, false],
    ]);
    expect(g.lastTime?.date).toBe('2026-12-11');
    expect(g.note).toMatch(/from last time/);
  });

  it('quick-log lifts count towards a program’s history and do not move the program on', async () => {
    const { db } = await createTestDb();
    const e = startProgram(db, 'tpl_upper_lower_4', '2026-12-08');
    const q = startQuickSession(db, { date: '2026-12-09', now: T0 });
    addExerciseToSession(db, q.id, 'bench_press');
    logGroup(db, q.id, 'bench_press', [
      [80, 5],
      [80, 5],
      [80, 5],
    ], T0);
    finishSession(db, q.id, T0 + 1000);
    expect(getActiveEnrolment(db)!.currentDayIndex).toBe(e.currentDayIndex);
    // The program's bench now has a starting point instead of "first time"
    const p = startProgramSession(db, { enrolmentId: e.id, programDay: 0, date: '2026-12-10', now: T0 + DAY });
    const bench = getSessionDetail(db, p.id)!.groups.find((x) => x.exercise.id === 'bench_press')!;
    expect(bench.lastTime?.date).toBe('2026-12-09');
    expect(bench.sets.find((x) => x.setType === 'working')!.weightKg).not.toBeNull();
  });

  it('removes and restores sets and whole exercises (undo), and reorders exercises', async () => {
    const { db } = await createTestDb();
    const s = startQuickSession(db, { date: '2026-12-11', now: T0 });
    addExerciseToSession(db, s.id, 'back_squat');
    addExerciseToSession(db, s.id, 'leg_extension');
    addExerciseToSession(db, s.id, 'lying_leg_curl');

    const squatSet = getSessionDetail(db, s.id)!.groups[0].sets[1];
    removeSet(db, squatSet.id);
    expect(getSessionDetail(db, s.id)!.groups[0].sets).toHaveLength(2);
    restoreSets(db, [squatSet.id]);
    expect(getSessionDetail(db, s.id)!.groups[0].sets.map((x) => x.id)).toContain(squatSet.id);

    const removed = removeExerciseFromSession(db, s.id, 1);
    expect(removed).toHaveLength(3);
    expect(getSessionDetail(db, s.id)!.groups.map((g) => g.exercise.id)).toEqual(['back_squat', 'lying_leg_curl']);
    restoreSets(db, removed);
    expect(getSessionDetail(db, s.id)!.groups.map((g) => g.exercise.id)).toEqual(['back_squat', 'leg_extension', 'lying_leg_curl']);

    moveExercise(db, s.id, 2, -1);
    expect(getSessionDetail(db, s.id)!.groups.map((g) => g.exercise.id)).toEqual(['back_squat', 'lying_leg_curl', 'leg_extension']);
    moveExercise(db, s.id, 0, -1); // already first: no change
    moveExercise(db, s.id, 0, 1);
    expect(getSessionDetail(db, s.id)!.groups.map((g) => g.exercise.id)).toEqual(['lying_leg_curl', 'back_squat', 'leg_extension']);
    // A new exercise always goes to the end, even after removing one in the middle
    removeExerciseFromSession(db, s.id, 1);
    addExerciseToSession(db, s.id, 'hip_thrust');
    expect(getSessionDetail(db, s.id)!.groups.map((g) => g.exercise.id).at(-1)).toBe('hip_thrust');
  });

  it('marks a set as a warm-up so it stops counting', async () => {
    const { db } = await createTestDb();
    const s = startQuickSession(db, { date: '2026-12-11', now: T0 });
    addExerciseToSession(db, s.id, 'deadlift');
    const first = getSessionDetail(db, s.id)!.groups[0].sets[0];
    setSetType(db, first.id, 'warmup');
    const d = getSessionDetail(db, s.id)!;
    expect(d.groups[0].sets[0].setType).toBe('warmup');
    logGroup(db, s.id, 'deadlift', [
      [140, 5],
      [140, 5],
    ], T0);
    logSet(db, first.id, { weightKg: 60, reps: 5 }, T0);
    const sum = finishSession(db, s.id, T0 + 1000);
    expect(sum.workingSetsDone).toBe(2);
    expect(sum.status).toBe('completed');
  });

  it('keeps a finished workout honest when it is corrected later', async () => {
    const { db } = await createTestDb();
    const s = startQuickSession(db, { date: '2026-12-11', now: T0 });
    addExerciseToSession(db, s.id, 'bench_press');
    logGroup(db, s.id, 'bench_press', [
      [80, 8],
      [80, 8],
      [80, 8],
    ], T0);
    expect(finishSession(db, s.id, T0 + 1000).status).toBe('completed');

    // Forgot an exercise: added afterwards, its sets count straight away (none to copy → empty, not done)
    addExerciseToSession(db, s.id, 'triceps_pushdown');
    expect(getSessionDetail(db, s.id)!.session.status).toBe('partial');
    const tri = getSessionDetail(db, s.id)!.groups[1];
    tri.sets.forEach((x) => logSet(db, x.id, { weightKg: 30, reps: 12 }, T0));
    expect(getSessionDetail(db, s.id)!.session.status).toBe('completed');

    // An extra set added to a finished workout is logged with the previous set's numbers
    const extra = addSet(db, s.id, 0);
    expect(extra).toMatchObject({ completed: true, weightKg: 80, reps: 8 });
    unlogSet(db, extra.id);
    expect(getSessionDetail(db, s.id)!.session.status).toBe('partial');
    removeSet(db, extra.id);
    expect(getSessionDetail(db, s.id)!.session.status).toBe('completed');
  });

  it('logs a past workout from the quick log, dated at midday', async () => {
    const { db } = await createTestDb();
    expect(() => startQuickSession(db, { date: '2026-12-20', backfill: true, today: '2026-12-11' })).toThrow(/future/);
    const s = startQuickSession(db, { date: '2026-12-09', backfill: true, today: '2026-12-11' });
    expect(s.isBackfill).toBe(true);
    expect(new Date(s.startedAt).getHours()).toBe(12);
  });
});

describe('swapping an exercise added by hand', () => {
  it('replaces the unlogged sets with the new exercise, filled from its last time', async () => {
    const { db } = await createTestDb();
    const s1 = startQuickSession(db, { date: '2026-12-10', now: T0 });
    addExerciseToSession(db, s1.id, 'db_bench');
    logGroup(db, s1.id, 'db_bench', [
      [32, 10],
      [32, 9],
    ], T0);
    finishSession(db, s1.id, T0 + 1000);

    const s2 = startQuickSession(db, { date: '2026-12-12', now: T0 + 2 * DAY });
    addExerciseToSession(db, s2.id, 'bench_press'); // the bench was taken…
    const { swapInSession } = await import('@/db/repositories/sessions');
    swapInSession(db, { sessionId: s2.id, exerciseOrder: 0, toExerciseId: 'db_bench', scope: 'session', today: '2026-12-12' });
    const d = getSessionDetail(db, s2.id)!;
    expect(d.groups.map((g) => g.exercise.id)).toEqual(['db_bench']);
    expect(d.groups[0].sets.map((x) => [x.weightKg, x.reps])).toEqual([
      [32, 10],
      [32, 9],
    ]);
  });
});

describe('history on the same day', () => {
  it('lists two workouts on one date newest first and links "last time" to the newest', async () => {
    const { db } = await createTestDb();
    const { exerciseHistory } = await import('@/db/repositories/sessions');
    for (const [i, w] of [75, 80].entries()) {
      const s = startQuickSession(db, { date: '2026-12-17', now: T0 + i * 3_600_000 });
      addExerciseToSession(db, s.id, 'bench_press');
      logGroup(db, s.id, 'bench_press', [[w, 8]], T0 + i * 3_600_000);
      finishSession(db, s.id, T0 + i * 3_600_000 + 1000);
    }
    const s3 = startQuickSession(db, { date: '2026-12-17', now: T0 + 3 * 3_600_000 });
    addExerciseToSession(db, s3.id, 'bench_press');
    const g = getSessionDetail(db, s3.id)!.groups[0];
    const h = exerciseHistory(db, 'bench_press', { excludeSessionId: s3.id });
    expect(h.allTime.map((x) => x.sets[0].weightKg)).toEqual([80, 75]);
    expect(g.lastTime?.sessionId).toBe(h.allTime[0].sessionId);
  });
});

describe('progress helpers', () => {
  it('lists muscles per workout and the e1RM trend', async () => {
    const { db } = await createTestDb();
    const { sessionMuscles, e1rmTrend } = await import('@/db/repositories/sessions');
    const ids: string[] = [];
    for (const [i, w] of [80, 82.5].entries()) {
      const s = startQuickSession(db, { date: `2026-12-1${i + 1}`, now: T0 + i * DAY });
      ids.push(s.id);
      addExerciseToSession(db, s.id, 'bench_press');
      addExerciseToSession(db, s.id, 'lat_pulldown');
      logGroup(db, s.id, 'bench_press', [[w, 5], [w, 5]], T0 + i * DAY);
      logGroup(db, s.id, 'lat_pulldown', [[60, 10]], T0 + i * DAY);
      finishSession(db, s.id, T0 + i * DAY + 1000);
    }
    expect(sessionMuscles(db, ids).get(ids[0])).toEqual(['chest', 'lats']);
    const tr = e1rmTrend(db, 'bench_press')!;
    expect(tr.changeKg).toBeGreaterThan(0);
    expect(e1rmTrend(db, 'deadlift')).toBeNull();
  });
});
