import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Segmented, Sparkline } from '@/components/charts';
import { StatusWindow } from '@/components/level/status-window';
import { WeightChart } from '@/components/weight-chart';
import { VolumeCard } from '@/components/volume-card';
import { Body, Card, Display, H1, Icon, Screen, SectionHeader, Small } from '@/components/ui';
import { withTrend } from '@/core/bodyweight';
import { isoDate, parseIsoDate } from '@/core/dates';
import { recordLabel, weekLabel } from '@/core/history';
import { daysAgo } from '@/core/set-text';
import { formatWeight, kgToDisplay, type WeightUnit } from '@/core/units';
import { listBodyweights } from '@/db/repositories/body';
import { getActiveEnrolment } from '@/db/repositories/enrolments';
import { progressHistory, type History, type LiftRow } from '@/db/repositories/history';
import { getLevelProfile } from '@/db/repositories/leveling';
import { currentProgramWeek, weekVolume } from '@/db/repositories/planner';
import { getSettings } from '@/db/repositories/settings';
import { useDbQuery } from '@/hooks/use-db-query';
import { useHud, useTheme } from '@/hooks/use-theme';
import { LevelColors } from '@/constants/level-theme';
import type { LevelProfile } from '@/core/leveling';

type View_ = 'overview' | 'lifts' | 'log';

/**
 * Progress, in three views that each answer one question:
 * Overview "how am I doing?", Lifts "which lifts are moving?", Log "what did I do?".
 * Tapping a lift opens its own page with the full story and records.
 */
export default function ProgressScreen() {
  const [view, setView] = useState<View_>('overview');
  const [data] = useDbQuery((db) => {
    const settings = getSettings(db);
    const today = isoDate();
    return {
      today,
      history: progressHistory(db, today),
      weights: withTrend(listBodyweights(db).map((b) => ({ date: b.date, kg: b.kg }))).slice(-30),
      unit: settings.units,
      level: settings.levelMode ? getLevelProfile(db) : null,
      volume: (() => {
        const e = getActiveEnrolment(db);
        return e ? weekVolume(db, e.id, currentProgramWeek(db, e)) : null;
      })(),
    };
  });
  if (!data) return null;

  return (
    <Screen>
      <H1>Progress</H1>
      <Segmented
        label="Progress views"
        value={view}
        onChange={setView}
        options={[
          { value: 'overview', label: 'Overview' },
          { value: 'lifts', label: 'Lifts' },
          { value: 'log', label: 'Log' },
        ]}
      />
      {view === 'overview' ? <Overview data={data} showLifts={() => setView('lifts')} /> : view === 'lifts' ? <Lifts history={data.history} unit={data.unit} today={data.today} /> : <Log history={data.history} unit={data.unit} today={data.today} />}
    </Screen>
  );
}

