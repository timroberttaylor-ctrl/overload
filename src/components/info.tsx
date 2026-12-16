/**
 * Small building blocks for colour-coded information: a coloured icon tile, a stat tile and
 * an up/down trend chip. Colours come from colour-codes (infoCode, muscleCode) so every screen
 * uses the same meaning: green better, orange below, sky history, gold bests.
 */
import { StyleSheet, Text, View } from 'react-native';

import { infoCode, type Code } from '@/constants/colour-codes';
import { useHud, useSchemeName, useTheme } from '@/hooks/use-theme';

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

/** A number with its label and a coloured icon, e.g. workouts this month. */
export function StatTile({ icon, value, label, code }: { icon: IconName; value: string; label: string; code: Code }) {
  const t = useTheme();
  const hud = useHud();
  return (
    <View style={[styles.stat, { backgroundColor: t.backgroundElement, borderColor: code.solid + '40', borderRadius: hud ? 4 : 16 }]} accessible accessibilityLabel={`${label}: ${value}`}>
      <IconTile icon={icon} code={code} size={30} />
      <Text style={[styles.statValue, { color: t.text }, hud && { fontFamily: MONO }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={[styles.statLabel, { color: code.text }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** "▲ +2.5 kg" in green, "▼ −3%" in orange, or a neutral "Same". */
export function TrendChip({ dir, text, suffix }: { dir: 'up' | 'down' | 'same'; text: string; suffix?: string }) {
  const scheme = useSchemeName();
  const hud = useHud();
  const c = infoCode(dir, scheme);
  return (
    <View style={[styles.chip, { backgroundColor: c.tint }, hud && { borderRadius: 3 }]} accessible accessibilityLabel={`${dir === 'up' ? 'Up' : dir === 'down' ? 'Down' : ''} ${text}${suffix ? ` ${suffix}` : ''}`}>
      {dir !== 'same' ? <Icon name={dir === 'up' ? 'caret-up' : 'caret-down'} size={10} color={c.text} /> : null}
      <Text style={[styles.chipText, { color: c.text }]}>{suffix ? `${text} ${suffix}` : text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center' },
  stat: { flex: 1, padding: 12, gap: 6, borderWidth: 1 },
  statValue: { fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 12, fontWeight: '700' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999, alignSelf: 'flex-start' },
  chipText: { fontSize: 12, fontWeight: '700' },
});
