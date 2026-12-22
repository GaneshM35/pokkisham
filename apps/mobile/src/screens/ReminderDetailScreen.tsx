import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { formatDate } from '@pokkisham/business-logic';
import { Badge, Card, Message, styles } from '../components';
import { cancelReminder, completeReminder, dismissReminder, reopenReminder } from '../actions';
import { loadVaultContext, type DocumentPerson } from '../document-data';
import { privacyLabel, privacyTone } from '../document-labels';
import { Button, FormMessage, useAction } from '../forms';
import { loadReminderDetail, type ReminderDetail } from '../reminder-data';
import { formatDueTime, noticeOffsetLabel, reminderKindLabel } from '../reminder-labels';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';
import type { MoreStackParams } from '../navigation';
import { ReminderStatusBadge } from './ReminderBits';

function confirm(title: string, message: string, action: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, onPress: onConfirm },
  ]);
}

export function ReminderDetailScreen() {
  const { c } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<MoreStackParams>>();
  const route = useRoute<RouteProp<MoreStackParams, 'ReminderDetail'>>();
  const { account, activeFamily } = useWorkspace();
  const familyId = activeFamily?.familyId;
  const userId = account?.userId;
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'error' }
    | { status: 'missing' }
    | { status: 'ready'; reminder: ReminderDetail; people: DocumentPerson[] }
  >({ status: 'loading' });
  const loadedOnce = useRef(false);

  const load = useCallback(
    async (showSpinner: boolean) => {
      if (!familyId || !userId) return;
      if (showSpinner) setState({ status: 'loading' });
      try {
        const context = await loadVaultContext(familyId, userId);
        const reminder = await loadReminderDetail(
          familyId,
          route.params.reminderId,
          context.memberId,
          { edit: context.permissions.includes('edit') },
        );
        if (!reminder) {
          setState({ status: 'missing' });
          return;
        }
        setState({ status: 'ready', reminder, people: context.people });
      } catch {
        setState({ status: 'error' });
      }
    },
    [familyId, userId, route.params.reminderId],
  );

  useFocusEffect(
    useCallback(() => {
      const showSpinner = !loadedOnce.current;
      loadedOnce.current = true;
      void load(showSpinner);
    }, [load]),
  );

  useEffect(() => {
    loadedOnce.current = false;
  }, [route.params.reminderId]);

  if (state.status !== 'ready') {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        {state.status === 'loading' ? (
          <ActivityIndicator />
        ) : (
          <Card>
            <Message>
              {state.status === 'missing'
                ? 'This reminder is not available to you.'
                : 'Could not load the reminder. Pull to try again.'}
            </Message>
          </Card>
        )}
      </ScrollView>
    );
  }

  const reminder = state.reminder;
  const peopleById = new Map(state.people.map((person) => [person.id, person.displayName]));
  const dueTime = formatDueTime(reminder.dueTime);

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Card
        title={reminder.displayTitle}
        subtitle={reminderKindLabel(reminder.kind)}
        action={
          <ReminderStatusBadge
            status={reminder.displayStatus}
            daysUntilDue={reminder.daysUntilDue}
          />
        }
      >
        <View style={{ gap: 10 }}>
          <Badge label={privacyLabel(reminder.privacy)} tone={privacyTone(reminder.privacy)} />
          <Text style={{ color: c.text, fontSize: 14, lineHeight: 20 }}>
            {reminder.description || 'No description yet.'}
          </Text>
          <Detail
            label="Due date"
            value={`${formatDate(reminder.dueOn)}${dueTime ? ` · ${dueTime}` : ''}`}
          />
          <Detail label="Timezone" value={reminder.timezone} />
          <Detail
            label="Legal owners"
            value={
              reminder.ownerMemberIds
                .map((ownerId) => peopleById.get(ownerId) ?? 'Member')
                .join(', ') || '—'
            }
          />
          <Detail
            label="Record manager"
            value={peopleById.get(reminder.managedByMemberId) ?? '—'}
          />
          <Detail
            label="Assigned to"
            value={
              reminder.assignedToMemberId
                ? (peopleById.get(reminder.assignedToMemberId) ?? 'Member')
                : 'Unassigned'
            }
          />
          <Detail
            label="Notice offsets"
            value={reminder.noticeOffsets.map(noticeOffsetLabel).join(', ') || '—'}
          />
          {reminder.sourceDocumentId && reminder.sourceDocumentTitle && (
            <Pressable
              onPress={() =>
                navigation.getParent()?.navigate('Documents', {
                  screen: 'DocumentDetail',
                  params: { documentId: reminder.sourceDocumentId },
                })
              }
              accessibilityRole="button"
              accessibilityLabel={`Open ${reminder.sourceDocumentTitle}`}
            >
              <Text style={{ color: c.primary, fontSize: 14 }}>
                Source document: {reminder.sourceDocumentTitle}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 4 }}>
                Completing this reminder does not mark the document renewed.
              </Text>
            </Pressable>
          )}
          {reminder.generated && !reminder.sourceDocumentTitle && (
            <Message>The source document is not available to you.</Message>
          )}
          {reminder.replacesReminderId && (
            <Pressable
              onPress={() =>
                navigation.push('ReminderDetail', { reminderId: reminder.replacesReminderId! })
              }
              accessibilityRole="button"
            >
              <Text style={{ color: c.primary }}>View replaced reminder</Text>
            </Pressable>
          )}
          {reminder.cancelReason && <Message>Cancellation reason: {reminder.cancelReason}</Message>}
        </View>
      </Card>

      <LifecycleCard reminder={reminder} onChanged={() => void load(false)} />

      {reminder.canEdit && (
        <Button
          variant="secondary"
          onPress={() => navigation.navigate('ReminderEdit', { reminderId: reminder.id })}
        >
          Edit reminder
        </Button>
      )}
      {reminder.canShare && (
        <Button
          variant="secondary"
          onPress={() => navigation.navigate('ReminderShare', { reminderId: reminder.id })}
        >
          Sharing
        </Button>
      )}
    </ScrollView>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  const { c } = useTheme();
  return (
    <View>
      <Text style={{ color: c.textMuted, fontSize: 12, textTransform: 'uppercase' }}>{label}</Text>
      <Text style={{ color: c.text, fontSize: 14, marginTop: 2 }}>{value}</Text>
    </View>
  );
}

