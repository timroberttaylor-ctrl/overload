import { useEffect } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';

export type UndoData = { key: number; message: string; undo: () => void };

const SHOW_MS = 6000;

/**
 * "Set removed · Undo" bar. Deleting is instant (no "are you sure?"), and this is the safety
 * net, the way most workout and mail apps do it. `lift` raises it above the rest timer.
 */
export function UndoBar({ data, onHide, lift = 0 }: { data: UndoData | null; onHide: () => void; lift?: number }) {
  const t = useTheme();
  const bottom = useSafeAreaInsets().bottom;
  useEffect(() => {
    if (!data) return;
    AccessibilityInfo.announceForAccessibility(`${data.message}. Undo available.`);
    const id = setTimeout(onHide, SHOW_MS);
    return () => clearTimeout(id);
  }, [data, onHide]);
  if (!data) return null;
  return (
    <View style={[styles.bar, { bottom: 12 + bottom + lift, backgroundColor: t.text }]} accessibilityLiveRegion="polite">
      <Text style={[styles.msg, { color: t.background }]} numberOfLines={2}>
        {data.message}
      </Text>
      <Pressable
        onPress={() => {
          data.undo();
          onHide();
        }}
        accessibilityRole="button"
        accessibilityLabel="Undo"
        hitSlop={10}
        style={styles.btn}
      >
        <Text style={{ color: t.accent, fontWeight: '800', fontSize: 15 }}>UNDO</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 12,
    right: 12,
    borderRadius: 12,
    paddingLeft: 16,
    paddingRight: 6,
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    zIndex: 30,
  },
  msg: { flex: 1, fontSize: 15, fontWeight: '600' },
  btn: { paddingHorizontal: 14, paddingVertical: 12 },
});
