import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { STANDALONE_REMINDER_KINDS } from '@pokkisham/validation';
import { Card, Message, styles } from '../components';
import { updateReminder } from '../actions';
import { loadVaultContext } from '../document-data';
import { Button, Checkbox, PickerField, TextField, fieldError, useAction } from '../forms';
import { loadReminderDetail, type ReminderDetail } from '../reminder-data';
import { noticeOffsetLabel, reminderKindLabel } from '../reminder-labels';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';
import type { MoreStackParams } from '../navigation';

export function ReminderEditScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<MoreStackParams>>();
  const route = useRoute<RouteProp<MoreStackParams, 'ReminderEdit'>>();
  const { account, activeFamily } = useWorkspace();
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'error' }
    | { status: 'missing' }
    | { status: 'denied' }
    | { status: 'ready'; reminder: ReminderDetail; people: { id: string; displayName: string }[] }
  >({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!account || !activeFamily) return;
      try {
        const context = await loadVaultContext(activeFamily.familyId, account.userId);
        const reminder = await loadReminderDetail(
          activeFamily.familyId,
          route.params.reminderId,
          context.memberId,
          { edit: context.permissions.includes('edit') },
        );
        if (cancelled) return;
        if (!reminder) {
          setState({ status: 'missing' });
          return;
        }
        if (!reminder.canEdit) {
          setState({ status: 'denied' });
          return;
        }
        setState({ status: 'ready', reminder, people: context.people });
      } catch {
        if (!cancelled) setState({ status: 'error' });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [account, activeFamily, route.params.reminderId]);

  if (state.status !== 'ready') {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Message>
          {state.status === 'denied'
            ? 'You cannot edit this reminder.'
            : state.status === 'missing'
              ? 'This reminder is not available.'
              : state.status === 'error'
                ? 'Could not load the reminder.'
                : 'Loading…'}
        </Message>
      </ScrollView>
    );
  }

  return (
    <EditForm reminder={state.reminder} people={state.people} onSaved={() => navigation.goBack()} />
  );
}

function EditForm({
  reminder,
  people,
  onSaved,
}: {
  reminder: ReminderDetail;
  people: { id: string; displayName: string }[];
  onSaved: () => void;
}) {
  const { c } = useTheme();
  const [title, setTitle] = useState(reminder.title);
  const [kind, setKind] = useState<string>(reminder.kind);
  const [dueOn, setDueOn] = useState(reminder.dueOn);
  const [dueTime, setDueTime] = useState(reminder.dueTime?.slice(0, 5) ?? '');
  const [timezone, setTimezone] = useState(reminder.timezone);
  const [description, setDescription] = useState(reminder.description ?? '');
  const [assigned, setAssigned] = useState(reminder.assignedToMemberId ?? '');
  const [offsets, setOffsets] = useState(reminder.noticeOffsets);
  const action = useAction(updateReminder);
  const offsetOptions = [...new Set([...reminder.noticeOffsets, 30, 15, 7, 3, 1, 0])].sort(
    (a, b) => b - a,
  );

  async function submit() {
    const saved = await action.submit({
      reminderId: reminder.id,
      title: reminder.generated ? reminder.title : title,
      kind: reminder.generated ? reminder.kind : kind,
      description,
      dueTime,
      timezone,
      assignedToMemberId: assigned,
      noticeOffsets: offsets,
      dueOn: reminder.generated ? undefined : dueOn,
    });
    if (saved.ok) onSaved();
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Card title="Reminder details">
        <View style={{ gap: 12 }}>
          {reminder.generated ? (
            <Message>
              This reminder follows the document date. Change the document expiry or renewal date to
              reschedule it.
            </Message>
          ) : (
            <>
              <TextField
                label="Title"
                value={title}
                onChangeText={setTitle}
                error={fieldError(action.result, 'title')}
              />
              <PickerField
                label="Kind"
                value={kind}
                options={STANDALONE_REMINDER_KINDS.map((value) => ({
                  value,
                  label: reminderKindLabel(value),
                }))}
                onChange={setKind}
              />
              <TextField
                label="Due date"
                hint="YYYY-MM-DD"
                value={dueOn}
                onChangeText={setDueOn}
                error={fieldError(action.result, 'dueOn')}
              />
            </>
          )}
          <TextField
            label="Due time"
            hint="HH:MM, optional"
            value={dueTime}
            onChangeText={setDueTime}
            error={fieldError(action.result, 'dueTime')}
          />
          <TextField
            label="Timezone"
            value={timezone}
            onChangeText={setTimezone}
            error={fieldError(action.result, 'timezone')}
          />
          <TextField
            label="Description"
            value={description}
            onChangeText={setDescription}
            multiline
            error={fieldError(action.result, 'description')}
          />
          <PickerField
            label="Assign to"
            hint="Assignment does not grant access."
            value={assigned}
            options={[
              { value: '', label: 'Unassigned' },
              ...people.map((person) => ({ value: person.id, label: person.displayName })),
            ]}
            onChange={setAssigned}
          />
          <Text style={{ color: c.text, fontSize: 13, fontWeight: '500' }}>Notice offsets</Text>
          {offsetOptions.map((offset) => (
            <Checkbox
              key={offset}
              label={noticeOffsetLabel(offset)}
              checked={offsets.includes(offset)}
              onChange={(checked) =>
                setOffsets((current) =>
                  checked ? [...current, offset] : current.filter((value) => value !== offset),
                )
              }
            />
          ))}
          {action.result && (
            <Text style={{ color: action.result.ok ? c.positive : c.negative, fontSize: 13 }}>
              {action.result.message}
            </Text>
          )}
          <Button busy={action.busy} busyLabel="Saving…" onPress={() => void submit()}>
            Save reminder
          </Button>
        </View>
      </Card>
    </ScrollView>
  );
}
