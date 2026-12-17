import { describe, expect, it } from 'vitest';

import { monthLabel, movementGroup, recordsBySession, trend, weekLabel } from '@/core/history';
import { getActiveEnrolment, programDayPlan, startProgram } from '@/db/repositories/enrolments';
import { liftHistory, programHistory, progressHistory } from '@/db/repositories/history';
import { addExerciseToSession, completeRestDay, finishSession, getSessionDetail, logSet, startProgramSession, startQuickSession } from '@/db/repositories/sessions';
import type { DB } from '@/db/types';
import { createTestDb } from './helpers';

const DAY = 86_400_000;
const at = (date: string) => new Date(`${date}T08:00:00`).getTime();

function workout(db: DB, date: string, lifts: Record<string, [number, number][]>) {
  const s = startQuickSession(db, { date, now: at(date) });
  for (const id of Object.keys(lifts)) addExerciseToSession(db, s.id, id);
  for (const [id, sets] of Object.entries(lifts)) {
    const g = getSessionDetail(db, s.id)!.groups.find((x) => x.exercise.id === id)!;
    sets.forEach(([w, r], i) => {
      const set = g.sets[i] ?? g.sets[g.sets.length - 1];
      logSet(db, set.id, { weightKg: w, reps: r }, at(date));
    });
  }
  finishSession(db, s.id, at(date) + 3_600_000);
  return s.id;
}

describe('history helpers', () => {
  it('groups lifts by movement', () => {
    expect(movementGroup('push_h', 'chest')).toBe('Push');
    expect(movementGroup('pull_v', 'lats')).toBe('Pull');
    expect(movementGroup('hinge', 'hamstrings')).toBe('Legs');
    expect(movementGroup('isolation', 'triceps')).toBe('Push');
    expect(movementGroup('isolation', 'rear delts')).toBe('Pull');
    expect(movementGroup('isolation', 'biceps')).toBe('Pull');
    expect(movementGroup('isolation', 'calves')).toBe('Legs');
    expect(movementGroup('core', 'abs')).toBe('Core & other');
  });
  it('labels weeks and months', () => {
    expect(weekLabel('2026-12-14', '2026-12-17')).toBe('This week');
    expect(weekLabel('2026-12-07', '2026-12-17')).toBe('Last week');
    expect(weekLabel('2026-11-30', '2026-12-17')).toMatch(/30 Nov – 6 Dec/);
    expect(weekLabel('2026-12-01', '2026-12-17')).toMatch(/^1–7 Dec$/);
    expect(monthLabel('2026-11-03', '2026-12-17')).toBe('November');
    expect(monthLabel('2025-11-03', '2026-12-17')).toBe('November 2025');
  });
  it('measures an 8-week trend from the last session before the window', () => {
    const pts = [
      { date: '2026-09-01', e1rmKg: 90 },
      { date: '2026-10-25', e1rmKg: 100 },
      { date: '2026-12-15', e1rmKg: 110 },
    ];
    expect(trend(pts, '2026-12-17')).toEqual({ changePct: 22, fromKg: 90, toKg: 110 }); // from the value going into the window
    expect(trend(pts.slice(0, 1), '2026-12-17')).toBeNull();
  });
  it('finds records session by session, like the PR toast', () => {
    const s = (sessionId: string, startedAt: number, weightKg: number, reps: number) => ({ sessionId, startedAt, date: '2026-12-01', exerciseId: 'bench', weightKg, reps, rpe: null });
    const r = recordsBySession([s('a', 1, 80, 8), s('b', 2, 82.5, 8), s('c', 3, 80, 10), s('d', 4, 70, 8)]);
    expect(r.get('a')).toBeUndefined(); // nothing to beat yet
    expect(r.get('b')!.map((x) => x.pr.kind).sort()).toEqual(['e1rm', 'weight']);
    expect(r.get('c')!.map((x) => x.pr.kind)).toContain('reps_at_weight');
    expect(r.get('d')).toBeUndefined();
  });
});

