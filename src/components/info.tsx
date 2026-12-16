/**
 * Small building blocks for colour-coded information: a coloured icon tile, a stat tile and
 * an up/down trend chip. Colours come from colour-codes (infoCode, muscleCode) so every screen
 * uses the same meaning: green better, orange below, sky history, gold bests.
 */
import { StyleSheet, Text, View } from 'react-native';

import type { Code } from '@/constants/colour-codes';
import { useHud, useTheme } from '@/hooks/use-theme';

import { MONO } from './level/system-panel';
import { Icon, type IconName } from './ui';

export function IconTile({ icon, code, size = 34 }: { icon: IconName; code: Pick<Code, 'tint' | 'text'>; size?: number }) {
  const hud = useHud();
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: hud ? 3 : Math.round(size * 0.28), backgroundColor: code.tint }]}>
      <Icon name={icon} size={Math.round(size * 0.55)} color={code.text} />
    </View>
  );
}

/** A big number with a quiet label underneath (the value is the point, the label is secondary). */
export function StatTile({ value, label }: { value: string; label: string }) {
  const t = useTheme();
  const hud = useHud();
  return (
    <View style={[styles.stat, { backgroundColor: t.backgroundElement, borderRadius: hud ? 4 : 16 }]} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[styles.statValue, { color: t.text }, hud && { fontFamily: MONO }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={[styles.statLabel, { color: t.textSecondary }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** "▲ +2.5 kg" in the accent, "▼ −3%" in grey, or a neutral "Same". */
export function TrendChip({ dir, text, suffix }: { dir: 'up' | 'down' | 'same'; text: string; suffix?: string }) {
  const t = useTheme();
  const hud = useHud();
  // Only progress gets the accent; a dip is shown, but quietly.
  const c = dir === 'up' ? { tint: t.accentDim, text: t.accent } : { tint: 'transparent', text: t.textSecondary };
  return (
    <View style={[styles.chip, { backgroundColor: c.tint }, hud && { borderRadius: 3 }]} accessible accessibilityLabel={`${dir === 'up' ? 'Up' : dir === 'down' ? 'Down' : ''} ${text}${suffix ? ` ${suffix}` : ''}`}>
      {dir !== 'same' ? <Icon name={dir === 'up' ? 'caret-up' : 'caret-down'} size={10} color={c.text} /> : null}
      <Text style={[styles.chipText, { color: c.text }]}>{suffix ? `${text} ${suffix}` : text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center' },
  stat: { flex: 1, paddingVertical: 14, paddingHorizontal: 12, gap: 2 },
  statValue: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 13, fontWeight: '500' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999, alignSelf: 'flex-start' },
  chipText: { fontSize: 12, fontWeight: '700' },
});
