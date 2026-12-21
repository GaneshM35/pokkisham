import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { PRIVACY_LEVELS, PRIVACY_LEVEL_LABELS } from '@pokkisham/shared-types';
import { formatDate } from '@pokkisham/business-logic';
import { Card, Message, styles } from '../components';
import {
  archiveDocument,
  grantDocumentAccess,
  revokeDocumentAccess,
  setDocumentManager,
  setDocumentOwners,
  setDocumentPrivacy,
} from '../actions';
import {
  loadDocumentDetail,
  loadVaultContext,
  type DocumentDetail,
  type DocumentMembership,
  type DocumentPerson,
} from '../document-data';
import { activeShareRecipients, grantorDisplayName } from '../document-share';
import { privacyLabel } from '../document-labels';
import { Button, Checkbox, PickerField, useAction } from '../forms';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';
import type { DocumentsStackParams } from '../navigation';

function confirm(title: string, message: string, action: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);
}

export function DocumentShareScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<DocumentsStackParams>>();
  const route = useRoute<RouteProp<DocumentsStackParams, 'DocumentShare'>>();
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
        document: DocumentDetail;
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
      const document = await loadDocumentDetail(
        familyId,
        route.params.documentId,
        context.memberId,
        {
          edit: context.permissions.includes('edit'),
          delete: context.permissions.includes('delete'),
        },
      );
      if (!document) {
        setState({ status: 'missing' });
        return;
      }
      if (!document.canShare) {
        setState({ status: 'denied' });
        return;
      }
      setState({
        status: 'ready',
        document,
        people: context.people,
        memberships: context.memberships,
        memberId: context.memberId,
      });
    } catch {
      setState({ status: 'error' });
    }
  }, [familyId, userId, route.params.documentId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (state.status === 'loading') return <ActivityIndicator style={{ marginTop: 24 }} />;
  if (state.status !== 'ready') {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Message>
          {state.status === 'denied'
            ? 'Only a steward can manage sharing for this document.'
            : state.status === 'missing'
              ? 'This document is not available.'
              : 'Could not load sharing. Go back and try again.'}
        </Message>
      </ScrollView>
    );
  }

  return (
    <ShareForms
      key={`${state.document.privacy}:${state.document.managedByMemberId}:${state.document.ownerMemberIds.join(',')}:${state.document.grants.map((grant) => grant.id).join(',')}`}
      document={state.document}
      people={state.people}
      memberships={state.memberships}
      memberId={state.memberId}
      onChanged={() => void load()}
      onArchived={() => navigation.navigate('DocumentsHome')}
    />
  );
}