function LifecycleCard({
  reminder,
  onChanged,
}: {
  reminder: ReminderDetail;
  onChanged: () => void;
}) {
  const complete = useAction(completeReminder);
  const dismiss = useAction(dismissReminder);
  const reopen = useAction(reopenReminder);
  const cancel = useAction(cancelReminder);

  async function run(action: typeof complete, id: string) {
    const result = await action.submit(id);
    if (result.ok) onChanged();
  }

  return (
    <Card title="Actions" subtitle="A reminder is done only when someone confirms it.">
      <View style={{ gap: 10 }}>
        {reminder.canComplete && (
          <Button
            busy={complete.busy}
            busyLabel="Saving…"
            onPress={() =>
              confirm(
                'Mark this reminder complete?',
                'The source document or record will not be changed.',
                'Mark complete',
                () => void run(complete, reminder.id),
              )
            }
          >
            Mark complete
          </Button>
        )}
        {reminder.canDismiss && (
          <Button
            variant="secondary"
            busy={dismiss.busy}
            busyLabel="Saving…"
            onPress={() => void run(dismiss, reminder.id)}
          >
            Dismiss
          </Button>
        )}
        {reminder.canReopen && (
          <Button
            variant="secondary"
            busy={reopen.busy}
            busyLabel="Saving…"
            onPress={() => void run(reopen, reminder.id)}
          >
            Reopen
          </Button>
        )}
        {reminder.canCancel && (
          <Button
            variant="danger"
            busy={cancel.busy}
            busyLabel="Cancelling…"
            onPress={() =>
              confirm(
                'Cancel this reminder?',
                'History is kept and the reminder is not deleted.',
                'Cancel reminder',
                () => void run(cancel, reminder.id),
              )
            }
          >
            Cancel reminder
          </Button>
        )}
        <FormMessage result={complete.result} />
        <FormMessage result={dismiss.result} />
        <FormMessage result={reopen.result} />
        <FormMessage result={cancel.result} />
      </View>
    </Card>
  );
}