describe('progress history', () => {
  it('builds the overview, lifts by group and the log by week', async () => {
    const { db } = await createTestDb();
    workout(db, '2026-12-08', { bench_press: [[80, 8], [80, 8], [80, 7]], lat_pulldown: [[60, 10]] });
    workout(db, '2026-12-15', { bench_press: [[82.5, 8], [82.5, 7], [80, 8]], back_squat: [[120, 5]] });
    workout(db, '2026-12-17', { bench_press: [[85, 6]], lat_pulldown: [[65, 10]] });
    const h = progressHistory(db, '2026-12-17');

    expect(h.overview.week.map((d) => d.state)).toEqual(['rest', 'done', 'rest', 'done', 'future', 'future', 'future']);
    expect(h.overview.weekWorkouts).toBe(2);
    expect(h.overview.records[0]).toMatchObject({ exerciseName: 'Barbell Bench Press', date: '2026-12-17' });
    expect(h.overview.records.every((r) => r.pr)).toBe(true);
    expect(h.overview.movers[0].changePct).toBeGreaterThan(0);

    expect(h.lifts.map((g) => g.group)).toEqual(['Push', 'Pull', 'Legs']);
    const bench = h.lifts[0].lifts.find((l) => l.exerciseId === 'bench_press')!;
    expect(bench.spark).toHaveLength(3);
    expect(bench.lastDate).toBe('2026-12-17');

    expect(h.log.map((w) => w.start)).toEqual(['2026-12-14', '2026-12-07']);
    expect(h.log[0].sessions.map((s) => s.date)).toEqual(['2026-12-17', '2026-12-15']);
    expect(h.log[0].sessions[0].exercises).toEqual(['Barbell Bench Press', 'Lat Pulldown']);
    expect(h.log[0].records).toBeGreaterThan(0);
    expect(h.log[1].records).toBe(0);
  });

  it('tells one lift’s story: sessions with records, bests and rep bests', async () => {
    const { db } = await createTestDb();
    workout(db, '2026-12-01', { bench_press: [[80, 8], [80, 8], [80, 7]] });
    const b = workout(db, '2026-12-08', { bench_press: [[82.5, 8], [82.5, 8], [82.5, 6]] });
    workout(db, '2026-12-15', { bench_press: [[70, 12], [70, 12], [70, 10]] });
    const h = liftHistory(db, 'bench_press');
    expect(h.sessions.map((s) => s.date)).toEqual(['2026-12-01', '2026-12-08', '2026-12-15']);
    expect(h.sessions[0].records).toHaveLength(0);
    expect(h.sessions.find((s) => s.sessionId === b)!.records.length).toBeGreaterThan(0);
    expect(h.heaviest).toMatchObject({ weightKg: 82.5, reps: 8 });
    expect(h.bestSession!.volumeKg).toBe(Math.max(...h.sessions.map((s) => s.volumeKg)));
    expect(h.repBests.find((r) => r.reps === 12)).toMatchObject({ weightKg: 70 });
    expect(liftHistory(db, 'deadlift').sessions).toHaveLength(0);
    void DAY;
  });
});


/** Runs the program's next day: logs every working set (weight per exercise, +bump each week) or a rest day. */
function nextDay(db: DB, date: string, bump: number, skipLog = false) {
  const e = getActiveEnrolment(db)!;
  const plan = programDayPlan(db, e, e.currentDayIndex);
  if (plan.day.isRest) {
    completeRestDay(db, e.id, plan.programDay);
    return;
  }
  const s = startProgramSession(db, { enrolmentId: e.id, programDay: plan.programDay, date, now: at(date) });
  if (skipLog) {
    // log one set only: a partial workout
    const first = getSessionDetail(db, s.id)!.groups[0].sets.find((x) => x.setType !== 'warmup')!;
    logSet(db, first.id, { weightKg: 50 + bump, reps: 8 }, at(date));
  } else {
    for (const g of getSessionDetail(db, s.id)!.groups) for (const x of g.sets.filter((y) => y.setType !== 'warmup')) logSet(db, x.id, { weightKg: 50 + bump, reps: 8 }, at(date));
  }
  finishSession(db, s.id, at(date) + 3_600_000);
}

describe('program history', () => {
  it('shows runs, the week grid, main lifts and week-by-week progression', async () => {
    const { db } = await createTestDb();
    const e = startProgram(db, 'tpl_upper_lower_4', '2026-11-02');
    const cycle = programDayPlan(db, e, 0).cycleLength;
    // Two full weeks, heavier in week 2; the third week's first training day only partly done
    let day = 0;
    for (let w = 0; w < 2; w++) for (let i = 0; i < cycle; i++) nextDay(db, `2026-11-${String(2 + day++).padStart(2, '0')}`, w * 2.5);
    nextDay(db, '2026-11-17', 5, true);

    const h = programHistory(db, 'tpl_upper_lower_4');
    expect(h.runs).toHaveLength(1);
    expect(h.run!.id).toBe(e.id);
    expect(h.columns).toHaveLength(4);
    expect(h.weeks).toHaveLength(8);
    expect(h.weeks[0].cells.map((c) => c.state)).toEqual(['done', 'done', 'done', 'done']);
    expect(h.weeks[2].cells[0].state).toBe('partial');
    expect(h.weeks[2].cells[1].state).toBe('upcoming');
    expect(h.weeks[1].cells.some((c) => c.record)).toBe(true); // week 2 was heavier
    expect(h.workoutsDone).toBe(9);
    expect(h.currentWeek).toBe(3);
    expect(h.weeks[7].future).toBe(true);

    expect(h.mainLifts.length).toBeGreaterThan(0);
    expect(h.mainLifts[0].to.weightKg).toBeGreaterThan(h.mainLifts[0].from.weightKg);

    const d1 = h.progression[0];
    expect(d1.weeks).toEqual([1, 2, 3]);
    const row = d1.rows[0];
    expect(row.cells[0]).toMatchObject({ weightKg: 50, reps: 8, dir: null });
    expect(row.cells[1]).toMatchObject({ weightKg: 52.5, dir: 'up', record: true });

    // A run that never started shows nothing but the list of runs
    expect(programHistory(db, 'tpl_ppl_6').run).toBeNull();
  });
});