const openLift = (id: string) => router.push({ pathname: '/exercise/[id]', params: { id } });
const openSession = (id: string) => router.push({ pathname: '/session/[id]', params: { id } });
const tonnes = (kg: number, unit: WeightUnit) => {
  const v = kgToDisplay(kg, unit);
  return v >= 1000 ? `${(v / 1000).toFixed(1)}${unit === 'kg' ? 't' : 'k lb'}` : `${Math.round(v)} ${unit}`;
};
const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`;

type Data = { today: string; history: History; weights: ReturnType<typeof withTrend>; unit: WeightUnit; level: LevelProfile | null; volume: ReturnType<typeof weekVolume> | null };

function Overview({ data, showLifts }: { data: Data; showLifts: () => void }) {
  const t = useTheme();
  const hud = useHud();
  const { history, weights, unit, level, volume, today } = data;
  const o = history.overview;
  const fmt = (kg: number) => formatWeight(kg, unit);
  const gold = hud ? LevelColors.gold : t.warning;
  const change = weights.length > 1 ? weights[weights.length - 1].kg - weights[0].kg : 0;
  const nothing = !history.log.length;

  return (
    <>
      {level ? <StatusWindow profile={level} compact onPress={() => router.push('/level')} /> : null}

      <View style={{ gap: 10 }}>
        <View style={styles.headRow}>
          <Text style={[styles.h2, { color: t.text }]}>This week</Text>
          <Text style={[styles.meta, { color: t.textSecondary }]}>{`${o.weekWorkouts} workout${o.weekWorkouts === 1 ? '' : 's'}`}</Text>
        </View>
        <View style={styles.weekRow}>
          {o.week.map((d) => (
            <View key={d.date} style={{ alignItems: 'center', gap: 6, flex: 1 }} accessible accessibilityLabel={`${parseIsoDate(d.date).toLocaleDateString('en-AU', { weekday: 'long' })}: ${d.state === 'done' ? 'trained' : d.state === 'today' ? 'today' : 'no workout'}`}>
              <Text style={[styles.small, { color: t.textSecondary }]}>{d.label}</Text>
              <View
                style={[
                  styles.dayDot,
                  { backgroundColor: d.state === 'done' ? t.accent : d.state === 'future' ? 'transparent' : t.backgroundSelected },
                  d.state === 'today' && { backgroundColor: 'transparent', borderWidth: 2, borderColor: t.accent },
                  d.state === 'future' && { borderWidth: 1, borderColor: t.border },
                ]}
              >
                {d.state === 'done' ? <Icon name="checkmark" size={16} color={t.accentText} weight="bold" /> : null}
              </View>
            </View>
          ))}
        </View>
        <View style={styles.tiles}>
          <Tile value={String(o.weekSets)} label="sets" />
          <Tile value={tonnes(o.weekVolumeKg, unit)} label="lifted" />
          <Tile value={String(o.weekRecords)} label={o.weekRecords === 1 ? 'record' : 'records'} color={o.weekRecords ? gold : undefined} />
        </View>
      </View>

      {nothing ? <Body muted>Finish a workout and your records, lifts and log show up here.</Body> : null}

      {o.records.length ? (
        <View style={{ gap: 10 }}>
          <View style={styles.headRow}>
            <Text style={[styles.h2, { color: t.text }]}>Recent records</Text>
            <Text style={[styles.meta, { color: t.textSecondary }]}>Last 30 days</Text>
          </View>
          <Card style={styles.listCard}>
            {o.records.slice(0, 6).map((r, i, a) => {
              const l = recordLabel(r.pr, fmt);
              return (
                <Pressable key={`${r.sessionId}:${r.exerciseId}`} onPress={() => openLift(r.exerciseId)} accessibilityRole="button" style={[styles.row, i < a.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}>
                  <Icon name="trophy" size={18} color={gold} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.title, { color: t.text }]} numberOfLines={1}>
                      {r.exerciseName}
                    </Text>
                    <Text style={[styles.meta, { color: t.textSecondary }]}>{`${l.title} · ${daysAgo(r.date, today)}`}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.value, { color: t.text }]}>{l.value}</Text>
                    {l.gain ? <Text style={[styles.meta, { color: t.accent, fontWeight: '600' }]}>{l.gain}</Text> : null}
                  </View>
                </Pressable>
              );
            })}
          </Card>
        </View>
      ) : null}

      {o.movers.length ? (
        <View style={{ gap: 10 }}>
          <View style={styles.headRow}>
            <Text style={[styles.h2, { color: t.text }]}>Moving the most</Text>
            <Pressable onPress={showLifts} accessibilityRole="button" hitSlop={8}>
              <Text style={[styles.link, { color: t.accent }]}>All lifts</Text>
            </Pressable>
          </View>
          <Card style={styles.listCard}>
            {o.movers.map((l, i, a) => (
              <LiftLine key={l.exerciseId} lift={l} unit={unit} today={today} last={i === a.length - 1} showLast={false} />
            ))}
          </Card>
          <Small>Change in estimated 1RM over the last 8 weeks.</Small>
        </View>
      ) : null}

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
    </>
  );
}

function Tile({ value, label, color }: { value: string; label: string; color?: string }) {
  const t = useTheme();
  const hud = useHud();
  return (
    <View style={[styles.tile, { backgroundColor: t.backgroundElement }, hud && { borderRadius: 4, borderWidth: 1, borderColor: t.border }]} accessible accessibilityLabel={`${value} ${label}`}>
      <Text style={[styles.tileValue, { color: color ?? t.text }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={[styles.meta, { color: t.textSecondary }]}>{label}</Text>
    </View>
  );
}

function LiftLine({ lift: l, unit, today, last, showLast = true }: { lift: LiftRow; unit: WeightUnit; today: string; last: boolean; showLast?: boolean }) {
  const t = useTheme();
  const up = l.changePct != null && l.changePct > 0;
  return (
    <Pressable
      onPress={() => openLift(l.exerciseId)}
      accessibilityRole="button"
      accessibilityLabel={`${l.name}, estimated 1RM ${formatWeight(l.e1rmKg, unit)}${l.changePct != null ? `, ${pct(l.changePct)} over 8 weeks` : ''}`}
      style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.title, { color: t.text }]} numberOfLines={1}>
          {l.name}
        </Text>
        <Text style={[styles.meta, { color: t.textSecondary }]} numberOfLines={1}>
          {`Est. 1RM ${formatWeight(l.e1rmKg, unit)}${showLast ? ` · ${daysAgo(l.lastDate, today).toLowerCase()}` : ''}`}
        </Text>
      </View>
      <Sparkline values={l.spark} />
      <Text style={[styles.change, { color: up ? t.accent : t.textSecondary }]}>{l.changePct == null ? '–' : pct(l.changePct)}</Text>
    </Pressable>
  );
}

function Lifts({ history, unit, today }: { history: History; unit: WeightUnit; today: string }) {
  const t = useTheme();
  const hud = useHud();
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const groups = history.lifts.map((g) => ({ ...g, lifts: needle ? g.lifts.filter((l) => l.name.toLowerCase().includes(needle)) : g.lifts })).filter((g) => g.lifts.length);
  if (!history.lifts.length) return <Body muted>Lifts you log show up here, grouped into push, pull and legs, with how each is trending.</Body>;
  return (
    <>
      <View style={[styles.search, { backgroundColor: t.backgroundElement }, hud && { borderRadius: 4 }]}>
        <Icon name="search" size={17} color={t.textSecondary} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search lifts" placeholderTextColor={t.textSecondary} style={{ flex: 1, color: t.text, fontSize: 16, paddingVertical: 10 }} accessibilityLabel="Search lifts" autoCorrect={false} clearButtonMode="while-editing" />
      </View>
      {groups.map((g) => (
        <View key={g.group} style={{ gap: 8 }}>
          <View style={styles.headRow}>
            <Text style={[styles.h2, { color: t.text }]}>{g.group}</Text>
            <Text style={[styles.meta, { color: t.textSecondary }]}>{`${g.lifts.length} lift${g.lifts.length === 1 ? '' : 's'}`}</Text>
          </View>
          <Card style={styles.listCard}>
            {g.lifts.map((l, i) => (
              <LiftLine key={l.exerciseId} lift={l} unit={unit} today={today} last={i === g.lifts.length - 1} />
            ))}
          </Card>
        </View>
      ))}
      {!groups.length ? <Body muted>No lift matches “{q}”.</Body> : null}
      <Small>The line is your estimated 1RM over recent sessions; the number is the change over the last 8 weeks.</Small>
    </>
  );
}

function Log({ history, unit, today }: { history: History; unit: WeightUnit; today: string }) {
  const t = useTheme();
  const hud = useHud();
  const gold = hud ? LevelColors.gold : t.warning;
  if (!history.log.length) return <Body muted>No workouts logged yet.</Body>;
  return (
    <>
      {history.log.map((w) => (
        <View key={w.start} style={{ gap: 8 }}>
          <View>
            <Text style={[styles.h2, { color: t.text }]}>{weekLabel(w.start, today)}</Text>
            <Text style={[styles.meta, { color: t.textSecondary }]}>
              {`${w.sessions.length} workout${w.sessions.length === 1 ? '' : 's'} · ${w.sets} sets · ${tonnes(w.volumeKg, unit)}${w.records ? ` · ${w.records} record${w.records === 1 ? '' : 's'}` : ''}`}
            </Text>
          </View>
          <Card style={styles.listCard}>
            {w.sessions.map((s, i) => {
              const d = parseIsoDate(s.date);
              return (
                <Pressable key={s.id} onPress={() => openSession(s.id)} accessibilityRole="button" style={[styles.row, i < w.sessions.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}>
                  <View style={{ width: 40, alignItems: 'center' }}>
                    <Text style={[styles.small, { color: t.textSecondary }]}>{d.toLocaleDateString('en-AU', { weekday: 'short' })}</Text>
                    <Text style={[styles.dayNum, { color: t.text }]}>{d.getDate()}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={[styles.title, { color: t.text, flexShrink: 1 }]} numberOfLines={1}>
                        {s.name}
                      </Text>
                      {s.records ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }} accessible accessibilityLabel={`${s.records} record${s.records === 1 ? '' : 's'}`}>
                          <Icon name="trophy" size={12} color={gold} />
                          <Text style={{ color: gold, fontSize: 12, fontWeight: '700' }}>{s.records}</Text>
                        </View>
                      ) : null}
                      {s.status === 'partial' ? <Text style={[styles.small, { color: t.textSecondary }]}>partial</Text> : null}
                    </View>
                    <Text style={[styles.meta, { color: t.textSecondary }]} numberOfLines={1}>
                      {s.exercises.slice(0, 3).join(', ') + (s.exercises.length > 3 ? ` +${s.exercises.length - 3}` : '')}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    {s.minutes ? <Text style={[styles.meta, { color: t.textSecondary }]}>{`${s.minutes} min`}</Text> : null}
                    <Text style={[styles.meta, { color: t.textSecondary }]}>{`${s.sets} sets`}</Text>
                  </View>
                </Pressable>
              );
            })}
          </Card>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  h2: { fontSize: 20, fontWeight: '700', letterSpacing: -0.3 },
  meta: { fontSize: 13, lineHeight: 18 },
  small: { fontSize: 12 },
  link: { fontSize: 15, fontWeight: '600' },
  title: { fontSize: 16, fontWeight: '600' },
  value: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  change: { width: 56, textAlign: 'right', fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dayNum: { fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  weekRow: { flexDirection: 'row' },
  dayDot: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', gap: 8, marginTop: 4 },
  tile: { flex: 1, borderRadius: 14, padding: 12, gap: 2 },
  tileValue: { fontSize: 24, fontWeight: '700', letterSpacing: -0.4, fontVariant: ['tabular-nums'] },
  listCard: { paddingVertical: 2, gap: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, minHeight: 56 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingHorizontal: 12 },
});
