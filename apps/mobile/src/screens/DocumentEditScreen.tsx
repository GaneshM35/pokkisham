import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { DOCUMENT_CATEGORIES } from '@pokkisham/validation';
import { Card, Message, styles } from '../components';
import { updateDocument, updateDocumentMetadata } from '../actions';
import { loadDocumentDetail, loadVaultContext, type DocumentDetail } from '../document-data';
import { DOCUMENT_CATEGORY_LABELS, privacyLabel } from '../document-labels';
import { Button, PickerField, TextField, fieldError, useAction } from '../forms';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';
import type { DocumentsStackParams } from '../navigation';

export function DocumentEditScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<DocumentsStackParams>>();
  const route = useRoute<RouteProp<DocumentsStackParams, 'DocumentEdit'>>();
  const { account, activeFamily } = useWorkspace();
  const familyId = activeFamily?.familyId;
  const userId = account?.userId;
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'error' }
    | { status: 'missing' }
    | { status: 'denied' }
    | { status: 'ready'; document: DocumentDetail; people: { id: string; displayName: string }[] }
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
      if (!document.canEdit) {
        setState({ status: 'denied' });
        return;
      }
      setState({
        status: 'ready',
        document,
        people: context.people,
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
  if (state.status === 'error') {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Message>Could not load this document. Go back and try again.</Message>
      </ScrollView>
    );
  }
  if (state.status === 'missing' || state.status === 'denied') {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Message>
          {state.status === 'denied'
            ? 'You cannot edit this document.'
            : 'This document is not available.'}
        </Message>
      </ScrollView>
    );
  }

  return (
    <EditForms
      document={state.document}
      peopleById={new Map(state.people.map((person) => [person.id, person.displayName]))}
      onSaved={() => navigation.goBack()}
    />
  );
}

function EditForms({
  document,
  peopleById,
  onSaved,
}: {
  document: DocumentDetail;
  peopleById: Map<string, string>;
  onSaved: () => void;
}) {
  const { c } = useTheme();
  const [title, setTitle] = useState(document.title);
  const [category, setCategory] = useState(document.category);
  const [description, setDescription] = useState(document.description ?? '');
  const [tags, setTags] = useState(document.tags.join(', '));
  const [expiresOn, setExpiresOn] = useState(document.expiresOn ?? '');
  const [renewalOn, setRenewalOn] = useState(document.renewalOn ?? '');
  const titleAction = useAction(updateDocument);
  const metadataAction = useAction(updateDocumentMetadata);

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Card title="Current record">
        <View style={{ gap: 8 }}>
          <Text style={{ color: c.textMuted }}>
            Legal owners:{' '}
            {document.ownerMemberIds.map((id) => peopleById.get(id) ?? 'Member').join(', ') || '—'}
          </Text>
          <Text style={{ color: c.textMuted }}>
            Record manager: {peopleById.get(document.managedByMemberId) ?? '—'}
          </Text>
          <Text style={{ color: c.textMuted }}>Privacy: {privacyLabel(document.privacy)}</Text>
        </View>
      </Card>

      <Card title="Title and category">
        <View style={{ gap: 12 }}>
          <TextField
            label="Title"
            value={title}
            onChangeText={setTitle}
            error={fieldError(titleAction.result, 'title')}
          />
          <PickerField
            label="Category"
            value={category}
            options={DOCUMENT_CATEGORIES.map((value) => ({
              value,
              label: DOCUMENT_CATEGORY_LABELS[value],
            }))}
            onChange={(value) => setCategory(value as typeof category)}
            error={fieldError(titleAction.result, 'category')}
          />
          {titleAction.result && (
            <Text
              style={{
                color: titleAction.result.ok ? c.primary : c.negative,
                fontSize: 13,
              }}
            >
              {titleAction.result.ok
                ? (titleAction.result.message ?? 'Saved.')
                : titleAction.result.message}
            </Text>
          )}
          <Button
            busy={titleAction.busy}
            busyLabel="Saving…"
            onPress={() => {
              void titleAction
                .submit({ documentId: document.id, title, category })
                .then((result) => {
                  if (result.ok) onSaved();
                });
            }}
          >
            Save title and category
          </Button>
        </View>
      </Card>

      <Card title="Description, tags and dates">
        <View style={{ gap: 12 }}>
          <Text style={{ color: c.textMuted, fontSize: 12 }}>
            Expiry and renewal are document dates. Version effective dates are edited when you
            upload a new version.
          </Text>
          <TextField
            label="Description"
            value={description}
            onChangeText={setDescription}
            multiline
            error={fieldError(metadataAction.result, 'description')}
          />
          <TextField
            label="Tags"
            hint="Comma-separated, up to 12 tags."
            value={tags}
            onChangeText={setTags}
            error={fieldError(metadataAction.result, 'tags')}
          />
          <TextField
            label="Expiry date"
            hint="YYYY-MM-DD"
            value={expiresOn}
            onChangeText={setExpiresOn}
            error={fieldError(metadataAction.result, 'expiresOn')}
          />
          <TextField
            label="Renewal date"
            hint="YYYY-MM-DD"
            value={renewalOn}
            onChangeText={setRenewalOn}
            error={fieldError(metadataAction.result, 'renewalOn')}
          />
          {metadataAction.result && (
            <Text
              style={{
                color: metadataAction.result.ok ? c.primary : c.negative,
                fontSize: 13,
              }}
            >
              {metadataAction.result.ok
                ? (metadataAction.result.message ?? 'Saved.')
                : metadataAction.result.message}
            </Text>
          )}
          <Button
            busy={metadataAction.busy}
            busyLabel="Saving…"
            onPress={() => {
              void metadataAction
                .submit({
                  documentId: document.id,
                  description,
                  tags,
                  expiresOn,
                  renewalOn,
                })
                .then((result) => {
                  if (result.ok) onSaved();
                });
            }}
          >
            Save metadata
          </Button>
        </View>
      </Card>
    </ScrollView>
  );
}
