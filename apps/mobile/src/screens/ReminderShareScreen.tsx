import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRoute, type RouteProp } from '@react-navigation/native';
import { PRIVACY_LEVELS, PRIVACY_LEVEL_LABELS } from '@pokkisham/shared-types';
import { Card, Message, styles } from '../components';
import {
  grantReminderAccess,
  revokeReminderAccess,
  setReminderManager,
  setReminderOwners,
  setReminderPrivacy,
} from '../actions';
import { loadVaultContext, type DocumentMembership, type DocumentPerson } from '../document-data';
import { activeShareRecipients } from '../document-share';
import { Button, Checkbox, FormMessage, PickerField, useAction } from '../forms';
import { loadReminderDetail, type ReminderDetail } from '../reminder-data';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';
import type { MoreStackParams } from '../navigation';

export function ReminderShareScreen() {
  const route = useRoute<RouteProp<MoreStackParams, 'ReminderShare'>>();
  const { account, activeFamily } = useWorkspace();
  const familyId = activeFamily?.familyId;
  const userId = account?.userId;
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'error' }
    | { status: 'missing' }
    | { status: 'denied' }
    | {
        status: 'ready';
        reminder: ReminderDetail;
        people: DocumentPerson[];
        memberships: DocumentMembership[];
        memberId: string;
      }
  >({ status: 'loading' });

  const load = useCallback(async () => {
    if (!familyId || !userId) return;
    setState({ status: 'loading' });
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
      if (!reminder.canShare) {
        setState({ status: 'denied' });
        return;
      }
      setState({
        status: 'ready',
        reminder,
        people: context.people,
        memberships: context.memberships,
        memberId: context.memberId,
      });
    } catch {
      setState({ status: 'error' });
    }
  }, [familyId, userId, route.params.reminderId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (state.status !== 'ready') {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        {state.status === 'loading' ? (
          <ActivityIndicator />
        ) : (
          <Card>
            <Message>
              {state.status === 'denied'
                ? 'Only the reminder owner or manager can change sharing.'
                : state.status === 'missing'
                  ? 'This reminder is not available.'
                  : 'Could not load sharing.'}
            </Message>
          </Card>
        )}
      </ScrollView>
    );
  }

  return (
    <ShareForms
      reminder={state.reminder}
      people={state.people}
      memberships={state.memberships}
      memberId={state.memberId}
      onChanged={() => void load()}
    />
  );
}

function ShareForms({
  reminder,
  people,
  memberships,
  memberId,
  onChanged,
}: {
  reminder: ReminderDetail;
  people: DocumentPerson[];
  memberships: DocumentMembership[];
  memberId: string;
  onChanged: () => void;
}) {
  const { c } = useTheme();
  const [privacy, setPrivacy] = useState<string>(reminder.privacy);
  const [owners, setOwners] = useState(reminder.ownerMemberIds);
  const [manager, setManager] = useState(reminder.managedByMemberId);
  const [grantee, setGrantee] = useState('');
  const [access, setAccess] = useState('view');
  const privacyAction = useAction(setReminderPrivacy);
  const ownersAction = useAction(setReminderOwners);
  const managerAction = useAction(setReminderManager);
  const grantAction = useAction(grantReminderAccess);
  const revokeAction = useAction(revokeReminderAccess);
  const ownerSet = useMemo(() => new Set(owners), [owners]);
  const recipients = activeShareRecipients(
    people,
    memberships.map((row) => row.memberId),
    memberId,
  );
  const names = new Map(people.map((person) => [person.id, person.displayName]));

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Card
        title="Privacy and ownership"
        subtitle="Family Admin has no automatic access to private reminders."
      >
        <View style={{ gap: 12 }}>
          <PickerField
            label="Who can see this"
            value={privacy}
            options={PRIVACY_LEVELS.map((value) => ({
              value,
              label: PRIVACY_LEVEL_LABELS[value],
            }))}
            onChange={setPrivacy}
          />
          <Button
            busy={privacyAction.busy}
            busyLabel="Saving…"
            onPress={() =>
              void privacyAction.submit({ reminderId: reminder.id, privacy }).then((result) => {
                if (result.ok) onChanged();
              })
            }
          >
            Update privacy
          </Button>
          <FormMessage result={privacyAction.result} />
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
          <Button
            busy={ownersAction.busy}
            busyLabel="Saving…"
            onPress={() =>
              void ownersAction
                .submit({ reminderId: reminder.id, ownerMemberIds: owners })
                .then((result) => {
                  if (result.ok) onChanged();
                })
            }
          >
            Update owners
          </Button>
          <FormMessage result={ownersAction.result} />
          <PickerField
            label="Record manager"
            value={manager}
            options={people.map((person) => ({ value: person.id, label: person.displayName }))}
            onChange={setManager}
          />
          <Button
            busy={managerAction.busy}
            busyLabel="Saving…"
            onPress={() =>
              void managerAction
                .submit({ reminderId: reminder.id, memberId: manager })
                .then((result) => {
                  if (result.ok) onChanged();
                })
            }
          >
            Update manager
          </Button>
          <FormMessage result={managerAction.result} />
        </View>
      </Card>

      <Card
        title="Sharing"
        subtitle="Sharing is separate from assignment. Set privacy to Shared before granting access."
      >
        <View style={{ gap: 12 }}>
          {reminder.privacy === 'shared' ? (
            <>
              <PickerField
                label="Share with"
                value={grantee}
                options={recipients.map((person) => ({
                  value: person.id,
                  label: person.displayName,
                }))}
                onChange={setGrantee}
              />
              <PickerField
                label="Access"
                value={access}
                options={[
                  { value: 'view', label: 'View' },
                  { value: 'edit', label: 'Edit' },
                ]}
                onChange={setAccess}
              />
              <Button
                busy={grantAction.busy}
                busyLabel="Sharing…"
                onPress={() =>
                  void grantAction
                    .submit({
                      reminderId: reminder.id,
                      granteeMemberId: grantee,
                      accessLevel: access,
                    })
                    .then((result) => {
                      if (result.ok) onChanged();
                    })
                }
              >
                Grant access
              </Button>
              <FormMessage result={grantAction.result} />
            </>
          ) : (
            <Message>Change privacy to Shared before granting access.</Message>
          )}
          {reminder.grants.length === 0 ? (
            <Message>No explicit shares yet.</Message>
          ) : (
            reminder.grants.map((grant) => (
              <View key={grant.id} style={{ gap: 8 }}>
                <Text style={{ color: c.text, fontSize: 14 }}>
                  {names.get(grant.granteeMemberId) ?? 'Family member'} · {grant.accessLevel} ·
                  Active
                </Text>
                <Button
                  variant="danger"
                  size="sm"
                  busy={revokeAction.busy}
                  busyLabel="Revoking…"
                  onPress={() =>
                    void revokeAction.submit(grant.id).then((result) => {
                      if (result.ok) onChanged();
                    })
                  }
                >
                  Revoke
                </Button>
              </View>
            ))
          )}
          <FormMessage result={revokeAction.result} />
        </View>
      </Card>
    </ScrollView>
  );
}
