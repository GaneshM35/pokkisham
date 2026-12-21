import { Directory, File, FileMode, Paths, UploadType } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { DOCUMENT_ACCEPT, documentSizeError, sniffDocumentType } from '@pokkisham/validation';
import {
  clearVaultCache,
  isReadablePickerUri,
  pickerExpiredMessage,
  rememberVaultCacheUri,
  vaultCacheName,
} from './document-cache';
import { downloadDocumentVersion } from './document-download';
import { readVaultSession } from './document-session';
import { uploadDocumentFile } from './document-upload';
import { readVersionMeta } from './document-data';

export type PickedDocumentFile = {
  uri: string;
  name: string;
  sizeBytes: number;
  headerBytes: Uint8Array;
};

export type PickResult =
  { ok: true; file: PickedDocumentFile } | { ok: false; cancelled?: boolean; message: string };

function vaultDirectory(): Directory {
  const directory = new Directory(Paths.cache, 'pokkisham-vault');
  if (!directory.exists) directory.create({ idempotent: true });
  return directory;
}

/** Reads only the leading bytes used for magic-byte checks. */
function readHeaderBytes(file: File, length = 32): Uint8Array {
  const available = file.size > 0 ? Math.min(length, file.size) : length;
  const handle = file.open(FileMode.ReadOnly);
  try {
    return handle.readBytesSync(available);
  } finally {
    handle.close();
  }
}

async function materializePickedFile(uri: string, name: string): Promise<PickResult> {
  if (!isReadablePickerUri(uri) && !uri.startsWith('/')) {
    return { ok: false, message: pickerExpiredMessage() };
  }
  try {
    const source = new File(uri);
    if (!source.exists) return { ok: false, message: pickerExpiredMessage() };
    const directory = vaultDirectory();
    const destination = new File(
      directory,
      `upload-${Date.now()}-${name.replace(/[^\w.-]+/g, '_')}`,
    );
    await source.copy(destination);
    rememberVaultCacheUri(destination.uri);
    const sizeBytes = destination.size;
    const sizeError = documentSizeError(sizeBytes);
    if (sizeError) {
      if (destination.exists) destination.delete();
      return { ok: false, message: sizeError };
    }
    const headerBytes = readHeaderBytes(destination);
    if (!sniffDocumentType(headerBytes)) {
      if (destination.exists) destination.delete();
      return { ok: false, message: 'Upload a PDF, JPEG, PNG or HEIC file' };
    }
    return {
      ok: true,
      file: { uri: destination.uri, name, sizeBytes, headerBytes },
    };
  } catch {
    return { ok: false, message: pickerExpiredMessage() };
  }
}

export async function pickDeviceDocument(): Promise<PickResult> {
  const result = await DocumentPicker.getDocumentAsync({
    type: DOCUMENT_ACCEPT.split(','),
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets[0]) {
    return { ok: false, cancelled: true, message: '' };
  }
  const asset = result.assets[0];
  return materializePickedFile(asset.uri, asset.name ?? 'document');
}

export async function pickPhotoLibrary(): Promise<PickResult> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    return {
      ok: false,
      message:
        'Photo library access is needed to choose a document image. You can still use Files.',
    };
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 1,
    exif: false,
    preferredAssetRepresentationMode:
      ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  if (result.canceled || !result.assets[0]) {
    return { ok: false, cancelled: true, message: '' };
  }
  const asset = result.assets[0];
  return materializePickedFile(asset.uri, asset.fileName ?? 'photo.jpg');
}

export async function captureDocumentPhoto(): Promise<PickResult> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    return {
      ok: false,
      message:
        'Camera access is needed to photograph a document. You can still use Files or Photos.',
    };
  }
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 1,
    exif: false,
  });
  if (result.canceled || !result.assets[0]) {
    return { ok: false, cancelled: true, message: '' };
  }
  const asset = result.assets[0];
  return materializePickedFile(asset.uri, asset.fileName ?? 'capture.jpg');
}

export async function uploadPickedDocument(
  documentId: string,
  file: PickedDocumentFile,
  onProgress?: (sent: number, total: number) => void,
  version?: {
    label?: string | null;
    effectiveFrom?: string | null;
    effectiveTo?: string | null;
    makeCurrent?: boolean;
  },
) {
  const session = await readVaultSession();
  if (!session) return { ok: false as const, message: 'You need to sign in first.' };
  return uploadDocumentFile(
    {
      documentId,
      filename: file.name,
      sizeBytes: file.sizeBytes,
      headerBytes: file.headerBytes,
      label: version?.label,
      effectiveFrom: version?.effectiveFrom,
      effectiveTo: version?.effectiveTo,
      makeCurrent: version?.makeCurrent,
    },
    {
      ...session,
      onProgress,
      putFile: async (url, mimeType, progress) => {
        const local = new File(file.uri);
        if (!local.exists) throw new Error('missing');
        const result = await local.upload(url, {
          httpMethod: 'PUT',
          uploadType: UploadType.BINARY_CONTENT,
          mimeType,
          headers: {
            'content-type': mimeType,
            'x-upsert': 'false',
          },
          sessionType: 'foreground',
          onProgress: progress
            ? ({ bytesSent, totalBytes }) => progress(bytesSent, totalBytes)
            : undefined,
        });
        return { status: result.status };
      },
    },
  );
}

export async function downloadCurrentDocument(versionId: string) {
  const session = await readVaultSession();
  if (!session) return { ok: false as const, message: 'You need to sign in first.' };
  const directory = vaultDirectory();
  return downloadDocumentVersion(versionId, {
    ...session,
    cacheDirectory: directory.uri,
    readVersion: readVersionMeta,
    saveFile: async (url, destinationUri) => {
      const destination = new File(destinationUri);
      await File.downloadFileAsync(url, destination, { idempotent: true });
    },
  });
}

export async function previewOrShareLocalFile(localUri: string, mimeType: string, title: string) {
  const file = new File(localUri);
  try {
    if (await file.canPreview({ mimeType })) {
      await file.preview({ title, mimeType });
      return;
    }
  } catch {
    // Fall through to the share sheet.
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: title });
  }
}

export async function wipeVaultLocalState(): Promise<void> {
  await clearVaultCache(async (uri) => {
    const file = new File(uri);
    if (file.exists) file.delete();
  });
  try {
    const directory = new Directory(Paths.cache, 'pokkisham-vault');
    if (directory.exists) directory.delete();
  } catch {
    // Leftover cache files are removed on the next successful wipe.
  }
}

export function cachedVaultFileName(versionId: string, mimeType: string): string {
  return vaultCacheName(versionId, mimeType);
}
