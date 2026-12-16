import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { InfoKind } from '@/constants/colour-codes';
import { useHud, useTheme } from '@/hooks/use-theme';

import { HudCorners, MONO } from './level/system-panel';
import { Icon, Small, type IconName } from './ui';

export type SheetAction = {
  label: string;
  icon: IconName;
  onPress: () => void;
  destructive?: boolean;
  /** Greyed out and not tappable (e.g. "Move up" on the first exercise) */
  disabled?: boolean;
  /** Kept for callers; tiles are neutral so only destructive actions carry colour */
  tone?: InfoKind;
};

/**
 * Bottom action sheet with icons. Used instead of Alert menus: Android's Alert shows at most
 * three buttons, and a list with icons is quicker to scan mid-set.
 */
export function ActionSheet({ visible, title, subtitle, actions, onClose }: { visible: boolean; title?: string; subtitle?: string; actions: SheetAction[]; onClose: () => void }) {
  const t = useTheme();
  const bottom = useSafeAreaInsets().bottom;
  // Level Up mode: a system window (square frame, glowing corner brackets, monospaced header).
  const hud = useHud();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close menu" />
      <View style={[styles.sheet, { backgroundColor: t.backgroundElement, paddingBottom: 12 + bottom }, hud && [styles.hudSheet, { borderColor: t.accent + '66', shadowColor: t.accent }]]}>
        {hud ? <HudCorners color={t.accent} /> : <View style={[styles.grabber, { backgroundColor: t.border }]} />}
        {title ? (
          <View style={{ paddingHorizontal: 20, paddingBottom: 6, paddingTop: hud ? 8 : 0 }}>
            <Text style={[{ color: t.text, fontWeight: '700', fontSize: 16 }, hud && { fontFamily: MONO, fontSize: 13, letterSpacing: 1.6 }]} numberOfLines={1}>
              {hud ? `[ ${title.toUpperCase()} ]` : title}
            </Text>
            {subtitle ? <Small>{subtitle}</Small> : null}
          </View>
        ) : null}
        {actions.map((a) => {
          const color = a.disabled ? t.textSecondary : a.destructive ? t.danger : t.text;
          return (
            <Pressable
              key={a.label}
              disabled={a.disabled}
              onPress={() => {
                onClose();
                a.onPress();
              }}
              accessibilityRole="button"
              accessibilityState={{ disabled: !!a.disabled }}
              style={({ pressed }) => [styles.item, { opacity: a.disabled ? 0.45 : 1, backgroundColor: pressed ? t.backgroundSelected : 'transparent' }]}
            >
              {(() => {
                // One colour job only: red means delete. Everything else is calm and neutral.
                const c = a.destructive ? { tint: t.danger + '1F', text: t.danger } : { tint: t.backgroundSelected, text: t.text };
                return (
                  <View style={[styles.tile, { backgroundColor: c.tint }, hud && { borderRadius: 3 }]}>
                    <Icon name={a.icon} size={19} color={c.text} />
                  </View>
                );
              })()}
              <Text style={[{ color, fontSize: 16, fontWeight: '600' }, hud && { fontFamily: MONO, fontSize: 14, letterSpacing: 0.8 }]}>{hud ? `› ${a.label}` : a.label}</Text>
            </Pressable>
          );
        })}
        <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => [styles.cancel, { backgroundColor: pressed ? t.border : t.backgroundSelected }, hud && { borderRadius: 4, borderWidth: 1, borderColor: t.border }]}>
          <Text style={[{ color: t.text, fontSize: 16, fontWeight: '700' }, hud && { fontFamily: MONO, fontSize: 13, letterSpacing: 1.6 }]}>{hud ? 'CANCEL' : 'Cancel'}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0009' },
  sheet: { borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 8 },
  hudSheet: { borderTopLeftRadius: 4, borderTopRightRadius: 4, borderWidth: 1, borderBottomWidth: 0, marginHorizontal: 6, shadowOpacity: 0.6, shadowRadius: 16, shadowOffset: { width: 0, height: 0 }, elevation: 12 },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 10 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, minHeight: 54 },
  tile: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  cancel: { marginHorizontal: 16, marginTop: 8, borderRadius: 12, minHeight: 50, alignItems: 'center', justifyContent: 'center' },
});
