import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useState } from 'react';

import { infoCode } from '@/constants/colour-codes';
import { isoDate } from '@/core/dates';
import { daysAgo, setsText } from '@/core/set-text';
import { formatWeight, type WeightUnit } from '@/core/units';
import type { ExerciseHistory } from '@/db/repositories/sessions';
import { useHud, useSchemeName, useTheme } from '@/hooks/use-theme';

import { IconTile, TrendChip } from './info';
import { Body, H2, Icon, Pill, Row, Small } from './ui';

/**
 * Past lifts for one exercise without leaving the workout: your bests, how the estimated 1RM
 * has moved, and each session with its change against the one before. When the exercise is
 * part of a program you can switch between that program slot and all time.
 */
export function HistorySheet({ visible, title, history, unit, onClose }: { visible: boolean; title: string; history: ExerciseHistory | null; unit: WeightUnit; onClose: () => void }) {
  const t = useTheme();
  const scheme = useSchemeName();
  const hud = useHud();
  const [tab, setTab] = useState<'program' | 'all'>('program');
  const fmt = (kg: number) => formatWeight(kg, unit);
  const hasProgram = !!history?.inProgram.length;
  const list = history ? (tab === 'program' && hasProgram ? history.inProgram : history.allTime) : [];
  const today = isoDate();
  const best = infoCode('best', scheme);
  const heavy = infoCode('swap', scheme);
  const hist = infoCode('history', scheme);
  const bestE1 = history?.bestE1RM?.valueKg ?? 0;
  // Oldest → newest for the bars
  const trend = [...list].reverse().slice(-12);
  const max = Math.max(1, ...trend.map((s) => s.e1rmKg));
  const min = Math.min(...trend.map((s) => s.e1rmKg));
  const floor = min - (max - min || max * 0.1) * 0.6;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: t.background }} edges={['top', 'bottom']}>
        <Row style={{ justifyContent: 'space-between', padding: 16, flexWrap: 'nowrap' }}>
          <Row gap={10} style={{ flex: 1, flexWrap: 'nowrap' }}>
            <IconTile icon="time-outline" code={hist} />
            <View style={{ flex: 1 }}>
              <Small style={{ color: hist.text, fontWeight: '700' }}>Past lifts</Small>
              <H2>{title}</H2>
            </View>
          </Row>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close history" hitSlop={12} style={{ padding: 6 }}>
            <Icon name="close" size={26} />
          </Pressable>
        </Row>
        <FlatList
          data={list}
          keyExtractor={(s) => s.sessionId}
          contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 8 }}
          ListHeaderComponent={
            history ? (
              <View style={{ gap: 12, marginBottom: 6 }}>
                <Row gap={10} style={{ flexWrap: 'nowrap' }}>
                  <View style={[styles.best, { backgroundColor: best.tint, borderColor: best.solid + '55' }, hud && { borderRadius: 4 }]}>
                    <Row gap={6}>
                      <Icon name="trophy" size={14} color={best.text} />
                      <Small style={{ color: best.text, fontWeight: '700' }}>Best est. 1RM</Small>
                    </Row>
                    <Text style={[styles.bestValue, { color: t.text }]}>{history.bestE1RM ? fmt(history.bestE1RM.valueKg) : '–'}</Text>
                    {history.bestE1RM ? <Small>{daysAgo(history.bestE1RM.date, today)}</Small> : null}
                  </View>
                  <View style={[styles.best, { backgroundColor: heavy.tint, borderColor: heavy.solid + '55' }, hud && { borderRadius: 4 }]}>
                    <Row gap={6}>
                      <Icon name="barbell" size={14} color={heavy.text} />
                      <Small style={{ color: heavy.text, fontWeight: '700' }}>Heaviest set</Small>
                    </Row>
                    <Text style={[styles.bestValue, { color: t.text }]}>{history.heaviest ? `${fmt(history.heaviest.weightKg)} × ${history.heaviest.reps}` : '–'}</Text>
                    {history.heaviest ? <Small>{daysAgo(history.heaviest.date, today)}</Small> : null}
                  </View>
                </Row>

                {trend.length > 1 ? (
                  <View style={{ gap: 6 }}>
                    <Small style={{ fontWeight: '700' }}>Estimated 1RM, oldest to newest</Small>
                    <View style={{ height: 70, flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
                      {trend.map((s, i) => {
                        const isBest = Math.abs(s.e1rmKg - bestE1) < 0.01;
                        const prev = trend[i - 1];
                        const up = prev ? s.e1rmKg > prev.e1rmKg + 0.01 : false;
                        const color = isBest ? best.solid : up ? infoCode('up', scheme).solid : i === trend.length - 1 ? hist.solid : t.backgroundSelected;
                        return (
                          <View
                            key={s.sessionId}
                            accessibilityLabel={`${s.date}: ${fmt(s.e1rmKg)}`}
                            style={{ flex: 1, height: Math.max(6, ((s.e1rmKg - floor) / (max - floor || 1)) * 70), backgroundColor: color, borderRadius: hud ? 1 : 4 }}
                          />
                        );
                      })}
                    </View>
                    <Row gap={12}>
                      <Legend color={infoCode('up', scheme).solid} label="Up on the session before" />
                      <Legend color={best.solid} label="Best" />
                    </Row>
                  </View>
                ) : null}

                {history.repRecords.length ? (
                  <View style={{ gap: 6 }}>
                    <Small style={{ fontWeight: '700' }}>Best weight for each rep count</Small>
                    <Row gap={6}>
                      {history.repRecords.slice(0, 8).map((r) => (
                        <View key={r.reps} style={[styles.repChip, { borderColor: best.solid + '55' }, hud && { borderRadius: 3 }]}>
                          <Text style={{ color: best.text, fontWeight: '800', fontSize: 12 }}>{r.reps}×</Text>
                          <Text style={{ color: t.text, fontWeight: '600', fontSize: 12 }}>{fmt(r.weightKg)}</Text>
                        </View>
                      ))}
                    </Row>
                  </View>
                ) : null}

                {hasProgram ? (
                  <Row>
                    <Pill label="This program" active={tab === 'program'} onPress={() => setTab('program')} />
                    <Pill label="All time" active={tab === 'all'} onPress={() => setTab('all')} />
                  </Row>
                ) : null}
              </View>
            ) : undefined
          }
          ListEmptyComponent={<Body muted>No history yet. Today&apos;s sets will be the first.</Body>}
          renderItem={({ item, index }) => {
            const older = list[index + 1];
            const d = older ? Math.round((item.e1rmKg - older.e1rmKg) * 100) / 100 : null;
            const isBest = Math.abs(item.e1rmKg - bestE1) < 0.01;
            return (
              <View style={[styles.row, { backgroundColor: t.backgroundElement, borderColor: isBest ? best.solid + '88' : t.border }, hud && { borderRadius: 4 }]}>
                <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }} gap={8}>
                  <Row gap={6} style={{ flex: 1, flexWrap: 'nowrap' }}>
                    {isBest ? <Icon name="trophy" size={14} color={best.text} /> : null}
                    <Body style={{ fontWeight: '700' }}>{daysAgo(item.date, today)}</Body>
                    <Small>{item.date}</Small>
                  </Row>
                  {d == null ? null : Math.abs(d) < 0.01 ? <TrendChip dir="same" text="Same" /> : <TrendChip dir={d > 0 ? 'up' : 'down'} text={`${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}`} />}
                </Row>
                <Text style={{ color: t.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{setsText(item.sets, unit)}</Text>
                <Small>Est. 1RM {fmt(item.e1rmKg)}</Small>
              </View>
            );
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <Row gap={5}>
      <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: color }} />
      <Small>{label}</Small>
    </Row>
  );
}

const styles = StyleSheet.create({
  best: { flex: 1, padding: 12, gap: 4, borderRadius: 14, borderWidth: 1 },
  bestValue: { fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  repChip: { flexDirection: 'row', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1 },
  row: { gap: 4, padding: 12, borderRadius: 12, borderWidth: 1 },
});
