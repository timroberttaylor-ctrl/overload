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
import { Body, Button, Card, Eyebrow, H2, Icon, ProgressBar, Row, Small, type IconName } from '@/components/ui';
import { isoDate } from '@/core/dates';
import { describeLoading, loadBar } from '@/core/plates';
import { describePR } from '@/core/records';
import { nextSet, restKindAfter, withLogged } from '@/core/session-flow';
import { daysAgo, setCompact, setsText, volumeChange } from '@/core/set-text';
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
import { groupName, infoCode, muscleCode, seriesCode, seriesLabels, type Code } from '@/constants/colour-codes';
import { EquipmentIcon } from '@/components/exercise-thumb';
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
  /** Corner radius for boxes inside cards: square-ish in the Level Up HUD */
  const boxRadius = hud ? 4 : 10;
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
          const mc = muscleCode(g.exercise.primaryMuscle, scheme);
          const hc = infoCode('history', scheme);
          const del = infoCode('delete', scheme);
          // Today's working volume against last time, once something is logged
          const doneSets = g.sets.filter((x) => x.completed && x.setType !== 'warmup' && x.weightKg != null && x.reps != null);
          const volToday = doneSets.reduce((n, x) => n + x.weightKg! * x.reps!, 0);
          // Like for like: today's logged sets against the same number of sets last time
          const volLast = g.lastTime ? g.lastTime.sets.slice(0, doneSets.length).reduce((n, x) => n + x.weightKg * x.reps, 0) : 0;
          const volCmp = doneSets.length ? volumeChange(volToday, volLast) : null;
          const lastBest = g.lastTime?.sets.length ? g.lastTime.sets.reduce((a, b) => (b.weightKg > a.weightKg || (b.weightKg === a.weightKg && b.reps > a.reps) ? b : a)) : null;
          return (
            <View key={key} onLayout={(e: LayoutChangeEvent) => cardY.current.set(key, e.nativeEvent.layout.y)} style={{ gap: 6 }}>
              {firstOfGroup && sc ? (
                <Row gap={6} style={{ paddingLeft: 4 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: sc.solid }} />
                  <Small style={{ color: sc.text, fontWeight: '600' }}>{`${groupName(groupSize)} ${g.series} · ${groupSize} exercises back to back`}</Small>
                </Row>
              ) : null}
              <Card
                style={{
                  borderLeftWidth: 4,
                  borderLeftColor: sc ? sc.solid : mc.solid,
                  ...(isEditing ? { borderColor: del.solid, borderWidth: 1.5, borderLeftWidth: 4, borderLeftColor: del.solid } : null),
                }}
              >
                <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                  <Row gap={10} style={{ flex: 1, flexWrap: 'nowrap' }}>
                    <ExerciseDemo exerciseId={g.exercise.id} equipment={g.exercise.equipment} size="sm" tint={{ bg: mc.tint, fg: mc.text }} onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: g.exercise.id } })} />
                    <View style={{ flex: 1, gap: 4 }}>
                      <Row gap={6} style={{ flexWrap: 'nowrap' }}>
                        {g.series ? (
                          <View
                            style={{
                              minWidth: 22,
                              height: 22,
                              borderRadius: 6,
                              backgroundColor: sc?.tint ?? t.accentDim,
                              alignItems: 'center',
                              justifyContent: 'center',
                              paddingHorizontal: 4,
                            }}
                          >
                            <Text style={{ color: sc?.text ?? t.accent, fontWeight: '700', fontSize: 12 }}>{seriesLabel}</Text>
                          </View>
                        ) : null}
                        <H2 style={{ flex: 1 }}>{g.exercise.name}</H2>
                      </Row>
                      <Row gap={6}>
                        <View style={[styles.chip, { backgroundColor: mc.tint }, hud && { borderRadius: 3 }]}>
                          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: mc.solid }} />
                          <Text style={[styles.chipText, { color: mc.text }]}>{g.exercise.primaryMuscle}</Text>
                        </View>
                        <View style={[styles.chip, { backgroundColor: t.backgroundSelected }, hud && { borderRadius: 3 }]}>
                          <EquipmentIcon equipment={g.exercise.equipment} size={13} color={t.textSecondary} />
                          <Text style={[styles.chipText, { color: t.textSecondary }]}>{g.exercise.equipment}</Text>
                        </View>
                        <TempoChip tempo={g.tempo} />
                      </Row>
                    </View>
                  </Row>
                  {isEditing ? (
                    <Pressable onPress={() => toggleEditing(key)} accessibilityRole="button" accessibilityLabel="Done editing" hitSlop={8} style={[styles.doneBtn, { backgroundColor: t.accent }, hud && { borderRadius: 3 }]}>
                      <Text style={{ color: t.accentText, fontWeight: '800', fontSize: 14 }}>Done</Text>
                    </Pressable>
                  ) : (
                    <Row gap={2} style={{ flexWrap: 'nowrap' }}>
                      {live ? <HeaderButton icon="swap-horizontal" label={`Swap ${g.exercise.name}`} color={infoCode('swap', scheme)} onPress={() => setSwapFor(g)} /> : null}
                      <HeaderButton icon="pencil" label={`Edit or delete ${g.exercise.name} sets`} color={del} onPress={() => toggleEditing(key)} />
                      <HeaderButton icon="ellipsis-horizontal-circle" label={`${g.exercise.name} options`} color={{ tint: t.backgroundSelected, text: t.textSecondary }} onPress={() => exerciseMenu(g)} />
                    </Row>
                  )}
                </Row>
                {isEditing ? (
                  <View style={[styles.editBar, { backgroundColor: del.tint, borderColor: del.solid + '66' }, hud && { borderRadius: 3 }]}>
                    <Icon name="trash-outline" size={16} color={del.text} />
                    <Small style={{ flex: 1, color: del.text, fontWeight: '600' }}>Tap a bin to delete a set. You can undo.</Small>
                    <Pressable onPress={() => removeExercise(g)} accessibilityRole="button" hitSlop={6} style={[styles.removeBtn, { backgroundColor: del.solid }, hud && { borderRadius: 3 }]}>
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>Remove exercise</Text>
                    </Pressable>
                  </View>
                ) : null}
                {g.note && live && !isEditing ? (
                  <Row gap={6} style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                    <Icon name="trending-up" size={16} color={t.accent} />
                    <Body muted style={{ flex: 1, fontSize: 13 }}>
                      {g.note}
                    </Body>
                  </Row>
                ) : null}
                {g.lastNotes.length ? (
                  <View style={{ gap: 2, padding: 8, borderRadius: 8, backgroundColor: t.warning + '1A' }}>
                    <Small style={{ color: t.warning, fontWeight: '700' }}>Your note from {g.lastNotes[0].date}</Small>
                    {g.lastNotes.map((n, i) => (
                      <Small key={i} style={{ color: t.text }}>
                        {n.note}
                      </Small>
                    ))}
                  </View>
                ) : null}

                {/* Last time, tappable for the sessions before it */}
                {g.lastTime ? (
                  <Pressable
                    onPress={() => toggleHistory(key)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: historyOpen }}
                    accessibilityLabel={`Last time ${daysAgo(g.lastTime.date, today)}: ${setsText(g.lastTime.sets, unit)}. ${historyOpen ? 'Hide' : 'Show'} earlier lifts`}
                    style={{ padding: 10, borderRadius: boxRadius, backgroundColor: hc.tint, gap: 6, borderWidth: 1, borderColor: hc.solid + '40' }}
                  >
                    <Row gap={10} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                      <View style={[styles.tile, { backgroundColor: hc.solid + '33' }, hud && { borderRadius: 3 }]}>
                        <Icon name="time-outline" size={17} color={hc.text} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Small style={{ fontWeight: '700', color: hc.text }}>{`Last time · ${daysAgo(g.lastTime.date, today)}`}</Small>
                        <Body style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>{setsText(g.lastTime.sets, unit)}</Body>
                      </View>
                      {lastBest && g.lastTime.sets.some((x) => x.weightKg !== lastBest.weightKg || x.reps !== lastBest.reps) ? (
                        <View style={[styles.chip, { backgroundColor: infoCode('best', scheme).tint }, hud && { borderRadius: 3 }]}>
                          <Icon name="trophy" size={11} color={infoCode('best', scheme).text} />
                          <Text style={[styles.chipText, { color: infoCode('best', scheme).text, textTransform: 'none' }]}>{setCompact(lastBest, unit)}</Text>
                        </View>
                      ) : null}
                      <Icon name={historyOpen ? 'chevron-up' : 'chevron-down'} size={16} color={hc.text} />
                    </Row>
                    {historyOpen ? (
                      <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: hc.solid + '40', paddingTop: 6 }}>
                        {past.length ? <Small style={{ fontWeight: '700' }}>Before that</Small> : null}
                        {past.map((p) => (
                          <Row key={p.sessionId} style={{ justifyContent: 'space-between', flexWrap: 'nowrap', alignItems: 'flex-start' }} gap={8}>
                            <Small style={{ width: 84 }}>{daysAgo(p.date, today)}</Small>
                            <Small style={{ flex: 1, color: t.text, fontVariant: ['tabular-nums'] }}>{setsText(p.sets, unit)}</Small>
                          </Row>
                        ))}
                        <Pressable onPress={() => setHistoryFor(g)} accessibilityRole="button" hitSlop={6} style={{ paddingTop: 2 }}>
                          <Small style={{ color: hc.text, fontWeight: '700' }}>Full history and bests ›</Small>
                        </Pressable>
                      </View>
                    ) : null}
                  </Pressable>
                ) : null}

                {live && g.exercise.equipment === 'barbell'
                  ? (() => {
                      const next = g.sets.find((x) => !x.completed && x.setType !== 'warmup' && x.weightKg != null) ?? [...g.sets].reverse().find((x) => x.weightKg != null);
                      const l = next?.weightKg != null ? loadBar(kgToDisplay(next.weightKg, unit), unit, unit === 'kg' ? settings.plateIncrementKg : 5) : null;
                      return l ? (
                        <Row gap={6} style={{ flexWrap: 'nowrap' }}>
                          <Icon name="barbell-outline" size={15} color={t.accent} />
                          <Small style={{ flex: 1 }}>{describeLoading(l, unit)}</Small>
                        </Row>
                      ) : null;
                    })()
                  : null}
                <Row style={{ paddingHorizontal: 4 }}>
                  <Eyebrow style={{ width: 28, textAlign: 'center', fontSize: 10 }}>Set</Eyebrow>
                  {prevSets ? <Eyebrow style={{ flex: 1.1, textAlign: 'center', fontSize: 10 }}>Prev</Eyebrow> : null}
                  <Eyebrow style={{ flex: 1.4, textAlign: 'center', fontSize: 10 }}>{unit}</Eyebrow>
                  <Eyebrow style={{ flex: 1, textAlign: 'center', fontSize: 10 }}>{g.exercise.pattern === 'carry' ? 'Metres' : 'Reps'}</Eyebrow>
                  <Eyebrow style={{ flex: 1, textAlign: 'center', fontSize: 10 }}>RPE</Eyebrow>
                  <Eyebrow style={{ width: 44, textAlign: 'center', fontSize: 10 }}>{live ? 'Log' : 'Done'}</Eyebrow>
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
                      highlighted={live && s.id === nextSetId}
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
                {g.sets
                  .map((s, i) => ({ s, label: labels[i] }))
                  .filter(({ s }) => s.note)
                  .map(({ s, label }) => (
                    <Pressable key={`note:${s.id}`} onPress={() => setNoteFor({ kind: 'set', set: s, title: `${g.exercise.name} · set ${label}` })} accessibilityRole="button">
                      <Row gap={6} style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                        <Icon name="chatbox-ellipses-outline" size={15} color={t.warning} />
                        <Small style={{ flex: 1, color: t.text }}>
                          Set {label}: {s.note}
                        </Small>
                      </Row>
                    </Pressable>
                  ))}
                {volCmp || doneSets.length ? (
                  <Row gap={8} style={{ paddingHorizontal: 2 }}>
                    <Small>
                      {`Volume ${Math.round(kgToDisplay(volToday, unit)).toLocaleString()} ${unit}`}
                    </Small>
                    {volCmp ? (
                      <View style={[styles.chip, { backgroundColor: infoCode(volCmp.dir, scheme).tint }, hud && { borderRadius: 3 }]}>
                        {volCmp.dir !== 'same' ? <Icon name={volCmp.dir === 'up' ? 'caret-up' : 'caret-down'} size={10} color={infoCode(volCmp.dir, scheme).text} /> : null}
                        <Text style={[styles.chipText, { color: infoCode(volCmp.dir, scheme).text, textTransform: 'none' }]}>{volCmp.dir === 'same' ? volCmp.text : `${volCmp.text} vs last time`}</Text>
                      </View>
                    ) : null}
                  </Row>
                ) : null}
                <Pressable
                  onPress={() => guard('Add set', () => addSet(getDb(), session.id, g.exerciseOrder))}
                  accessibilityRole="button"
                  accessibilityLabel={`Add a set to ${g.exercise.name}`}
                  style={({ pressed }) => ({
                    minHeight: 44,
                    borderRadius: boxRadius,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: pressed ? t.border : t.backgroundSelected,
                    ...(hud ? { borderWidth: 1, borderStyle: 'dashed' as const, borderColor: t.accent + '66' } : null),
                  })}
                >
                  <Row gap={6}>
                    <Icon name="add" size={18} color={t.accent} />
                    <Small style={hud ? { color: t.accent, fontWeight: '700', fontFamily: MONO, fontSize: 13, letterSpacing: 1.5 } : { color: t.accent, fontWeight: '700', fontSize: 15 }}>{hud ? 'ADD SET' : 'Add set'}</Small>
                  </Row>
                </Pressable>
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
        <Small>Tap a set number to mark a warm-up, add a note or delete it. Tap a Prev number to copy last time. Everything saves on the phone as you go.</Small>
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

/** Round tinted icon button in an exercise card header (swap, edit, more). */
function HeaderButton({ icon, label, color, onPress }: { icon: IconName; label: string; color: Pick<Code, 'tint' | 'text'>; onPress: () => void }) {
  const hud = useHud();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} style={({ pressed }) => [styles.headerBtn, { backgroundColor: color.tint, opacity: pressed ? 0.6 : 1 }, hud && { borderRadius: 3 }]}>
      <Icon name={icon} size={18} color={color.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999 },
  chipText: { fontSize: 12, fontWeight: '700', textTransform: 'capitalize' },
  tile: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  headerBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  doneBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
  editBar: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, paddingLeft: 10, borderRadius: 10, borderWidth: 1 },
  removeBtn: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8 },
});
