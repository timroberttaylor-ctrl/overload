import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, SectionList, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isoDate } from '@/core/dates';
import { daysAgo, setsText } from '@/core/set-text';
import type { WeightUnit } from '@/core/units';
import { getDb } from '@/db/client';
import { listEquipment, listExercises, listMuscles, type Exercise } from '@/db/repositories/exercises';
import type { LastDone } from '@/db/repositories/sessions';
import { muscleCode } from '@/constants/colour-codes';
import { useSchemeName, useTheme } from '@/hooks/use-theme';

import { ExerciseThumb } from './exercise-thumb';
import { Body, Field, H2, Icon, ListRow, Pill, Row, Small } from './ui';

const RECENT_MAX = 12;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Full-screen exercise chooser with search, muscle and equipment filters.
 * With `lastDone` (the workout logger), exercises you've done show when and what you lifted
 * last, and your most recent ones are listed first.
 */
export function ExercisePicker({
  visible,
  title = 'Add exercise',
  onPick,
  onClose,
  lastDone,
  unit = 'kg',
}: {
  visible: boolean;
  title?: string;
  onPick: (ex: Exercise) => void;
  onClose: () => void;
  lastDone?: Map<string, LastDone>;
  unit?: WeightUnit;
}) {
  const t = useTheme();
  const scheme = useSchemeName();
  const [search, setSearch] = useState('');
  const [muscle, setMuscle] = useState<string>();
  const [equipment, setEquipment] = useState<string>();
  const items = useMemo(() => (visible ? listExercises(getDb(), { search, muscle, equipment }) : []), [visible, search, muscle, equipment]);
  const muscles = useMemo(() => (visible ? listMuscles(getDb()) : []), [visible]);
  const equipmentList = useMemo(() => (visible ? listEquipment(getDb()) : []), [visible]);
  const today = isoDate();

  const sections = useMemo(() => {
    if (!lastDone?.size) return [{ title: '', data: items }];
    const done = items.filter((e) => lastDone.has(e.id)).sort((a, b) => lastDone.get(b.id)!.date.localeCompare(lastDone.get(a.id)!.date));
    const filtering = !!search.trim() || !!muscle || !!equipment;
    // Unfiltered: your recent lifts on top, then everything A–Z. Filtered: done ones first.
    if (!filtering) return [{ title: 'Recently done', data: done.slice(0, RECENT_MAX) }, { title: 'All exercises', data: items }].filter((s) => s.data.length);
    const rest = items.filter((e) => !lastDone.has(e.id));
    return [{ title: 'Done before', data: done }, { title: 'Not done yet', data: rest }].filter((s) => s.data.length);
  }, [items, lastDone, search, muscle, equipment]);

  const close = () => {
    setSearch('');
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} presentationStyle="fullScreen">
      <SafeAreaView style={{ flex: 1, backgroundColor: t.background }}>
        <View style={{ padding: 16, gap: 10 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <H2>{title}</H2>
            <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}>
              <Icon name="close" size={26} color={t.text} />
            </Pressable>
          </Row>
          <Field value={search} onChangeText={setSearch} placeholder="Search exercises" autoCorrect={false} clearButtonMode="while-editing" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
            <Pill label="Any equipment" icon="barbell-outline" active={!equipment} onPress={() => setEquipment(undefined)} />
            {equipmentList.map((e) => (
              <Pill key={e} label={cap(e)} active={equipment === e} onPress={() => setEquipment(equipment === e ? undefined : e)} />
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
            <Pill label="All muscles" active={!muscle} onPress={() => setMuscle(undefined)} />
            {muscles.map((m) => (
              <Pill key={m} label={m} dot={muscleCode(m, scheme).solid} active={muscle === m} onPress={() => setMuscle(muscle === m ? undefined : m)} />
            ))}
          </ScrollView>
        </View>
        <SectionList
          sections={sections}
          keyExtractor={(e, i) => `${e.id}:${i}`}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          stickySectionHeadersEnabled={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
          renderSectionHeader={({ section }) =>
            section.title ? (
              <Small style={{ fontWeight: '700', marginTop: 12, marginBottom: 2, textTransform: 'uppercase', letterSpacing: 0.6 }}>{section.title}</Small>
            ) : null
          }
          ListEmptyComponent={
            <View style={{ paddingVertical: 24, gap: 6 }}>
              <Body muted>No exercises match.</Body>
              <Small>Try another word or clear the filters. You can add your own in Library → New.</Small>
            </View>
          }
          renderItem={({ item }) => {
            const last = lastDone?.get(item.id);
            const subtitle = last ? `${daysAgo(last.date, today)} · ${setsText(last.sets, unit)}` : `${item.primaryMuscle} · ${item.equipment}${item.isCustom ? ' · custom' : ''}`;
            return (
              <ListRow
                leading={<ExerciseThumb exerciseId={item.id} equipment={item.equipment} tint={{ bg: muscleCode(item.primaryMuscle, scheme).tint, fg: muscleCode(item.primaryMuscle, scheme).text }} />}
                title={item.name}
                subtitle={subtitle}
                right={<Icon name="add-circle" size={26} color={t.accent} />}
                onPress={() => {
                  setSearch('');
                  onPick(item);
                }}
              />
            );
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}
