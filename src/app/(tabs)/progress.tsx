import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { StatusWindow } from '@/components/level/status-window';
import { WeightChart } from '@/components/weight-chart';
import { withTrend } from '@/core/bodyweight';
import { VolumeCard } from '@/components/volume-card';
import { ExerciseThumb } from '@/components/exercise-thumb';
import { Body, Card, Display, Eyebrow, H1, ListRow, Row, Screen, SectionHeader, Small, Tag } from '@/components/ui';
import { StatTile, TrendChip } from '@/components/info';
import { infoCode, muscleCode } from '@/constants/colour-codes';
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
import { useHud, useSchemeName, useTheme } from '@/hooks/use-theme';

export default function ProgressScreen() {
  const t = useTheme();
  const scheme = useSchemeName();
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
          <StatTile icon="barbell" value={String(last30.length)} label="Workouts" code={infoCode('up', scheme)} />
          <StatTile icon="layers" value={String(last30.reduce((n, s) => n + s.setsDone, 0))} label="Sets" code={infoCode('history', scheme)} />
          <StatTile icon="trending-up" value={formatWeight(last30.reduce((n, s) => n + s.volumeKg, 0) / 1000, unit).replace(` ${unit}`, 'k')} label={`${unit} lifted`} code={infoCode('swap', scheme)} />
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
            const mc = muscleCode(exercise.primaryMuscle, scheme);
            const ch = trend?.changeKg;
            return (
              <ListRow
                key={exercise.id}
                leading={<ExerciseThumb exerciseId={exercise.id} equipment={exercise.equipment} tint={{ bg: mc.tint, fg: mc.text }} />}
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
            const top = ms[0] ? muscleCode(ms[0], scheme) : infoCode('history', scheme);
            return (
              <ListRow
                key={s.id}
                leading={
                  // Date tile, coloured by the workout's main muscle
                  <View style={{ width: 44, height: 44, borderRadius: hud ? 3 : 12, backgroundColor: top.tint, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: top.text, fontSize: 17, fontWeight: '800', lineHeight: 19 }}>{d.getDate()}</Text>
                    <Text style={{ color: top.text, fontSize: 10, fontWeight: '700', textTransform: 'uppercase' }}>{d.toLocaleDateString('en-AU', { month: 'short' })}</Text>
                  </View>
                }
                title={s.name}
                subtitle={`${daysAgo(s.date, today)} · ${s.setsDone} sets · ${formatWeight(s.volumeKg, unit)}${s.endedAt ? ` · ${Math.max(1, Math.round((s.endedAt - s.startedAt) / 60000))} min` : ''}`}
                extra={
                  ms.length ? (
                    <Row gap={10} style={{ marginTop: 2 }}>
                      {ms.map((m) => (
                        <Row key={m} gap={4}>
                          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: muscleCode(m, scheme).solid }} />
                          <Text style={{ color: muscleCode(m, scheme).text, fontSize: 12, fontWeight: '600', textTransform: 'capitalize' }}>{m}</Text>
                        </Row>
                      ))}
                    </Row>
                  ) : null
                }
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
