/**
 * Small charts drawn with plain views (no native SVG module, so they ship in an over-the-air
 * update): a segmented control, a sparkline and a line chart with marked points.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { useHud, useTheme } from '@/hooks/use-theme';

import { MONO } from './level/system-panel';

/** iOS-style segmented control. */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  const t = useTheme();
  const hud = useHud();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={[styles.seg, { backgroundColor: t.backgroundSelected }, hud && { borderRadius: 4 }]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[styles.segItem, on && { backgroundColor: hud ? t.accentDim : t.border }, hud && { borderRadius: 3 }]}
          >
            <Text style={[{ color: on ? t.text : t.textSecondary, fontSize: 14, fontWeight: '600' }, hud && { fontFamily: MONO, letterSpacing: 1, color: on ? t.accent : t.textSecondary }]}>{hud ? o.label.toUpperCase() : o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A line through points, scaled to the box. */
function Line({ values, width, height, color, thickness, pad }: { values: number[]; width: number; height: number; color: string; thickness: number; pad: number }) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || Math.max(1, max * 0.05);
  const xs = values.map((_, i) => (values.length === 1 ? width / 2 : pad + (i * (width - pad * 2)) / (values.length - 1)));
  const ys = values.map((v) => pad + (1 - (v - min) / span) * (height - pad * 2));
  return (
    <>
      {values.slice(1).map((_, i) => {
        const x1 = xs[i];
        const y1 = ys[i];
        const x2 = xs[i + 1];
        const y2 = ys[i + 1];
        const len = Math.hypot(x2 - x1, y2 - y1);
        const angle = Math.atan2(y2 - y1, x2 - x1);
        return (
          <View
            key={i}
            style={{
              position: 'absolute',
              left: (x1 + x2) / 2 - len / 2,
              top: (y1 + y2) / 2 - thickness / 2,
              width: len,
              height: thickness,
              borderRadius: thickness / 2,
              backgroundColor: color,
              transform: [{ rotate: `${angle}rad` }],
            }}
          />
        );
      })}
    </>
  );
}

/** Tiny trend line for list rows. Accent when it ends higher than it starts, grey otherwise. */
export function Sparkline({ values, width = 56, height = 22 }: { values: number[]; width?: number; height?: number }) {
  const t = useTheme();
  if (values.length < 2) return <View style={{ width, height }} />;
  const up = values[values.length - 1] > values[0];
  return (
    <View style={{ width, height }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Line values={values} width={width} height={height} color={up ? t.accent : t.textSecondary} thickness={2} pad={2} />
    </View>
  );
}

/**
 * Line chart that fills its width. `marks` are indexes drawn as gold dots (records); the last
 * point is always dotted. Faint guide lines at the top, middle and bottom.
 */
export function LineChart({ values, marks = [], height = 120, markColor, label }: { values: number[]; marks?: number[]; height?: number; markColor: string; label: string }) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const pad = 6;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || Math.max(1, max * 0.05);
  const pos = (i: number) => ({
    x: values.length === 1 ? width / 2 : pad + (i * (width - pad * 2)) / (values.length - 1),
    y: pad + (1 - (values[i] - min) / span) * (height - pad * 2),
  });
  const dot = (i: number, color: string, size: number) => {
    const p = pos(i);
    return <View key={`d${i}`} style={{ position: 'absolute', left: p.x - size / 2, top: p.y - size / 2, width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
  };
  return (
    <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ height }} accessible accessibilityRole="image" accessibilityLabel={label}>
      {[0, 0.5, 1].map((f) => (
        <View key={f} style={{ position: 'absolute', left: 0, right: 0, top: pad + f * (height - pad * 2), height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
      ))}
      {width > 0 && values.length > 1 ? <Line values={values} width={width} height={height} color={t.accent} thickness={2.5} pad={pad} /> : null}
      {width > 0 ? marks.filter((i) => i >= 0 && i < values.length).map((i) => dot(i, markColor, 9)) : null}
      {width > 0 && values.length && !marks.includes(values.length - 1) ? dot(values.length - 1, t.accent, 8) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  seg: { flexDirection: 'row', borderRadius: 10, padding: 3 },
  segItem: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 34, borderRadius: 8 },
});
