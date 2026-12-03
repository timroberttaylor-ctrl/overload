/**
 * When to remind about backups. Everything lives on the phone (and Android keeps the app out of
 * cloud backup), so a lost or replaced phone loses all history unless a backup was exported.
 * The reminder is gentle: only once there is something worth keeping, and it can be put off.
 */

const DAY = 86_400_000;

export const BACKUP_REMINDER = {
  /** Never backed up: remind once this many workouts are logged */
  firstAfterWorkouts: 3,
  /** Backed up before: remind when the last backup is this old… */
  everyDays: 30,
  /** …and at least this many workouts have been logged since */
  minNewWorkouts: 3,
  /** "Later" hides the reminder for this long */
  snoozeDays: 14,
} as const;

export function backupReminderDue(args: { now: number; lastBackupAt: number; snoozedUntil: number; workoutsTotal: number; workoutsSinceBackup: number }): boolean {
  const { now, lastBackupAt, snoozedUntil, workoutsTotal, workoutsSinceBackup } = args;
  if (now < snoozedUntil) return false;
  if (!lastBackupAt) return workoutsTotal >= BACKUP_REMINDER.firstAfterWorkouts;
  return now - lastBackupAt >= BACKUP_REMINDER.everyDays * DAY && workoutsSinceBackup >= BACKUP_REMINDER.minNewWorkouts;
}

export function snoozeUntil(now: number): number {
  return now + BACKUP_REMINDER.snoozeDays * DAY;
}

/** "never", "today", "yesterday", "12 days ago" */
export function backupAge(lastBackupAt: number, now: number): string {
  if (!lastBackupAt) return 'never';
  const days = Math.floor((now - lastBackupAt) / DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}
