import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { formatDate } from '@pokkisham/business-logic';
import { isPreviewableImage } from '@pokkisham/validation';
import { Badge, Card, Message, styles } from '../components';
import { setCurrentDocumentVersion } from '../actions';
import {
  loadDocumentDetail,
  loadVaultContext,
  type DocumentDetail,
  type DocumentPerson,
  type DocumentVersionItem,
} from '../document-data';
import { uploadDateLabel } from '../document-share';
import {
  DOCUMENT_CATEGORY_LABELS,
  formatBytes,
  privacyLabel,
  privacyTone,
} from '../document-labels';
import {
  downloadCurrentDocument,
  previewOrShareLocalFile,
  wipeVaultLocalState,
} from '../document-native';
import { FileSourcePicker } from '../document-files';
import type { PickedDocumentFile } from '../document-native';
import { uploadPickedDocument } from '../document-native';
import { Button, Checkbox, TextField } from '../forms';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';
import type { DocumentsStackParams } from '../navigation';

export function DocumentDetailScreen() {
  const { c } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<DocumentsStackParams>>();
  const route = useRoute<RouteProp<DocumentsStackParams, 'DocumentDetail'>>();
  const { account, activeFamily } = useWorkspace();
  const familyId = activeFamily?.familyId;
  const userId = account?.userId;
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'error' }
    | { status: 'missing' }
    | { status: 'ready'; document: DocumentDetail; people: DocumentPerson[] }
  >({ status: 'loading' });
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [fileMessage, setFileMessage] = useState<string | null>(null);
  const [busyVersionId, setBusyVersionId] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<PickedDocumentFile | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [label, setLabel] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [effectiveTo, setEffectiveTo] = useState('');
  const [makeCurrent, setMakeCurrent] = useState(true);
  const loadedOnce = useRef(false);

  const load = useCallback(
    async (showSpinner: boolean) => {
      if (!familyId || !userId) return;
      if (showSpinner) {
        setPreviewUri(null);
        setFileMessage(null);
        setPendingFile(null);
        setState({ status: 'loading' });
      }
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
        setState({ status: 'ready', document, people: context.people });
      } catch {
        setState({ status: 'error' });
      }
    },
    [familyId, userId, route.params.documentId],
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
    return () => {
      setPreviewUri(null);
      void wipeVaultLocalState();
    };
  }, [route.params.documentId]);

  if (state.status === 'loading') return <ActivityIndicator style={{ marginTop: 24 }} />;
  if (state.status === 'error') {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Message>Could not load this document. Go back and try again.</Message>
      </ScrollView>
    );
  }
  if (state.status === 'missing') {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Message>This document is not available.</Message>
      </ScrollView>
    );
  }

  const { document, people } = state;
  const peopleById = new Map(people.map((person) => [person.id, person.displayName]));
  const current = document.versions.find((version) => version.id === document.currentVersionId);

  async function openVersion(version: DocumentVersionItem, preview: boolean) {
    setBusyVersionId(version.id);
    setFileMessage(null);
    const downloaded = await downloadCurrentDocument(version.id);
    setBusyVersionId(null);
    if (!downloaded.ok) {
      setPreviewUri(null);
      setFileMessage(downloaded.message);
      await load(true);
      return;
    }
    if (preview && isPreviewableImage(downloaded.mimeType)) {
      setPreviewUri(downloaded.localUri);
      return;
    }
    if (downloaded.mimeType === 'image/heic' || downloaded.mimeType === 'image/heif') {
      try {
        await previewOrShareLocalFile(downloaded.localUri, downloaded.mimeType, document.title);
      } catch {
        setFileMessage('This HEIC file was downloaded. Preview is not available on this device.');
      }
      return;
    }
    try {
      await previewOrShareLocalFile(downloaded.localUri, downloaded.mimeType, document.title);
    } catch {
      setFileMessage('The file was downloaded. This device could not open a preview.');
    }
  }

  async function uploadSelected(asNewVersion: boolean) {
    if (!pendingFile) return;
    const start = async () => {
      setProgress(0);
      setFileMessage(null);
      const uploaded = await uploadPickedDocument(
        document.id,
        pendingFile,
        (sent, total) => setProgress(total > 0 ? sent / total : 0),
        asNewVersion ? { label, effectiveFrom, effectiveTo, makeCurrent } : { makeCurrent: true },
      );
      setProgress(null);
      if (!uploaded.ok) {
        setFileMessage(uploaded.message);
        return;
      }
      setPendingFile(null);
      setLabel('');
      setEffectiveFrom('');
      setEffectiveTo('');
      setMakeCurrent(true);
      await load(true);
    };

    if (
      asNewVersion &&
      current &&
      pendingFile.name === current.originalFilename &&
      pendingFile.sizeBytes === current.sizeBytes
    ) {
      Alert.alert(
        'Upload another version?',
        'This file matches the current version name and size. A new version will be stored. The current file will not be overwritten.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Upload new version', onPress: () => void start() },
        ],
      );
      return;
    }
    await start();
  }

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <View style={{ gap: 8 }}>
        <Text accessibilityRole="header" style={{ color: c.text, fontSize: 24, fontWeight: '600' }}>
          {document.title}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Badge label={DOCUMENT_CATEGORY_LABELS[document.category]} />
          <Badge label={privacyLabel(document.privacy)} tone={privacyTone(document.privacy)} />
          {document.archivedAt && <Badge label="Archived" tone="warning" />}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {document.canEdit && (
            <Button
              variant="secondary"
              onPress={() => navigation.navigate('DocumentEdit', { documentId: document.id })}
            >
              Edit details
            </Button>
          )}
          {document.canShare && (
            <Button
              variant="secondary"
              onPress={() => navigation.navigate('DocumentShare', { documentId: document.id })}
            >
              Sharing
            </Button>
          )}
        </View>
      </View>

      <Card title="Details">
        <View style={{ gap: 8 }}>
          <Text style={{ color: c.text }}>{document.description || 'No description yet.'}</Text>
          {document.tags.length > 0 && (
            <Text style={{ color: c.textMuted }}>Tags: {document.tags.join(' · ')}</Text>
          )}
          <DetailRow
            label="Legal owners"
            value={
              document.ownerMemberIds.map((id) => peopleById.get(id) ?? 'Member').join(', ') || '—'
            }
          />
          <DetailRow
            label="Record manager"
            value={peopleById.get(document.managedByMemberId) ?? '—'}
          />
          <DetailRow
            label="Expiry"
            value={document.expiresOn ? formatDate(document.expiresOn) : '—'}
          />
          <DetailRow
            label="Renewal"
            value={document.renewalOn ? formatDate(document.renewalOn) : '—'}
          />
          <DetailRow label="Privacy" value={privacyLabel(document.privacy)} />
        </View>
      </Card>

      <Card title="Current file">
        {!current ? (
          <View style={{ gap: 10 }}>
            <Message>No verified file yet.</Message>
            {document.canEdit && (
              <>
                <FileSourcePicker
                  file={pendingFile}
                  onPicked={setPendingFile}
                  disabled={busyVersionId !== null || progress !== null}
                />
                {progress !== null && (
                  <Text style={{ color: c.textMuted, fontSize: 13 }}>
                    Uploading {Math.round(progress * 100)}%
                  </Text>
                )}
                <Button
                  busy={progress !== null}
                  busyLabel="Uploading…"
                  disabled={!pendingFile}
                  onPress={() => void uploadSelected(false)}
                >
                  Upload file
                </Button>
              </>
            )}
            {fileMessage && (
              <Text accessibilityLiveRegion="polite" style={{ color: c.negative, fontSize: 13 }}>
                {fileMessage}
              </Text>
            )}
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            {previewUri && isPreviewableImage(current.mimeType) && (
              <Image
                source={{ uri: previewUri }}
                accessibilityLabel="Document preview"
                style={{ width: '100%', height: 220, borderRadius: 8 }}
                resizeMode="contain"
              />
            )}
            <Text style={{ color: c.text, fontSize: 13 }}>
              Version {current.versionNumber}
              {current.originalFilename ? ` · ${current.originalFilename}` : ''}
              {` · ${formatBytes(current.sizeBytes)}`}
            </Text>
            {isPreviewableImage(current.mimeType) && (
              <Button
                busy={busyVersionId === current.id}
                busyLabel="Opening…"
                disabled={busyVersionId !== null && busyVersionId !== current.id}
                onPress={() => void openVersion(current, true)}
              >
                Preview
              </Button>
            )}
            <Button
              variant="secondary"
              busy={busyVersionId === current.id}
              busyLabel="Downloading…"
              disabled={busyVersionId !== null && busyVersionId !== current.id}
              onPress={() => void openVersion(current, false)}
            >
              Download
            </Button>
            {(current.mimeType === 'image/heic' || current.mimeType === 'image/heif') && (
              <Message>HEIC files stay download-only when this device cannot preview them.</Message>
            )}
            {fileMessage && (
              <Text accessibilityLiveRegion="polite" style={{ color: c.negative, fontSize: 13 }}>
                {fileMessage}
              </Text>
            )}
          </View>
        )}
      </Card>

      <Card title="Version history">
        <View style={{ gap: 12 }}>
          <Text style={{ color: c.textMuted, fontSize: 12 }}>
            Each upload adds a version. Earlier files stay available and are never overwritten.
            Version dates are not document expiry or renewal dates.
          </Text>
          {document.versions.length === 0 ? (
            <Message>No versions yet.</Message>
          ) : (
            document.versions.map((version) => (
              <View key={version.id} style={{ gap: 6 }}>
                <Text style={{ color: c.text, fontWeight: '600' }}>
                  Version {version.versionNumber}
                  {version.id === document.currentVersionId ? ' · current' : ''}
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 12 }}>
                  {version.status}
                  {version.versionLabel ? ` · ${version.versionLabel}` : ''}
                  {` · ${formatBytes(version.sizeBytes)}`}
                  {` · uploaded ${formatDate(uploadDateLabel(version.completedAt, version.createdAt))}`}
                </Text>
                {(version.effectiveFrom || version.effectiveTo) && (
                  <Text style={{ color: c.textMuted, fontSize: 12 }}>
                    Effective {version.effectiveFrom ? formatDate(version.effectiveFrom) : '—'} to{' '}
                    {version.effectiveTo ? formatDate(version.effectiveTo) : '—'}
                  </Text>
                )}
                {version.status === 'available' && (
                  <Button
                    variant="secondary"
                    busy={busyVersionId === version.id}
                    busyLabel="Downloading…"
                    disabled={busyVersionId !== null && busyVersionId !== version.id}
                    onPress={() => void openVersion(version, false)}
                  >
                    Download this version
                  </Button>
                )}
                {document.canEdit &&
                  version.status === 'available' &&
                  version.id !== document.currentVersionId && (
                    <Button
                      variant="secondary"
                      onPress={() => {
                        void setCurrentDocumentVersion({
                          documentId: document.id,
                          versionId: version.id,
                        }).then((result) => {
                          if (!result.ok) setFileMessage(result.message);
                          else void load(true);
                        });
                      }}
                    >
                      Make current
                    </Button>
                  )}
              </View>
            ))
          )}
          {document.canEdit && current && (
            <View style={{ gap: 10 }}>
              <Text style={{ color: c.text, fontWeight: '600' }}>Upload a new version</Text>
              <Text style={{ color: c.textMuted, fontSize: 12 }}>
                Use this to renew a policy or replace a file. Document expiry is edited separately.
              </Text>
              <FileSourcePicker
                file={pendingFile}
                onPicked={setPendingFile}
                disabled={busyVersionId !== null || progress !== null}
              />
              <TextField label="Label" value={label} onChangeText={setLabel} />
              <TextField
                label="Effective from"
                hint="YYYY-MM-DD. Version date, not document expiry."
                value={effectiveFrom}
                onChangeText={setEffectiveFrom}
              />
              <TextField
                label="Effective to"
                hint="YYYY-MM-DD. Version date, not document expiry."
                value={effectiveTo}
                onChangeText={setEffectiveTo}
              />
              <Checkbox
                label="Make this the current version"
                checked={makeCurrent}
                onChange={setMakeCurrent}
              />
              {progress !== null && (
                <Text style={{ color: c.textMuted, fontSize: 13 }}>
                  Uploading {Math.round(progress * 100)}%
                </Text>
              )}
              <Button
                busy={progress !== null}
                busyLabel="Uploading…"
                disabled={!pendingFile}
                onPress={() => void uploadSelected(true)}
              >
                Upload new version
              </Button>
            </View>
          )}
        </View>
      </Card>
    </ScrollView>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  const { c } = useTheme();
  return (
    <View>
      <Text style={{ color: c.textMuted, fontSize: 11, textTransform: 'uppercase' }}>{label}</Text>
      <Text style={{ color: c.text, marginTop: 2 }}>{value}</Text>
    </View>
  );
}
