import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { LevelColors } from '@/constants/level-theme';
import { parseIsoDate } from '@/core/dates';
import { formatWeight, weightInputValue, type WeightUnit } from '@/core/units';
import type { ProgramHistory } from '@/db/repositories/history';
import { useHud, useTheme } from '@/hooks/use-theme';


const monthYear = (d: string) => parseIsoDate(d).toLocaleDateString('en-AU', { month: 'short' });
const dayMonth = (d: string) => parseIsoDate(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });

/**
 * A program's History tab: pick a run, then see it week by week (each training day done,
 * partial or missed, records, the weekly plan), the main lifts from the first session to now,
 * and every exercise's top set week by week.
 */
export function ProgramHistoryView({ history: h, unit, onPickRun }: { history: ProgramHistory; unit: WeightUnit; onPickRun: (id: string) => void }) {
  const t = useTheme();
  const hud = useHud();
  const gold = hud ? LevelColors.gold : t.warning;
  const radius = hud ? 4 : 14;
  const [dayIdx, setDayIdx] = useState(0);
  const fmt = (kg: number) => formatWeight(kg, unit);
  const w = (kg: number) => weightInputValue(kg, unit);

  if (!h.run) return <Text style={[styles.meta, { color: t.textSecondary }]}>Start this program and its history builds up here, week by week.</Text>;
  const avg = h.mainLifts.length ? Math.round(h.mainLifts.reduce((n, l) => n + l.changePct, 0) / h.mainLifts.length) : null;
  const prog = h.progression[Math.min(dayIdx, h.progression.length - 1)];

  return (
    <View style={{ gap: 22 }}>
      {h.runs.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {h.runs.map((r) => {
            const on = r.id === h.run!.id;
            const label = r.status === 'active' ? `This run · from ${dayMonth(r.startedOn)}` : `${monthYear(r.startedOn)}${r.lastDate && monthYear(r.lastDate) !== monthYear(r.startedOn) ? `–${monthYear(r.lastDate)}` : ''} ${r.startedOn.slice(0, 4)} run`;
            return (
              <Pressable key={r.id} onPress={() => onPickRun(r.id)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.chip, { backgroundColor: on ? t.text : t.backgroundSelected }, hud && { borderRadius: 3 }]}>
                <Text style={{ color: on ? t.background : t.textSecondary, fontSize: 14, fontWeight: '600' }}>{label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : (
        <Text style={[styles.meta, { color: t.textSecondary }]}>{`${h.run.status === 'active' ? 'Started' : 'Ran from'} ${dayMonth(h.run.startedOn)}${h.run.status !== 'active' && h.run.lastDate ? ` to ${dayMonth(h.run.lastDate)}` : ''}`}</Text>
      )}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Tile radius={radius} value={`${h.workoutsDone}`} suffix={h.workoutsDue ? `/${h.workoutsDue}` : ''} label="workouts" />
        <Tile radius={radius} value={avg == null ? '–' : `${avg > 0 ? '+' : avg < 0 ? '−' : ''}${Math.abs(avg)}%`} label="main lifts" color={avg && avg > 0 ? t.accent : undefined} />
        <Tile radius={radius} value={`${h.records}`} label={h.records === 1 ? 'record' : 'records'} color={h.records ? gold : undefined} />
      </View>

      {/* Week by week */}
      <View style={{ gap: 10 }}>
        <View style={styles.headRow}>
          <Text style={[styles.h2, { color: t.text }]}>Week by week</Text>
          <Text style={[styles.meta, { color: t.textSecondary }]}>{h.run.status === 'active' ? `Week ${h.currentWeek} of ${h.totalWeeks}` : 'Finished'}</Text>
        </View>
        <View style={[styles.card, { backgroundColor: t.backgroundElement, borderRadius: radius, gap: 8 }]}>
          <View style={styles.gridRow}>
            <View style={{ width: 30 }} />
            {h.columns.map((c) => (
              <Text key={c.dayIndex} style={[styles.colHead, { color: t.textSecondary }]} numberOfLines={2}>
                {c.name}
              </Text>
            ))}
            <View style={{ width: 70 }} />
          </View>
          {h.weeks.map((wk) => (
            <View key={wk.week} style={[styles.gridRow, { opacity: wk.future ? 0.45 : 1 }]} accessible accessibilityLabel={`Week ${wk.week}: ${wk.cells.map((c, i) => `${h.columns[i]?.name} ${c.state}${c.record ? ' with a record' : ''}`).join(', ')}${wk.plan ? `. ${wk.plan}` : ''}`}>
              <Text style={{ width: 30, fontSize: 13, fontWeight: '600', color: t.textSecondary }}>{`W${wk.week}`}</Text>
              {wk.cells.map((c, i) => (
                <View
                  key={i}
                  style={[
                    styles.cell,
                    hud && { borderRadius: 2 },
                    c.state === 'done' && { backgroundColor: t.accent },
                    c.state === 'partial' && { backgroundColor: t.accent + '55' },
                    c.state === 'missed' && { borderWidth: 1.5, borderColor: t.border },
                    c.state === 'upcoming' && { backgroundColor: t.backgroundSelected },
                  ]}
                >
                  {c.record ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: gold }} /> : null}
                </View>
              ))}
              <Text style={{ width: 70, fontSize: 12, fontWeight: '600', color: wk.plan === 'Push' ? t.accent : t.textSecondary }} numberOfLines={1}>
                {wk.plan ?? ''}
              </Text>
            </View>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingTop: 4 }}>
            <Key swatch={<View style={[styles.key, { backgroundColor: t.accent }]} />} label="Done" />
            <Key swatch={<View style={[styles.key, { backgroundColor: t.accent + '55' }]} />} label="Partial" />
            <Key swatch={<View style={[styles.key, { borderWidth: 1.5, borderColor: t.border }]} />} label="Missed" />
            <Key swatch={<View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: gold }} />} label="Record" />
          </View>
        </View>
      </View>

      {/* Main lifts */}
      {h.mainLifts.length ? (
        <View style={{ gap: 10 }}>
          <Text style={[styles.h2, { color: t.text }]}>Main lifts this run</Text>
          <View style={[styles.card, { backgroundColor: t.backgroundElement, borderRadius: radius, paddingVertical: 2 }]}>
            {h.mainLifts.slice(0, 6).map((l, i, a) => (
              <Pressable
                key={l.exerciseId}
                onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: l.exerciseId } })}
                accessibilityRole="button"
                style={[styles.row, i < a.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.title, { color: t.text }]} numberOfLines={1}>
                    {l.name}
                  </Text>
                  <Text style={[styles.meta, { color: t.textSecondary }]}>
                    {`${fmt(l.from.weightKg)} × ${l.from.reps} → `}
                    <Text style={{ color: t.text }}>{`${fmt(l.to.weightKg)} × ${l.to.reps}`}</Text>
                  </Text>
                </View>
                <Text style={{ fontSize: 14, fontWeight: '700', color: l.changePct > 0 ? t.accent : t.textSecondary, fontVariant: ['tabular-nums'] }}>{`${l.changePct > 0 ? '+' : l.changePct < 0 ? '−' : ''}${Math.abs(l.changePct)}%`}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={[styles.meta, { color: t.textSecondary }]}>Top set in your first session of this run against your latest.</Text>
        </View>
      ) : null}

      {/* Progression */}
      {prog && prog.rows.length ? (
        <View style={{ gap: 10 }}>
          <Text style={[styles.h2, { color: t.text }]}>Progression</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {h.progression.map((d, i) => {
              const on = d.dayIndex === prog.dayIndex;
              return (
                <Pressable key={d.dayIndex} onPress={() => setDayIdx(i)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.chip, { backgroundColor: on ? t.text : t.backgroundSelected }, hud && { borderRadius: 3 }]}>
                  <Text style={{ color: on ? t.background : t.textSecondary, fontSize: 14, fontWeight: '600' }}>{d.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <View style={[styles.card, { backgroundColor: t.backgroundElement, borderRadius: radius, flexDirection: 'row' }]}>
            {/* Exercise names stay put; the weeks scroll sideways when there are many */}
            <View style={{ width: 108 }}>
              <View style={[styles.pHead, { borderBottomColor: t.border }]}>
                <Text style={[styles.colHead, { color: t.textSecondary, textAlign: 'left', flex: 0 }]}>Top set</Text>
              </View>
              {prog.rows.map((r) => (
                <Pressable key={r.slotId} onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: r.exerciseId } })} accessibilityRole="button" style={[styles.pRow, { borderBottomColor: t.border }]}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: t.text }} numberOfLines={2}>
                    {r.name}
                  </Text>
                </Pressable>
              ))}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>
              <View style={{ flexGrow: 1 }}>
                <View style={[styles.pHead, { borderBottomColor: t.border, flexDirection: 'row', alignItems: 'center' }]}>
                  {prog.weeks.map((wk) => (
                    <View key={wk} style={styles.pCol}>
                      <Text style={[styles.colHead, { color: t.textSecondary }]}>{`W${wk}`}</Text>
                      {prog.deloadWeeks.includes(wk) ? <Text style={{ fontSize: 10, color: t.textSecondary }}>lighter</Text> : null}
                    </View>
                  ))}
                </View>
                {prog.rows.map((r) => (
                  <View key={r.slotId} style={[styles.pRow, { borderBottomColor: t.border, flexDirection: 'row', alignItems: 'center' }]}>
                    {r.cells.map((c, i) => {
                      const color = !c ? t.textSecondary : c.record ? gold : c.dir === 'up' ? t.accent : t.textSecondary;
                      return (
                        <View key={i} style={styles.pCol} accessible accessibilityLabel={c ? `Week ${prog.weeks[i]}: ${fmt(c.weightKg)} for ${c.reps}${c.record ? ', a record' : c.dir === 'up' ? ', up on the week before' : ''}` : `Week ${prog.weeks[i]}: not done`}>
                          {c ? (
                            <>
                              <Text style={[styles.pVal, { color, fontWeight: c.record || c.dir === 'up' ? '700' : '500' }]}>{w(c.weightKg)}</Text>
                              <Text style={[styles.pVal, { color, fontWeight: c.record || c.dir === 'up' ? '700' : '500' }]}>{`×${c.reps}`}</Text>
                            </>
                          ) : (
                            <Text style={[styles.pVal, { color: t.border }]}>–</Text>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
          <View style={{ gap: 4 }}>
            <Text style={[styles.meta, { color: t.textSecondary }]}>
              <Text style={{ color: t.accent, fontWeight: '700' }}>Green</Text> heavier or more reps than the week before. <Text style={{ color: gold, fontWeight: '700' }}>Gold</Text> a record. Grey the same, lighter or below. A dash, not done.
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Tile({ value, suffix, label, color, radius }: { value: string; suffix?: string; label: string; color?: string; radius: number }) {
  const t = useTheme();
  return (
    <View style={[styles.card, { flex: 1, backgroundColor: t.backgroundElement, borderRadius: radius, gap: 2 }]} accessible accessibilityLabel={`${value}${suffix ?? ''} ${label}`}>
      <Text style={{ fontSize: 24, fontWeight: '700', color: color ?? t.text, fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
        {suffix ? <Text style={{ fontSize: 15, color: t.textSecondary }}>{suffix}</Text> : null}
      </Text>
      <Text style={[styles.meta, { color: t.textSecondary }]}>{label}</Text>
    </View>
  );
}

function Key({ swatch, label }: { swatch: ReactNode; label: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      {swatch}
      <Text style={{ fontSize: 12, color: t.textSecondary }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  meta: { fontSize: 13, lineHeight: 18 },
  h2: { fontSize: 20, fontWeight: '700', letterSpacing: -0.3 },
  title: { fontSize: 16, fontWeight: '600' },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  card: { padding: 12 },
  chip: { borderRadius: 999, paddingHorizontal: 14, minHeight: 36, justifyContent: 'center' },
  gridRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  colHead: { flex: 1, fontSize: 12, textAlign: 'center' },
  cell: { flex: 1, height: 26, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  key: { width: 12, height: 12, borderRadius: 3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  pHead: { height: 40, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  pRow: { height: 50, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  pCol: { width: 50, alignItems: 'center', justifyContent: 'center' },
  pVal: { fontSize: 12, lineHeight: 15, fontVariant: ['tabular-nums'] },
});

