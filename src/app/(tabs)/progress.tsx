import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { StatusWindow } from '@/components/level/status-window';
import { WeightChart } from '@/components/weight-chart';
import { withTrend } from '@/core/bodyweight';
import { VolumeCard } from '@/components/volume-card';
import { ExerciseThumb } from '@/components/exercise-thumb';
import { Body, Card, Display, Eyebrow, H1, ListRow, Row, Screen, SectionHeader, Small, Tag } from '@/components/ui';
import { StatTile, TrendChip } from '@/components/info';
import { daysAgo } from '@/core/set-text';
import { addDays, isoDate, parseIsoDate } from '@/core/dates';
import { formatWeight } from '@/core/units';
import { listBodyweights } from '@/db/repositories/body';
import { getLevelProfile } from '@/db/repositories/leveling';
import { getActiveEnrolment } from '@/db/repositories/enrolments';
import { currentProgramWeek, weekVolume } from '@/db/repositories/planner';
import { e1rmTrend, listLoggedExercises, listSessions, sessionMuscles } from '@/db/repositories/sessions';
import { getSettings } from '@/db/repositories/settings';
import { useDbQuery } from '@/hooks/use-db-query';
import { useHud, useTheme } from '@/hooks/use-theme';

export default function ProgressScreen() {
  const t = useTheme();
  const hud = useHud();
  const [data] = useDbQuery((db) => {
    const sessions = listSessions(db, 30);
    const lifts = listLoggedExercises(db).slice(0, 12);
    return {
    sessions,
    muscles: sessionMuscles(db, sessions.map((s) => s.id)),
    lifts: lifts.map((l) => ({ ...l, trend: e1rmTrend(db, l.exercise.id) })),
    weights: withTrend(listBodyweights(db).map((b) => ({ date: b.date, kg: b.kg }))).slice(-30),
    unit: getSettings(db).units,
    level: getSettings(db).levelMode ? getLevelProfile(db) : null,
    since: addDays(isoDate(), -30),
    volume: (() => {
      const e = getActiveEnrolment(db);
      return e ? weekVolume(db, e.id, currentProgramWeek(db, e)) : null;
    })(),
    };
  });
  if (!data) return null;
  const { sessions, muscles, lifts, weights, unit, since, volume, level } = data;
  const today = isoDate();
  const last30 = sessions.filter((s) => s.date >= since);
  const change = weights.length > 1 ? weights[weights.length - 1].kg - weights[0].kg : 0;

  return (
    <Screen>
      <View>
        <Eyebrow color={t.accent}>Progress</Eyebrow>
        <H1>Your training</H1>
      </View>

      {level ? <StatusWindow profile={level} compact onPress={() => router.push('/level')} /> : null}

      <View style={{ gap: 6 }}>
        <Small>Last 30 days</Small>
        <Row gap={10} style={{ flexWrap: 'nowrap' }}>
          <StatTile value={String(last30.length)} label="Workouts" />
          <StatTile value={String(last30.reduce((n, s) => n + s.setsDone, 0))} label="Sets" />
          <StatTile value={formatWeight(last30.reduce((n, s) => n + s.volumeKg, 0) / 1000, unit).replace(` ${unit}`, 'k')} label={`${unit} lifted`} />
        </Row>
      </View>

      {volume ? <VolumeCard title={`Sets per muscle · week ${volume.week}`} done={volume.done} planned={volume.planned} /> : null}

      {weights.length > 1 ? (
        <>
          <SectionHeader title="Body weight" action={{ label: 'History', onPress: () => router.push('/body-weight') }} />
          <Card onPress={() => router.push('/body-weight')}>
            <Display style={{ fontSize: 28 }}>{formatWeight(weights[weights.length - 1].kg, unit)}</Display>
            <Small>
              {change >= 0 ? '+' : '−'}
              {formatWeight(Math.abs(change), unit)} since {weights[0].date}
            </Small>
            <WeightChart points={weights} unit={unit} height={110} compact />
          </Card>
        </>
      ) : null}

      <SectionHeader title="Lifts" />
      <Card>
        {lifts.length ? (
          lifts.map(({ exercise, state, trend }) => {
            const ch = trend?.changeKg;
            return (
              <ListRow
                key={exercise.id}
                leading={<ExerciseThumb exerciseId={exercise.id} equipment={exercise.equipment} />}
                title={exercise.name}
                subtitle={`Est. 1RM ${state.e1rmKg ? formatWeight(state.e1rmKg, unit) : '–'} · working ${formatWeight(state.workingWeightKg, unit)}`}
                right={
                  ch != null && Math.abs(ch) >= 0.01 ? (
                    <TrendChip dir={ch > 0 ? 'up' : 'down'} text={`${ch > 0 ? '+' : '−'}${formatWeight(Math.abs(ch), unit)}`} />
                  ) : ch != null ? (
                    <TrendChip dir="same" text="Same" />
                  ) : undefined
                }
                onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: exercise.id } })}
              />
            );
          })
        ) : (
          <Body muted>Finish a workout to see your lifts here.</Body>
        )}
      </Card>

      <SectionHeader title="Workout log" />
      <Card>
        {sessions.length ? (
          sessions.map((s) => {
            const d = parseIsoDate(s.date);
            const ms = (muscles.get(s.id) ?? []).slice(0, 4);
            return (
              <ListRow
                key={s.id}
                leading={
                  // Date tile, like a calendar page: the day carries the weight, the month is quiet
                  <View style={{ width: 44, height: 44, borderRadius: hud ? 3 : 12, backgroundColor: t.backgroundSelected, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: t.text, fontSize: 17, fontWeight: '700', lineHeight: 19 }}>{d.getDate()}</Text>
                    <Text style={{ color: t.textSecondary, fontSize: 11, fontWeight: '600' }}>{d.toLocaleDateString('en-AU', { month: 'short' })}</Text>
                  </View>
                }
                title={s.name}
                subtitle={`${daysAgo(s.date, today)} · ${s.setsDone} sets · ${formatWeight(s.volumeKg, unit)}${s.endedAt ? ` · ${Math.max(1, Math.round((s.endedAt - s.startedAt) / 60000))} min` : ''}`}
                extra={ms.length ? <Text style={{ color: t.text, fontSize: 13, textTransform: 'capitalize' }}>{ms.join(', ')}</Text> : null}
                right={s.status === 'partial' ? <Tag label="Partial" tone="warning" /> : undefined}
                onPress={() => router.push({ pathname: '/session/[id]', params: { id: s.id } })}
              />
            );
          })
        ) : (
          <Body muted>No workouts logged yet.</Body>
        )}
      </Card>
    </Screen>
  );
}
