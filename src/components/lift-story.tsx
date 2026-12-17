import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LevelColors } from '@/constants/level-theme';
import { addDays, isoDate } from '@/core/dates';
import { monthLabel } from '@/core/history';
import type { PR } from '@/core/records';
import { daysAgo, setsText } from '@/core/set-text';
import { formatWeight, kgToDisplay, type WeightUnit } from '@/core/units';
import type { LiftHistory } from '@/db/repositories/history';
import { useHud, useTheme } from '@/hooks/use-theme';

import { LineChart } from './charts';
import { Icon } from './ui';

type Range = '1M' | '3M' | '1Y' | 'All';
const RANGE_DAYS: Record<Range, number | null> = { '1M': 31, '3M': 92, '1Y': 365, All: null };

const short = (pr: PR) => (pr.kind === 'weight' ? 'Heaviest' : pr.kind === 'reps_at_weight' ? 'Rep record' : '1RM');

/**
 * One lift's story, top to bottom: where it is now and how it got there (estimated 1RM with
 * records marked), its records, the best weight for each rep count, then every session by month.
 */
export function LiftStory({ history: h, unit }: { history: LiftHistory; unit: WeightUnit }) {
  const t = useTheme();
  const hud = useHud();
  const gold = hud ? LevelColors.gold : t.warning;
  const today = isoDate();
  const fmt = (kg: number) => formatWeight(kg, unit);
  const [range, setRange] = useState<Range>('3M');

  const days = RANGE_DAYS[range];
  const since = days ? addDays(today, -days) : '';
  const inRange = h.sessions.filter((s) => s.e1rmKg > 0 && s.date >= since);
  // A single session in range still draws from the one before it, so there's a line
  const before = h.sessions.filter((s) => s.e1rmKg > 0 && s.date < since);
  const shown = inRange.length < 2 && before.length ? [before[before.length - 1], ...inRange] : inRange;
  const latest = h.sessions[h.sessions.length - 1];
  const first = shown[0];
  const changePct = first && latest && first !== latest && first.e1rmKg > 0 ? Math.round(((latest.e1rmKg - first.e1rmKg) / first.e1rmKg) * 100) : null;
  const marks = shown.map((s, i) => (s.records.length ? i : -1)).filter((i) => i >= 0);
  const rangeWords = range === 'All' ? 'since you started' : range === '1Y' ? 'in a year' : range === '3M' ? 'in 3 months' : 'in a month';

  // History by month, newest first
  const months: { key: string; label: string; sessions: typeof h.sessions }[] = [];
  for (const s of [...h.sessions].reverse()) {
    const key = s.date.slice(0, 7);
    let m = months[months.length - 1];
    if (!m || m.key !== key) {
      m = { key, label: monthLabel(s.date, today), sessions: [] };
      months.push(m);
    }
    m.sessions.push(s);
  }
  const [showAll, setShowAll] = useState(false);
  const visibleMonths = showAll ? months : months.slice(0, 3);
  const radius = hud ? 4 : 14;

  return (
    <View style={{ gap: 22 }}>
      {latest && latest.e1rmKg > 0 ? (
        <View style={{ gap: 10 }}>
          <View>
            <Text style={[styles.meta, { color: t.textSecondary }]}>Estimated 1RM</Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <Text style={[styles.hero, { color: t.text }]}>{fmt(latest.e1rmKg)}</Text>
              {changePct != null && changePct !== 0 ? (
                <Text style={{ fontSize: 15, fontWeight: '700', color: changePct > 0 ? t.accent : t.textSecondary }}>{`${changePct > 0 ? '+' : '−'}${Math.abs(changePct)}% ${rangeWords}`}</Text>
              ) : null}
            </View>
          </View>
          {shown.length > 1 ? (
            <LineChart
              values={shown.map((s) => s.e1rmKg)}
              marks={marks}
              markColor={gold}
              label={`Estimated 1RM from ${fmt(shown[0].e1rmKg)} to ${fmt(shown[shown.length - 1].e1rmKg)}, ${marks.length} record sessions marked`}
            />
          ) : (
            <Text style={[styles.meta, { color: t.textSecondary }]}>Log it again to start a trend line.</Text>
          )}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', gap: 4 }} accessibilityRole="tablist" accessibilityLabel="Chart range">
              {(Object.keys(RANGE_DAYS) as Range[]).map((r) => (
                <Pressable
                  key={r}
                  onPress={() => setRange(r)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: r === range }}
                  hitSlop={4}
                  style={[styles.pill, { backgroundColor: r === range ? t.border : t.backgroundSelected }, hud && { borderRadius: 3 }]}
                >
                  <Text style={{ color: r === range ? t.text : t.textSecondary, fontSize: 13, fontWeight: '600' }}>{r}</Text>
                </Pressable>
              ))}
            </View>
            {marks.length ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: gold }} />
                <Text style={[styles.meta, { color: t.textSecondary }]}>record</Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      <View style={{ gap: 10 }}>
        <Text style={[styles.h2, { color: t.text }]}>Records</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Best label="Best 1RM" value={h.bestE1rm ? fmt(h.bestE1rm.valueKg) : '–'} when={h.bestE1rm ? daysAgo(h.bestE1rm.date, today) : ''} radius={radius} />
          <Best label="Heaviest" value={h.heaviest ? `${+kgToDisplay(h.heaviest.weightKg, unit).toFixed(2)} × ${h.heaviest.reps}` : '–'} when={h.heaviest ? daysAgo(h.heaviest.date, today) : ''} radius={radius} />
          <Best label="Best session" value={h.bestSession ? `${Math.round(kgToDisplay(h.bestSession.volumeKg, unit)).toLocaleString()} ${unit}` : '–'} when={h.bestSession ? daysAgo(h.bestSession.date, today) : ''} radius={radius} />
        </View>
        {h.repBests.length ? (
          <View style={[styles.card, { backgroundColor: t.backgroundElement, borderRadius: radius }]}>
            <Text style={[styles.meta, { color: t.textSecondary, marginBottom: 8 }]}>{`Best weight for each rep count (${unit})`}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 }}>
              {h.repBests.map((r) => (
                <View key={r.reps} style={{ width: '16.66%', alignItems: 'center' }} accessible accessibilityLabel={`${r.reps} reps: ${fmt(r.weightKg)}`}>
                  <Text style={{ fontSize: 12, color: t.textSecondary }}>{`${r.reps}×`}</Text>
                  <Text style={{ fontSize: 15, fontWeight: '600', color: t.text, fontVariant: ['tabular-nums'] }}>{`${+kgToDisplay(r.weightKg, unit).toFixed(1)}`}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>

      <View style={{ gap: 14 }}>
        <Text style={[styles.h2, { color: t.text }]}>History</Text>
        {visibleMonths.map((m) => (
          <View key={m.key} style={{ gap: 6 }}>
            <Text style={[styles.meta, { color: t.textSecondary, fontWeight: '600' }]}>{m.label}</Text>
            <View style={[styles.card, { backgroundColor: t.backgroundElement, borderRadius: radius, paddingVertical: 2 }]}>
              {m.sessions.map((s, i) => (
                <View key={s.sessionId} style={[styles.row, i < m.sessions.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }]}>
                  <Text style={[styles.meta, { color: t.textSecondary, width: 76 }]}>{daysAgo(s.date, today)}</Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 15, fontWeight: '600', color: t.text, fontVariant: ['tabular-nums'] }}>{setsText(s.sets, unit)}</Text>
                    {s.e1rmKg > 0 ? <Text style={{ fontSize: 12, color: t.textSecondary }}>{`Est. 1RM ${fmt(s.e1rmKg)}`}</Text> : null}
                  </View>
                  {s.records.length ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                      <Icon name="trophy" size={12} color={gold} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: gold }}>{[...new Set(s.records.map(short))].join(' + ')}</Text>
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        ))}
        {months.length > 3 ? (
          <Pressable onPress={() => setShowAll((v) => !v)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ color: t.accent, fontSize: 15, fontWeight: '600' }}>{showAll ? 'Show less' : `Show ${months.length - 3} earlier month${months.length - 3 === 1 ? '' : 's'}`}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function Best({ label, value, when, radius }: { label: string; value: string; when: string; radius: number }) {
  const t = useTheme();
  return (
    <View style={[styles.card, { flex: 1, backgroundColor: t.backgroundElement, borderRadius: radius, gap: 2 }]} accessible accessibilityLabel={`${label}: ${value}, ${when}`}>
      <Text style={{ fontSize: 12, color: t.textSecondary }}>{label}</Text>
      <Text style={{ fontSize: 18, fontWeight: '700', color: t.text, fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={{ fontSize: 12, color: t.textSecondary }}>{when}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  meta: { fontSize: 13, lineHeight: 18 },
  h2: { fontSize: 20, fontWeight: '700', letterSpacing: -0.3 },
  hero: { fontSize: 40, fontWeight: '700', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  pill: { borderRadius: 8, paddingHorizontal: 12, minHeight: 32, justifyContent: 'center' },
  card: { padding: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
});
