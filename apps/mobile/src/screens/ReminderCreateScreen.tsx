import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { PRIVACY_LEVELS, PRIVACY_LEVEL_LABELS } from '@pokkisham/shared-types';
import { DEFAULT_NOTICE_OFFSETS, STANDALONE_REMINDER_KINDS } from '@pokkisham/validation';
import { Card, Message, styles } from '../components';
import { createReminder } from '../actions';
import { loadVaultContext } from '../document-data';
import { useLoader } from '../family-data';
import { Button, Checkbox, PickerField, TextField, fieldError, useAction } from '../forms';
import { loadFamilyReminderSettings } from '../reminder-data';
import { noticeOffsetLabel, reminderKindLabel } from '../reminder-labels';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';
import type { MoreStackParams } from '../navigation';

async function loadCreate(key: string) {
  const [familyId, userId] = key.split(':');
  if (!familyId || !userId) throw new Error('Could not load reminder form');
  const [context, settings] = await Promise.all([
    loadVaultContext(familyId, userId),
    loadFamilyReminderSettings(familyId),
  ]);
  return { context, settings };
}

export function ReminderCreateScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<MoreStackParams>>();
  const { account, activeFamily } = useWorkspace();
  const key = account && activeFamily ? `${activeFamily.familyId}:${account.userId}` : null;
  const loaded = useLoader(key, loadCreate);

  if (!account || !activeFamily) {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Message>Sign in to add a reminder.</Message>
      </ScrollView>
    );
  }
  if (loaded.state.status !== 'ready') {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Message>
          {loaded.state.status === 'error' ? 'Could not load the reminder form.' : 'Loading…'}
        </Message>
      </ScrollView>
    );
  }
  if (!loaded.state.data.context.permissions.includes('create')) {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Message>You cannot add reminders in this family.</Message>
      </ScrollView>
    );
  }

  return (
    <CreateForm
      familyId={activeFamily.familyId}
      memberId={loaded.state.data.context.memberId}
      people={loaded.state.data.context.people}
      timezone={loaded.state.data.settings.timezone}
      onCreated={(reminderId) => navigation.replace('ReminderDetail', { reminderId })}
    />
  );
}

function CreateForm({
  familyId,
  memberId,
  people,
  timezone: defaultTimezone,
  onCreated,
}: {
  familyId: string;
  memberId: string;
  people: { id: string; displayName: string }[];
  timezone: string;
  onCreated: (reminderId: string) => void;
}) {
  const { c } = useTheme();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('other');
  const [privacy, setPrivacy] = useState('private');
  const [dueOn, setDueOn] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [timezone, setTimezone] = useState(defaultTimezone);
  const [description, setDescription] = useState('');
  const [owners, setOwners] = useState<string[]>([memberId]);
  const [assigned, setAssigned] = useState('');
  const [offsets, setOffsets] = useState<number[]>([...DEFAULT_NOTICE_OFFSETS]);
  const action = useAction(createReminder);
  const ownerSet = useMemo(() => new Set(owners), [owners]);

  async function submit() {
    const created = await action.submit({
      familyId,
      title,
      kind,
      dueOn,
      description,
      dueTime,
      timezone,
      privacy,
      ownerMemberIds: owners,
      assignedToMemberId: assigned,
      noticeOffsets: offsets,
    });
    if (created.ok && created.data?.reminderId) onCreated(created.data.reminderId);
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Card
        title="Reminder details"
        subtitle="Standalone reminders only. Document expiry and renewal reminders come from document dates."
      >
        <View style={{ gap: 12 }}>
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
            error={fieldError(action.result, 'kind')}
          />
          <PickerField
            label="Privacy"
            value={privacy}
            options={PRIVACY_LEVELS.map((value) => ({
              value,
              label: PRIVACY_LEVEL_LABELS[value],
            }))}
            onChange={setPrivacy}
          />
          <TextField
            label="Due date"
            hint="YYYY-MM-DD. Date-only; this is not converted between timezones."
            value={dueOn}
            onChangeText={setDueOn}
            error={fieldError(action.result, 'dueOn')}
          />
          <TextField
            label="Due time"
            hint="HH:MM, optional"
            value={dueTime}
            onChangeText={setDueTime}
            error={fieldError(action.result, 'dueTime')}
          />
          <TextField
            label="Timezone"
            hint="Used to decide what “today” means. The due date itself stays a calendar date."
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
          <Text style={{ color: c.text, fontSize: 13, fontWeight: '500' }}>Legal owners</Text>
          {people.map((person) => (
            <Checkbox
              key={person.id}
              label={person.displayName}
              checked={ownerSet.has(person.id)}
              onChange={(checked) =>
                setOwners((current) =>
                  checked ? [...current, person.id] : current.filter((id) => id !== person.id),
                )
              }
            />
          ))}
          {fieldError(action.result, 'ownerMemberIds') && (
            <Text style={{ color: c.negative, fontSize: 12 }}>
              {fieldError(action.result, 'ownerMemberIds')}
            </Text>
          )}
          <PickerField
            label="Assign to"
            hint="Assignment does not grant access. The person must already be allowed to see this reminder."
            value={assigned}
            options={[
              { value: '', label: 'Unassigned' },
              ...people.map((person) => ({ value: person.id, label: person.displayName })),
            ]}
            onChange={setAssigned}
            error={fieldError(action.result, 'assignedToMemberId')}
          />
          <Text style={{ color: c.text, fontSize: 13, fontWeight: '500' }}>Notice offsets</Text>
          <Message>Days before the due date. In-app notices use generic text only.</Message>
          {DEFAULT_NOTICE_OFFSETS.map((offset) => (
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
          {fieldError(action.result, 'noticeOffsets') && (
            <Text style={{ color: c.negative, fontSize: 12 }}>
              {fieldError(action.result, 'noticeOffsets')}
            </Text>
          )}
          {action.result && !action.result.ok && (
            <Text style={{ color: c.negative, fontSize: 13 }}>{action.result.message}</Text>
          )}
          <Button busy={action.busy} busyLabel="Saving…" onPress={() => void submit()}>
            Save reminder
          </Button>
        </View>
      </Card>
    </ScrollView>
  );
}
