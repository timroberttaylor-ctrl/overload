import { useState } from 'react';
import { Alert } from 'react-native';

import { shareBackup } from '@/data/share';
import { getDb } from '@/db/client';
import { backupReminder, snoozeBackupReminder } from '@/db/repositories/backup';
import { useDbQuery } from '@/hooks/use-db-query';
import { useTheme } from '@/hooks/use-theme';

import { Body, Button, Card, H2, Icon, Row } from './ui';

/** Train tab nudge to export a backup, shown only now and then (see core/backup-reminder). */
export function BackupReminderCard() {
  const t = useTheme();
  const [r, refresh] = useDbQuery((db) => backupReminder(db));
  const [busy, setBusy] = useState(false);
  if (!r?.due) return null;

  const n = r.workoutsSinceBackup;
  const backUp = async () => {
    setBusy(true);
    try {
      await shareBackup(getDb());
    } catch (e) {
      Alert.alert('Backup', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  return (
    <Card style={{ borderLeftWidth: 4, borderLeftColor: t.accent }}>
      <Row gap={8}>
        <Icon name="cloud-upload-outline" size={20} color={t.accent} />
        <H2>Back up your training</H2>
      </Row>
      <Body muted>
        {r.lastBackupAt
          ? `${n} workouts since your last backup are only on this phone.`
          : `Your ${n} workouts are only on this phone.`}{' '}
        Save a backup to Files or a cloud drive so a lost or new phone doesn’t lose them.
      </Body>
      <Row>
        <Button compact title="Back up now" icon="cloud-upload-outline" onPress={backUp} disabled={busy} />
        <Button
          compact
          variant="ghost"
          title="Later"
          onPress={() => {
            snoozeBackupReminder(getDb());
            refresh();
          }}
          disabled={busy}
        />
      </Row>
    </Card>
  );
}
