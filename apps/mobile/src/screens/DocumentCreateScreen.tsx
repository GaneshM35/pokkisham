import { useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { PRIVACY_LEVELS, PRIVACY_LEVEL_LABELS } from '@pokkisham/shared-types';
import { DOCUMENT_CATEGORIES } from '@pokkisham/validation';
import { Card, Message, styles } from '../components';
import { createDocument } from '../actions';
import { loadVaultContext } from '../document-data';
import { DOCUMENT_CATEGORY_LABELS } from '../document-labels';
import { FileSourcePicker } from '../document-files';
import type { PickedDocumentFile } from '../document-native';
import { uploadPickedDocument } from '../document-native';
import { useLoader } from '../family-data';
import { Button, Checkbox, PickerField, TextField, fieldError, useAction } from '../forms';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';
import type { DocumentsStackParams } from '../navigation';

async function loadCreateVault(key: string) {
  const [familyId, userId] = key.split(':');
  if (!familyId || !userId) throw new Error('Could not load the vault');
  return loadVaultContext(familyId, userId);
}

export function DocumentCreateScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<DocumentsStackParams>>();
  const { account, activeFamily } = useWorkspace();
  const key = account && activeFamily ? `${activeFamily.familyId}:${account.userId}` : null;
  const vault = useLoader(key, loadCreateVault);

  if (!account || !activeFamily) {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Message>Sign in to add a document.</Message>
      </ScrollView>
    );
  }
  if (vault.state.status === 'loading') return <ActivityIndicator style={{ marginTop: 24 }} />;
  if (vault.state.status === 'error') {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Message>Could not load family members. Go back and try again.</Message>
      </ScrollView>
    );
  }
  if (!vault.state.data.permissions.includes('create')) {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Message>You cannot add documents in this family.</Message>
      </ScrollView>
    );
  }

  return (
    <CreateForm
      familyId={activeFamily.familyId}
      memberId={vault.state.data.memberId}
      people={vault.state.data.people}
      onCreated={(documentId) => navigation.replace('DocumentDetail', { documentId })}
    />
  );
}

function CreateForm({
  familyId,
  memberId,
  people,
  onCreated,
}: {
  familyId: string;
  memberId: string;
  people: { id: string; displayName: string }[];
  onCreated: (documentId: string) => void;
}) {
  const { c } = useTheme();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('identity');
  const [privacy, setPrivacy] = useState('private');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [renewalOn, setRenewalOn] = useState('');
  const [owners, setOwners] = useState<string[]>([memberId]);
  const [file, setFile] = useState<PickedDocumentFile | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const action = useAction(createDocument);

  const ownerSet = useMemo(() => new Set(owners), [owners]);

  async function submit() {
    setUploadError(null);
    const created = await action.submit({
      familyId,
      title,
      category,
      privacy,
      ownerMemberIds: owners,
      description,
      tags,
      expiresOn,
      renewalOn,
    });
    if (!created.ok || !created.data?.documentId) return;
    const documentId = created.data.documentId;
    if (file) {
      setProgress(0);
      const uploaded = await uploadPickedDocument(documentId, file, (sent, total) => {
        setProgress(total > 0 ? sent / total : 0);
      });
      setProgress(null);
      if (!uploaded.ok) {
        setUploadError(
          uploaded.message || 'The document was created, but the file was not stored.',
        );
      }
    }
    onCreated(documentId);
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Card title="Document details">
        <View style={{ gap: 12 }}>
          <TextField
            label="Title"
            value={title}
            onChangeText={setTitle}
            error={fieldError(action.result, 'title')}
          />
          <PickerField
            label="Category"
            value={category}
            options={DOCUMENT_CATEGORIES.map((value) => ({
              value,
              label: DOCUMENT_CATEGORY_LABELS[value],
            }))}
            onChange={setCategory}
            error={fieldError(action.result, 'category')}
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
            label="Description"
            value={description}
            onChangeText={setDescription}
            multiline
            error={fieldError(action.result, 'description')}
          />
          <TextField
            label="Tags"
            hint="Comma-separated, up to 12 tags."
            value={tags}
            onChangeText={setTags}
            error={fieldError(action.result, 'tags')}
          />
          <TextField
            label="Expiry date"
            hint="YYYY-MM-DD"
            value={expiresOn}
            onChangeText={setExpiresOn}
            error={fieldError(action.result, 'expiresOn')}
          />
          <TextField
            label="Renewal date"
            hint="YYYY-MM-DD"
            value={renewalOn}
            onChangeText={setRenewalOn}
            error={fieldError(action.result, 'renewalOn')}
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
          <FileSourcePicker file={file} onPicked={setFile} disabled={action.busy} />
          {progress !== null && (
            <Text style={{ color: c.textMuted, fontSize: 13 }}>
              Uploading {Math.round(progress * 100)}%
            </Text>
          )}
          {action.result && !action.result.ok && (
            <Text style={{ color: c.negative, fontSize: 13 }}>{action.result.message}</Text>
          )}
          {uploadError && <Text style={{ color: c.negative, fontSize: 13 }}>{uploadError}</Text>}
          <Button
            busy={action.busy || progress !== null}
            busyLabel="Saving…"
            onPress={() => void submit()}
          >
            Save document
          </Button>
        </View>
      </Card>
    </ScrollView>
  );
}
