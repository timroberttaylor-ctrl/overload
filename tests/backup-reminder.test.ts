import { describe, expect, it } from 'vitest';

import { backupAge, backupReminderDue } from '@/core/backup-reminder';
import { startProgram } from '@/db/repositories/enrolments';
import { backupReminder, markBackedUp, snoozeBackupReminder } from '@/db/repositories/backup';
import { finishSession, getSessionDetail, logSet, startProgramSession } from '@/db/repositories/sessions';
import { createTestDb } from './helpers';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 2, 8);

describe('backup reminder rules', () => {
  const base = { now: T0, lastBackupAt: 0, snoozedUntil: 0, workoutsTotal: 0, workoutsSinceBackup: 0 };

  it('never backed up: waits for 3 workouts', () => {
    expect(backupReminderDue({ ...base, workoutsTotal: 2, workoutsSinceBackup: 2 })).toBe(false);
    expect(backupReminderDue({ ...base, workoutsTotal: 3, workoutsSinceBackup: 3 })).toBe(true);
  });

  it('backed up: needs 30 days and 3 new workouts', () => {
    const b = { ...base, lastBackupAt: T0 - 29 * DAY, workoutsTotal: 40, workoutsSinceBackup: 10 };
    expect(backupReminderDue(b)).toBe(false);
    expect(backupReminderDue({ ...b, lastBackupAt: T0 - 30 * DAY })).toBe(true);
    expect(backupReminderDue({ ...b, lastBackupAt: T0 - 60 * DAY, workoutsSinceBackup: 2 })).toBe(false);
  });

  it('"Later" hides it until the snooze ends', () => {
    const due = { ...base, workoutsTotal: 5, workoutsSinceBackup: 5 };
    expect(backupReminderDue({ ...due, snoozedUntil: T0 + 1 })).toBe(false);
    expect(backupReminderDue({ ...due, snoozedUntil: T0 })).toBe(true);
  });

  it('describes the backup age', () => {
    expect(backupAge(0, T0)).toBe('never');
    expect(backupAge(T0 - 3_600_000, T0)).toBe('today');
    expect(backupAge(T0 - DAY, T0)).toBe('yesterday');
    expect(backupAge(T0 - 12 * DAY, T0)).toBe('12 days ago');
  });
});

describe('backup reminder against the training log', () => {
  it('counts finished workouts, resets on backup and respects snooze', async () => {
    const { db } = await createTestDb();
    const e = startProgram(db, 'tpl_upper_lower_4', '2026-11-02');
    const workout = (day: number, at: number) => {
      const s = startProgramSession(db, { enrolmentId: e.id, programDay: day, date: '2026-11-02', now: at });
      const set = getSessionDetail(db, s.id)!.groups[0].sets.find((x) => x.setType === 'working')!;
      logSet(db, set.id, { weightKg: 60, reps: 8 }, at + 60_000);
      finishSession(db, s.id, at + 3_600_000);
    };

    workout(0, T0);
    workout(1, T0 + DAY);
    expect(backupReminder(db, T0 + 2 * DAY).due).toBe(false);
    workout(3, T0 + 2 * DAY);
    expect(backupReminder(db, T0 + 3 * DAY)).toMatchObject({ due: true, workoutsSinceBackup: 3, lastBackupAt: 0 });

    snoozeBackupReminder(db, T0 + 3 * DAY);
    expect(backupReminder(db, T0 + 10 * DAY).due).toBe(false);

    markBackedUp(db, T0 + 10 * DAY);
    expect(backupReminder(db, T0 + 41 * DAY)).toMatchObject({ due: false, workoutsSinceBackup: 0 });
    [0, 1, 3].forEach((d, i) => workout(d, T0 + (11 + i) * DAY));
    expect(backupReminder(db, T0 + 39 * DAY).due).toBe(false);
    expect(backupReminder(db, T0 + 41 * DAY)).toMatchObject({ due: true, workoutsSinceBackup: 3 });
  });
});
