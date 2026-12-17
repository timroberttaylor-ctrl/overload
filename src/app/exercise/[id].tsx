import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, View } from 'react-native';

import { ExerciseDemo } from '@/components/exercise-demo';

import { ExerciseThumb } from '@/components/exercise-thumb';
import { Body, Button, Card, Display, Field, H2, Icon, ListRow, Row, Screen, Small } from '@/components/ui';
import { LiftStory } from '@/components/lift-story';
import { isoDate } from '@/core/dates';
import { monthLabel } from '@/core/history';
import { liftHistory } from '@/db/repositories/history';
import { getDb } from '@/db/client';
import { MEDIA_CREDIT } from '@/db/seed/exercise-media';
import { useTheme } from '@/hooks/use-theme';
import { isSafeWebUrl } from '@/core/safe-url';
import { getExercise, setExerciseMediaUrl, suggestAlternatives } from '@/db/repositories/exercises';
import { getSettings } from '@/db/repositories/settings';
import { useDbQuery } from '@/hooks/use-db-query';
import { parseMuscles } from '@/core/json';

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** Only ever hand plain web links to the OS - never intent://, file:// or other app schemes. */
function openMediaLink(url: string | null) {
  if (!isSafeWebUrl(url)) {
    Alert.alert('Link blocked', 'Only web links starting with https:// can be opened. Change the link to fix this.');
    return;
  }
  Linking.openURL(url).catch(() => Alert.alert('Could not open that link'));
}

export default function ExerciseScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [editingLink, setEditingLink] = useState<string | null>(null);
  const [data, refresh] = useDbQuery((db) => ({
    ex: getExercise(db, id),
    alts: suggestAlternatives(db, id, 5),
    history: liftHistory(db, id),
    unit: getSettings(db).units,
  }));
  if (!data?.ex) return null;
  const { ex, alts, history, unit } = data;
  const logged = history.sessions.length > 0;
  const secondary = parseMuscles(ex.secondaryMuscles);
  const saveLink = () => {
    try {
      setExerciseMediaUrl(getDb(), ex.id, editingLink);
      setEditingLink(null);
      refresh();
    } catch (e) {
      Alert.alert('Video link', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen edges={[]}>
      <View style={{ gap: 2 }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <Display style={{ flex: 1 }}>{ex.name}</Display>
          {ex.isCustom ? <Button compact variant="secondary" icon="create-outline" title="Edit" onPress={() => router.push({ pathname: '/exercise/edit', params: { id: ex.id } })} /> : null}
        </Row>
        <Small>
          {[cap(ex.primaryMuscle), ...secondary.map(cap)].join(', ')}
          {` · ${cap(ex.equipment)}`}
          {logged ? ` · ${history.sessions.length} session${history.sessions.length === 1 ? '' : 's'} since ${monthLabel(history.sessions[0].date, isoDate())}` : ''}
        </Small>
      </View>

      {logged ? <LiftStory history={history} unit={unit} /> : null}

      {logged ? <H2 style={{ marginTop: 8 }}>How to do it</H2> : null}
      <ExerciseDemo exerciseId={ex.id} equipment={ex.equipment} />
      <Card raised>
        <Row gap={8}>
          <Icon name="bulb-outline" size={20} color={t.accent} />
          <H2>How to</H2>
        </Row>
        <Body>{ex.cues || 'No cues yet.'}</Body>
      </Card>
      <Card>
        <Row gap={8}>
          <Icon name="videocam-outline" size={20} color={t.accent} />
          <H2>Video</H2>
        </Row>
        {editingLink != null ? (
          <>
            <Field value={editingLink} onChangeText={setEditingLink} placeholder="https://… (YouTube, Instagram, your own clip)" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
            <Row>
              <Button compact title="Save" onPress={saveLink} />
              <Button compact variant="secondary" title="Cancel" onPress={() => setEditingLink(null)} />
            </Row>
          </>
        ) : ex.mediaUrl ? (
          <Row>
            <Button compact icon="play" title="Watch" onPress={() => openMediaLink(ex.mediaUrl)} />
            <Button compact variant="secondary" title="Change link" onPress={() => setEditingLink(ex.mediaUrl ?? '')} />
          </Row>
        ) : (
          <>
            <Small>Add a link to a demo video you trust, for example a coach&apos;s clip or a recording of your own form. It opens in your browser or the app it belongs to.</Small>
            <Button compact variant="secondary" icon="link" title="Add video link" onPress={() => setEditingLink('')} />
          </>
        )}
      </Card>
      {!logged ? <Body muted>{`Not logged yet. Default load step: ${ex.defaultIncrementKg} kg.`}</Body> : null}
      {alts.length ? (
        <Card>
          <H2>Alternatives</H2>
          {alts.map((a) => (
            <ListRow
              key={a.id}
              leading={<ExerciseThumb exerciseId={a.id} equipment={a.equipment} />}
              title={a.name}
              subtitle={`${a.primaryMuscle} · ${a.equipment}`}
              onPress={() =>
                router.push({
                  pathname: '/exercise/[id]',
                  params: { id: a.id },
                })
              }
            />
          ))}
        </Card>
      ) : null}
      <Small>{MEDIA_CREDIT}</Small>
    </Screen>
  );
}
