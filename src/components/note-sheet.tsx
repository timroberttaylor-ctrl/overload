import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

import { Button, H2, Row, Small } from './ui';

/** Bottom sheet for writing a short note. `initial` pre-fills it; saving an empty note clears it. */
export function NoteSheet({
  visible,
  title,
  subtitle,
  initial,
  onSave,
  onClose,
  placeholder = 'e.g. left shoulder felt off on the last rep',
  maxLength = 280,
  hint = 'Notes show next time you do this exercise and in your week review.',
  saveLabel = 'Save note',
  multiline = true,
}: {
  placeholder?: string;
  maxLength?: number;
  hint?: string;
  saveLabel?: string;
  multiline?: boolean;
  visible: boolean;
  title: string;
  subtitle?: string;
  initial: string | null;
  onSave: (note: string | null) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const [text, setText] = useState(initial ?? '');
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} onShow={() => setText(initial ?? '')}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.sheet, { backgroundColor: t.backgroundElement }]}>
          <H2>{title}</H2>
          {subtitle ? <Small>{subtitle}</Small> : null}
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={placeholder}
            placeholderTextColor={t.textSecondary}
            multiline={multiline}
            autoFocus
            maxLength={maxLength}
            returnKeyType={multiline ? 'default' : 'done'}
            onSubmitEditing={multiline ? undefined : () => onSave(text.trim() || null)}
            style={{ minHeight: multiline ? 90 : 0, color: t.text, backgroundColor: t.backgroundSelected, borderRadius: 10, padding: 12, textAlignVertical: 'top', fontSize: 15 }}
          />
          <Small>{`${text.length}/${maxLength}${hint ? ` · ${hint}` : ''}`}</Small>
          <Row>
             <Button title={saveLabel} icon="checkmark" onPress={() => onSave(text.trim() || null)} style={{ flex: 1 }} />
            {initial && multiline ? <Button title="Delete" variant="ghost" onPress={() => onSave(null)} /> : null}
            <Button title="Cancel" variant="secondary" onPress={onClose} />
          </Row>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0008' },
  sheet: { padding: 16, paddingBottom: 28, gap: 10, borderTopLeftRadius: 18, borderTopRightRadius: 18 },
});
