import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRoute, type RouteProp } from '@react-navigation/native';
import { formatDate } from '@pokkisham/business-logic';
import { isPreviewableImage } from '@pokkisham/validation';
import { Badge, Card, Message, styles } from '../components';
import {
  loadDocumentDetail,
  loadVaultContext,
  type DocumentDetail,
  type DocumentPerson,
} from '../document-data';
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
import { Button } from '../forms';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';
import type { DocumentsStackParams } from '../navigation';

export function DocumentDetailScreen() {
  const { c } = useTheme();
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
  const [busy, setBusy] = useState(false);
  const [pendingFile, setPendingFile] = useState<PickedDocumentFile | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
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

  async function openCurrent(preview: boolean) {
    if (!current) return;
    setBusy(true);
    setFileMessage(null);
    const downloaded = await downloadCurrentDocument(current.id);
    setBusy(false);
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

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <View style={{ gap: 8 }}>
        <Text accessibilityRole="header" style={{ color: c.text, fontSize: 24, fontWeight: '600' }}>
          {document.title}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Badge label={DOCUMENT_CATEGORY_LABELS[document.category]} />
          <Badge label={privacyLabel(document.privacy)} tone={privacyTone(document.privacy)} />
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
                  disabled={busy || progress !== null}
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
                  onPress={() => {
                    if (!pendingFile) return;
                    void (async () => {
                      setProgress(0);
                      setFileMessage(null);
                      const uploaded = await uploadPickedDocument(
                        document.id,
                        pendingFile,
                        (sent, total) => setProgress(total > 0 ? sent / total : 0),
                      );
                      setProgress(null);
                      if (!uploaded.ok) {
                        setFileMessage(uploaded.message);
                        return;
                      }
                      setPendingFile(null);
                      await load(true);
                    })();
                  }}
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
              <Button busy={busy} busyLabel="Opening…" onPress={() => void openCurrent(true)}>
                Preview
              </Button>
            )}
            <Button
              variant="secondary"
              busy={busy}
              busyLabel="Downloading…"
              onPress={() => void openCurrent(false)}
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
