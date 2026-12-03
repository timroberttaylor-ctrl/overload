import { and, gte, inArray, isNull } from 'drizzle-orm';

import { backupReminderDue, snoozeUntil } from '@/core/backup-reminder';

import { sessions } from '../schema';
import type { DB } from '../types';
import { getSettings, updateSettings } from './settings';

const DONE = ['completed', 'partial'] as const;

function countWorkouts(db: DB, since = 0): number {
  return db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(inArray(sessions.status, [...DONE]), isNull(sessions.deletedAt), gte(sessions.startedAt, since)))
    .all().length;
}

/** Whether to show the backup reminder, and what to say in it. */
export function backupReminder(db: DB, now = Date.now()) {
  const s = getSettings(db);
  const workoutsTotal = countWorkouts(db);
  const workoutsSinceBackup = s.lastBackupAt ? countWorkouts(db, s.lastBackupAt) : workoutsTotal;
  return {
    due: backupReminderDue({ now, lastBackupAt: s.lastBackupAt, snoozedUntil: s.backupReminderSnoozedUntil, workoutsTotal, workoutsSinceBackup }),
    lastBackupAt: s.lastBackupAt,
    workoutsSinceBackup,
  };
}

/** A full backup was exported: the reminder starts counting again. */
export function markBackedUp(db: DB, now = Date.now()) {
  updateSettings(db, { lastBackupAt: now, backupReminderSnoozedUntil: 0 });
}

export function snoozeBackupReminder(db: DB, now = Date.now()) {
  updateSettings(db, { backupReminderSnoozedUntil: snoozeUntil(now) });
}
