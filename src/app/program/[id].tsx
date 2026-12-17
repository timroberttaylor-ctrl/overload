import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { Segmented } from '@/components/charts';
import { DayPlanList } from '@/components/day-plan';
import { ProgramHistoryView } from '@/components/program-history';
import { programHistory } from '@/db/repositories/history';
import { getSettings } from '@/db/repositories/settings';
import { Body, Button, Card, Display, Eyebrow, H2, Icon, Row, Screen, Small, Stat, StatStrip, Tag } from '@/components/ui';
import { isoDate } from '@/core/dates';
import { getDb } from '@/db/client';
import { copyProgram } from '@/db/repositories/builder';
import { getActiveEnrolment, startProgram } from '@/db/repositories/enrolments';
import { fitScheme, readScheme, schemeForWeek } from '@/core/scheme';
import { getTemplateDetail, repsForPhase, setsForPhase } from '@/db/repositories/programs';
import { useDbQuery } from '@/hooks/use-db-query';
import { PHASE_LABEL, phaseCode } from '@/constants/colour-codes';
import { useSchemeName, useTheme } from '@/hooks/use-theme';


export default function ProgramDetailScreen() {
  const t = useTheme();
  const scheme = useSchemeName();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [open, setOpen] = useState<number | null>(null);
  const [tab, setTab] = useState<'plan' | 'history'>('plan');
  const [runId, setRunId] = useState<string | undefined>();
  const [data] = useDbQuery((db) => ({ detail: getTemplateDetail(db, id), active: getActiveEnrolment(db), history: programHistory(db, id, runId), unit: getSettings(db).units }));
  if (!data?.detail) return null;
  const hasHistory = data.history.runs.length > 0;
  const { template, phases, days } = data.detail;
  // First RPE-prescribed lift, used to show how the reps change from phase to phase.
  const mainLift = days.flatMap((d) => d.slots).find((x) => x.slot.rule === 'rpe');
  const isActive = data.active?.templateId === template.id;

  const start = () => {
    const go = () => {
      startProgram(getDb(), template.id, isoDate());
      router.navigate('/');
    };
    if (data.active && !isActive) {
      Alert.alert('Switch program?', 'Your current program will end. Everything you logged is kept.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Switch', style: 'destructive', onPress: go },
      ]);
    } else if (isActive) {
      Alert.alert('Restart this program?', 'You will start again from day 1. Everything you logged is kept.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restart', style: 'destructive', onPress: go },
      ]);
    } else go();
  };

  return (
    <Screen edges={[]}>
      <View style={{ gap: 8 }}>
        <Row gap={6}>
          <Tag label={template.level} tone={template.level === 'advanced' ? 'warning' : 'neutral'} />
          {isActive ? <Tag label="Active" tone="accent" /> : null}
        </Row>
        <Display>{template.name}</Display>
        <Body muted>{template.summary}</Body>
      </View>
      {hasHistory ? (
        <Segmented
          label="Program views"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'plan', label: 'Plan' },
            { value: 'history', label: 'History' },
          ]}
        />
      ) : null}
      {hasHistory && tab === 'history' ? <ProgramHistoryView history={data.history} unit={data.unit} onPickRun={setRunId} /> : null}
      {tab === 'plan' || !hasHistory ? (
        <>
      <StatStrip>
        <Stat value={String(template.daysPerWeek)} label="Days / wk" />
        <Stat value={String(template.weeks)} label="Weeks" />
        <Stat value={`~${template.minutes}`} label="Minutes" />
      </StatStrip>

      <Card raised>
        <Row gap={8}>
          <Icon name="person-circle-outline" size={20} color={t.accent} />
          <H2>Who it&apos;s for</H2>
        </Row>
        <Body muted>{template.rationale}</Body>
      </Card>

      <View style={{ gap: 8 }}>
        <Eyebrow>Phases</Eyebrow>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {phases.map((p) => (
            <View key={p.id} style={{ flex: p.weekTo - p.weekFrom + 1, gap: 4 }}>
              <View
                style={{
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: phaseCode(p.kind, scheme).solid,
                }}
              />
              <Small>
                <Text style={{ color: phaseCode(p.kind, scheme).text, fontWeight: '600' }}>{PHASE_LABEL[p.kind]}</Text> · wk {p.weekFrom}
                {p.weekTo !== p.weekFrom ? `–${p.weekTo}` : ''}
              </Small>
            </View>
          ))}
        </View>
        {mainLift && phases.some((p) => p.repMult != null && p.repMult !== 1) ? (
          <Small>
            {`${mainLift.exercise.name}: `}
            {phases
              .filter((p) => p.kind !== 'deload')
              .map((p) => {
                const r = repsForPhase('rpe', mainLift.slot.repMin, mainLift.slot.repMax, p.repMult);
                return `${PHASE_LABEL[p.kind].toLowerCase()} ${r.repMin === r.repMax ? r.repMin : `${r.repMin}–${r.repMax}`} reps${p.rpeTarget ? ` @ RPE ${p.rpeTarget}` : ''}`;
              })
              .join(' → ')}
          </Small>
        ) : null}
      </View>

      <Button title={isActive ? 'Restart program' : 'Start program'} icon={isActive ? 'refresh' : 'play'} onPress={start} variant={isActive ? 'secondary' : 'primary'} />
      <Row>
        {template.isCustom ? (
          <Button compact variant="secondary" icon="create-outline" title="Edit program" onPress={() => router.push({ pathname: '/program/edit', params: { id: template.id } })} style={{ flex: 1 }} />
        ) : null}
        <Button
          compact
          variant="ghost"
          icon="copy-outline"
          title={template.isCustom ? 'Duplicate' : 'Copy and customise'}
          style={{ flex: 1 }}
          onPress={() => {
            try {
              const newId = copyProgram(getDb(), template.id);
              router.push({ pathname: '/program/edit', params: { id: newId } });
            } catch (e) {
              Alert.alert('Copy program', e instanceof Error ? e.message : String(e));
            }
          }}
        />
      </Row>

      <Eyebrow>Weekly cycle</Eyebrow>
      {days.map(({ day, slots }) => (
        <Card key={day.id}>
          <Pressable onPress={() => setOpen(open === day.dayIndex ? null : day.dayIndex)} disabled={day.isRest} accessibilityRole="button">
            <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
              <Row gap={12} style={{ flex: 1, flexWrap: 'nowrap' }}>
                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: day.isRest ? t.backgroundSelected : t.accentDim, alignItems: 'center', justifyContent: 'center' }}>
                  {day.isRest ? <Icon name="moon" size={16} color={t.textSecondary} /> : <Small style={{ color: t.accent, fontWeight: '700' }}>D{day.dayIndex + 1}</Small>}
                </View>
                <View style={{ flex: 1 }}>
                  <H2>{day.isRest ? 'Rest' : day.name}</H2>
                  {!day.isRest ? <Small>{day.focus}</Small> : null}
                </View>
              </Row>
              {!day.isRest ? <Icon name={open === day.dayIndex ? 'chevron-up' : 'chevron-down'} size={18} color={t.textSecondary} /> : null}
            </Row>
          </Pressable>
          {open === day.dayIndex ? (
            <View style={{ marginTop: 8 }}>
              <DayPlanList
                slots={slots.map(({ slot, exercise }) => {
                  // Week 1 of the program, as you'd see it on day one.
                  const scheme = readScheme(slot.repScheme);
                  return { slot, exercise, workingSets: setsForPhase(slot.sets, 1), targetRpe: slot.targetRpe, repTargets: scheme ? fitScheme(schemeForWeek(scheme, 1), slot.sets) : undefined };
                })}
                onOpenExercise={(exId) => router.push({ pathname: '/exercise/[id]', params: { id: exId } })}
              />
            </View>
          ) : null}
        </Card>
      ))}
        </>
      ) : null}
    </Screen>
  );
}
