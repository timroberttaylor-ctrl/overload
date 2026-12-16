import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';

import { KEYBOARD_DONE_ID } from '@/components/keyboard-done';
import { MONO } from '@/components/level/system-panel';
import { compareSet, setCompact } from '@/core/set-text';
import { parseWeightInput, weightInputValue, type WeightUnit } from '@/core/units';
import type { SetLog } from '@/db/repositories/sessions';
import { effortBand, effortCode, setCode, type SetKind } from '@/constants/colour-codes';
import { Icon } from '@/components/ui';
import { useHud, useSchemeName, useTheme } from '@/hooks/use-theme';
import { useKeyboardAction } from '@/state/keyboard-action';

export type SetValues = { weightKg: number | null; reps: number | null; rpe: number | null };

type Props = {
  set: SetLog;
  label: string;
  unit: WeightUnit;
  /** Player: logging live. Review: correcting a finished workout (no timers or toasts). */
  mode: 'player' | 'review';
  /**
   * The matching set from last time, for the Previous column (undefined hides the column,
   * null shows "–"). Tapping it copies those numbers into this set.
   */
  previous?: { weightKg: number; reps: number } | null;
  /** Tap on the set number: the set menu (type, note, delete) */
  onChipPress?: () => void;
  /** Edit mode: a red delete button takes the place of the tick */
  editing?: boolean;
  onDelete?: () => void;
  highlighted?: boolean;
  /** This set beat a record when it was logged */
  pr?: boolean;
  onSaveDraft: (v: SetValues) => void;
  onToggle?: (v: SetValues) => void;
  onLongPress?: () => void;
};

const parseReps = (t: string) => (t.trim() === '' ? null : Number.isInteger(Number(t)) ? Number(t) : null);
const parseRpe = (t: string) => {
  const v = Number(t.replace(',', '.'));
  return t.trim() === '' || !Number.isFinite(v) ? null : v;
};

type Field = 'weight' | 'reps' | 'rpe';

/**
 * One set: weight, reps, optional RPE and a tick. Values are pre-filled with the
 * engine's targets, so a set done as planned is a single tap.
 *
 * Keyboard flow: Enter (Android) or the bar above the number pad (iOS) moves
 * weight → reps → RPE, and Enter on RPE logs the set, same as tapping the tick.
 */
