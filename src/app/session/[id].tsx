import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { Alert, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';

import { ActionSheet, type SheetAction } from '@/components/action-sheet';
import { ExerciseDemo } from '@/components/exercise-demo';
import { ExercisePicker } from '@/components/exercise-picker';
import { QuestTracker } from '@/components/level/quest-tracker';
import { liveSessionXp } from '@/db/repositories/leveling';
import { UndoBar, type UndoData } from '@/components/undo-bar';
import { RestTimer } from '@/components/rest-timer';
import { SetRow, type SetValues } from '@/components/set-row';
import { HistorySheet } from '@/components/history-sheet';
import { saveWorkoutToHealth } from '@/integrations/apple-health';
import { NoteSheet } from '@/components/note-sheet';
import { KeepScreenOn } from '@/components/keep-awake';
import { PrToast, type PrToastData } from '@/components/pr-toast';
import { SwapSheet } from '@/components/swap-sheet';
import { TempoChip } from '@/components/tempo-chip';
import { Button, Card, Eyebrow, H2, Icon, ProgressBar, Row, Small } from '@/components/ui';
import { isoDate } from '@/core/dates';
import { describeLoading, loadBar } from '@/core/plates';
import { describePR } from '@/core/records';
import { nextSet, restKindAfter, withLogged } from '@/core/session-flow';
import { daysAgo, setsText, volumeChange } from '@/core/set-text';
import { formatWeight, kgToDisplay } from '@/core/units';
import { getDb } from '@/db/client';
import { getSettings } from '@/db/repositories/settings';
import {
  addExerciseToSession,
  addSet,
  discardSession,
  lastDoneByExercise,
  moveExercise,
  removeExerciseFromSession,
  renameSession,
  restoreSets,
  setSetType,
  easeRemainingSets,
  exerciseHistory,
  headlinePR,
  prForSet,
  finishSession,
  getSessionDetail,
  logSet,
  removeSet,
  sessionCounts,
  setSessionNote,
  setSetNote,
  swapInSession,
  unlogSet,
  updateSet,
  type ExerciseGroup,
  type SetLog,
} from '@/db/repositories/sessions';
import { useDbQuery } from '@/hooks/use-db-query';
import { useHud, useSchemeName, useTheme } from '@/hooks/use-theme';
import { groupName, seriesCode, seriesLabels } from '@/constants/colour-codes';
import { MONO } from '@/components/level/system-panel';

function Elapsed({ since }: { since: number }) {
  const t = useTheme();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  const h = Math.floor(s / 3600);
  const m = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0');
  return (
    <Text
      style={{
        color: t.textSecondary,
        fontVariant: ['tabular-nums'],
        fontWeight: '600',
      }}
    >{`${h ? `${h}:` : ''}${m}:${String(s % 60).padStart(2, '0')}`}</Text>
  );
}

const cardKey = (g: ExerciseGroup) => `${g.exerciseOrder}:${g.exercise.id}`;

/** Past sessions shown inside an exercise card before "Full history" */
const INLINE_HISTORY = 3;

/** "1–2 reps" for RPE 8.5, "2 reps" for RPE 8 */
function rirText(rpe: number): string {
  const r = 10 - rpe;
  if (Number.isInteger(r)) return `${r} rep${r === 1 ? '' : 's'}`;
  return `${Math.floor(r)}–${Math.ceil(r)} reps`;
}

function setLabels(sets: SetLog[]): string[] {
  let n = 0;
  return sets.map((s) => (s.setType === 'warmup' ? 'W' : String(++n)));
}

export default function SessionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const scheme = useSchemeName();
  const hud = useHud();
  const [data, refresh] = useDbQuery((db) => {
    const settings = getSettings(db);
    return {
      detail: getSessionDetail(db, id),
      settings,
      // Level Up mode: what finishing now would earn
      quest: settings.levelMode ? liveSessionXp(db, id) : null,
    };
  });
  const [restEndsAt, setRestEndsAt] = useState<number | null>(null);
  /** Each new rest gets a fresh timer (its own start time, title and lock-screen activity) */
  const [rest, setRest] = useState<{ key: number; title: string }>({ key: 0, title: 'Rest' });
  const [toast, setToast] = useState<PrToastData | null>(null);
  /** Sets that beat a record when logged in this visit (shown with a trophy) */
  const [prSets, setPrSets] = useState<Set<string>>(() => new Set());
  const [historyFor, setHistoryFor] = useState<ExerciseGroup | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  const [swapFor, setSwapFor] = useState<ExerciseGroup | null>(null);
  /** Which note is being written: a set (by id) or the whole workout */
  const [noteFor, setNoteFor] = useState<{ kind: 'set'; set: SetLog; title: string } | { kind: 'session' } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [picking, setPicking] = useState(false);
  const [sheet, setSheet] = useState<{ title: string; subtitle?: string; actions: SheetAction[] } | null>(null);
  const [undo, setUndo] = useState<UndoData | null>(null);
  const hideUndo = useCallback(() => setUndo(null), []);
  /** Exercise cards with their past lifts expanded (opened automatically for a newly added exercise) */
  const [openHistory, setOpenHistory] = useState<Set<string>>(() => new Set());
  /** Exercise cards in edit mode: each set shows a delete button and the card a Remove button */
  const [editing, setEditing] = useState<Set<string>>(() => new Set());
  const toggleEditing = (key: string) =>
    setEditing((o) => {
      const n = new Set(o);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  /** An empty workout opens the exercise picker straight away, once. */
  const autoPicked = useRef(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const cardY = useRef(new Map<string, number>());
  /** Card to bring into view when the rest timer ends (auto-advance after rest) */
  const pendingScroll = useRef<string | null>(null);
  const scrollToCard = useCallback((key: string) => {
    const y = cardY.current.get(key);
    if (y != null) scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
  }, []);
  const endRest = useCallback(() => {
    setRestEndsAt(null);
    const key = pendingScroll.current;
    pendingScroll.current = null;
    if (key) scrollToCard(key);
  }, [scrollToCard]);
  const onRestDone = endRest;

  const emptyLive = !!data?.detail && data.detail.session.status === 'in_progress' && data.detail.groups.length === 0;
  useEffect(() => {
    if (emptyLive && !autoPicked.current) {
      autoPicked.current = true;
      setPicking(true);
    }
  }, [emptyLive]);

  if (!data?.detail) return null;
  const { detail, settings } = data;
  const { session, groups } = detail;
  const unit = settings.units;
  const live = session.status === 'in_progress';
  const today = isoDate();
  const counts = sessionCounts(detail);
  const allSets = groups.flatMap((g) => g.sets);
  // Superset-aware: A1 → A2 → A1 → A2…, not every set of A1 first.
  const upNext = nextSet(groups);
  const nextSetId = upNext?.setId;
  const nextGroup = upNext ? groups[upNext.groupIndex] : undefined;
  const rpeTargets = [...new Set(allSets.filter((s) => s.setType !== 'warmup' && s.targetRpe != null && s.targetRpe < 10).map((s) => s.targetRpe!))];
  const nextLabel = nextGroup ? `${nextGroup.exercise.name} · set ${setLabels(nextGroup.sets)[nextGroup.sets.findIndex((s) => s.id === nextSetId)]}` : undefined;

  const guard = (label: string, fn: () => void) => {
    try {
      fn();
    } catch (e) {
      Alert.alert(label, e instanceof Error ? e.message : String(e));
    }
    refresh();
  };

  const toggle = (group: ExerciseGroup, set: SetLog, v: SetValues) =>
    guard('Log set', () => {
      Keyboard.dismiss();
      if (set.completed) {
        setPrSets((p) => {
          const n = new Set(p);
          n.delete(set.id);
          return n;
        });
        return unlogSet(getDb(), set.id);
      }
      if (v.weightKg == null || v.reps == null) throw new Error('Enter a weight (0 for bodyweight) and reps first');
      logSet(getDb(), set.id, {
        weightKg: v.weightKg,
        reps: v.reps,
        rpe: v.rpe,
      });
      // Correcting a finished workout: just save it, no rest timer or coaching.
      if (!live) return;
      const fmt = (kg: number) => formatWeight(kg, unit);
      // Effort ran well over target: lighten the rest of this exercise so the sets stay at target RPE.
      const eased = easeRemainingSets(getDb(), set.id);
      const easedText = eased
        ? `RPE ${eased.rpe} vs target ${eased.targetRpe}, so the next ${eased.count === 1 ? 'set drops' : `${eased.count} sets drop`} to ${fmt(eased.toKg)}. Feeling fresh? Change it back.`
        : null;
      const pr = headlinePR(prForSet(getDb(), set.id));
      if (pr) {
        setPrSets((p) => new Set(p).add(set.id));
        setToast({ key: Date.now(), title: `New PR: ${fmt(v.weightKg)} × ${v.reps}`, detail: easedText ?? describePR(pr, fmt) });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } else {
        if (eased && easedText) setToast({ key: Date.now(), title: `Lighter for the rest: ${fmt(eased.toKg)}`, detail: easedText, kind: 'info' });
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
      // Superset round: a short changeover to the next exercise, the full rest after the last one.
      const idx = groups.indexOf(group);
      const after = withLogged(groups, set.id);
      const changeover = restKindAfter(after, idx) === 'changeover';
      const restS = changeover ? settings.supersetChangeoverS : (set.restS ?? group.restS);
      setRest((r) => ({ key: r.key + 1, title: changeover ? 'Next' : 'Rest' }));
      setRestEndsAt(restS > 0 ? Date.now() + restS * 1000 : null);
      // Auto-advance: bring the next exercise into view once this one is finished.
      const next = nextSet(after);
      const nextGroup = next ? groups[next.groupIndex] : undefined;
      pendingScroll.current = null;
      if (nextGroup && nextGroup !== group) {
        const key = cardKey(nextGroup);
        if (settings.autoAdvanceAfterLog || changeover || restS === 0) {
          if (settings.autoAdvanceAfterLog || settings.autoAdvanceAfterRest) setTimeout(() => scrollToCard(key), 150);
        } else if (settings.autoAdvanceAfterRest) pendingScroll.current = key;
      }
    });

  const saveDraft = (set: SetLog, v: SetValues) =>
    guard('Save', () => {
      if (v.weightKg === set.weightKg && v.reps === set.reps && v.rpe === set.rpe) return;
      updateSet(getDb(), set.id, v);
    });

  const finish = () => {
    const go = () =>
      guard('Finish workout', () => {
        finishSession(getDb(), session.id);
        // Apple Health (opt-in, installed iOS builds). Logged-later workouts have made-up times, so they're skipped.
        if (settings.appleHealth && !session.isBackfill) saveWorkoutToHealth({ start: new Date(session.startedAt), end: new Date() }).catch(() => {});
        router.replace({
          pathname: '/session/summary',
          params: { id: session.id },
        });
      });
    const missing = counts.planned - counts.done;
    if (missing > 0) {
      Alert.alert('Finish workout?', `${missing} planned set${missing === 1 ? ' is' : 's are'} not logged. The workout will be saved as partial.`, [
        { text: 'Keep going', style: 'cancel' },
        { text: 'Finish', onPress: go },
      ]);
    } else go();
  };

  const discard = () =>
    Alert.alert('Discard workout?', 'Nothing from this workout will be saved, and the program will not move on.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () =>
          guard('Discard', () => {
            discardSession(getDb(), session.id);
            router.back();
          }),
      },
    ]);

  const showUndo = (message: string, ids: string[]) =>
    setUndo((u) => ({
      key: (u?.key ?? 0) + 1,
      message,
      undo: () => guard('Undo', () => restoreSets(getDb(), ids)),
    }));

  const setMenu = (g: ExerciseGroup, set: SetLog, label: string) => {
    const title = `${g.exercise.name} · set ${label}`;
    setSheet({
      title,
      subtitle: set.completed ? 'Logged' : 'Not logged yet',
      actions: [
        set.setType === 'warmup'
          ? { label: 'Make it a working set', icon: 'barbell-outline', tone: 'up', onPress: () => guard('Set type', () => setSetType(getDb(), set.id, 'working')) }
          : { label: 'Mark as warm-up', icon: 'flame-outline', tone: 'warmup', onPress: () => guard('Set type', () => setSetType(getDb(), set.id, 'warmup')) },
        { label: set.note ? 'Edit note' : 'Add note', icon: 'create-outline', tone: 'note', onPress: () => setNoteFor({ kind: 'set', set, title }) },
        {
          label: 'Delete set',
          icon: 'trash-outline',
          destructive: true,
          onPress: () =>
            guard('Delete set', () => {
              removeSet(getDb(), set.id);
              showUndo(`Set ${label} deleted`, [set.id]);
            }),
        },
      ],
    });
  };

  const deleteSet = (set: SetLog, label: string) =>
    guard('Delete set', () => {
      removeSet(getDb(), set.id);
      showUndo(`Set ${label} deleted`, [set.id]);
    });
  const removeExercise = (g: ExerciseGroup) =>
    guard('Remove exercise', () => {
      const ids = removeExerciseFromSession(getDb(), session.id, g.exerciseOrder);
      showUndo(`${g.exercise.name} removed`, ids);
    });

  const orders = [...new Set(groups.map((g) => g.exerciseOrder))];
  const exerciseMenu = (g: ExerciseGroup) => {
    const pos = orders.indexOf(g.exerciseOrder);
    const labels = setLabels(g.sets);
    setSheet({
      title: g.exercise.name,
      subtitle: `${g.sets.filter((x) => x.setType !== 'warmup').length} sets`,
      actions: [
        ...(live ? [{ label: 'Swap for another exercise', icon: 'swap-horizontal' as const, tone: 'swap' as const, onPress: () => setSwapFor(g) }] : []),
        { label: 'Edit or delete sets', icon: 'pencil', tone: 'delete', onPress: () => toggleEditing(cardKey(g)) },
        { label: 'Past lifts', icon: 'time-outline', tone: 'history', onPress: () => setHistoryFor(g) },
        { label: 'How to do it', icon: 'information-circle-outline', tone: 'howto', onPress: () => router.push({ pathname: '/exercise/[id]', params: { id: g.exercise.id } }) },
        {
          label: 'Note',
          icon: 'create-outline',
          tone: 'note',
          onPress: () => {
            const working = g.sets.filter((x) => x.setType !== 'warmup');
            const target = [...working].reverse().find((x) => x.completed) ?? working[0] ?? g.sets[0];
            setNoteFor({ kind: 'set', set: target, title: `${g.exercise.name} · set ${labels[g.sets.indexOf(target)]}` });
          },
        },
        { label: 'Move up', icon: 'arrow-up', tone: 'move', disabled: pos <= 0, onPress: () => guard('Move', () => moveExercise(getDb(), session.id, g.exerciseOrder, -1)) },
        { label: 'Move down', icon: 'arrow-down', tone: 'move', disabled: pos >= orders.length - 1, onPress: () => guard('Move', () => moveExercise(getDb(), session.id, g.exerciseOrder, 1)) },
        {
          label: 'Remove exercise',
          icon: 'trash-outline',
          destructive: true,
          onPress: () =>
            guard('Remove exercise', () => {
              const ids = removeExerciseFromSession(getDb(), session.id, g.exerciseOrder);
              showUndo(`${g.exercise.name} removed`, ids);
            }),
        },
      ],
    });
  };

  const addExercise = (exerciseId: string) => {
    setPicking(false);
    guard('Add exercise', () => {
      const order = addExerciseToSession(getDb(), session.id, exerciseId);
      // Show what you did last time, and bring the new card into view.
      setOpenHistory((o) => new Set(o).add(`${order}:${exerciseId}`));
      setTimeout(() => scrollToCard(`${order}:${exerciseId}`), 350);
    });
  };

  const toggleHistory = (key: string) =>
    setOpenHistory((o) => {
      const n = new Set(o);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Stack.Screen
        options={{
          title: session.name,
          headerRight: () => (live && !session.isBackfill ? <Elapsed since={session.startedAt} /> : null),
        }}
      />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 160 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        automaticallyAdjustKeyboardInsets
      >
        <View style={{ gap: 8 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Eyebrow color={live ? t.accent : t.textSecondary}>
              {live ? (session.isBackfill ? `Logging a past workout · ${session.date}` : 'In progress') : `${session.status} · ${session.date}${session.isBackfill ? ' · logged later' : ''}`}
            </Eyebrow>
            <Row gap={16}>
              <Pressable onPress={() => setRenaming(true)} accessibilityRole="button" accessibilityLabel="Rename workout" hitSlop={8}>
                <Small style={{ color: t.accent, fontWeight: '700' }}>Rename</Small>
              </Pressable>
              {live ? (
                <Pressable onPress={discard} accessibilityRole="button" hitSlop={8}>
                  <Small style={{ color: t.danger, fontWeight: '700' }}>Discard</Small>
                </Pressable>
              ) : null}
            </Row>
          </Row>
          {counts.planned ? (
            <>
              <ProgressBar value={counts.done / counts.planned} />
              <Small>
                {counts.done} of {counts.planned} working sets logged
              </Small>
            </>
          ) : null}
          {live && rpeTargets.length ? (
            <Small>
              {`RPE ${rpeTargets.length === 1 ? rpeTargets[0] : 'targets'} ${rpeTargets.length === 1 ? `means about ${rirText(rpeTargets[0])} left in the tank. ` : 'show how hard each set should feel. '}`}
              Keep the weight while a set lands within 1 of target; if one goes higher, OVRLD lightens the rest of that exercise.
            </Small>
          ) : null}
          {!live ? <Small>Fixing this workout: edit any number, tick or untick sets, add or delete sets and exercises. Changes save as you go.</Small> : null}
        </View>

        {live && data.quest ? <QuestTracker quest={data.quest} name={session.name} /> : null}

        {groups.length === 0 ? (
          <Card raised style={{ padding: 20, gap: 10, alignItems: 'center' }}>
            <Icon name="barbell-outline" size={30} color={t.accent} />
            <H2>Add your first exercise</H2>
            <Small style={{ textAlign: 'center' }}>Pick whatever&apos;s free. Each exercise fills in from the last time you did it, so you can see what to beat.</Small>
            <Button title="Add exercise" icon="add" onPress={() => setPicking(true)} style={{ alignSelf: 'stretch' }} />
          </Card>
        ) : null}

        {groups.map((g, gi, all) => {
          const labels = setLabels(g.sets);
          const sc = g.series ? seriesCode(g.series, scheme) : null;
          const seriesLabel = seriesLabels(all.map((x) => x.series))[gi];
          const groupSize = g.series ? all.filter((x) => x.series === g.series).length : 1;
          const firstOfGroup = groupSize > 1 && all.findIndex((x) => x.series === g.series) === gi;
          const key = cardKey(g);
          const historyOpen = openHistory.has(key);
          // Sessions before the one already shown as "Last time"
          const past = historyOpen && g.lastTime ? exerciseHistory(getDb(), g.exercise.id, { excludeSessionId: session.id, limit: INLINE_HISTORY + 1 }).allTime.filter((p) => p.sessionId !== g.lastTime!.sessionId).slice(0, INLINE_HISTORY) : [];
          // Previous column: last time's working sets, matched by working-set number.
          const prevSets = g.lastTime?.sets ?? null;
          let workingIdx = 0;
          const isEditing = editing.has(key);
          // Today's working volume against the same number of sets last time
          const doneSets = g.sets.filter((x) => x.completed && x.setType !== 'warmup' && x.weightKg != null && x.reps != null);
          const volToday = doneSets.reduce((n, x) => n + x.weightKg! * x.reps!, 0);
          const volLast = g.lastTime ? g.lastTime.sets.slice(0, doneSets.length).reduce((n, x) => n + x.weightKg * x.reps, 0) : 0;
          const volCmp = doneSets.length ? volumeChange(volToday, volLast) : null;
          // The engine's advice; the generic "filled in from last time" line is left out (the Prev column says it)
          const advice = live && !isEditing && g.note && !g.note.startsWith('Filled in from last time') ? g.note : null;
          return (
            <View key={key} onLayout={(e: LayoutChangeEvent) => cardY.current.set(key, e.nativeEvent.layout.y)} style={{ gap: 6 }}>
              {firstOfGroup && sc ? (
                <Row gap={6} style={{ paddingLeft: 4 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: sc.solid }} />
                  <Small style={{ color: sc.text, fontWeight: '600' }}>{`${groupName(groupSize)} ${g.series} · ${groupSize} exercises back to back`}</Small>
                </Row>
              ) : null}
              <Card style={{ gap: 14, ...(sc ? { borderLeftWidth: 3, borderLeftColor: sc.solid } : null) }}>
                {/* Header: what it is, then two plain actions */}
                <Row gap={12} style={{ flexWrap: 'nowrap', alignItems: 'center' }}>
                  <ExerciseDemo exerciseId={g.exercise.id} equipment={g.exercise.equipment} size="sm" onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: g.exercise.id } })} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Row gap={6} style={{ flexWrap: 'nowrap' }}>
                      {g.series ? <Text style={{ color: sc?.text ?? t.accent, fontWeight: '800', fontSize: 13 }}>{seriesLabel}</Text> : null}
                      <Text style={[styles.name, { color: t.text }, hud && styles.hudName]} numberOfLines={2}>
                        {g.exercise.name}
                      </Text>
                    </Row>
                    <Row gap={8}>
                      <Text style={[styles.meta, { color: t.textSecondary }]}>{`${cap(g.exercise.primaryMuscle)} · ${cap(g.exercise.equipment)}`}</Text>
                      <TempoChip tempo={g.tempo} />
                    </Row>
                  </View>
                  <Pressable onPress={() => toggleEditing(key)} accessibilityRole="button" accessibilityLabel={isEditing ? 'Done editing' : `Edit or delete ${g.exercise.name} sets`} hitSlop={8} style={styles.textBtn}>
                    <Text style={{ color: t.accent, fontWeight: isEditing ? '800' : '600', fontSize: 15 }}>{isEditing ? 'Done' : 'Edit'}</Text>
                  </Pressable>
                  {!isEditing ? (
                    <Pressable onPress={() => exerciseMenu(g)} accessibilityRole="button" accessibilityLabel={`${g.exercise.name} options`} hitSlop={8} style={styles.iconBtn}>
                      <Icon name="ellipsis-horizontal-circle" size={24} color={t.textSecondary} />
                    </Pressable>
                  ) : null}
                </Row>

                {advice ? <Small>{advice}</Small> : null}
                {g.lastNotes.length && !isEditing ? (
                  <View style={{ gap: 2, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: t.warning }}>
                    <Small style={{ fontWeight: '600' }}>Your note, {g.lastNotes[0].date}</Small>
                    {g.lastNotes.map((n, i) => (
                      <Small key={i} style={{ color: t.text }}>
                        {n.note}
                      </Small>
                    ))}
                  </View>
                ) : null}

                {/* Last time: reference only, quiet; tap for the sessions before it */}
                {g.lastTime && !isEditing ? (
                  <Pressable
                    onPress={() => toggleHistory(key)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: historyOpen }}
                    accessibilityLabel={`Last time ${daysAgo(g.lastTime.date, today)}: ${setsText(g.lastTime.sets, unit)}. ${historyOpen ? 'Hide' : 'Show'} earlier lifts`}
                    style={{ gap: 6 }}
                  >
                    <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }} gap={8}>
                      <View style={{ flex: 1, gap: 1 }}>
                        <Text style={[styles.meta, { color: t.textSecondary }]}>{`Last time · ${daysAgo(g.lastTime.date, today)}`}</Text>
                        <Text style={[styles.lastValue, { color: t.text }]}>{setsText(g.lastTime.sets, unit)}</Text>
                      </View>
                      <Icon name={historyOpen ? 'chevron-up' : 'chevron-down'} size={16} color={t.textSecondary} />
                    </Row>
                    {historyOpen ? (
                      <View style={{ gap: 5 }}>
                        {past.map((p) => (
                          <Row key={p.sessionId} style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }} gap={8}>
                            <Text style={[styles.meta, { color: t.textSecondary, width: 86 }]}>{daysAgo(p.date, today)}</Text>
                            <Text style={[styles.meta, { color: t.text, flex: 1, fontVariant: ['tabular-nums'] }]}>{setsText(p.sets, unit)}</Text>
                          </Row>
                        ))}
                        <Pressable onPress={() => setHistoryFor(g)} accessibilityRole="button" hitSlop={6}>
                          <Text style={{ color: t.accent, fontWeight: '600', fontSize: 14 }}>All history and bests</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </Pressable>
                ) : null}

                {live && !isEditing && g.exercise.equipment === 'barbell'
                  ? (() => {
                      const next = g.sets.find((x) => !x.completed && x.setType !== 'warmup' && x.weightKg != null) ?? [...g.sets].reverse().find((x) => x.weightKg != null);
                      const l = next?.weightKg != null ? loadBar(kgToDisplay(next.weightKg, unit), unit, unit === 'kg' ? settings.plateIncrementKg : 5) : null;
                      return l ? <Text style={[styles.meta, { color: t.textSecondary }]}>{`Plates: ${describeLoading(l, unit)}`}</Text> : null;
                    })()
                  : null}

                <View style={{ gap: 2 }}>
                  <Row style={{ paddingHorizontal: 4 }}>
                    <Text style={[styles.col, { width: 28, color: t.textSecondary }]}>Set</Text>
                    {prevSets ? <Text style={[styles.col, { flex: 1.1, color: t.textSecondary }]}>Last</Text> : null}
                    <Text style={[styles.col, { flex: 1.4, color: t.textSecondary }]}>{unit}</Text>
                    <Text style={[styles.col, { flex: 1, color: t.textSecondary }]}>{g.exercise.pattern === 'carry' ? 'm' : 'Reps'}</Text>
                    <Text style={[styles.col, { flex: 1, color: t.textSecondary }]}>RPE</Text>
                    <View style={{ width: 44 }} />
                  </Row>
                  {g.sets.map((s, i) => {
                    const prev = prevSets && s.setType !== 'warmup' ? (prevSets[workingIdx++] ?? null) : prevSets ? null : undefined;
                    return (
                      <SetRow
                        key={`${s.id}:${s.weightKg ?? '-'}:${s.reps ?? '-'}`}
                        set={s}
                        label={labels[i]}
                        unit={unit}
                        mode={live ? 'player' : 'review'}
                        highlighted={live && !isEditing && s.id === nextSetId}
                        pr={prSets.has(s.id)}
                        previous={prev === undefined ? undefined : prev ? { weightKg: prev.weightKg, reps: prev.reps } : null}
                        onSaveDraft={(v) => saveDraft(s, v)}
                        onToggle={(v) => toggle(g, s, v)}
                        onChipPress={() => setMenu(g, s, labels[i])}
                        onLongPress={() => setMenu(g, s, labels[i])}
                        editing={isEditing}
                        onDelete={() => deleteSet(s, labels[i])}
                      />
                    );
                  })}
                </View>

                {g.sets
                  .map((s, i) => ({ s, label: labels[i] }))
                  .filter(({ s }) => s.note)
                  .map(({ s, label }) => (
                    <Pressable key={`note:${s.id}`} onPress={() => setNoteFor({ kind: 'set', set: s, title: `${g.exercise.name} · set ${label}` })} accessibilityRole="button">
                      <Text style={[styles.meta, { color: t.text }]}>
                        <Text style={{ color: t.textSecondary }}>{`Set ${label} note  `}</Text>
                        {s.note}
                      </Text>
                    </Pressable>
                  ))}

                {isEditing ? (
                  <Pressable onPress={() => removeExercise(g)} accessibilityRole="button" style={styles.footerBtn}>
                    <Icon name="trash-outline" size={18} color={t.danger} />
                    <Text style={{ color: t.danger, fontWeight: '600', fontSize: 15 }}>Remove exercise</Text>
                  </Pressable>
                ) : (
                  <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                    <Pressable onPress={() => guard('Add set', () => addSet(getDb(), session.id, g.exerciseOrder))} accessibilityRole="button" accessibilityLabel={`Add a set to ${g.exercise.name}`} style={styles.footerBtn}>
                      <Icon name="add-circle" size={20} color={t.accent} />
                      <Text style={[{ color: t.accent, fontWeight: '600', fontSize: 15 }, hud && { fontFamily: MONO, letterSpacing: 1 }]}>{hud ? 'ADD SET' : 'Add set'}</Text>
                    </Pressable>
                    {doneSets.length ? (
                      <Text style={[styles.meta, { color: t.textSecondary }]}>
                        {`${Math.round(kgToDisplay(volToday, unit)).toLocaleString()} ${unit}`}
                        {volCmp && volCmp.dir !== 'same' ? <Text style={{ color: volCmp.dir === 'up' ? t.accent : t.textSecondary, fontWeight: '700' }}>{`  ${volCmp.dir === 'up' ? '▲' : '▼'} ${volCmp.text.replace(/^[+−]/, '')}`}</Text> : null}
                      </Text>
                    ) : null}
                  </Row>
                )}
              </Card>
            </View>
          );
        })}

        {groups.length ? <Button title="Add exercise" icon="add-circle-outline" variant="secondary" onPress={() => setPicking(true)} /> : null}

        <Card onPress={() => setNoteFor({ kind: 'session' })}>
          <Row gap={8} style={{ flexWrap: 'nowrap' }}>
            <Icon name="chatbox-ellipses-outline" size={20} color={session.notes ? t.warning : t.accent} />
            <View style={{ flex: 1 }}>
              <H2>Workout note</H2>
              <Small style={session.notes ? { color: t.text } : undefined}>{session.notes ?? 'How did it go? Anything to remember next week?'}</Small>
            </View>
            <Icon name="chevron-forward" size={18} color={t.textSecondary} />
          </Row>
        </Card>
        {live ? <Button title="Finish workout" icon="flag" onPress={finish} /> : null}
        <Small>Tap a set number for warm-up, note or delete. Tap a Last value to copy it. Everything saves as you go.</Small>
      </ScrollView>

      {live && settings.keepScreenOn ? <KeepScreenOn /> : null}

      {live && restEndsAt ? (
        <RestTimer key={rest.key} title={rest.title} endsAt={restEndsAt} sound={settings.restCountdownSound} onChange={(v) => (v == null ? endRest() : setRestEndsAt(v))} onDone={onRestDone} nextLabel={nextLabel} />
      ) : null}

      <UndoBar data={undo} onHide={hideUndo} lift={live && restEndsAt ? 76 : 0} />

      <PrToast toast={toast} onHide={hideToast} />

      <ActionSheet visible={!!sheet} title={sheet?.title} subtitle={sheet?.subtitle} actions={sheet?.actions ?? []} onClose={() => setSheet(null)} />

      <ExercisePicker
        visible={picking}
        title="Add exercise"
        unit={unit}
        lastDone={picking ? lastDoneByExercise(getDb(), { excludeSessionId: session.id }) : undefined}
        onClose={() => setPicking(false)}
        onPick={(ex) => addExercise(ex.id)}
      />

      <HistorySheet
        visible={!!historyFor}
        title={historyFor?.exercise.name ?? ''}
        unit={unit}
        history={historyFor ? exerciseHistory(getDb(), historyFor.exercise.id, { programExerciseId: historyFor.programExerciseId, excludeSessionId: session.id }) : null}
        onClose={() => setHistoryFor(null)}
      />

      <NoteSheet
        visible={!!noteFor}
        title={noteFor?.kind === 'set' ? 'Note on this set' : 'Workout note'}
        subtitle={noteFor?.kind === 'set' ? noteFor.title : session.name}
        initial={noteFor?.kind === 'set' ? noteFor.set.note : noteFor?.kind === 'session' ? session.notes : null}
        onClose={() => setNoteFor(null)}
        onSave={(note) => {
          const n = noteFor;
          setNoteFor(null);
          if (n) guard('Note', () => (n.kind === 'set' ? setSetNote(getDb(), n.set.id, note) : setSessionNote(getDb(), session.id, note)));
        }}
      />

      <NoteSheet
        visible={renaming}
        title="Workout name"
        initial={session.name}
        placeholder="e.g. Push day, Hotel gym"
        maxLength={60}
        hint=""
        saveLabel="Save"
        multiline={false}
        onClose={() => setRenaming(false)}
        onSave={(name) => {
          setRenaming(false);
          if (name) guard('Rename', () => renameSession(getDb(), session.id, name));
        }}
      />

      <SwapSheet
        visible={!!swapFor}
        exercise={swapFor?.exercise ?? null}
        allowProgram={!!session.enrolmentId && !!swapFor?.programExerciseId}
        onClose={() => setSwapFor(null)}
        onPick={(toId, scope) => {
          const g = swapFor;
          setSwapFor(null);
          if (g)
            guard('Swap', () =>
              swapInSession(getDb(), {
                sessionId: session.id,
                exerciseOrder: g.exerciseOrder,
                toExerciseId: toId,
                scope,
                today: isoDate(),
              }),
            );
        }}
      />
    </View>
  );
}

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

const styles = StyleSheet.create({
  name: { flex: 1, fontSize: 17, fontWeight: '700', letterSpacing: -0.2 },
  hudName: { fontFamily: MONO, fontSize: 15, letterSpacing: 1, textTransform: 'uppercase' },
  meta: { fontSize: 13, lineHeight: 18 },
  lastValue: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  col: { fontSize: 11, fontWeight: '600', textAlign: 'center' },
  textBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  iconBtn: { minHeight: 44, minWidth: 36, alignItems: 'center', justifyContent: 'center' },
  footerBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
});