function ShareForms({
  document,
  people,
  memberships,
  memberId,
  onChanged,
  onArchived,
}: {
  document: DocumentDetail;
  people: DocumentPerson[];
  memberships: DocumentMembership[];
  memberId: string;
  onChanged: () => void;
  onArchived: () => void;
}) {
  const { c } = useTheme();
  const [privacy, setPrivacy] = useState(document.privacy);
  const [owners, setOwners] = useState(document.ownerMemberIds);
  const [managerId, setManagerId] = useState(document.managedByMemberId);
  const [grantee, setGrantee] = useState('');
  const [accessLevel, setAccessLevel] = useState('view');
  const privacyAction = useAction(setDocumentPrivacy);
  const ownersAction = useAction(setDocumentOwners);
  const managerAction = useAction(setDocumentManager);
  const grantAction = useAction(grantDocumentAccess);
  const names = useMemo(
    () => new Map(people.map((person) => [person.id, person.displayName])),
    [people],
  );
  const recipients = activeShareRecipients(
    people,
    memberships.map((row) => row.memberId),
    memberId,
  );
  const ownerSet = useMemo(() => new Set(owners), [owners]);

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Card title="Privacy">
        <View style={{ gap: 12 }}>
          <Text style={{ color: c.textMuted, fontSize: 13 }}>
            Current privacy: {privacyLabel(document.privacy)}. Family Admin does not receive
            private-document access.
          </Text>
          <PickerField
            label="Who can see this"
            value={privacy}
            options={PRIVACY_LEVELS.map((value) => ({
              value,
              label: PRIVACY_LEVEL_LABELS[value],
            }))}
            onChange={(value) => setPrivacy(value as typeof privacy)}
          />
          {privacyAction.result && !privacyAction.result.ok && (
            <Text style={{ color: c.negative, fontSize: 13 }}>{privacyAction.result.message}</Text>
          )}
          <Button
            busy={privacyAction.busy}
            busyLabel="Saving…"
            onPress={() => {
              confirm(
                'Change privacy?',
                'This changes who can see the document on the next request.',
                'Update privacy',
                () => {
                  void privacyAction.submit({ documentId: document.id, privacy }).then((result) => {
                    if (result.ok) onChanged();
                  });
                },
              );
            }}
          >
            Update privacy
          </Button>
        </View>
      </Card>

      <Card title="Sharing">
        <View style={{ gap: 12 }}>
          <Text style={{ color: c.textMuted, fontSize: 13 }}>
            Editors cannot grant themselves more access. Grants apply only while privacy is shared.
          </Text>
          {document.grants.length === 0 ? (
            <Message>No explicit shares yet.</Message>
          ) : (
            document.grants.map((grant) => (
              <View key={grant.id} style={{ gap: 6 }}>
                <Text style={{ color: c.text }}>
                  {names.get(grant.granteeMemberId) ?? 'Family member'} · {grant.accessLevel} ·
                  Active
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 12 }}>
                  Granted by {grantorDisplayName(grant.grantedByUserId, people, memberships)}
                  {grant.createdAt ? ` · ${formatDate(grant.createdAt.slice(0, 10))}` : ''}
                </Text>
                <Button
                  variant="danger"
                  onPress={() => {
                    confirm(
                      'Revoke access?',
                      'They will lose this document on the next request.',
                      'Revoke',
                      () => {
                        void revokeDocumentAccess(grant.id).then((result) => {
                          if (result.ok) onChanged();
                        });
                      },
                    );
                  }}
                >
                  Revoke
                </Button>
              </View>
            ))
          )}
          {document.privacy !== 'shared' ? (
            <Message>Set privacy to shared before granting selected members access.</Message>
          ) : (
            <>
              <PickerField
                label="Share with"
                value={grantee}
                placeholder="Choose an active member"
                options={recipients.map((person) => ({
                  value: person.id,
                  label: person.displayName,
                }))}
                onChange={setGrantee}
              />
              <PickerField
                label="Access"
                value={accessLevel}
                options={[
                  { value: 'view', label: 'View' },
                  { value: 'edit', label: 'Edit' },
                ]}
                onChange={setAccessLevel}
              />
              {grantAction.result && !grantAction.result.ok && (
                <Text style={{ color: c.negative, fontSize: 13 }}>
                  {grantAction.result.message}
                </Text>
              )}
              <Button
                busy={grantAction.busy}
                busyLabel="Sharing…"
                disabled={!grantee}
                onPress={() => {
                  void grantAction
                    .submit({
                      documentId: document.id,
                      granteeMemberId: grantee,
                      accessLevel,
                    })
                    .then((result) => {
                      if (result.ok) {
                        setGrantee('');
                        onChanged();
                      }
                    });
                }}
              >
                Grant access
              </Button>
            </>
          )}
        </View>
      </Card>

      <Card title="Legal owners">
        <View style={{ gap: 10 }}>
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
          {ownersAction.result && !ownersAction.result.ok && (
            <Text style={{ color: c.negative, fontSize: 13 }}>{ownersAction.result.message}</Text>
          )}
          <Button
            busy={ownersAction.busy}
            busyLabel="Saving…"
            onPress={() => {
              confirm(
                'Change legal owners?',
                'Ended owners lose steward access. Ownership history is kept.',
                'Update owners',
                () => {
                  void ownersAction
                    .submit({ documentId: document.id, ownerMemberIds: owners })
                    .then((result) => {
                      if (result.ok) onChanged();
                    });
                },
              );
            }}
          >
            Update owners
          </Button>
        </View>
      </Card>

      <Card title="Record manager">
        <View style={{ gap: 12 }}>
          <PickerField
            label="Record manager"
            value={managerId}
            options={people.map((person) => ({ value: person.id, label: person.displayName }))}
            onChange={setManagerId}
          />
          {managerAction.result && !managerAction.result.ok && (
            <Text style={{ color: c.negative, fontSize: 13 }}>{managerAction.result.message}</Text>
          )}
          <Button
            busy={managerAction.busy}
            busyLabel="Saving…"
            onPress={() => {
              confirm(
                'Change record manager?',
                'The new manager becomes a steward of this document.',
                'Update manager',
                () => {
                  void managerAction
                    .submit({ documentId: document.id, memberId: managerId })
                    .then((result) => {
                      if (result.ok) onChanged();
                    });
                },
              );
            }}
          >
            Update manager
          </Button>
          {document.canArchive && (
            <Button
              variant="danger"
              onPress={() => {
                confirm(
                  'Archive this document?',
                  'It stays stored and visible to stewards.',
                  'Archive',
                  () => {
                    void archiveDocument(document.id).then((result) => {
                      if (result.ok) onArchived();
                    });
                  },
                );
              }}
            >
              Archive document
            </Button>
          )}
        </View>
      </Card>
    </ScrollView>
  );
}