export function SetRow({ set, label, unit, highlighted, pr, previous, onSaveDraft, onToggle, onLongPress, onChipPress, editing, onDelete }: Props) {
  const t = useTheme();
  const scheme = useSchemeName();
  const hud = useHud();
  const [w, setW] = useState(weightInputValue(set.weightKg, unit));
  const [r, setR] = useState(set.reps != null ? String(set.reps) : '');
  const [rpe, setRpe] = useState(set.rpe != null ? String(set.rpe) : '');
  const values = (): SetValues => ({ weightKg: parseWeightInput(w, unit), reps: parseReps(r), rpe: parseRpe(rpe) });
  const save = () => onSaveDraft(values());
  const done = set.completed;
  // Pre-filled numbers (from last time or the program) stay dim until you confirm or change
  // them, so a suggestion is never mistaken for something you've done.
  const [initial] = useState(() => ({ w, r }));
  const confirmed = done || w !== initial.w || r !== initial.r;
  // Against last time: only "better" gets colour (the accent); below is a quiet grey arrow.
  const cmp = previous ? compareSet({ weightKg: parseWeightInput(w, unit), reps: parseReps(r) }, previous, unit) : null;
  const cmpShown = cmp && cmp.dir !== 'same' && (done || confirmed) ? cmp : null;
  const cmpColor = cmpShown?.dir === 'up' ? t.accent : t.textSecondary;

  const repsRef = useRef<TextInputInstance>(null);
  const rpeRef = useRef<TextInputInstance>(null);
  const setAction = useKeyboardAction((k) => k.setAction);
  const clearAction = useKeyboardAction((k) => k.clearAction);
  const owner = (f: Field) => `${set.id}:${f}`;
  const canLog = !done && !!onToggle;
  const logWith = (v: SetValues) => {
    clearAction(owner('rpe'));
    onToggle?.(v);
  };
  // What "Next" / "Log set" does for the focused field (iOS bar); `v` = the values right now.
  const arm = (f: Field, v: SetValues) => {
    if (f === 'weight') setAction({ owner: owner(f), label: 'Next', run: () => repsRef.current?.focus() });
    else if (f === 'reps') setAction({ owner: owner(f), label: 'Next', run: () => rpeRef.current?.focus() });
    else if (canLog) setAction({ owner: owner(f), label: 'Log set', run: () => logWith(v) });
    else clearAction(owner(f));
  };
  const blur = (f: Field) => {
    clearAction(owner(f));
    save();
  };
  const input = [styles.input, { color: confirmed ? t.text : t.textSecondary, borderColor: 'transparent', backgroundColor: done ? 'transparent' : t.backgroundSelected }, hud && styles.hudBox];
  // Set type: warm-up muted, working green, to-failure rose, a record gold.
  const kind: SetKind = set.setType === 'warmup' ? 'warmup' : pr && done ? 'pr' : set.toFailure ? 'failure' : 'working';
  // Level Up mode: working sets glow in the HUD blue instead of the usual green.
  const kc = hud && kind === 'working' ? { solid: t.accent, tint: t.accentDim, text: t.accent } : setCode(kind, scheme);
  // The set number stays quiet: the row tint and tick already say "done". Only records (gold)
  // and to-failure sets (rose) get colour here.
  const chipBg = kind === 'pr' ? kc.solid : kind === 'failure' ? kc.tint : 'transparent';
  const chipFg = kind === 'pr' ? t.accentText : kind === 'failure' ? kc.text : done ? t.text : t.textSecondary;
  // Effort: the RPE box tints with how hard the set was.
  const band = effortBand(parseRpe(rpe));
  const ec = band ? effortCode(band, scheme) : null;
  const rpeInput = [...input, ec ? { backgroundColor: ec.tint, color: ec.text } : null];

  return (
    <Pressable onLongPress={onLongPress} style={[styles.row, done && { backgroundColor: t.accentDim }, hud && styles.hudBox]}>
      <Pressable
        onPress={onChipPress}
        disabled={!onChipPress}
        accessibilityRole="button"
        accessibilityLabel={`Set ${label} options`}
        accessibilityHint="Change set type, add a note or delete the set"
        hitSlop={6}
        style={[styles.labelChip, { backgroundColor: chipBg }, hud && styles.hudChip]}
      >
        {kind === 'pr' ? (
          <View accessible accessibilityLabel="New record">
            <Icon name="trophy" size={15} color={chipFg} />
          </View>
        ) : (
          <Text style={[styles.label, { color: chipFg }, hud && { fontFamily: MONO }]} accessibilityLabel={kind === 'failure' ? `${label}, to failure` : undefined}>
            {kind === 'failure' ? 'F' : label}
          </Text>
        )}
      </Pressable>
      {previous !== undefined ? (
        <Pressable
          onPress={() => {
            if (!previous) return;
            const nw = weightInputValue(previous.weightKg, unit);
            const nr = String(previous.reps);
            setW(nw);
            setR(nr);
            onSaveDraft({ weightKg: parseWeightInput(nw, unit), reps: previous.reps, rpe: parseRpe(rpe) });
          }}
          disabled={!previous || done}
          accessibilityRole="button"
          accessibilityLabel={previous ? `Last time ${setCompact(previous, unit)}${cmpShown ? `, this set ${cmpShown.text}` : ''}. Tap to use` : 'No previous set'}
          style={styles.prev}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 1 }}>
            {cmpShown ? <Icon name={cmpShown.dir === 'up' ? 'caret-up' : 'caret-down'} size={9} color={cmpColor} /> : null}
            <Text
              style={[styles.prevText, { color: cmpShown ? cmpColor : t.textSecondary }, hud && { fontFamily: MONO, fontSize: 12 }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              {previous ? setCompact(previous, unit) : '–'}
            </Text>
          </View>
        </Pressable>
      ) : null}
      <View style={styles.cell}>
        <TextInput
          value={w}
          onChangeText={setW}
          onFocus={() => arm('weight', values())}
          onEndEditing={() => blur('weight')}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => repsRef.current?.focus()}
          keyboardType="decimal-pad"
          placeholder={unit}
          placeholderTextColor={t.textSecondary}
          style={input}
          selectTextOnFocus
          inputAccessoryViewID={KEYBOARD_DONE_ID}
          accessibilityLabel={`${label} weight`}
        />
      </View>
      <View style={styles.cellSmall}>
        <TextInput
          ref={repsRef}
          value={r}
          onChangeText={setR}
          onFocus={() => arm('reps', values())}
          onEndEditing={() => blur('reps')}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => rpeRef.current?.focus()}
          keyboardType="number-pad"
          placeholder={set.toFailure ? 'max' : 'reps'}
          placeholderTextColor={t.textSecondary}
          style={input}
          selectTextOnFocus
          inputAccessoryViewID={KEYBOARD_DONE_ID}
          accessibilityLabel={set.toFailure ? `${label} reps, to failure` : `${label} reps`}
        />
      </View>
      <View style={styles.cellSmall}>
        <TextInput
          ref={rpeRef}
          value={rpe}
          onChangeText={(text) => {
            setRpe(text);
            arm('rpe', { ...values(), rpe: parseRpe(text) });
          }}
          onFocus={() => arm('rpe', values())}
          onEndEditing={() => blur('rpe')}
          returnKeyType={canLog ? 'go' : 'done'}
          submitBehavior="blurAndSubmit"
          onSubmitEditing={() => (canLog ? logWith(values()) : save())}
          keyboardType="decimal-pad"
          placeholder={set.targetRpe != null ? `@${set.targetRpe}` : 'RPE'}
          placeholderTextColor={t.textSecondary}
          style={rpeInput}
          selectTextOnFocus
          inputAccessoryViewID={KEYBOARD_DONE_ID}
          accessibilityLabel={`${label} RPE`}
        />
      </View>
      {editing ? (
        <Pressable
          onPress={onDelete}
          accessibilityRole="button"
          accessibilityLabel={`Delete set ${label}`}
          style={[styles.tick, { borderColor: 'transparent' }]}
        >
          <Icon name="remove-circle" size={24} color={t.danger} />
        </Pressable>
      ) : onToggle ? (
        <Pressable
          onPress={() => onToggle?.(values())}
          accessibilityRole="button"
          accessibilityLabel={done ? `Undo ${label}` : `Log ${label}`}
          style={[
            styles.tick,
            // The next set's tick is outlined in the accent: the one thing to do next.
            { backgroundColor: done ? t.accent : 'transparent', borderColor: done || highlighted ? t.accent : t.border, borderWidth: highlighted && !done ? 2 : 1.5 },
            hud && styles.hudBox,
            hud && done && { shadowColor: t.accent, shadowOpacity: 0.8, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } },
          ]}
        >
          <Icon name="checkmark" size={20} color={done ? t.accentText : t.textSecondary} weight="bold" />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 5, paddingHorizontal: 4, borderRadius: 12 },
  labelChip: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 13, fontWeight: '700', textAlign: 'center' },
  cell: { flex: 1.4 },
  cellSmall: { flex: 1 },
  input: { borderWidth: 1.5, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 8, fontSize: 18, fontWeight: '700', textAlign: 'center', fontVariant: ['tabular-nums'] },
  hudBox: { borderRadius: 3 },
  hudChip: { borderRadius: 2 },
  prev: { flex: 1.1, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  prevText: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  tick: { width: 44, height: 44, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
